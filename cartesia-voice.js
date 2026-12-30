'use strict';
const API='https://api.cartesia.ai';
const VERSION='2026-08-14';
const TTS_MODEL='sonic-3.6';
const STT_MODEL='ink-whisper';
const MAX_AUDIO_BYTES=20*1024*1024;
const PICKED={anger:'angry',positivity:'happy',surprise:'surprised',sadness:'sad',curiosity:'curious'};
const TAG=/\[([a-z][a-z ]{1,30})\]/gi;
const EMOTIONS={excited:'excited',happy:'happy',sad:'sad',angry:'angry',nervous:'anxious',curious:'curious',sarcastic:'sarcastic',calm:'calm',surprised:'surprised',tired:'tired',crying:'sad',serious:'determined'};
// Turns bracket tags into Sonic 3 markup, so that the voice never reads a tag out loud.
function applyTags(text){
 return text.replace(TAG,(_,raw)=>{
  const t=raw.toLowerCase();
  if(EMOTIONS[t])return '<emotion value="'+EMOTIONS[t]+'"/>';
  if(/laugh|chuckl|giggl/.test(t))return '[laughter]';
  if(/pause/.test(t))return '<break time="700ms"/>';
  if(/^slow/.test(t))return '<speed ratio="0.8"/>';
  if(/^(rushed|fast)/.test(t))return '<speed ratio="1.3"/>';
  if(/^whisper/.test(t))return '<volume ratio="0.6"/>';
  if(/^shout/.test(t))return '<volume ratio="1.6"/>';
  return '';
 }).replace(/ {2,}/g,' ').trim();
}
function createCartesia({apiKey=process.env.CARTESIA_API_KEY,fallbackApiKey=process.env.ELEVENLABS_API_KEY,fetchImpl=fetch}={}){
 apiKey=String(apiKey||'').trim();
 fallbackApiKey=String(fallbackApiKey||'').trim();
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
 async function elevenLabsFallback(input,reason){
  if(!fallbackApiKey)throw reason;
  const language=String(input.language||'').toLowerCase(),gender=String(input.gender||'').toLowerCase();
  const voiceId=gender==='male'?'pNInz6obpgDQGcFmaJgB':'21m00Tcm4TlvDq8ikWAM';
  const speed=Math.max(0.7,Math.min(1.2,1+(Number(input.speed)||0)*0.2));
  let response;
  try{
   response=await fetchImpl('https://api.elevenlabs.io/v1/text-to-speech/'+voiceId+'?output_format=mp3_44100_128',{method:'POST',headers:{'xi-api-key':fallbackApiKey,'Content-Type':'application/json','Accept':'audio/mpeg'},body:JSON.stringify({text:String(input.text||''),model_id:'eleven_multilingual_v2',voice_settings:{stability:0.48,similarity_boost:0.78,style:0.25,use_speaker_boost:true,speed}}),signal:AbortSignal.timeout(90000)});
  }catch(_){throw Object.assign(new Error('Saarthi voice providers could not be reached.'),{status:502});}
  if(!response.ok)throw Object.assign(new Error('Saarthi voice is temporarily unavailable. Check the connected voice provider.'),{status:response.status===429?429:502});
  const audio=Buffer.from(await response.arrayBuffer());
  if(!audio.length)throw Object.assign(new Error('The backup voice provider returned empty audio.'),{status:502});
  return {audio:audio.toString('base64'),mime:'audio/mpeg',alignment:null,characters:String(input.text||'').length,model:'eleven_multilingual_v2',provider:'ElevenLabs backup',fallbackReason:'Cartesia plan does not allow this public library voice.'};
 }
 async function speak(input={}){
  const transcript=String(input.text||'').trim();if(!transcript)throw Object.assign(new Error('Enter the words you want spoken.'),{status:400});
  const voiceId=String(input.voiceId||input.voice||'').trim();if(!voiceId)throw Object.assign(new Error('Choose a Cartesia voice first.'),{status:400});
  // Sonic 3 takes speed and emotion in generation_config; our speed setting runs from -1 to 1.
  const speed=Math.max(-1,Math.min(1,Number(input.speed)||0));
  const config={speed:Math.round((1+speed*(speed>0?0.5:0.4))*100)/100};
  const picked=(Array.isArray(input.emotion)?input.emotion:[]).map(x=>PICKED[String(x).split(':')[0]]).find(Boolean);
  if(picked)config.emotion=picked;
  const body={model_id:TTS_MODEL,transcript:applyTags(transcript),voice:{mode:'id',id:voiceId},generation_config:config,output_format:{container:'mp3',sample_rate:44100,bit_rate:128000}};
  try{
   const r=await request('/tts/bytes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const audio=Buffer.from(await r.arrayBuffer());
   return {audio:audio.toString('base64'),mime:'audio/mpeg',alignment:null,characters:transcript.length,model:TTS_MODEL,provider:'Cartesia'};
  }catch(error){
   if(/free users cannot use library voices|upgrade your subscription/i.test(String(error.message||'')))return elevenLabsFallback({...input,text:transcript.replace(TAG,'').replace(/ {2,}/g,' ').trim()},error);
   throw error;
  }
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
