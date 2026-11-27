const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
async function run(reservationFails=false,badToken=false){
 let handler,cloud;const tasks=[],events=[],pending=[];
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 const code=ts.transpileModule(fs.readFileSync('supabase/functions/push-bridge/index.ts','utf8')+'\nexports.encrypt=encryptJobPayload;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const exports={};
 const fetch=async(url,init={})=>{
  const method=init.method||'GET';events.push({url,method});
  if(url.includes('/push_server_config?'))return json([{cron_secret:'unit-token',payload_key:'unit-key'}]);
  if(url.includes('/push_jobs?')&&url.includes('status=eq.pending')&&method==='PATCH')return json([{id:'job-scan',user_id:'owner',trigger_key:'bridge:signal:unit',kind:'bridge_scan'}]);
  if(url.includes('/push_bridge_config?'))return json([{cloud_config:cloud,rules:[{id:'r1',name:'battery',matchType:'电量偏低',process:{mode:'raw'}}],rule_runs:{}}]);
  if(url.includes('/storage/v1/object/list/'))return json([{name:'native_event_123.json'}]);
  if(url.includes('/storage/v1/object/ai-phone-backup/bridge-inbox/')&&method==='GET')return json({type:'电量偏低',payload:'20%',createdAt:new Date().toISOString()});
  if(url.includes('/storage/v1/object/ai-phone-backup/bridge-inbox/')&&method==='DELETE')return new Response(null,{status:204});
  if(url.includes('/push_jobs?on_conflict=')&&method==='POST'){tasks.push(...JSON.parse(init.body));return json([])}
  if(url.includes('/rpc/ai_phone_bridge_reserve_rule_runs'))return json({},reservationFails?500:200);
  if(url.includes('/push_jobs?id=in.')&&method==='DELETE')return json([]);
  if(url.includes('/push_jobs?id=eq.job-scan')&&method==='PATCH')return json({});
  if(url.includes('/push_outbox')&&method==='POST')return json([]);
  throw Error('unexpected outbound request: '+method+' '+url);
 };
 vm.runInNewContext(code,{exports,fetch,Response,Request,TextEncoder,TextDecoder,atob,btoa,crypto:globalThis.crypto,URL,console,Date,setTimeout,clearTimeout,Deno:{env:{get:k=>k==='SUPABASE_URL'?'https://db.invalid':k==='SUPABASE_SERVICE_ROLE_KEY'?'service-test':''},serve:f=>{handler=f}},EdgeRuntime:{waitUntil:p=>pending.push(p)}},{filename:'push-bridge.ts'});
 cloud=await exports.encrypt(JSON.stringify({url:'https://storage.invalid',key:'storage-test'}),'unit-key');
 const response=await handler(new Request('https://function.invalid',{method:'POST',body:JSON.stringify({jobId:'job-scan',token:badToken?'wrong':'unit-token'})}));await Promise.all(pending);
 return {response,tasks,events};
}
(async()=>{
 const success=await run();assert.equal(success.response.status,200);assert.equal(success.tasks.length,1);assert.match(success.tasks[0].trigger_key,/^bridge:rule:/);assert.equal(success.tasks[0].kind,'bridge_scan');
 const reserveAt=success.events.findIndex(e=>e.url.includes('/rpc/ai_phone_bridge_reserve_rule_runs'));
 const deleteAt=success.events.findIndex(e=>e.url.includes('/bridge-inbox/')&&e.method==='DELETE');
 assert.ok(reserveAt>=0&&deleteAt>reserveAt);assert.ok(!success.events.some(e=>e.url.includes('/chat/completions')));console.log('PASS scanner queues independent encrypted rule task before deleting inbox source');
 const failed=await run(true);assert.ok(!failed.events.some(e=>e.url.includes('/bridge-inbox/')&&e.method==='DELETE'));assert.ok(failed.events.some(e=>e.url.includes('/push_jobs?id=in.')&&e.method==='DELETE'));console.log('PASS failed cooldown reservation retains inbox source and releases pending task for retry');
 const denied=await run(false,true);assert.equal(denied.response.status,403);assert.equal(denied.events.length,1);console.log('PASS invalid scan token cannot claim jobs or access inbox');
})().catch(error=>{console.error(error);process.exitCode=1});
