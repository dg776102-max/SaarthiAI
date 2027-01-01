'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createPlugins } = require('../plugins');

const sent = [];
const p = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async (url, o) => { sent.push([url, o]); return { ok: true, status: 200 }; } });
const slack = { url: 'https://hooks.slack.com/services/T000/B000/abcdefghijklmnop' };

test('keys are stored encrypted and only open for their owner', () => {
  const sealed = p.seal('a@x.com', 'slack', slack);
  assert.ok(!sealed.includes('hooks.slack'));
  assert.deepStrictEqual(p.open('a@x.com', 'slack', sealed), slack);
  assert.throws(() => p.open('b@x.com', 'slack', sealed));
});
test('only the real service address is accepted', () => {
  assert.throws(() => p.check('slack', { url: 'http://127.0.0.1/hook' }));
  assert.throws(() => p.check('discord', { url: 'https://evil.test/api/webhooks/1/abcdefghijklmnopqrstu' }));
  assert.deepStrictEqual(p.check('slack', slack), slack);
});
test('messages go out and the catalogue never carries keys', async () => {
  await p.send('slack', slack, { message: 'hi' });
  assert.strictEqual(sent.at(-1)[0], slack.url);
  await assert.rejects(p.send('twilio', {}, { to: '98123', message: 'x' }), /country code/);
  assert.ok(!JSON.stringify(p.catalog({ slack: 'sealed-value' })).includes('sealed-value'));
});

test('every plugin sends only to its own service', async () => {
  const { DEFS } = require('../plugins');
  const hosts = /^https:\/\/(api\.(brevo|resend|twilio|telegram|sendgrid|mailgun|notion)\.[a-z]+|graph\.facebook\.com|ntfy\.sh|x\.test)/;
  for (const d of DEFS.filter(x => !['social', 'developer', 'data'].includes(x.kind))) {
    const v = Object.fromEntries(d.fields.map(f => [f[0], f[0] === 'url' ? 'https://x.test/h' : 'abc']));
    await p.send(d.id, v, { to: d.kind === 'phone' ? '+919812345678' : 'c@x.com', message: 'hi' });
    assert.match(sent.at(-1)[0], hosts, d.id);
  }
});

test('social plugins publish supported video posts through their own APIs', async () => {
  const calls=[];
  const q=createPlugins({secret:'a-long-test-secret-value',googleClientId:'client',googleClientSecret:'secret',fetchImpl:async(url,opts={})=>{
    calls.push({url:String(url),opts});
    if(String(url).includes('/v2/post/publish/video/init/'))return {ok:true,json:async()=>({data:{publish_id:'pub_1'}})};
    if(String(url).includes('/videos'))return {ok:true,json:async()=>({id:'fb_video_1'})};
    if(String(url).includes('fields=status_code'))return {ok:true,json:async()=>({status_code:'FINISHED'})};
    if(String(url).includes('/media'))return {ok:true,json:async()=>({id:'ig_container_1'})};
    return {ok:true,status:200,json:async()=>({id:'ok'})};
  }});
  await q.send('tiktok',{token:'test-token'},{message:'Caption #test',mediaUrl:'https://cdn.example/video.mp4',mediaType:'video'});
  assert.ok(calls.some(x=>x.url.includes('/v2/post/publish/video/init/')));
  await q.send('facebook',{token:'test-token',pageId:'123456'},{message:'Caption',subject:'Title',mediaUrl:'https://cdn.example/video.mp4',mediaType:'video'});
  assert.match(calls.at(-1).url,/graph\.facebook\.com\/v23\.0\/123456\/videos/);
  await q.send('instagram',{token:'test-token',userId:'123456'},{message:'Caption',mediaUrl:'https://cdn.example/video.mp4',mediaType:'reel'});
  assert.ok(calls.some(x=>x.url.includes('/media')));
  await assert.rejects(q.send('tiktok',{token:'test-token'},{message:'Caption',mediaUrl:'http://127.0.0.1/video.mp4',mediaType:'video'}),/public HTTPS/);
});

