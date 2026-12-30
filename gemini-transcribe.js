'use strict';
const MODEL = 'gemini-transcribe-1';
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const AUDIO_MIME = /^audio\/(?:mpeg|mp3|mp4|m4a|wav|x-wav|webm|ogg|flac|aac|3gpp|amr|aiff)(?:;.*)?$/i;
function createTranscriber({apiKey=process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY,fetchImpl=fetch}={}){
 apiKey=String(apiKey||'').trim();
 const enabled=()=>Boolean(apiKey);
 async function transcribe(audio,mime='audio/webm',mode='SMART'){
  const bytes=Buffer.isBuffer(audio)?audio:Buffer.from(String(audio||''),'base64');
  if(!bytes.length)throw Object.assign(new Error('No audio received.'),{status:400});
  if(bytes.length>MAX_AUDIO_BYTES)throw Object.assign(new Error('Audio files must be 20 MB or smaller.'),{status:413});
  const contentType=String(mime||'audio/webm').split(';')[0].trim().toLowerCase();
  if(!AUDIO_MIME.test(contentType))throw Object.assign(new Error('Unsupported audio format. Use MP3, WAV, M4A, AAC, OGG, FLAC or WebM.'),{status:415});
  if(!enabled())throw Object.assign(new Error('Audio transcription is not configured. Add GEMINI_API_KEY in Render.'),{status:503});
  const url='https://generativelanguage.googleapis.com/v1beta/models/'+MODEL+':generateContent';
  const response=await fetchImpl(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({
   contents:[{role:'user',parts:[{inline_data:{mime_type:contentType,data:bytes.toString('base64')}}]}],
   generationConfig:{audioTranscriptionConfig:{mode:mode==='VERBATIM'?'VERBATIM':'SMART'}}
  }),signal:AbortSignal.timeout(120000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const message=String(data.error?.message||'Gemini transcription failed ('+response.status+').');throw Object.assign(new Error(message.slice(0,300)),{status:response.status===429?429:502});}
  const transcript=(data.candidates||[]).flatMap(c=>c.content?.parts||[]).map(p=>p.text||p.audio_transcription?.text||'').filter(Boolean).join('\n').trim();
  if(!transcript)throw Object.assign(new Error('Gemini could not detect any speech in that audio.'),{status:422});
  return {text:transcript,model:MODEL};
 }
 return {enabled,transcribe,MODEL};
}
module.exports={createTranscriber,MODEL,MAX_AUDIO_BYTES,AUDIO_MIME};
