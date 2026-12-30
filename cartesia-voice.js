'use strict';
const API='https://api.cartesia.ai';
const VERSION='2026-08-14';
const TTS_MODEL='sonic-3.6';
const STT_MODEL='ink-whisper';
const MAX_AUDIO_BYTES=20*1024*1024;
function createCartesia({apiKey=process.env.CARTESIA_API_KEY,fetchImpl=fetch}={}){
 apiKey=String(apiKey||'').trim();
 const enabled=()=>Boolean(apiKey);
 const headers=extra=>({'X-API-Key':apiKey,'Cartesia-Version':VERSION,...extra});
 async function request(path,options={}){
  if(!enabled())throw Object.assign(new Error('Cartesia is not configured. Add CARTESIA_API_KEY in Render.'),{status:503});
  const res=await fetchImpl(API+path,{...options,headers:headers(options.headers||{}),signal:options.signal||AbortSignal.timeout(90000)});
  if(!res.ok){let msg='Cartesia request failed ('+res.status+').';try{const j=await res.json();msg=j.message||j.error?.message||msg}catch(_){}throw Object.assign(new Error(String(msg).slice(0,300)),{status:res.status===429?429:502});}
  return res;
 }
 function mapVoice(v){
  const gender=({masculine:'male',feminine:'female',gender_neutral:'neutral'})[v.gender]||v.gender||'';
  return {id:v.id,name:v.name,gender,age:v.age||v.age_group||'',accent:v.accent||v.country||'',language:v.language||'',description:v.description||v.tagline||'',labels:[v.language||'',v.country||'',v.is_public?'Public':''].filter(Boolean),preview:v.preview_file_url||'',owner:v.is_owner?'Cartesia':'',category:v.is_public?'premade':'custom'};
 }
 async function library(params={}){
  const q=new URLSearchParams({limit:String(Math.min(100,Math.max(1,Number(params.limit)||60)))});
  if(params.starting_after)q.set('starting_after',String(params.starting_after));
  if(params.q)q.set('q',String(params.q).slice(0,120));
  if(params.language)q.set('language',String(params.language).slice(0,20));
  const gender=({male:'masculine',female:'feminine',neutral:'gender_neutral'})[params.gender]||params.gender;
  if(gender)q.set('gender',String(gender));
  if(typeof params.is_owner==='boolean')q.set('is_owner',String(params.is_owner));
  q.append('expand[]','preview_file_url');
  const r=await request('/voices?'+q.toString());
  const data=await r.json();const list=Array.isArray(data)?data:(data.data||data.voices||[]);
  return {voices:list.map(mapVoice),more:Boolean(data.has_more),nextPage:data.next_page||list.at(-1)?.id||null,total:Number.isFinite(Number(data.total))?Number(data.total):null};
 }
 async function voices(params={}){return (await library({...params,limit:params.limit||100})).voices;}
 async function speak(input={}){
  const transcript=String(input.text||'').trim();if(!transcript)throw Object.assign(new Error('Enter the words you want spoken.'),{status:400});
  const voiceId=String(input.voiceId||input.voice||'').trim();if(!voiceId)throw Object.assign(new Error('Choose a Cartesia voice first.'),{status:400});
  const controls={};const speed=Number(input.speed);
  if(Number.isFinite(speed))controls.speed=Math.max(-1,Math.min(1,speed));
  const emotion=Array.isArray(input.emotion)?input.emotion.map(String).filter(x=>/^(anger|positivity|surprise|sadness|curiosity)(:(lowest|low|high|highest))?$/.test(x)).slice(0,5):[];
  if(emotion.length)controls.emotion=emotion;
  const body={model_id:TTS_MODEL,transcript,voice:{mode:'id',id:voiceId,...(Object.keys(controls).length?{__experimental_controls:controls}:{})},output_format:{container:'mp3',sample_rate:44100,bit_rate:128000}};
  const r=await request('/tts/bytes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const audio=Buffer.from(await r.arrayBuffer());
  return {audio:audio.toString('base64'),mime:'audio/mpeg',alignment:null,characters:transcript.length,model:TTS_MODEL};
 }
 async function transcribe(audio,mime='audio/webm'){
  const bytes=Buffer.isBuffer(audio)?audio:Buffer.from(String(audio||''),'base64');
  if(!bytes.length)throw Object.assign(new Error('No audio received.'),{status:400});
  if(bytes.length>MAX_AUDIO_BYTES)throw Object.assign(new Error('Audio files must be 20 MB or smaller.'),{status:413});
  const type=String(mime||'audio/webm').split(';')[0].trim().toLowerCase();
  const allowed=/^(audio\/(mpeg|mp3|mp4|m4a|wav|x-wav|webm|ogg|flac|aac|3gpp|amr|aiff)|video\/mp4)$/i;
  if(!allowed.test(type))throw Object.assign(new Error('Unsupported audio format. Use MP3, WAV, M4A, AAC, OGG, FLAC or WebM.'),{status:415});
  const form=new FormData();form.append('file',new Blob([bytes],{type}), 'audio.'+({ 'audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','video/mp4':'mp4','audio/wav':'wav','audio/x-wav':'wav','audio/webm':'webm','audio/ogg':'ogg','audio/flac':'flac','audio/aac':'aac'}[type]||'webm'));form.append('model','ink-whisper');
  const r=await request('/stt',{method:'POST',body:form});
  const data=await r.json();const text=String(data.text||'').trim();
  if(!text)throw Object.assign(new Error('Cartesia could not detect speech in that audio.'),{status:422});
  return {text,model:STT_MODEL,language:data.language||''};
 }
 async function agents(){
  const r=await request('/v1/agents?limit=100');const d=await r.json();return Array.isArray(d)?d:(d.data||d.agents||[]);
 }
 async function createAgentSession(agentId,config={}){
  if(!/^agent_[A-Za-z0-9_-]+$/.test(String(agentId||'')))throw Object.assign(new Error('Choose a valid Cartesia agent.'),{status:400});
  const r=await request('/v1/agents/websocket/'+encodeURIComponent(agentId)+'/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({config_overrides:config})});
  return r.json();
 }
 return {enabled,voices,library,speak,transcribe,agents,createAgentSession,TTS_MODEL,STT_MODEL};
}
module.exports={createCartesia,API,VERSION,TTS_MODEL,STT_MODEL,MAX_AUDIO_BYTES};