test('TikTok and Facebook accept bounded local media uploads', async () => {
  const calls=[];
  const q=createPlugins({secret:'a-long-test-secret-value',fetchImpl:async(url,opts={})=>{
    calls.push({url:String(url),opts});
    if(String(url).includes('/video/init/'))return {ok:true,json:async()=>({data:{upload_url:'https://upload.example/video'}})};
    if(String(url)==='https://upload.example/video')return {ok:true,status:200};
    if(String(url).includes('/videos'))return {ok:true,json:async()=>({id:'fb_local_video'})};
    return {ok:true,status:200,json:async()=>({id:'ok'})};
  }});
  const mediaBase64=Buffer.from('test-video-bytes').toString('base64');
  await q.send('tiktok',{token:'test-token'},{message:'A caption #shorts',mediaBase64,mediaMime:'video/mp4',mediaName:'clip.mp4',mediaType:'video'});
  assert.ok(calls.some(x=>x.url.includes('/video/init/')));
  const put=calls.find(x=>x.url==='https://upload.example/video');
  assert.equal(put.opts.method,'PUT');assert.equal(put.opts.headers['Content-Range'],'bytes 0-15/16');
  await q.send('facebook',{token:'test-token',pageId:'123456'},{message:'Page video',mediaBase64,mediaMime:'video/mp4',mediaName:'clip.mp4',mediaType:'video'});
  const fb=calls.find(x=>x.url.includes('/123456/videos'));
  assert.ok(fb);assert.ok(fb.opts.body instanceof FormData);
  await assert.rejects(q.send('tiktok',{token:'test-token'},{message:'Caption',mediaBase64:'not base64!!!',mediaType:'video'}),/smaller than 20 MB/);
});

test('social plugins read only from their own services and drop unsafe links', async () => {
  const urls = [];
  const q = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async url => { urls.push(url); return { ok: true, status: 200, json: async () => ({ access_token: 't', items: [{ id: 'v', snippet: { title: 'c', resourceId: { videoId: 'v' } }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }], data: url.includes('/media?') ? [{ permalink: 'javascript:alert(1)' }] : {} }) }; } });
  const hosts = /^https:\/\/(www\.googleapis\.com|oauth2\.googleapis\.com|youtubeanalytics\.googleapis\.com|graph\.facebook\.com|graph\.instagram\.com|open\.tiktokapis\.com)\//;
  const v = { apiKey: 'k', channel: '@abc', accessToken: 't', expiresAt: Date.now() + 3600000, token: 'tok', userId: '123456', accessToken: 't', expiresAt: Date.now() + 3600000, clientId: 'c', clientSecret: 's', refreshToken: 'r' };
  for (const id of ['youtube', 'ytstudio', 'instagram', 'tiktok']) await q.read(id, v);
  assert.ok(urls.length >= 8);
  for (const u of urls) assert.match(u, hosts);
  assert.strictEqual((await q.read('instagram', v)).items[0].url, '');
});

test('Windsor is last, read-only, and totals rows per source', async () => {
  assert.strictEqual(require('../plugins').DEFS.at(-1).id, 'windsor');
  const urls = [];
  const q = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async url => { urls.push(url); return { ok: true, status: 200, json: async () => ({ data: [{ datasource: 'facebook', spend: 2, clicks: 3 }, { datasource: 'facebook', spend: 3, clicks: 1 }] }) }; } });
  const out = await q.verify('windsor', { apiKey: 'k'.repeat(20) });
  assert.match(urls[0], /^https:\/\/connectors\.windsor\.ai\/all\?/);
  assert.strictEqual(out.items.length, 1);
  assert.strictEqual(out.stats[1].value, '4');
});

test('an expired or rejected YouTube token is refreshed instead of failing', async () => {
  let refreshes = 0;
  const seen = [];
  const q = createPlugins({ secret: 'a-long-test-secret-value', googleClientId: 'c', googleClientSecret: 's', fetchImpl: async (url, o) => {
    if (url.includes('oauth2.googleapis.com')) { refreshes++; return { ok: true, status: 200, json: async () => ({ access_token: 'new' + refreshes, expires_in: 3600 }) }; }
    seen.push(o.headers.Authorization);
    if (o.headers.Authorization === 'Bearer revoked') return { ok: false, status: 401, json: async () => ({ error: { message: 'Invalid Credentials' } }) };
    return { ok: true, status: 200, json: async () => ({ items: [{ id: 'v', snippet: { title: 'Mine', resourceId: { videoId: 'v' } }, statistics: {}, contentDetails: { relatedPlaylists: { uploads: 'UU' } } }] }) };
  } });
  const expired = { accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() - 1000 };
  assert.strictEqual((await q.read('youtube', expired)).title, 'Mine');
  await q.read('youtube', expired);
  assert.strictEqual(refreshes, 1);
  assert.ok(!seen.includes('Bearer old'));
  assert.strictEqual((await q.read('youtube', { accessToken: 'revoked', refreshToken: 'r2', expiresAt: Date.now() + 3600000 })).title, 'Mine');
  assert.strictEqual(refreshes, 2);
});
test('Google\'s own reason is shown when it refuses', async () => {
  const q = createPlugins({ secret: 'a-long-test-secret-value', fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'YouTube Data API v3 is disabled.' } }) }) });
  await assert.rejects(q.read('youtube', { accessToken: 't', expiresAt: Date.now() + 3600000 }), /Google refused this \(403\): YouTube Data API v3 is disabled/);
});
