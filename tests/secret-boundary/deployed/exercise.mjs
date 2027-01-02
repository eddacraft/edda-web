import {chromium,firefox,webkit} from "playwright-core";
import {readFileSync,writeFileSync} from "node:fs";
import {createServer} from "node:http";
import {connect} from "node:net";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
const random = () => randomBytes(16).toString("hex");
const host = process.argv[2];
const origin = "https://"+host;
// Permit only the assigned TLS destination, including redirected connections.
// This proxy does not terminate TLS or receive plaintext from the browser.
const tunnel=createServer((req,res)=>{res.writeHead(403);res.end();});
tunnel.on("connect",(request,client,head)=>{
  if(request.url!==host+":443") return client.destroy();
  const remote=connect(443,host,()=>{
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if(head.length) remote.write(head);
    remote.pipe(client).pipe(remote);
  });
  for(const [a,b] of [[client,remote],[remote,client]]) {
    a.on("error",()=>b.destroy());
    a.on("close",()=>b.destroy());
  }
});
const [configured,gate,marker,wrong]=readFileSync("input","utf8").trim().split("\n");
const html=readFileSync("site/index.html","utf8");
const csp=readFileSync("site/csp.txt","utf8").trim();
const markers=[marker,wrong,gate];
const expected=[], diagnostics=[];
function check(ok,code) { if (!ok) throw Error(code); }
function observe(...parts) {
  for (const part of parts) {
    const text=String(part);
    check(!markers.some(m=>text.includes(m)),"marker");
    diagnostics.push(text);
  }
}
function plan(status) {
  const id=random();
  expected.push(id+" "+status);
  return id;
}
async function probe(method, authorised, from) {
  const headers={};
  if (authorised) {
    headers.Cookie="__Host-stage="+gate;
    headers["X-Run-Id"]=plan(403);
  }
  if (from) headers.Origin=from;
  const post=method==="POST";
  const response=await fetch(origin+(post?"/submit":"/sign-in"),{
    redirect:"error",method,headers,signal:AbortSignal.timeout(12000),
    body:post?new URLSearchParams({credential:authorised?marker:"placeholder"}):undefined
  });
  const body=await response.text();
  observe(response.url,JSON.stringify([...response.headers]),body);
  if (!post && !authorised && response.status!==404) {
    if ([502,503,504,530].includes(response.status)) throw Error("pending-"+response.status);
    throw Error("unexpected-"+response.status);
  }
  check(response.status===(authorised?403:404)&&body===(authorised?"Origin denied":""),"probe");
}
async function lane(engine, round, ready) {
  const name=engine.name();
  let browser,phase="launch",bad=false;
  try {
    browser=await engine.launch({
      proxy:{server:"http://127.0.0.1:"+tunnel.address().port},
      ...(name==="chromium"?{executablePath:"/usr/bin/google-chrome",chromiumSandbox:true}:{})
    });
    const context=await browser.newContext();
    await context.addCookies([{name:"__Host-stage",value:gate,url:origin+"/",
      secure:true,httpOnly:true,sameSite:"Lax"}]);
    const page=await context.newPage();
    page.setDefaultTimeout(18000);
    const watch=(...args)=>{try{observe(...args);}catch{bad=true;}};
    page.on("console",m=>watch(m.text()));
    page.on("pageerror",e=>watch(e.message));
    context.on("response",res=>watch(res.url(),JSON.stringify(res.headers())));
    let id,traffic=[];
    await context.route("**/*",async route=>{
      const r=route.request(),post=r.method()==="POST";
      if (r.redirectedFrom() || r.url()!==origin+(post?"/submit":"/sign-in") ||
          (!post&&r.method()!=="GET") || !r.isNavigationRequest()) {
        bad=true;return route.abort();
      }
      traffic.push(r.method());
      const headers=r.headers();
      const {cookie,...visible}=headers;
      watch(r.url(),JSON.stringify(visible));
      if (post) headers["x-run-id"]=id;
      await route.continue({headers});
    });
    function verify(r,code) {
      const h=r.headers();
      check(!r.fromServiceWorker()&&!r.request().redirectedFrom()&&r.status()===code&&
        h["content-security-policy"]===csp&&h["cache-control"]==="no-store"&&
        h["cross-origin-opener-policy"]==="same-origin","response");
    }
    await ready();
    const start=Date.now();
    for (const [value,status,reply] of [[wrong,403,"Denied"],[marker,200,"Accepted"]]) {
      phase="GET";
      const get=await page.goto(origin+"/sign-in");
      phase="document "+get.status();
      verify(get,200);
      const documentText=await get.text();
      observe(documentText);
      check(documentText===html,"bytes");
      phase="isolation";
      check(await page.evaluate(async()=>window.isSecureContext&&window.opener===null&&
        document.scripts.length===0&&!navigator.serviceWorker.controller&&
        (await navigator.serviceWorker.getRegistrations()).length===0),"isolation");
      phase="submit";
      id=plan(status);
      await page.locator("input").focus();
      await page.keyboard.insertText(value);
      const [post]=await Promise.all([page.waitForNavigation(),page.keyboard.press("Enter")]);
      phase="POST "+post.status();
      verify(post,status);
      const body=await post.text();
      observe(body);
      check(body===reply,"body");
    }
    const end=Date.now(),version=browser.version();
    phase="traffic";
    await browser.close();
    browser=null;
    check(!bad&&traffic.join()==="GET,POST,GET,POST","unexpected");
    console.log("ZJ-11B/C",name,version,round,"PASS 403/200",end-start,"ms");
    return {start,end};
  } catch {
    console.error("ZJ-11B/C",name,round,"FAIL",phase);
    throw Error("lane");
  } finally { if(browser) await browser.close(); }
}
let phase="configuration";
try {
  check(configured===host&&/^[a-z0-9-]+\.trycloudflare\.com$/.test(host),"host");
  phase="public TLS and anonymous denial";
  let up=false, last;
  const deadline=Date.now()+120000;
  while(Date.now()<deadline){
    try {await probe("GET",false);up=true;break;}
    catch(e){
      const code=e.cause?.code ?? e.message;
      const reason=/^(pending-\d{3}|unexpected-\d{3}|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)$/.test(code)
        ? code : "invalid readiness response or certificate";
      if(last!==reason) console.log("ZJ-11 readiness",reason);
      last=reason;
      if(!/^(pending-|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)/.test(reason)) throw e;
      await delay(2500);
    }
  }
  check(up,"timeout");
  phase="anonymous POST";
  await probe("POST",false);
  phase="origin controls";
  await probe("POST",true);
  await probe("POST",true,"https://foreign.invalid");
  console.log("ZJ-11A PASS public TLS anonymous 404/404 origin 403/403");
  phase="browsers";
  tunnel.listen(0,"127.0.0.1");
  await once(tunnel,"listening");
  for(const round of [1,2]){
    let n=0,release;
    const gatePromise=new Promise(resolve=>{release=resolve;});
    const timeout=setTimeout(release,20000);
    const ready=()=>{if(++n===3)release();return gatePromise;};
    const results=await Promise.allSettled([chromium,firefox,webkit].map(e=>lane(e,round,ready)));
    clearTimeout(timeout);
    check(results.every(r=>r.status==="fulfilled"),"lane");
    const overlap=Math.min(...results.map(r=>r.value.end))-Math.max(...results.map(r=>r.value.start));
    check(overlap>0,"overlap");
    console.log("ZJ-11 parallel overlap",overlap,"ms");
  }
  writeFileSync("out/browser.log",diagnostics.join("\n"));
  writeFileSync("ledger",JSON.stringify({expected,markers}));
} catch {
  console.error("ZJ-11 FAIL",phase);
  process.exitCode=1;
}
finally { tunnel.close(); }
