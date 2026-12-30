'use strict';
// SaarthiVoice: Google Gemini 3.8 Flash TTS.
const MODEL = 'gemini-3.8-flash-tts';
const VOICES = [
  ['Zephyr','Female','Bright and clear'],['Puck','Male','Upbeat and lively'],['Charon','Male','Informative and steady'],
  ['Kore','Female','Firm and confident'],['Fenrir','Male','Excitable and energetic'],['Leda','Female','Youthful and bright'],
  ['Orus','Male','Firm and grounded'],['Aoede','Female','Breezy and easygoing'],['Callirrhoe','Female','Relaxed and friendly'],
  ['Autonoe','Female','Bright and upbeat'],['Enceladus','Male','Breathy and soft'],['Iapetus','Male','Clear and direct'],
  ['Umbriel','Male','Easygoing and casual'],['Algieba','Male','Smooth and warm'],['Despina','Female','Smooth and gentle'],
  ['Erinome','Female','Clear and crisp'],['Algenib','Male','Gravelly and deep'],['Rasalgethi','Male','Informative and composed'],
  ['Laomedeia','Female','Upbeat and lively'],['Achernar','Female','Soft and gentle'],['Alnilam','Male','Firm and authoritative'],
  ['Schedar','Male','Even and balanced'],['Gacrux','Female','Mature and warm'],['Pulcherrima','Female','Forward and expressive'],
  ['Achird','Male','Friendly and approachable'],['Zubenelgenubi','Male','Casual and relaxed'],['Vindemiatrix','Female','Gentle and lyrical'],
  ['Sadachbia','Male','Lively and animated'],['Sadaltager','Male','Knowledgeable and warm'],['Sulafat','Female','Warm and inviting']
].map(([id,gender,description])=>({id,name:id,gender,description,labels:[gender,'Google Gemini TTS'],preview:''}));
function createGoogleVoice({apiKey=process.env.GOOGLE_API_KEY||process.env.GEMINI_API_KEY,project=process.env.GOOGLE_CLOUD_PROJECT,fetchImpl=fetch}={}){
 apiKey=String(apiKey||'').trim();project=String(project||'').trim();
 const enabled=()=>Boolean(apiKey&&project);
 async function speak(input={}){
  if(!enabled())throw Object.assign(new Error('SaarthiVoice needs GOOGLE_API_KEY and GOOGLE_CLOUD_PROJECT in Render.'),{status:503});
  const text=String(input.text||'').trim();if(!text)throw Object.assign(new Error('Enter the words you want spoken.'),{status:400});
  const voice=VOICES.some(v=>v.id===input.voiceId)?input.voiceId:'Kore';
  const style=String(input.style||'Natural, clear and conversational').slice(0,300);
  const url='https://aiplatform.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/locations/global/publishers/google/models/'+MODEL+':generateContent';
  const response=await fetchImpl(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},body:JSON.stringify({contents:[{role:'user',parts:[{text,speechMetadata:{style}}]}],generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{voice}}}}),signal:AbortSignal.timeout(90000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){const message=String(data.error?.message||'Google Gemini TTS request failed ('+response.status+').');throw Object.assign(new Error(message.slice(0,240)),{status:response.status===429?429:502});}
  const part=(data.candidates||[]).flatMap(c=>c.content?.parts||[]).find(p=>p.inlineData?.data);
  if(!part)throw Object.assign(new Error('Google returned no audio. Check the model access and project settings.'),{status:502});
  return {audio:part.inlineData.data,mime:part.inlineData.mimeType||'audio/wav',alignment:null,characters:text.length};
 }
 return {enabled,voices:async()=>VOICES,models:async()=>[{id:MODEL,name:'Gemini 3.8 Flash TTS',about:'Google high-fidelity speech generation',style:true,boost:false,languages:[],limit:5000}],speak};
}
module.exports={createGoogleVoice,MODEL};
