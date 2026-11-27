const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let checks=0;
const check=(name,fn)=>{fn();checks++;console.log('PASS',name)};
function moduleFrom(file,imports={},extra={}) {
 const exports={};
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(code,{exports,require:id=>imports[id]||new Proxy({}, {get:()=>()=>undefined}),console,Date,Set,Map,JSON,Promise,Response,URL,AbortSignal,crypto:globalThis.crypto,...extra},{filename:file});
 return exports;
}
async function main(){
 const builtin={prompts:[{identifier:'old',name:'旧条目',content:'builtin',enabled:true},{identifier:'new',name:'新条目',content:'new',enabled:true}],prompt_order:[{identifier:'old',enabled:true},{identifier:'new',enabled:true}]};
 const store=new Map();let presets=[];let writes=0;
 const sync=moduleFrom('lib/preset-sync.ts',{'./builtin-preset':{BUILTIN_PRESET_VERSION:3,createBuiltinPreset:()=>structuredClone(builtin)},'./settings-storage':{loadPresets:()=>presets,savePresets:p=>{presets=p;writes++}},'./kv-db':{kvGet:k=>store.get(k),kvSet:(k,v)=>store.set(k,v)}});
 const original={id:'p',name:'自定义',prompts:[{identifier:'old',content:'user edited',enabled:false},{identifier:'custom',content:'mine'}],prompt_order:[{identifier:'custom',enabled:true},{identifier:'old',enabled:false}]};
 const before=JSON.stringify(original);let merged=sync.syncBuiltinEntriesIntoPreset(original).preset;
 check('preset preserves edited text, disabled entries and custom order',()=>{assert.equal(merged.prompts[0].content,'user edited');assert.equal(merged.prompt_order[1].enabled,false);assert.equal(merged.prompt_order.map(p=>p.identifier).join(','),'custom,old,new');assert.equal(JSON.stringify(original),before)});
 check('preset sync is idempotent',()=>assert.equal(sync.syncBuiltinEntriesIntoPreset(merged).added.length,0));
 check('preset without explicit order retains existing prompts',()=>{const result=sync.syncBuiltinEntriesIntoPreset({...original,prompt_order:[]}).preset;assert.equal(result.prompt_order.length,3);assert.equal(result.prompt_order[0].enabled,false)});
 presets=[original,merged];check('batch sync changes only missing entries',()=>{assert.equal(sync.syncBuiltinEntriesIntoAllPresets().length,1);assert.equal(writes,1);assert.equal(sync.presetSyncStatus().missing,0)});
 presets=[original];check('dismiss is version-scoped and status uses latest presets',()=>{assert.equal(sync.presetSyncStatus().missing,1);sync.dismissPresetSyncHint();assert.equal(sync.presetSyncStatus().dismissed,true)});
 const kv={kvGet:k=>store.get(k),kvSet:(k,v)=>store.set(k,v),registerKvMigration:()=>{}};
 let notifications=0,requests=0;const browser={sendBrowserNotification:()=>{notifications++}};
 const breaker=moduleFrom('lib/cloud-circuit-breaker.ts',{'@/lib/kv-db':kv,'@/lib/browser-notification':browser,'@/lib/shell-detect':{isShellEnvironment:()=>true},'@/lib/shell-notify':{sendShellNotification:()=>{notifications++}}});
 const cloud=moduleFrom('lib/personal-push-cloud.ts',{'./kv-db':kv,'./shell-detect':{isShellEnvironment:()=>true},'./cloud-circuit-breaker':breaker},{fetch:async()=>{requests++;return new Response('{}',{status:500})}});
 for(let i=0;i<6;i++)await cloud.pushJobsFetch({method:'POST'});
 check('cloud stops network after five failures and notifies once',()=>{assert.equal(requests,5);assert.equal(notifications,1);assert.equal(breaker.cloudBreakerPaused('push'),true)});
 await cloud.pushJobsFetch({method:'DELETE'});check('cloud still allows cancellation while paused',()=>assert.equal(requests,6));
 breaker.resetCloudBreaker('push');await cloud.pushJobsFetch({method:'POST'});check('manual reset resumes requests',()=>assert.equal(requests,7));
 breaker.noteCloudSuccess('push');check('success clears failure streak',()=>assert.equal(breaker.cloudBreakerState('push').failures,0));
 const engine=moduleFrom('lib/reality-bridge/engine.ts');
 check('bridge signal humanizes battery and preserves raw placeholder semantics',()=>{const item={type:'电量偏低',payload:'20%'};assert.equal(engine.normalizeBridgeSignal(item),'手机电量偏低，目前约 20%。');assert.equal(engine.fillBridgeSignalTemplate('只剩 {payload}，{signal}',item),'只剩 20%，手机电量偏低，目前约 20%。')});
 check('bridge signal normalizes raw JSON without exposing a JSON blob',()=>assert.equal(engine.normalizeBridgeSignal({type:'位置',payload:'{"place":"书店"}'}),'位置：书店。'));
 check('bridge empty template uses readable fallback',()=>assert.equal(engine.fillBridgeSignalTemplate('',{type:'充电开始',payload:'1'}),'手机已经接上电源，开始充电了。'));
 let messages=[],pending=[{id:'r1',sessionId:'s',text:'test reply',at:10}],ack=[],failed=true;let replyCalls=0;
 const nativeModule=moduleFrom('lib/notification-reply.ts',{'./chat-storage':{loadChatSessions:()=>[{id:'s'}],loadChatMessages:()=>messages},'./durable-chat-import':{persistNativeChatMessage:async m=>{if(failed)throw Error('simulated disk error');const old=messages.find(x=>x.id===m.id);if(!old)messages.push(m);return {message:old||m,inserted:!old}}},'./follow-up-service':{requestBackgroundChatReply:async()=>{replyCalls++}}},{window:{AndroidShell:{peekPendingReplies:()=>JSON.stringify(pending),acknowledgePendingReplies:ids=>{ack.push(...JSON.parse(ids));return false}}},console:{warn:()=>{}}});
 await nativeModule.flushPendingNotificationReplies();check('native reply is not acknowledged on disk failure',()=>assert.equal(ack.length,0));
 failed=false;await Promise.all([nativeModule.flushPendingNotificationReplies(),nativeModule.flushPendingNotificationReplies()]);check('concurrent native flush writes and acknowledges once',()=>{assert.equal(messages.length,1);assert.equal(ack.length,1);assert.equal(replyCalls,1)});
 messages.push({id:'a',role:'assistant',status:'sent'});await nativeModule.flushPendingNotificationReplies();check('failed ack retry does not duplicate bubble or answered generation',()=>{assert.equal(messages.length,2);assert.equal(replyCalls,1)});
 // Use the real durable adapter: cache insertion is insufficient; a failed IDB
 // transaction must reject even when the message already exists in cache.
 let sessionForDurable=[];let diskFail=true;const cache=new Map(),disk=new Map();const table={put:async m=>{if(diskFail)throw Error('disk');disk.set(m.id,m)}};
 const durable=moduleFrom('lib/durable-chat-import.ts',{'./chat-db':{chatDb:{messages:table,sessions:table,contacts:table,transaction:async(...args)=>args.at(-1)()}},'./chat-storage':{loadChatContacts:()=>[],loadChatSessions:()=>sessionForDurable,upsertImportedChatMessage:m=>{const old=cache.get(m.id);cache.set(m.id,old||m);return {message:old||m,inserted:!old}}}});
 await assert.rejects(durable.persistNativeChatMessage({id:'retry',sessionId:'s'}));diskFail=false;await durable.persistNativeChatMessage({id:'retry',sessionId:'s'});
 check('native retry commits an existing cached message before allowing ack',()=>assert.equal(disk.size,1));
 sessionForDurable=[{id:'s',contactId:'c',isBlacklisted:true}];await durable.persistNativeChatMessage({id:'blocked',sessionId:'s',role:'assistant',status:'sent'});
 check('native import respects existing chat blacklist',()=>assert.equal(cache.get('blocked').status,'rejected'));
 const memoPrefs=new Map();const memoConfig=moduleFrom('lib/memo-archive-storage.ts',{'dexie':{default:class{}}},{localStorage:{getItem:k=>memoPrefs.get(k)??null,setItem:(k,v)=>memoPrefs.set(k,String(v))}});
 check('memo maintenance defaults to 24h and supports explicit disable',()=>{assert.equal(memoConfig.getMemoReviewIntervalHours('c'),24);memoConfig.setMemoReviewIntervalHours('c',0);assert.equal(memoConfig.getMemoReviewIntervalHours('c'),0);memoConfig.setMemoReviewIntervalHours('c',1000);assert.equal(memoConfig.getMemoReviewIntervalHours('c'),720)});
 // Upstream worker and web renderer must agree on normalized signal semantics.
 const workerSource=fs.readFileSync('supabase/functions/push-bridge/index.ts','utf8');
 const parsed=ts.createSourceFile('worker.ts',workerSource,ts.ScriptTarget.Latest,true);
 const functions=parsed.statements.filter(n=>ts.isFunctionDeclaration(n)&&['normalizeBridgeSignal','fillBridgeSignalTemplate'].includes(n.name?.text)).map(n=>n.getText()).join('\n');
 const worker={};vm.runInNewContext(ts.transpileModule(functions+'\nexports.normalize=normalizeBridgeSignal;exports.fill=fillBridgeSignalTemplate;',{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:worker});
 check('cloud and local signal formatting stay in sync',()=>{for(const item of [{type:'电量变化',payload:'75%'},{type:'回到手机',payload:'离开了 5 分钟'},{type:'WiFi连接',payload:'wifi'},{type:'测试',payload:'{"message":"ok"}'}]){assert.equal(worker.normalize(item),engine.normalizeBridgeSignal(item));assert.equal(worker.fill('{signal} / {payload}',item),engine.fillBridgeSignalTemplate('{signal} / {payload}',item))}});
 console.log(`${checks} selective upstream runtime checks passed.`);
}
main().catch(error=>{console.error(error);process.exitCode=1});
