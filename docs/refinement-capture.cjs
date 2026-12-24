const {chromium}=require('playwright'), express=require('express'), fs=require('node:fs'), assert=require('node:assert/strict');
const server=express().use(express.static('dist')).listen(0,'127.0.0.1');
const out='docs/refinement-screenshots'; fs.mkdirSync(out,{recursive:true});
const observations={screens:[],checks:[],runtime:[]}; const record=(name,status,detail)=>{observations.checks.push({name,status,detail});console.log(name,status,detail??'')};
const cities=[['vijayawada','Vijayawada',16.50745,80.6466,'Asia/Kolkata'],['new-york','New York',40.71427,-74.00597,'America/New_York']];
async function check(name,fn){try{record(name,'PASS',await fn())}catch(e){record(name,'CHECK FAILED',e.message.slice(0,550))}}
(async()=>{let b;try{b=await chromium.launch({channel:'chrome'});observations.chrome=b.version();const base='http://127.0.0.1:'+server.address().port+'/';
const sample=await b.newContext();const inputs={};
for(const [slug,name,lat,lon,zone] of cities){
 const params=new URLSearchParams({latitude:String(lat),longitude:String(lon),timezone:'auto',forecast_days:'7',current:'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m',hourly:'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,pressure_msl,visibility,wind_speed_10m,wind_direction_10m,uv_index,cloud_cover,is_day',daily:'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max'});
 const r=await sample.request.get('https://api.open-meteo.com/v1/forecast?'+params,{timeout:18000});assert.equal(r.status(),200);const raw=await r.json();inputs[slug]=raw;
 console.log('upstream',slug,raw.current.time,raw.current.weather_code,raw.daily.sunset[0],raw.timezone);
}
for(const [slug,name,lat,lon,zone] of cities){
 const raw=structuredClone(inputs[slug]);const observed={...raw.current};
 if(slug==='vijayawada'){raw.current.time=raw.daily.sunset[0].slice(0,13)+':'+String(Math.max(0,Number(raw.daily.sunset[0].slice(-2))-8)).padStart(2,'0');raw.current.is_day=1;}
 else {Object.assign(raw.current,{weather_code:63,precipitation:1.6,cloud_cover:98});const hour=raw.hourly.time.findIndex(t=>t.startsWith(raw.current.time.slice(0,13)));if(hour>=0){raw.hourly.weather_code[hour]=63;raw.hourly.precipitation_probability[hour]=90;raw.hourly.precipitation[hour]=1.6;raw.hourly.cloud_cover[hour]=98;}}
 const fixed=new Date(Date.parse(raw.current.time+'Z')-raw.utc_offset_seconds*1000);
 const aqi={current:{time:raw.current.time,us_aqi:slug==='vijayawada'?160:45,european_aqi:slug==='vijayawada'?85:25,pm2_5:slug==='vijayawada'?66:8,pm10:slug==='vijayawada'?100:16,ozone:30,nitrogen_dioxide:16}};
 for(const width of [320,390,500,768,1440]){
  const ctx=await b.newContext({viewport:{width,height:width===1440?960:900},deviceScaleFactor:1,locale:'en-US',hasTouch:width<768,serviceWorkers:'block',reducedMotion:'reduce'});
  try{await ctx.addInitScript(loc=>localStorage.setItem('skymode_active_city',JSON.stringify(loc)),{id:'baseline-'+slug,name,country:slug==='vijayawada'?'India':'United States',admin1:slug==='vijayawada'?'Andhra Pradesh':'New York',latitude:lat,longitude:lon,timezone:zone});
  await ctx.route(url=>url.hostname==='api.open-meteo.com'&&url.pathname==='/v1/forecast'&&!url.searchParams.get('latitude')?.includes(','),r=>r.fulfill({json:raw}));
  await ctx.route('https://air-quality-api.open-meteo.com/**',r=>r.fulfill({json:aqi}));
  const p=await ctx.newPage();p.on('pageerror',e=>observations.runtime.push([slug,width,e.message]));await p.clock.setFixedTime(fixed);await p.goto(base);await p.getByRole('heading',{name,exact:true}).first().waitFor({timeout:18000});await p.waitForTimeout(850);
  const states=await p.evaluate(()=>({scene:document.documentElement.dataset.skyScene,condition:document.documentElement.dataset.weatherCondition,width:window.innerWidth,scrollWidth:document.documentElement.scrollWidth,nav:[...document.querySelectorAll('nav button')].filter(n=>n.getClientRects().length).map(n=>n.innerText.trim())}));
  const file=out+'/'+slug+'-'+width+'.jpg';await p.screenshot({path:file,type:'jpeg',quality:86,animations:'disabled'});observations.screens.push({file,...states,fixed:fixed.toISOString(),observed:observed.time,observedCode:observed.weather_code,scenarioTime:raw.current.time,aqi:aqi.current.us_aqi});console.log('screenshot',file,states);
  if(slug==='vijayawada'&&width===500)await check('500px mobile nav',async()=>{assert.equal(states.nav.length,4);assert.equal(states.scrollWidth,width);return states.nav;});
  }finally{await ctx.close();}
 }
}
const ctx=await b.newContext({viewport:{width:1440,height:960}});const p=await ctx.newPage();p.setDefaultTimeout(11000);
p.on('pageerror',e=>observations.runtime.push(['live',e.message]));
await p.goto(base);
await check('Live global search and Vijayawada forecast',async()=>{
 const input=p.locator('header [role=combobox]:visible');const req=p.waitForResponse(r=>r.url().includes('/geocode?')&&r.url().toLowerCase().includes('vijayawada'));
 await input.fill('Vijayawada');const r=await req;const opts=p.locator('header [role=listbox]:visible [role=option]');await opts.first().waitFor();const rows=await opts.evaluateAll(es=>es.map(e=>e.title));assert.match(rows[0],/Vijayawada.*India/);
 const forecast=p.waitForResponse(r=>r.url().includes('api.open-meteo.com/v1/forecast')&&r.url().includes('latitude=16.'));
 await opts.first().click();const wd=await (await forecast).json();await p.getByRole('heading',{name:'Vijayawada',exact:true}).first().waitFor();assert.equal(wd.timezone,'Asia/Kolkata');
 return {searchStatus:r.status(),first:rows[0],count:rows.length,timezone:wd.timezone,code:wd.current.weather_code,scene:await p.locator('html').getAttribute('data-sky-scene')};
});
await check('Temperature toggle',async()=>{await p.getByRole('button',{name:/Switch temperature unit to Fahrenheit/}).click();await p.getByRole('button',{name:/Switch temperature unit to Celsius/}).waitFor();await p.getByRole('button',{name:/Switch temperature unit to Celsius/}).click();});
await check('Hourly chart and daily disclosure',async()=>{await p.getByRole('tab',{name:'Temp & rain chart'}).click();await p.getByRole('img',{name:/24-hour temperature curve/}).waitFor();const day=p.getByRole('region',{name:'Seven-day forecast'}).locator('button[aria-expanded]').first();await day.click();assert.equal(await day.getAttribute('aria-expanded'),'true');});
await check('Radar play and AQI scale',async()=>{const radar=p.getByRole('button',{name:'Play radar animation'});await radar.click();await p.getByRole('button',{name:'Pause radar animation'}).waitFor();await p.getByRole('button',{name:'Pause radar animation'}).click();const eu=p.getByRole('button',{name:'EU EAQI',exact:true});await eu.click();assert.equal(await eu.getAttribute('aria-pressed'),'true');await p.getByRole('button',{name:'US EPA',exact:true}).click();});
const nav=(pg,name)=>pg.locator('nav:visible button:visible').filter({hasText:name}).first();
await check('Compare and swap A/B',async()=>{await nav(p,'Compare').click();const region=p.getByRole('region',{name:'Compare cities'});await region.waitFor();const heads=()=>region.locator('h2').allTextContents();await p.waitForFunction(()=>document.querySelector('[aria-label="Compare cities"]')?.querySelectorAll('h2').length>=2);const before=await heads();await region.getByRole('button',{name:'Swap A / B'}).click();await p.waitForFunction(first=>document.querySelector('[aria-label="Compare cities"] h2')?.textContent!==first,before[0]);const after=await heads();assert.deepEqual(after.slice(0,2),before.slice(0,2).reverse());return {before:before.slice(0,4),after:after.slice(0,4)};});
await check('Favorites add/remove/reorder/persist',async()=>{await nav(p,'Forecast').click();const add=p.getByRole('button',{name:'Save Vijayawada to favorites',exact:true});await add.click();await nav(p,'Saved').click();const state=()=>p.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes('favorit')).flatMap(([,v])=>JSON.parse(v).map(x=>x.name)));const before=await state();assert.ok(before.includes('Vijayawada'));const move=p.getByRole('button',{name:'Move Vijayawada later'});await move.click();const after=await state();assert.notDeepEqual(after,before);await p.reload();assert.deepEqual(await state(),after);await nav(p,'Saved').click();await p.getByRole('button',{name:'Remove Vijayawada from favorites'}).click();assert.ok(!(await state()).includes('Vijayawada'));return {before,after};});
await check('Actual software WebGL and canvas unmount',async()=>{for(let i=0;i<2;i++){await nav(p,'3D Sky').click();const sky=p.getByRole('region',{name:'3D Atmospheric Sky Observatory'});await sky.locator('canvas').waitFor();assert.equal(await sky.getByText('3D Sky Unavailable').count(),0);await p.getByRole('button',{name:'Back to Forecast'}).click();await sky.waitFor({state:'detached'});}return 'Two mounts rendered a canvas and unmounted on return';});
await check('Offline warm forecast',async()=>{await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));await ctx.setOffline(true);try{await p.reload();await p.getByRole('heading',{name:'Vijayawada',exact:true}).first().waitFor();return await p.locator('body').innerText().then(s=>s.split('\n').find(l=>/offline/i.test(l)))}finally{await ctx.setOffline(false)}});
await ctx.close();
await check('WebGL disabled fallback',async()=>{const c=await b.newContext({serviceWorkers:'block'});try{await c.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return /^webgl/.test(type)?null:original.call(this,type,...args)}});const pg=await c.newPage();await pg.goto(base);await nav(pg,'3D Sky').click();await pg.getByText('3D Sky Unavailable',{exact:true}).waitFor();}finally{await c.close()}});
}finally{if(b)await b.close();server.close();fs.writeFileSync('docs/refinement-browser-observations.json',JSON.stringify(observations,null,2)+'\n');}})().catch(e=>{console.error(e);process.exitCode=1});
