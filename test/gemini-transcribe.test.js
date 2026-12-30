'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createTranscriber,MODEL,MAX_AUDIO_BYTES}=require('../gemini-transcribe');
const audio=Buffer.from('fake-audio');
test('uses Gemini Transcribe 1 and returns transcript text',async()=>{
 let request;
 const t=createTranscriber({apiKey:'test-key',fetchImpl:async(url,options)=>{request={url,options,body:JSON.parse(options.body)};return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Hello from audio.'}]}}]})}}});
 const out=await t.transcribe(audio,'audio/wav');
 assert.equal(out.text,'Hello from audio.');
 assert.equal(out.model,MODEL);
 assert.match(request.url,new RegExp(MODEL));
 assert.equal(request.options.headers['x-goog-api-key'],'test-key');
 assert.equal(request.body.contents[0].parts[0].inline_data.mime_type,'audio/wav');
 assert.equal(Buffer.from(request.body.contents[0].parts[0].inline_data.data,'base64').toString(),audio.toString());
 assert.equal(request.body.generationConfig.audioTranscriptionConfig.mode,'SMART');
});
test('supports verbatim mode',async()=>{
 let body;
 const t=createTranscriber({apiKey:'k',fetchImpl:async(_u,o)=>{body=JSON.parse(o.body);return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'um hello'}]}}]})}}});
 await t.transcribe(audio,'audio/mpeg','VERBATIM');
 assert.equal(body.generationConfig.audioTranscriptionConfig.mode,'VERBATIM');
});
test('rejects empty audio, unsupported mime and oversized audio',async()=>{
 const t=createTranscriber({apiKey:'k',fetchImpl:async()=>{throw Error('must not call')}});
 await assert.rejects(t.transcribe(Buffer.alloc(0),'audio/wav'),{status:400});
 await assert.rejects(t.transcribe(audio,'application/pdf'),{status:415});
 await assert.rejects(t.transcribe(Buffer.alloc(MAX_AUDIO_BYTES+1),'audio/wav'),{status:413});
});
test('requires an API key',async()=>{
 const t=createTranscriber({apiKey:'',fetchImpl:async()=>{throw Error('must not call')}});
 await assert.rejects(t.transcribe(audio,'audio/wav'),{status:503});
});
test('surfaces provider rate limits safely',async()=>{
 const t=createTranscriber({apiKey:'k',fetchImpl:async()=>({ok:false,status:429,json:async()=>({error:{message:'quota exceeded'}})})});
 await assert.rejects(t.transcribe(audio,'audio/wav'),{status:429,message:'quota exceeded'});
});
test('rejects empty provider transcript',async()=>{
 const t=createTranscriber({apiKey:'k',fetchImpl:async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[]}}]})})});
 await assert.rejects(t.transcribe(audio,'audio/wav'),{status:422});
});
