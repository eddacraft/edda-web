import {readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";

const rows = data => data.trim().split("\n");
const records = (data, type, key) => rows(data).flatMap(line =>
  JSON.parse(line)["resource"+type].flatMap(resource =>
    resource["scope"+type].flatMap(scope => scope[key])));
function audit(files, expected, markers) {
  for (const value of Object.values(files)) {
    for (const marker of markers) assert(!value.includes(marker));
  }
  const logs = records(files["logs.json"], "Logs", "logRecords");
  const spans = records(files["traces.json"], "Spans", "spans");
  const access = rows(files["access.log"]);
  assert.equal(new Set(expected.map(x => x.split(" ")[0])).size, 14);
  for (const list of [access, logs, spans, expected]) assert.equal(list.length, 14);
  const matches = list => assert.deepEqual(list.sort(), [...expected].sort());
  matches(access);
  matches(logs.map(log => {
    assert.equal(log.traceId,log.body.stringValue.split(" ")[0]);
    return log.body.stringValue;
  }));
  matches(spans.map(span => {
    assert.equal(span.name,"POST /submit");
    assert.equal(logs.find(log => log.traceId===span.traceId).spanId,span.spanId);
    assert(BigInt(span.endTimeUnixNano)>BigInt(span.startTimeUnixNano));
    const code = span.attributes.find(attr => attr.key==="http.response.status_code");
    return span.traceId+" "+code.value.intValue;
  }));
}
const paths = ["access.log","logs.json","traces.json","tunnel.log","collector.log","receiver.log","browser.log"];
function controls() {
  const ids = Array.from({length:14},(_,i)=>String(i+1).padStart(32,"0"));
  const expected = ids.map(x=>x+" 403");
  const files = Object.fromEntries(paths.map(p=>[p,""]));
  files["access.log"]=expected.join("\n");
  files["logs.json"]=JSON.stringify({resourceLogs:[{scopeLogs:[{logRecords:ids.map(traceId=>({
    traceId,spanId:"abc",body:{stringValue:traceId+" 403"}}))}]}]});
  files["traces.json"]=JSON.stringify({resourceSpans:[{scopeSpans:[{spans:ids.map(traceId=>({
    traceId,spanId:"abc",startTimeUnixNano:"1",endTimeUnixNano:"2",name:"POST /submit",
    attributes:[{key:"http.response.status_code",value:{intValue:"403"}}]}))}]}]});
  const test = f=>audit(f,expected,["canary"]);
  test(files);
  for (const path of paths) assert.throws(()=>test({...files,[path]:files[path]+"canary"}));
  for (const altered of [expected.slice(1),expected.concat(expected[0]),[expected[0],...expected.slice(0,13)],
      expected.map(x=>x.replace("403","200"))]) {
    assert.throws(()=>test({...files,"access.log":altered.join("\n")}));
  }
  for (const path of ["logs.json","traces.json"]) {
    assert.throws(()=>test({...files,[path]:files[path].replace("403","200")}));
    assert.throws(()=>test({...files,[path]:files[path].replace(ids[0],ids[1])}));
  }
  console.log("ZJ-11D observer controls PASS clean, seven seeded outputs, missing, duplicate, mismatch");
}
if (process.argv[2]==="--controls") controls();
else {
  try {
    const {expected,markers}=JSON.parse(readFileSync(0,"utf8"));
    const files=Object.fromEntries(paths.map(p=>[p,readFileSync(join(process.argv[2],p),"utf8")]));
    audit(files,expected,markers);
    console.log("ZJ-11D PASS 14 access records, 14 exported logs, 14 linked spans, zero markers");
  } catch { console.error("ZJ-11D FAIL incomplete or contaminated evidence");process.exitCode=1; }
}
