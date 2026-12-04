const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { webcrypto, randomUUID } = require('node:crypto');
let checks = 0;
function check(name, fn) { fn(); console.log('PASS', name); checks++; }
function load(file, deps, seam='') {
 const code=ts.transpileModule(fs.readFileSync(file,'utf8')+'\n'+seam,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(code,{module,exports:module.exports,require:id=>{if(id in deps)return deps[id];throw new Error('Missing dependency: '+id);},console,Date,JSON,Promise,Map,Set,Number,TextEncoder,Uint8Array,crypto:{subtle:webcrypto.subtle,getRandomValues:webcrypto.getRandomValues.bind(webcrypto),randomUUID},Event:class{},CustomEvent:class{},window:{dispatchEvent(){}},navigator:{locks:null}}, {filename:file});return module.exports;
}
(async()=>{
 const values=new Map(); const kv={kvGet:k=>values.get(k)||null,kvSetAsync:async(k,v)=>values.set(k,v),registerKvMigration(){},registerDynamicPrefix(){}};
 const startup=load('lib/startup-settings.ts',{'./kv-db':kv});
 check('old installations keep original splash and unlocked defaults',()=>{assert.equal(startup.loadStartupSettings().splash,'original');assert.equal(startup.loadStartupSettings().lockEnabled,false)});
 await assert.rejects(()=>startup.createPhonePasscode('123'),/4 位或 6 位/);checks++;
 for (const pin of ['0831','056789']) {
  const created=await startup.createPhonePasscode(pin); await startup.saveStartupSettings(created.settings);
  check('passcode stores salted hashes, not plaintext '+pin.length,()=>{assert.equal(created.settings.digits,pin.length);assert.notEqual(created.settings.pinHash,pin);assert.equal(created.settings.pinHash.length,64);assert.equal(created.recovery.length,24)});
  assert.equal(await startup.verifyPhonePasscode(pin),true);checks++;
  assert.equal(await startup.verifyPhonePasscode(created.recovery.match(/.{1,4}/g).join('-').toLowerCase(),true),true);checks++;
 }
 for(let i=0;i<5;i++)await startup.verifyPhonePasscode('999999');
 await assert.rejects(()=>startup.verifyPhonePasscode('056789'),/秒后重试/);checks++;
 check('cooldown survives rereading persisted settings',()=>assert.ok(startup.loadStartupSettings().retryAt>Date.now()));
 values.clear();let identity='user-a',calls=0,posts=[],notes=[],messages=[],spent=0,revoked=false,modelPlan={reaction:'看完了',actions:[]};let cart=[{id:'cart-a',title:'书',priceLabel:'¥25.00',quantityLabel:'1件',merchantLabel:'书店',subtitle:'',detail:'',previewIcon:'book',tone:'ivory'}];let shopping={cartItems:cart,orders:[],settings:{}};
 const ledger={balance:500,transactions:[]};
 const deps={'jsonrepair':require('jsonrepair'),'./kv-db':kv,'./chat-storage':{hydrateChatStorage:async()=>{},loadChatMessages:()=>messages,loadChatSessions:()=>[{id:'s-a',contactId:'a'},{id:'s-b',contactId:'b'}],getChatMessagePreview:m=>m.content,pushChatMessage:m=>{const v={...m,id:randomUUID()};messages.push(v);return v}},'./chat-db':{chatDb:{messages:{put:async()=>{}}}},'./moments-db':{momentsDb:{posts:{put:async()=>{}}}},'./character-storage':{loadCharacters:()=>[{id:'a',name:'A'},{id:'b',name:'B'}]},'./character-world-storage':{getCharacterWorldGroup:()=>({memberIds:['a']})},'./settings-storage':{resolveUserIdentity:()=>({id:identity,name:'测试用户'})},'./moments-storage':{hydrateMomentsStorage:async()=>{},loadMomentPosts:()=>posts,addMomentPost:p=>{const v={...p,id:randomUUID()};posts.push(v);return v}},'./xiaohongshu-storage':{loadXiaohongshuState:()=>({notes,profile:{}}),saveXiaohongshuState:s=>{notes=s.notes},createUserXiaohongshuNote:v=>({...v,id:randomUUID()})},'./shopping-storage':{loadShoppingState:()=>shopping,saveShoppingState:s=>{shopping=s}},'./shopping-payment-request':{buildShoppingShippingTimeline:()=>[]},'./economy/character-ledger':{loadCharacterLedger:()=>ledger,characterSpend:(id,amount,category,note,ref)=>{spent++;ledger.balance-=amount;ledger.transactions.push({ref,amount})}},'./custom-app-host-api':{generateCustomAppText:async(app,record)=>{calls++;if(revoked)await reverse.saveReversePermissions('a',{...reverse.loadReversePermissions('a'),enabled:false});return{text:JSON.stringify(modelPlan)}}}};
 const reverse=load('lib/reverse-phone.ts',deps,'exports.__perform=perform; exports.__buy=buy;');
 await assert.rejects(()=>reverse.runReversePhone('a'),/权限已关闭/);check('disabled reverse phone never calls the model or writes user content',()=>{assert.equal(calls,0);assert.equal(messages.length,0)});
 const p={...reverse.loadReversePermissions('a'),enabled:true,messages:true,sessionIds:['s-a'],sendMessage:true,moments:true,postMoment:true,xiaohongshu:true,postXiaohongshu:true,shopping:true,purchase:true,purchaseLimit:100}; await reverse.saveReversePermissions('a',p);
 check('chat visibility remains within the character world',()=>assert.equal(reverse.reverseAvailableSessions('a').length,1));
 identity='user-b';check('another user identity inherits no permissions',()=>assert.equal(reverse.loadReversePermissions('a').enabled,false));identity='user-a';
 modelPlan={reaction:'',actions:[{type:'message',sessionId:'s-b',content:'不应发出'}]};await assert.rejects(()=>reverse.runReversePhone('a'),/聊天当前未授权/);check('foreign chat is rejected before any message is sent',()=>assert.equal(messages.length,0));
 modelPlan={reaction:'看完了',actions:[{type:'message',sessionId:'s-a',content:'收到'},{type:'moment',content:'今天读书'},{type:'xiaohongshu',title:'读书',content:'一页笔记'},{type:'purchase',cartIds:['cart-a']}]};
 const record=await reverse.runReversePhone('a');check('authorized actions use the actual stores and character ledger',()=>{assert.equal(record.done,4);assert.equal(record.status,'completed');assert.equal(posts.length,1);assert.equal(notes.length,1);assert.equal(shopping.orders.length,1);assert.equal(shopping.cartItems.length,0);assert.equal(ledger.balance,475);assert.equal(spent,1)});
 for(let i=0;i<record.actions.length;i++)await reverse.__perform(record,record.actions[i],i);
 check('replayed operation does not resend, repost, or charge twice',()=>{assert.equal(messages.filter(m=>m.role==='user').length,1);assert.equal(posts.length,1);assert.equal(notes.length,1);assert.equal(shopping.orders.length,1);assert.equal(spent,1)});
 cart=[{...cart[0],id:'expensive',priceLabel:'¥1000'}];shopping.cartItems=cart;
 modelPlan={reaction:'',actions:[{type:'purchase',cartIds:['expensive']}]};await assert.rejects(()=>reverse.runReversePhone('a'),/超过本次购物额度/);check('budget failure leaves cash and cart untouched',()=>{assert.equal(spent,1);assert.equal(shopping.cartItems.length,1)});
 modelPlan={reaction:'',actions:[{type:'message',sessionId:'s-a',content:'不能发'}]};revoked=true;await assert.rejects(()=>reverse.runReversePhone('a'),/权限已关闭/);check('permission revocation during model generation prevents writes',()=>assert.equal(messages.filter(m=>m.role==='user').length,1));
 check('unsupported model action fails closed',()=>assert.throws(()=>reverse.parseReversePlan('{"actions":[{"type":"delete"}]}'),/不支持的操作/));
 let stopped=0;const focus=load('lib/focus-permissions.ts',{'./kv-db':kv,'./device-action/bridge':{appLockStop:()=>stopped++,focusLockStop:()=>stopped++,focusLockScheduleCancel:()=>stopped++,setDnd:()=>stopped++}});check('focus lock is opt-in',()=>assert.equal(focus.isFocusDeviceLockEnabled(),false));await focus.setFocusDeviceLockEnabled(true);assert.equal(focus.isFocusDeviceLockEnabled(),true);await focus.setFocusDeviceLockEnabled(false);check('revocation releases native locks',()=>{assert.equal(stopped,2);assert.equal(focus.isFocusDeviceLockEnabled(),false)});


 const dndCalls=[];const deviceHost=load('lib/focus-device-host.ts',{'./focus-permissions':focus,'./device-action/bridge':{setDnd:on=>{dndCalls.push(on);return{ok:true}}},'./shell-notify':{},'./screenshot/bridge':{},'./screenshot/checkin':{},'./media-cache-storage':{},'./follow-up-service':{},'./chat-storage':{}});
 const denied=await deviceHost.runCustomAppDeviceDnd({}, {on:true});const untouched=await deviceHost.runCustomAppDeviceDnd({}, {on:false});check('disabled focus and upstream startup cleanup leave manual DND untouched',()=>{assert.equal(denied.ok,false);assert.equal(untouched.unchanged,true);assert.equal(dndCalls.length,0)});
 await focus.setFocusDeviceLockEnabled(true);await deviceHost.runCustomAppDeviceDnd({}, {on:true});await deviceHost.runCustomAppDeviceDnd({}, {on:false});check('only DND started by an authorized focus is released',()=>{assert.equal(dndCalls.join(','),'true,false');assert.equal(focus.ownsFocusDnd(),false)});
 const config=load('lib/desktop-config.ts',{});
 const layout=load('lib/desktop-layout-storage.ts',{'@/lib/desktop-config':config,'@/lib/custom-app-types':{isCustomAppIconId:()=>false},'@/lib/custom-app-storage':{loadInstalledCustomApps:()=>[]},'@/lib/widget-types':{GRID_COLS:4,GRID_ROWS:8,WIDGET_SIZE_CELLS:{}},'./kv-db':kv});
 check('reverse phone leaves the desktop and preserves original fourth-page apps',()=>{const items=layout.createDefaultDesktopIconLayout().page4;assert.equal(items.length,6);assert.equal(items[3].id,'memo');assert.equal(items[4].id,'living');assert.equal(items[5].id,'health');assert.equal(config.ICONS.reversephone,undefined);assert.ok(items.every(i=>i.col>=1&&i.col<=4));});
 check('saved desktop layouts and docks discard the retired reverse-phone icon',()=>{const migrated=layout.normalizeDesktopIconLayout({page1:[{id:'reversephone',col:1,row:1},{id:'chat',col:2,row:1}],page2:[]});assert.equal(migrated.page1.some(i=>i.id==='reversephone'),false);assert.equal(migrated.page1.some(i=>i.id==='chat'),true);assert.deepEqual(Array.from(migrated.page3, i=>i.id),['living','health']);assert.equal(layout.normalizeDock(['reversephone','settings']).includes('reversephone'),false);});
 let installed=[{id:'app_doris_focus_existing',name:'角色陪伴专注',version:'1.9.4',entryHtml:'old',installedAt:'old-date',iconDataUrl:'custom-icon',manifest:{id:'doris.focus.companion'}},{id:'another-app',manifest:{id:'other'}}],registrations=0;
 const bootstrapDeps={'react':{useEffect(){}},'@/lib/kv-db':{...kv,hydrateKvDb:async()=>{},isKvHydrated:()=>true},'@/lib/custom-app-storage':{loadInstalledCustomApps:()=>installed,saveInstalledCustomAppsAsync:async apps=>{installed=apps;return apps},CUSTOM_APP_PLACE_DESKTOP_EVENT:'place'},'@/lib/custom-app-registration':{applyCustomAppRegistrationsAsync:async()=>registrations++},'@/lib/builtin-apps/focus-companion-meta':{FOCUS_COMPANION_APP_ID:'doris.focus.companion',FOCUS_COMPANION_APP_VERSION:'1.10.2',buildFocusCompanionApp:html=>({id:'doris.focus.companion',version:'1.10.2',entryHtml:html,manifest:{id:'doris.focus.companion'}})},'@/lib/builtin-apps/focus-companion-source':{FOCUS_COMPANION_ENTRY_HTML:'float-optional-review-v1'}};
 const bootstrap=load('components/focus-companion-bootstrap.tsx',bootstrapDeps);await bootstrap.ensureFocusCompanion();await bootstrap.ensureFocusCompanion();
 check('market-installed focus app upgrades in place without duplicate install or data namespace change',()=>{assert.equal(installed.length,2);assert.equal(installed[0].id,'app_doris_focus_existing');assert.equal(installed[0].iconDataUrl,'custom-icon');assert.equal(installed[0].installedAt,'old-date');assert.equal(registrations,1)});
 installed=[{id:'newer-focus',version:'2.0.0',manifest:{id:'doris.focus.companion'},entryHtml:'user-newer'}];const newer=load('components/focus-companion-bootstrap.tsx',bootstrapDeps);await newer.ensureFocusCompanion();check('newer installed companion is not downgraded',()=>{assert.equal(installed[0].entryHtml,'user-newer');assert.equal(registrations,1)});
 console.log(`PASS ${checks} behavioural checks`);
})().catch(e=>{console.error(e);process.exit(1)});
