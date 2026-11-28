/* Behavioural regression tests for the selected 2026-11-28 feature ports. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, deps = {}, seam = '', globals = {}) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8') + '\n' + seam, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  const fallback = new Proxy({}, {get:(_, key)=>key==='__esModule'?true:()=>undefined});
  vm.runInNewContext(code, { module, exports:module.exports, require:id=>deps[id] ?? fallback, console, Date, Map, Set, JSON, Promise, setTimeout, clearTimeout, crypto:globalThis.crypto, ...globals });
  return module.exports;
}
const clone = value => JSON.parse(JSON.stringify(value));
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS', name); }
(async () => {
  const prompts = load('lib/preset-entry-import.ts');
  const entry = (identifier, marker=false) => ({identifier,name:identifier,content:'edited '+identifier,role:'system',enabled:true,tags:['chat','memo'],marker,injection_depth:4});
  const source = {id:'s',prompts:[entry('a'),entry('b'),entry('marker',true)],prompt_order:[{identifier:'b',enabled:false},{identifier:'a',enabled:true},{identifier:'marker',enabled:true}]};
  const target = {id:'t',prompts:[{...entry('a'),content:'target a'},entry('marker',true)],prompt_order:[{identifier:'marker',enabled:false},{identifier:'a',enabled:false}]};
  const before = JSON.stringify({source,target});
  for (const mode of ['copy','move']) for(const strategy of ['skip','rename','overwrite']) {
    const result = prompts.transferPromptsBetweenPresets(source,target,new Set(['a','b','marker']),mode,strategy);
    check(`${mode}/${strategy} keeps order, state, metadata and skipped source entries`,()=>{
      assert.equal(JSON.stringify({source,target}),before);
      const b = result.target.prompts.find(p=>p.content==='edited b');
      assert.equal(b.enabled,false);assert.equal(b.injection_depth,4);assert.equal(b.tags.join(','),'chat,memo');
      if(mode==='copy') assert.equal(result.source,source);
      if(mode==='move' && strategy==='skip') assert.equal(result.source.prompts.map(p=>p.identifier).join(','),'a,marker');
      if(mode==='move' && strategy==='rename') assert.equal(result.source.prompts.map(p=>p.identifier).join(','),'marker');
      if(mode==='move' && strategy==='overwrite') assert.equal(result.source.prompts.length,0);
      if(strategy==='skip') assert.equal(result.target.prompts.find(p=>p.identifier==='a').content,'target a');
    });
  }
  check('same-preset transfer is harmless',()=>assert.equal(prompts.transferPromptsBetweenPresets(source,source,new Set(['a']),'move','rename').source,source));
  check('empty target order still preserves disabled entries',()=>{
    const result=prompts.transferPromptsBetweenPresets(source,{id:'empty',prompts:[]},new Set(['b']),'move','rename');
    assert.equal(result.target.prompts[0].enabled,false);
  });
  const ai = load('lib/checkphone-chatgpt.ts');
  const raw={conversations:[{id:'c',title:'旅程',messages:[{role:'system',content:'ignored'},{role:'user',content:'怎么坐车？'},{role:'assistant',content:'先看路线。'}]},{id:'c',messages:[{role:'user',content:'x'},{role:'assistant',content:'y'}]},null,{title:'broken',messages:[{role:'user',content:'alone'}]}]};
  check('ChatGPT normalizes roles, duplicate ids and malformed conversations',()=>{
    const result=ai.normalizeChatGptPayload(raw);assert.equal(result.conversations.length,2);assert.notEqual(result.conversations[0].id,result.conversations[1].id);assert.equal(result.conversations[0].messages.length,2);assert.equal(ai.normalizeChatGptPayload({}),null);
  });
  check('ChatGPT clamps model output size',()=>{
    const value=ai.normalizeChatGptPayload({conversations:Array.from({length:50},(_,i)=>({id:String(i),title:'x'.repeat(500),messages:Array.from({length:60},(_,j)=>({role:j%2?'assistant':'user',content:'x'.repeat(9000)}))}))});
    assert.equal(value.conversations.length,12);assert.equal(value.conversations[0].messages.length,16);assert.equal(value.conversations[0].messages[0].content.length,6000);
  });
  let enabled=true;const notes=[];const shared=[{id:'shared',owner:{type:'user',id:'local-user'},title:'read only',body:'secret',tags:[],todos:[]}];
  const memo={loadMemoArchive:async owner=>({notes:notes.filter(n=>n.owner.id===owner.id)}),readSharedMemoNotes:async()=>shared,saveMemoNote:async(owner,value)=>{let n=notes.find(n=>n.id===value.id);if(n)Object.assign(n,value);else {n={...value,id:'n'+notes.length,owner,todos:[]};notes.push(n);}return n;}};
  const executor=load('lib/tool-executor.ts',{'./internal-capability-storage':{getInternalCapability:()=>({enabled,mode:enabled?'auto':'off'})},'./memo-archive-storage':memo},'exports.__memo=executeMemoTool;');
  const ctx={appId:'chat',characterId:'role-a'};
  assert.equal((await executor.__memo({name:'新建备忘录',args:{title:'下次旅行',body:'周末商量路线'}},ctx)).success,true);
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'n0',body:'一起看车票',append:true}},ctx)).success,true);
  check('character can independently create and maintain its own memo',()=>assert.equal(notes[0].body,'周末商量路线\n一起看车票'));
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'n0',tags:['旅行'],folderId:null,pinned:true,archived:true}},ctx)).success,true);
  assert.equal((await executor.__memo({name:'阅读备忘录',args:{noteId:'n0'}},ctx)).success,true);
  check('character can organize and read its own archived memo',()=>{assert.equal(notes[0].archived,true);assert.equal(notes[0].pinned,true);assert.equal(notes[0].tags[0],'旅行');});
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'n0',archived:false}},ctx)).success,true);
  const stateBeforeInvalid=JSON.stringify(notes);
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'n0',archived:'true'}},ctx)).success,false);
  check('invalid memo organization arguments do not mutate notes',()=>assert.equal(JSON.stringify(notes),stateBeforeInvalid));
  check('shared user memo cannot be changed',()=>assert.equal(shared[0].body,'secret'));
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'shared',body:'overwrite'}},ctx)).success,false);
  assert.equal((await executor.__memo({name:'修改备忘录',args:{noteId:'n0',body:'other role'}},{...ctx,characterId:'role-b'})).success,false);
  enabled=false;
  assert.equal((await executor.__memo({name:'新建备忘录',args:{title:'disabled',body:'no'}},ctx)).success,false);
  check('memo rejects foreign character and disabled writes',()=>assert.equal(notes.length,1));
  // Run the actual fallback block from the assembler with its real tool formatter.
  const chatSource=fs.readFileSync('lib/chat-engine.ts','utf8');
  const start=chatSource.indexOf('    if (memoPromptEnabled && toolsEnabled && !usesNativeActions');
  const end=chatSource.indexOf('    if (memoDigest)',start);
  const fallback=chatSource.slice(start,end);
  const formatter=load('lib/tool-prompt.ts');
  for(const [memoOn,native,hasMacro,expected] of [[true,false,false,1],[true,true,false,0],[true,false,true,0],[false,false,false,0]]) {
    const llmMessages=[];vm.runInNewContext(fallback,{memoPromptEnabled:memoOn,toolsEnabled:true,usesNativeActions:native,presetIncludesToolsMacro:()=>hasMacro,preset:{},resolvedAppId:'chat',effectiveAppTags:[],enabledTools:[{source:'internal',sourceId:'memo_archive',name:'备忘录',description:'维护'}],llmMessages,formatToolsForPrompt:formatter.formatToolsForPrompt});
    check(`memo fallback protocol native=${native} macro=${hasMacro} enabled=${memoOn}`,()=>{assert.equal(llmMessages.length,expected);if(expected)assert.match(llmMessages[0].content,/获取指令/);});
  }
  const repair=load('lib/checkphone-json-repair.ts',{'jsonrepair':require('jsonrepair')});
  const config=load('lib/checkphone-config.ts');let requests=0;const captures=[];
  const settings={loadBindingConfig:()=>({}),resolveBinding:()=>({}),loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[],loadWorldBooks:()=>[],loadRegexes:()=>[]};
  const phone=load('lib/checkphone-engine.ts',{
    './checkphone-config':config,'./checkphone-chatgpt':ai,'./checkphone-json-repair':repair,
    './character-storage':{loadCharacters:()=>[{id:'role-a',name:'角色甲'}]},
    './settings-storage':settings,
    './economy/character-ledger':{buildCharacterLedgerAssetsPayload:id=>({headerSubtitle:'actual ledger '+id,balance:123})},
    './checkphone-storage':{loadPhoneSnapshot:async()=>null},
    './chat-engine':{sendLLMRequest:async()=>{requests++;return JSON.stringify(raw);}},
  },'buildCheckPhoneAppMessages = async (id, appId, preset, wb, regex, options) => { exports.__captures.push({id,appId,options}); return []; }; exports.__captures=[]; exports.__parse=parseCheckPhoneBatchAppOutput;');
  const single=await phone.generateCheckPhoneChatGpt('role-a',null,'last-time');
  check('single ChatGPT generation uses dedicated app and parses model JSON',()=>{assert.equal(single.payload.conversations.length,2);assert.equal(phone.__captures[0].appId,'chatgpt');assert.equal(phone.__captures[0].options.lastRefreshAt,'last-time');assert.equal(requests,1);});
  const batch=await phone.generateCheckPhoneAppBatch('role-a',['assets','chatgpt']);
  check('mixed batch calls model once and uses actual ledger for assets',()=>{assert.equal(requests,2);assert.equal(batch.items.find(item=>item.appId==='assets').payload.balance,123);assert.equal(batch.items.find(item=>item.appId==='chatgpt').payload.conversations.length,2);assert.equal(phone.__captures.at(-1).options.batchAppIds.join(','),'chatgpt');});
  const assetOnly=await phone.generateCheckPhoneAppBatch('role-a',['assets']);
  check('asset-only batch never calls model',()=>{assert.equal(requests,2);assert.equal(assetOnly.items[0].payload.balance,123);});
  let inferred=0, writes=0;
  const income=load('lib/economy/character-income.ts',{
    '@/lib/kv-db':{kvGet:()=>null,kvSet:()=>writes++,registerKvMigration:()=>{}},
    '@/lib/character-storage':{loadCharacters:()=>[{id:'a',name:'A'},{id:'b',name:'B'}]},
    '@/lib/bg-timer':{bgSetInterval:()=>()=>{}},
    './character-income-ai':{inferCharacterEconomy:async()=>{inferred++;return {initialDeposit:1,incomeAmount:1,cadence:'monthly',basis:'test'};}},
  },'',{window:{addEventListener(){},removeEventListener(){},dispatchEvent(){}},document:{hidden:false,addEventListener(){},removeEventListener(){}}});
  const stop=income.startCharacterIncomeScheduler();await new Promise(resolve=>setTimeout(resolve,10));stop();
  check('background income scheduler neither creates profiles nor calls LLMs',()=>{assert.equal(inferred,0);assert.equal(writes,0);});
  console.log(`${checks} feature checks passed`);
})().catch(error=>{console.error(error);process.exitCode=1;});
