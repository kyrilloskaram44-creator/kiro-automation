import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const CDP=9471, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const W=1080,H=1920;
const DATA=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const OUTDIR=process.argv[3]; const FPS=+(process.argv[4]||30); const DUR=+(process.argv[5]||10);
fs.mkdirSync(OUTDIR,{recursive:true});
const CHROME=process.env.CHROME_BIN||'google-chrome';
const ch=spawn(CHROME,['--headless=new','--remote-debugging-port='+CDP,'--no-sandbox','--disable-gpu','--hide-scrollbars','--force-device-scale-factor=1','--user-data-dir=/tmp/mprof'+Date.now(),'about:blank'],{stdio:'ignore'});
let up=false;for(let i=0;i<200;i++){try{await (await fetch('http://127.0.0.1:'+CDP+'/json/version')).json();up=true;break}catch{await sleep(150)}}
if(!up){console.log('chrome failed');process.exit(1)}
const tabs=await (await fetch('http://127.0.0.1:'+CDP+'/json/list')).json();
const pg=tabs.find(t=>t.type==='page');const ws=new WebSocket(pg.webSocketDebuggerUrl);
let id=0;const pend=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const{res,rej}=pend.get(m.id);pend.delete(m.id);m.error?rej(new Error(JSON.stringify(m.error))):res(m.result)}};
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej});
const send=(m,p)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p||{}}))});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});return r.result?r.result.value:undefined};
await send('Page.enable');await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false});
await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.__zgData='+JSON.stringify(DATA)+';'});
await send('Page.navigate',{url:'file://'+path.join(HERE,'template.html')});
await sleep(2500);
await ev('document.fonts.ready.then(()=>1)');
const total=Math.round(FPS*DUR);
for(let f=0;f<total;f++){
  await ev('window.applyFrame('+(f/FPS)+')');
  const shot=await send('Page.captureScreenshot',{format:'jpeg',quality:92,captureBeyondViewport:false});
  fs.writeFileSync(OUTDIR+'/f'+String(f).padStart(4,'0')+'.jpg',Buffer.from(shot.data,'base64'));
  if(f%60===0) console.log('frame',f);
}
ws.close();ch.kill('SIGKILL');
console.log(JSON.stringify({ok:true,frames:total,fps:FPS,dur:DUR}));
process.exit(0);
