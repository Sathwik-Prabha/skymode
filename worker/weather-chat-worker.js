// SKYMODE Weather AI backend - Cloudflare Worker (free tier)
// Secret required: GEMINI_API_KEY (set in Cloudflare dashboard, never in code)
const ALLOWED_ORIGINS = ['https://sathwik-prabha.github.io','http://localhost:3000','http://127.0.0.1:3000'];
const MODELS = { fast: 'gemini-3.5-flash-lite', balanced: 'gemini-3.5-flash-lite' };
function cors(origin){return {'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin)?origin:ALLOWED_ORIGINS[0],'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin'};}
export default { async fetch(req, env){
 const origin = req.headers.get('Origin')||'';
 if(origin && !ALLOWED_ORIGINS.includes(origin)) return new Response(JSON.stringify({error:'Origin not allowed'}),{status:403,headers:{'Content-Type':'application/json'}});
 if(req.method==='OPTIONS') return new Response(null,{headers:cors(origin)});
 if(req.method!=='POST') return new Response(JSON.stringify({error:'POST only'}),{status:405,headers:{...cors(origin),'Content-Type':'application/json'}});
 let body; try{body=await req.json();}catch{return new Response(JSON.stringify({error:'Invalid JSON'}),{status:400,headers:{...cors(origin),'Content-Type':'application/json'}});}
 const message=String(body.message||'').slice(0,1000).trim();
 const weatherContext=String(body.weatherContext||'').slice(0,4000);
 const mode=body.mode==='balanced'?'balanced':'fast';
 const history=Array.isArray(body.history)?body.history.slice(-8):[];
 if(!message) return new Response(JSON.stringify({error:'Message required'}),{status:400,headers:{...cors(origin),'Content-Type':'application/json'}});
 if(!env.GEMINI_API_KEY) return new Response(JSON.stringify({error:'Weather assistant not configured yet.'}),{status:503,headers:{...cors(origin),'Content-Type':'application/json'}});
 const model=MODELS[mode];
 const contents=[...history.map(m=>({role:(m.role==='assistant'||m.role==='model')?'model':'user',parts:[{text:String(m.text||'').slice(0,2000)}]})),{role:'user',parts:[{text:`Weather context:\n${weatherContext}\n\nUser question: ${message}`}]}];
 const upstream=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:JSON.stringify({systemInstruction:{parts:[{text:'You are SKYMODE Weather Assistant. Answer using the provided weather context. Be clear, practical, safety-first for severe weather/AQI/UV. Do not invent readings not in context. Keep answers concise.'}]},contents,generationConfig:{maxOutputTokens:800,temperature:0.4}})});
 const data=await upstream.json().catch(()=>({}));
 if(!upstream.ok) return new Response(JSON.stringify({error:'Weather assistant unavailable right now.'}),{status:502,headers:{...cors(origin),'Content-Type':'application/json'}});
 const text=data?.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
 return new Response(JSON.stringify({text,model}),{headers:{...cors(origin),'Content-Type':'application/json'}});
}};
