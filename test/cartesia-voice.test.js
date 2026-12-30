'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createCartesia,TTS_MODEL,STT_MODEL,VERSION,MAX_AUDIO_BYTES}=require('../cartesia-voice');
test('Cartesia Sonic sends configured voice, speed and emotion and returns MP3',async()=>{
 let req;const c=createCartesia({apiKey:'test-key',fetchImpl:async(url,opts)=>{req={url,opts,body:JSON.parse(opts.body)};return new Response(Buffer.from([1,2,3]),{status:200,headers:{'Content-Type':'audio/mpeg'}})}});
 const out=await c.speak({text:'Hello',voiceId:'voice-123',speed:.25,emotion:['positivity:high','curiosity']});
 assert.equal(req.url,'https://api.cartesia.ai/tts/bytes');assert.equal(req.opts.headers['X-API-Key'],'test-key');assert.equal(req.opts.headers['Cartesia-Version'],VERSION);
 assert.equal(req.body.model_id,TTS_MODEL);assert.equal(req.body.voice.id,'voice-123');assert.equal(req.body.generation_config.speed,1.13);assert.equal(req.body.generation_config.emotion,'happy');
 assert.equal(out.mime,'audio/mpeg');assert.equal(Buffer.from(out.audio,'base64').length,3);
});
test('falls back to ElevenLabs when Cartesia blocks public library voices on the free plan',async()=>{
 let called='';
 const c=createCartesia({apiKey:'cartesia-key',fallbackApiKey:'eleven-key',fetchImpl:async(url,opts)=>{
  called=String(url);
  if(called.includes('api.cartesia.ai'))return new Response(JSON.stringify({message:'Free users cannot use library voices via the API. Please upgrade your subscription to use this voice.'}),{status:403});
  assert.equal(opts.headers['xi-api-key'],'eleven-key');
  assert.equal(JSON.parse(opts.body).model_id,'eleven_multilingual_v2');
  return new Response(Buffer.from([1,2,3]),{status:200,headers:{'Content-Type':'audio/mpeg'}});
 }});
 const out=await c.speak({text:'Punjabi sample',voiceId:'cartesia-public-id',gender:'female',language:'pa'});
 assert.match(called,/api\.elevenlabs\.io/);assert.equal(out.provider,'ElevenLabs backup');assert.equal(Buffer.from(out.audio,'base64').length,3);
});
test('Cartesia voice listing maps public voice metadata',async()=>{
 const c=createCartesia({apiKey:'k',fetchImpl:async()=>new Response(JSON.stringify({data:[{id:'v1',name:'Katie',language:'en',country:'US',gender:'feminine',tagline:'Warm'}]}),{status:200})});
 const [v]=await c.voices();assert.equal(v.id,'v1');assert.equal(v.name,'Katie');assert.equal(v.language,'en');assert.equal(v.gender,'female');
});
test('Cartesia voice library applies language/search filters and returns pagination cursor',async()=>{
 let requested='';
 const c=createCartesia({apiKey:'k',fetchImpl:async url=>{requested=String(url);return new Response(JSON.stringify({data:[{id:'pa1',name:'Punjabi Voice',language:'pa',gender:'feminine',preview_file_url:'https://cdn.example/voice.mp3'}],has_more:true,next_page:'pa1'}),{status:200})}});
 const page=await c.library({limit:60,language:'pa',gender:'female',q:'Punjabi'});
 assert.match(requested,/language=pa/);assert.match(requested,/gender=feminine/);assert.match(requested,/q=Punjabi/);
 assert.equal(page.voices[0].language,'pa');assert.equal(page.voices[0].gender,'female');assert.equal(page.voices[0].preview,'https://cdn.example/voice.mp3');assert.equal(page.more,true);assert.equal(page.nextPage,'pa1');
});
test('Cartesia batch transcription uploads audio as multipart and returns transcript',async()=>{
 let req;const c=createCartesia({apiKey:'k',fetchImpl:async(url,opts)=>{req={url,opts};return new Response(JSON.stringify({text:'Hello from Cartesia',language:'en'}),{status:200})}});
 const out=await c.transcribe(Buffer.from('audio-data'),'audio/wav');assert.equal(out.text,'Hello from Cartesia');assert.equal(out.model,STT_MODEL);assert.equal(req.url,'https://api.cartesia.ai/stt');assert.ok(req.opts.body instanceof FormData);
 assert.equal(req.opts.body.get('model'),'ink-whisper');assert.ok(req.opts.body.get('file') instanceof Blob);
});
test('rejects empty, unsupported and oversized audio before API call',async()=>{
 const c=createCartesia({apiKey:'k',fetchImpl:async()=>{throw Error('unexpected fetch')}});
 await assert.rejects(c.transcribe(Buffer.alloc(0),'audio/wav'),{status:400});
 await assert.rejects(c.transcribe(Buffer.from('x'),'application/pdf'),{status:415});
 await assert.rejects(c.transcribe(Buffer.alloc(MAX_AUDIO_BYTES+1),'audio/wav'),{status:413});
});
test('requires API key and maps provider throttling',async()=>{
 const noKey=createCartesia({apiKey:'',fetchImpl:async()=>{throw Error('unexpected fetch')}});await assert.rejects(noKey.voices(),{status:503});
 const throttled=createCartesia({apiKey:'k',fetchImpl:async()=>new Response(JSON.stringify({message:'rate limit'}),{status:429})});await assert.rejects(throttled.voices(),{status:429,message:'rate limit'});
});
test('creates browser sessions for existing Cartesia managed agents',async()=>{
 let req;const c=createCartesia({apiKey:'k',fetchImpl:async(url,opts)=>{req={url,opts};return new Response(JSON.stringify({url:'wss://example.test',token:'short-token'}),{status:200})}});
 const s=await c.createAgentSession('agent_abc',{instructions:'Be helpful'});assert.equal(s.token,'short-token');assert.match(req.url,/\/v1\/agents\/websocket\/agent_abc\/sessions$/);assert.equal(JSON.parse(req.opts.body).config_overrides.instructions,'Be helpful');
});

test('bracket tags become Sonic markup and are never spoken',async()=>{
 let body;const c=createCartesia({apiKey:'k',fetchImpl:async(u,o)=>{body=JSON.parse(o.body);return new Response(Buffer.from('mp3'))}});
 await c.speak({text:'[excited] Hi [laughs] there [dramatic tone] friend',voiceId:'v'});
 assert.equal(body.transcript,'<emotion value="excited"/> Hi [laughter] there friend');
});
