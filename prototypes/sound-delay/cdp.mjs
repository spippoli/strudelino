// Minimal DevTools-protocol client for a private Chrome with a temporary profile.
import {spawn} from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function launch(dir,url,extra=[]){
  fs.mkdirSync(dir,{recursive:true}); const pf=path.join(dir,'DevToolsActivePort'); fs.rmSync(pf,{force:true});
  const p=spawn('google-chrome',['--user-data-dir='+dir,'--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--disable-sync','--window-size=1100,800',...extra,'about:blank'],{stdio:'ignore',detached:false});
  for(let i=0;i<100&&!fs.existsSync(pf);i++) await sleep(100);
  await sleep(300); const [port,ws]=fs.readFileSync(pf,'utf8').split('\n');
  const c=await conn(`ws://127.0.0.1:${port}${ws}`);
  await c('Browser.grantPermissions',{origin:'https://strudel.cc',permissions:['midi','midiSysex']});
  const page=async u=>{const {targetId}=await c('Target.createTarget',{url:u}); const {sessionId}=await c('Target.attachToTarget',{targetId,flatten:true});
    const s=(m,a={})=>c(m,a,sessionId); await s('Runtime.enable'); await s('Page.enable');
    s.targetId=targetId; s.ev=async(expr,t=600000)=>{const r=await s('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true,userGesture:true,timeout:undefined});
      if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result.value;}; return s;};
  return {c,page,pid:p.pid,close:async()=>{try{await Promise.race([c('Browser.close'),sleep(2000)])}catch{}; await sleep(500); try{process.kill(p.pid)}catch{}}};
}
async function conn(u){const w=new WebSocket(u); await new Promise((r,j)=>{w.onopen=r;w.onerror=j}); let n=0; const P=new Map(); const L=[];
  w.onmessage=e=>{const m=JSON.parse(e.data); if(m.id){const [r,j]=P.get(m.id);P.delete(m.id); m.error?j(Error(m.error.message)):r(m.result)} else L.forEach(f=>f(m))};
  const c=(method,params={},sessionId)=>new Promise((r,j)=>{const id=++n;P.set(id,[r,j]);w.send(JSON.stringify({id,method,params,sessionId}))}); c.on=f=>L.push(f); return c;}
