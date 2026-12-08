/* World data tests run in isolated memory; no real profiles, network, or databases. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
let checks=0,uid=0,hydrated=true;const kv=new Map(),events=new EventTarget();class CE extends Event{constructor(n,o){super(n);this.detail=o?.detail;}}
const db={kvEntries:()=>[...kv].map(([key,value])=>({key,value})),kvGet:k=>kv.get(k)||null,kvSet:(k,v)=>kv.set(k,v),isKvHydrated:()=>hydrated,registerKvMigration(){},registerDynamicPrefix(){}};
function load(file,deps={},extra={}){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require:id=>{if(!(id in deps))throw Error('Unexpected import '+id+' in '+file);return deps[id]},window:events,CustomEvent:CE,Event,console,Date,Uint8Array,crypto:{randomUUID:()=>`id-${++uid}`},setTimeout,clearTimeout,...extra});return module.exports;}
async function check(name,fn){await fn();checks++;console.log('PASS',name);}
(async()=>{
const deleted=[],refs=load('lib/vn-asset-references.ts',{'./kv-db':db});const maps=load('lib/vn-map-storage.ts',{'./kv-db':db,'./theme-storage':{saveThemeAssetFromBlob:async()=>`asset-${++uid}`,deleteThemeAsset:async id=>deleted.push(id)},'./vn-asset-references':refs});
const world=load('lib/world-storage.ts',{'./kv-db':db,'./vn-map-storage':maps,'./vn-asset-references':refs,'./theme-storage':{deleteThemeAsset:async id=>deleted.push(id)}});
await check('hydration guard blocks writes without replacing data',()=>{hydrated=false;assert.throws(()=>world.createWorld('blocked'));assert.equal(kv.size,0);hydrated=true;});
await check('global World theme preserves legacy defaults, persists and retains independent dialogue preference',()=>{assert.equal(world.loadWorldData().prefs.theme,undefined);world.patchWorldPreferences({theme:'dark',dialogueTheme:'light'});assert.equal(world.loadWorldData().prefs.theme,'dark');assert.equal(world.loadWorldData().prefs.dialogueTheme,'light');world.patchWorldPreferences({theme:'light'});assert.equal(world.loadWorldData().prefs.theme,'light');assert.equal(world.loadWorldData().prefs.dialogueTheme,'light');assert.ok([...kv.values()].some(value=>typeof value==='string'&&value.includes('"theme":"light"')));});
await check('dark dialogue defaults to glass while explicit surface choices are preserved',()=>{
  const prefs=world.loadWorldData().prefs;
  const light=world.getWorldDialogueAppearance(prefs);
  assert.equal(light.theme,'light');
  assert.equal(light.dialogueStyle,'plain');
  assert.equal(light.statusStyle,'plain');
  const dark=world.getWorldDialogueAppearance({...prefs,dialogueTheme:'dark'});
  assert.equal(dark.dialogueStyle,'glass');
  assert.equal(dark.statusStyle,'glass');
  const customized=world.getWorldDialogueAppearance({...prefs,dialogueTheme:'dark',dialogueStyle:'plain'});
  assert.equal(customized.dialogueStyle,'plain');
  assert.equal(customized.statusStyle,'glass');
});
const root=maps.addVnMapReference('City','root-asset'),child=maps.addVnMapReference('House','child-asset',root.id);maps.saveVnMap({...root,pins:[{id:'door',name:'House',x:0,y:0,childMapId:child.id}]});
const w=world.createWorld('W',root.id,['a','b']),other=world.createWorld('Other',undefined,['a']);
await check('world descendants include nested maps and reject parenting cycles',()=>{assert.equal(world.worldMaps(w).length,2);assert.throws(()=>maps.saveVnMap({...root,parentId:child.id}));});
await check('cloning preserves original hierarchy and image references',()=>{const copy=maps.cloneVnMapTree(root.id);assert.notEqual(copy.id,root.id);assert.equal(copy.assetId,root.assetId);assert.notEqual(copy.pins[0].childMapId,child.id);assert.equal(maps.loadVnMaps().find(m=>m.id===root.id).pins[0].childMapId,child.id);});
await check('role CAS prevents stale responses and isolates worlds',()=>{const a=world.getWorldRole(w.id,'a');world.setWorldRole({...a,mapId:root.id,pinId:'door'},0);assert.throws(()=>world.setWorldRole(a,0));assert.equal(world.getWorldRole(other.id,'a').version,0);assert.throws(()=>world.setWorldRole({...a,characterId:'outsider'}));});
await check('one-role updates retain untouched state identities',()=>{world.setWorldRole(world.getWorldRole(w.id,'b'));const before=world.loadWorldData(),b=world.getWorldRole(w.id,'b');world.setWorldRole(world.getWorldRole(w.id,'a'));const after=world.loadWorldData();assert.equal(before.worlds,after.worlds);assert.equal(b,world.getWorldRole(w.id,'b'));});
await check('gallery stores metadata, preserves shared original after resource deletion',async()=>{world.addWorldGallery({assetId:'protected',worldId:w.id,kind:'map',name:'Map',prompt:'layout'});const m=maps.addVnMapReference('Shared','protected');await maps.deleteVnMap(m.id);assert.ok(!deleted.includes('protected'));assert.ok(!kv.get('ai_phone_world_gallery_v1').includes('data:image'));});
const touch=load('lib/world-touch.ts',{'./kv-db':db});
await check('touch RLE roundtrips, bounded malformed decoding, erase and parts',()=>{const cells=new Uint8Array(400);touch.paintTouchCells(cells,20,20,.5,.5,.2,2);assert.equal(touch.hitWorldTouch({cols:20,rows:20,parts:[{name:'head'},{name:'hand'}]},cells,.5,.5),'hand');assert.deepEqual(touch.decodeTouchCells(touch.encodeTouchCells(cells),400),cells);touch.paintTouchCells(cells,20,20,.5,.5,.2,0);assert.equal(touch.hitWorldTouch({cols:20,rows:20,parts:[]},cells,.5,.5),null);assert.equal(touch.decodeTouchCells('3x999999999',99999999).length,150000);});
await check('touch coordinate mapping excludes letterbox and supports scaled portrait',()=>{const rect={left:10,top:20,width:300,height:300};assert.equal(touch.touchImagePoint(20,170,rect,100,200),null);const p=touch.touchImagePoint(160,170,rect,100,200);assert.equal(p.x,.5);assert.equal(p.y,.5);});
const prefs=load('lib/vn-generation-preferences.ts',{'./kv-db':db});
await check('generation preferences fall back to old role and stay session scoped',()=>{prefs.saveVnGenerationPreferences('a',{style:'old',minWords:10,maxWords:100,customPrompt:''});assert.equal(prefs.loadVnGenerationPreferences('a','s').style,'old');prefs.saveVnGenerationPreferences('a',{style:'new',minWords:20,maxWords:200,customPrompt:'',entries:[{id:'x',name:'Rule',content:'yes',enabled:true},{id:'y',name:'Hidden',content:'no',enabled:false}]},'s');assert.equal(prefs.loadVnGenerationPreferences('a').style,'old');assert.match(prefs.buildVnGenerationInstruction('a','s'),/Rule：yes/);assert.ok(!prefs.buildVnGenerationInstruction('a','s').includes('Hidden'));});
const legacy={id:'legacy',characterId:'a',updatedAt:'2026-12-01T00:00:00Z',chapters:[{id:'old-ch',index:0,summaryContent:'old memory'}],activeChapterIndex:0},rows=[legacy];
class Dexie{version(){return{stores:defs=>{for(const k of Object.keys(defs))this[k]={toArray:async()=>k==='sessions'?rows:[],put:async()=>{},bulkPut:async()=>{},bulkDelete:async()=>{},delete:async()=>{}};return this;}}}transaction(mode,table,fn){return fn();}}
const vn=load('lib/vn-storage.ts',{'dexie':{default:Dexie},'./shared-hydration':{runSharedHydration:(_k,f)=>f()},'./llm-prompt-assembler':{formatChatTimestamp:x=>x},'./data-management/serializers':{estimateValueBytes:()=>1}});await vn.hydrateVnStorage();
const ctx={worldId:w.id,participantIds:['a','b'],mapId:root.id};const meet=vn.createWorldVnSession('a',ctx);vn.startNewChapter(meet.id,'Meeting');vn.pushVnMessage({sessionId:meet.id,role:'assistant',rawContent:'scene',chapterIndex:0,roundSummary:'shared memory'});
await check('legacy, world and different participant sessions coexist',()=>{assert.equal(vn.createOrGetVnSession('a').id,'legacy');assert.equal(vn.createWorldVnSession('b',{...ctx,participantIds:['b','a']}).id,meet.id);assert.equal(vn.getVnSessionById(meet.id).worldContext.participantIds[0],'a');vn.createWorldVnSession('a',{...ctx,participantIds:['a']});vn.createWorldVnSession('a',{...ctx,worldId:other.id,participantIds:['a']});assert.equal(vn.loadVnSessions().length,4);});
await check('memory projects old chapters and shared meetings only to participants',()=>{assert.equal(vn.loadVnProjectionEntries('a').length,2);assert.equal(vn.loadVnProjectionEntries('b').length,1);assert.equal(vn.loadVnProjectionEntries('c').length,0);});
await check('no selected world never matches legacy saves with missing worldContext',()=>{assert.equal(vn.loadWorldVnSessions(undefined,'a').length,0);assert.equal(vn.loadWorldVnSessions('',undefined).length,0);assert.equal(vn.loadWorldVnSessions(w.id,'b').length,1);assert.ok(vn.loadWorldVnSessions(w.id).every(s=>s.worldContext));assert.equal(vn.createOrGetVnSession('a').id,'legacy');});
await check('legacy maps inherit automatically without rewriting IDs, pins, layers or image data',()=>{maps.saveVnMap({id:'inherited-root',name:'Original City',characterId:'',assetId:'original-image',pins:[{id:'original-pin',name:'Door',x:15,y:20,childMapId:'inherited-child'}]});maps.saveVnMap({id:'inherited-child',name:'Original Room',characterId:'',assetId:'room-image',parentId:'inherited-root',pins:[]});maps.saveVnMap({...maps.loadVnMaps().find(m=>m.id==='inherited-root'),pins:[{id:'original-pin',name:'Door',x:15,y:20,childMapId:'inherited-child'}]});const before=kv.get('ai_phone_vn_maps_v1'),selected=world.loadWorldData().prefs.lastWorldId;const added=world.inheritWorldsFromVnMaps(['a','b']),inherited=added.find(w=>w.rootMapId==='inherited-root');assert.ok(inherited);assert.equal(world.worldMaps(inherited).length,2);assert.equal(world.worldMaps(inherited).find(m=>m.id==='inherited-root').pins[0].childMapId,'inherited-child');assert.equal(kv.get('ai_phone_vn_maps_v1'),before);assert.equal(world.loadWorldData().prefs.lastWorldId,selected);const saved=kv.get('ai_phone_world_v1');assert.equal(world.inheritWorldsFromVnMaps(['a','b']).length,0);assert.equal(kv.get('ai_phone_world_v1'),saved);const original=maps.loadVnMaps().find(m=>m.id==='inherited-root');maps.saveVnMap({...original,pins:[{...original.pins[0],x:33}]});assert.equal(world.worldMaps(inherited).find(m=>m.id==='inherited-root').pins[0].x,33);});
await check('direct root selection shares the original resource tree instead of cloning',()=>{const before=kv.get('ai_phone_vn_maps_v1');world.useVnMapForWorld(w.id,'inherited-root');assert.equal(world.loadWorldData().worlds.find(x=>x.id===w.id).rootMapId,'inherited-root');assert.equal(kv.get('ai_phone_vn_maps_v1'),before);assert.throws(()=>world.useVnMapForWorld(w.id,'inherited-child'));world.useVnMapForWorld(w.id,root.id);hydrated=false;const snapshot=kv.get('ai_phone_world_v1');assert.equal(world.inheritWorldsFromVnMaps(['a']).length,0);assert.equal(kv.get('ai_phone_world_v1'),snapshot);hydrated=true;});
await check('automatic inheritance preserves unreadable or partial World data for recovery',()=>{const saved=kv.get('ai_phone_world_v1');for(const raw of ['{broken',JSON.stringify({worlds:[{id:'recover-me'}]})]){kv.set('ai_phone_world_v1',raw);assert.equal(world.inheritWorldsFromVnMaps(['a']).length,0);assert.equal(kv.get('ai_phone_world_v1'),raw);}kv.set('ai_phone_world_v1',saved);});
const parser=load('lib/vn-parser.ts');await check('actor tagged dialogue retains ID and legacy format stays compatible',()=>{const tagged=parser.parseVnResponse('<content><scene actor="b" sprite="smile">Bee|"hi"</scene></content>');assert.equal(tagged.frames.find(f=>f.speaker==='Bee').actorId,'b');assert.equal(parser.parseVnResponse('<content><scene actor="b" sprite="smile">He smiles.</scene></content>').frames[0].actorId,'b');const old=parser.parseVnResponse('<content><scene sprite="smile">A|"hello"</scene></content>');assert.equal(old.frames.find(f=>f.speaker==='A').actorId,undefined);});
await check('single-role meeting resumes legacy chapters without converting scope or duplicating saves',()=>{const old=vn.createOrGetVnSession('a'),before=old.chapters.length;const continued=vn.continueCharacterVnSession('a',{worldId:w.id,participantIds:['a'],mapId:root.id});assert.equal(continued.id,old.id);assert.equal(continued.chapters.length,before);assert.equal(continued.worldContext,undefined);assert.equal(continued.meetingContext.worldId,w.id);assert.equal(vn.createOrGetVnSession('a').id,old.id);});
await check('calendar and other arbitrary resource references protect shared binaries',()=>{kv.set('calendar-test',JSON.stringify({url:'theme-asset://calendar-protected'}));assert.equal(refs.hasVnAssetReference('calendar-protected'),true);kv.delete('calendar-test');assert.equal(refs.hasVnAssetReference('calendar-protected'),false);hydrated=false;assert.equal(refs.hasVnAssetReference('unloaded'),true);hydrated=true;});
await check('gallery delete unlinks only selected entry and retains calendar/shared image',async()=>{const item=world.addWorldGallery({assetId:'calendar-protected',kind:'cg',name:'Keep',prompt:''});kv.set('calendar-test','theme-asset://calendar-protected');await world.deleteWorldGalleryImage(item.id);assert.equal(world.loadWorldGallery().some(i=>i.id===item.id),false);assert.equal(deleted.includes('calendar-protected'),false);kv.delete('calendar-test');const own=world.addWorldGallery({assetId:'unshared-image',kind:'cg',name:'Free',prompt:''});await world.deleteWorldGalleryImage(own.id);assert.ok(deleted.includes('unshared-image'));});
await check('zoom and pan map display points back to unchanged original coordinates',()=>{const view={zoom:3,x:37,y:-41},fit=touch.touchViewRect(390,500,400,800,view),rect={left:12,top:20,width:390,height:500};const p=touch.touchViewPoint(12+fit.x+fit.w*.3,20+fit.y+fit.h*.7,rect,400,800,view);assert.ok(Math.abs(p.x-.3)<1e-10&&Math.abs(p.y-.7)<1e-10);});
await check('eye-mouth calibration clips masks to opaque pixels and retains editable RLE',()=>{const alpha=new Uint8Array(100*200).fill(255);alpha.fill(0,0,100);const mask=touch.deriveTouchMask(100,200,alpha,{x:.5,y:.18},{x:.5,y:.24}),cells=touch.decodeTouchCells(mask.rle,20000);assert.equal(touch.hitWorldTouch(mask,cells,.5,.24),'嘴唇');assert.ok(mask.parts.some(p=>p.name==='腿'));assert.equal(cells[10],0);assert.throws(()=>touch.deriveTouchMask(100,200,alpha,{x:.5,y:.3},{x:.5,y:.2}));});
const assetModule=load('lib/vn-asset-storage.ts',{'./kv-db':db,'./vn-asset-references':refs,'./theme-storage':{deleteThemeAsset:async id=>deleted.push(id)},'./vn-storage':vn,'./vn-parser':parser,'./vn-map-storage':maps,'./world-storage':world});
await check('sprites can be deleted across current and historical chapter versions while scenes and shared images stay protected',async()=>{
  const sprite=assetModule.addVnSpriteReference('a','A/微笑','named-sprite');
  const alternate=assetModule.addVnSpriteReference('a','旧差分','variant-sprite');
  const sameName=assetModule.addVnSpriteReference('b','B/微笑','same-name-sprite');
  const scene=assetModule.addVnSceneReference('a','Cafe','named-scene');
  kv.set('calendar-test','theme-asset://variant-sprite');
  const message=vn.pushVnMessage({sessionId:meet.id,chapterIndex:0,role:'assistant',
    rawContent:'<content><scene bg="Cafe" sprite="A/微笑">A|"hello"</scene></content>',
    variants:[{id:'alternate',createdAt:'2026-12-01T12:00:00Z',rawContent:'<content><scene sprite="旧差分">A|"earlier"</scene></content>'}]});
  const original=JSON.stringify(vn.loadVnMessages(meet.id).find(item=>item.id===message.id));
  hydrated=false;
  await assert.rejects(()=>assetModule.deleteVnSprite(sprite.id),/本地资源仍在加载/);
  hydrated=true;
  await assetModule.deleteVnSprite(sprite.id);
  await assetModule.deleteVnSprite(alternate.id);
  await assetModule.deleteVnSprite(sameName.id);
  await assert.rejects(()=>assetModule.deleteVnScene(scene.id),/章节仍在使用/);
  assert.ok(!assetModule.loadVnSprites().some(s=>[sprite.id,alternate.id,sameName.id].includes(s.id)));
  assert.ok(assetModule.loadVnScenes('a').some(s=>s.id===scene.id));
  assert.equal(JSON.stringify(vn.loadVnMessages(meet.id).find(item=>item.id===message.id)),original);
  assert.ok(deleted.includes('named-sprite'));
  assert.ok(!deleted.includes('variant-sprite'));
  kv.delete('calendar-test');
});
await check('legacy portrait placement survives and independently saved surfaces override by sprite ID',()=>{
  const look={...world.getWorldLook('a'),x:46,portraitLayouts:{a:{x:57,y:100,scale:118}},meetingPortraitLayouts:{a:{x:61,y:104,scale:105}},storyPortraitLayouts:{b:{x:43,y:98,scale:92}}};
  assert.equal(world.getWorldPortraitLayout(look,{id:'a',layout:{x:52}}).x,57);
  assert.equal(world.getWorldScenePortraitLayout(look,{id:'a',layout:{x:52}},'meeting').x,61);
  assert.equal(world.getWorldScenePortraitLayout(look,{id:'a',layout:{x:52}},'story').x,52);
  assert.equal(world.getWorldScenePortraitLayout(look,{id:'a'},'story').scale,118);
  assert.equal(world.getWorldScenePortraitLayout(look,{id:'b'},'story').x,43);
  assert.equal(world.getWorldScenePortraitLayout(look,{id:'b'},'meeting',{layout:{x:49}}).x,49);
});
await check('confirmed sprite removal clears only the approved portrait links across worlds',async()=>{
  const sprite=assetModule.addVnSpriteReference('a','Test world expression','held-sprite');
  const keep=assetModule.addVnSpriteReference('a','Test current portrait','retained-sprite');
  const scene=assetModule.addVnSceneReference('a','Test world background','held-scene');
  world.saveWorldLook({...world.getWorldLook('a'),sceneId:scene.id,spriteId:sprite.id,moodSprites:{happy:sprite.id,calm:keep.id}});
  world.setWorldRole({...world.getWorldRole(w.id,'a'),spriteId:sprite.id,work:{text:'working',value:60},body:{text:'rested',value:80},mood:{text:'happy',value:75}});
  world.setWorldRole({...world.getWorldRole(other.id,'a'),spriteId:sprite.id});
  world.setWorldRole({...world.getWorldRole(w.id,'b'),spriteId:keep.id});
  const state=world.getWorldRole(w.id,'a'), untouched=world.getWorldRole(w.id,'b');
  await assert.rejects(()=>assetModule.deleteVnSprite(sprite.id),/世界角色仍在使用/);
  await assert.rejects(()=>assetModule.deleteVnScene(scene.id),/世界角色或见面仍在使用/);
  const approved=world.getWorldSpriteReferences(sprite.id);
  assert.deepEqual(Array.from(approved.current,item=>item.worldId).sort(),[w.id,other.id].sort());
  assert.equal(approved.looks[0].defaultSprite,true);
  assert.deepEqual(Array.from(approved.looks[0].moods),['happy']);
  world.saveWorldLook({...world.getWorldLook('b'),spriteId:sprite.id});
  await assert.rejects(()=>assetModule.deleteVnSprite(sprite.id,approved),/立绘关联已变化/);
  assert.ok(assetModule.loadVnSprites('a').some(s=>s.id===sprite.id));
  assert.equal(world.getWorldRole(w.id,'a'),state);
  await assetModule.deleteVnSprite(sprite.id,world.getWorldSpriteReferences(sprite.id));
  assert.ok(!assetModule.loadVnSprites('a').some(s=>s.id===sprite.id));
  assert.equal(world.getWorldRole(other.id,'a').spriteId,undefined);
  assert.deepEqual({...world.getWorldRole(w.id,'a')},{...state,spriteId:undefined,version:state.version+1});
  assert.equal(world.getWorldRole(w.id,'b'),untouched);
  assert.equal(world.getWorldLook('b').spriteId,undefined);
  assert.equal(world.getWorldLook('a').sceneId,scene.id);
  assert.deepEqual({...world.getWorldLook('a').moodSprites},{calm:keep.id});
});
let engineSprites=[],calls=0,respond;const engine=load('lib/world-engine.ts',{'./calendar-utils':{getWeekStartIso:()=> '2026-11-30'},'./calendar-storage':{buildChatCalendarContext:()=> '当前行程：图书馆学习',formatCalendarScheduleForPrompt:()=> '10:00–12:00 图书馆'},'./calendar-day-storage':{loadCalendarDayRecordsInRange:()=>[{date:'2026-12-02',experiences:[{title:'上课'}]}]},'./chat-storage':{loadChatSessions:()=>[],loadChatMessages:()=>[]},'./api-helpers':{simpleLLMCall:async(_api,messages)=>{assert.equal(messages.at(-1).role,'user');assert.ok(messages.at(-1).content.includes('图书馆学习'));calls++;return new Promise(r=>respond=r)}},'./settings-storage':{loadApiConfigs:()=>[{id:'api'}],loadBindingConfig:()=>({}),resolveBinding:()=>({apiConfigId:'api'}),resolveUserIdentity:()=>({name:'User'})},'./character-storage':{loadCharacters:()=>[{id:'a',name:'A',persona:'persona'},{id:'b',name:'B',persona:'persona'}]},'./memory-storage':{loadMemoryConfig:()=>({})},'./memory-service':{retrieveCoreMemoriesForPrompt:async()=>[],retrieveMemoriesForPrompt:async()=>[]},'./world-storage':world,'./vn-asset-storage':{loadVnScenes:()=>[],loadVnSprites:()=>engineSprites,findSpriteAsset:assetModule.findSpriteAsset},'./vn-storage':vn,'./vn-parser':parser,'jsonrepair':require('jsonrepair')});
await check('importing world engine does not call APIs or register timers',()=>assert.equal(calls,0));
await check('invalid map/pin responses never mutate state',()=>{assert.throws(()=>engine.normalizeWorldActivity({mapId:'bad',activity:'x'},w,world.getWorldRole(w.id,'a')));assert.throws(()=>engine.normalizeWorldActivity({mapId:root.id,pinId:'bad',activity:'x'},w,world.getWorldRole(w.id,'a')));assert.equal(engine.normalizeWorldCard({text:'fine',value:500},{text:'old'}).value,100);});
await check('manual refresh deduplicates and changes only requested role',async()=>{const before=world.getWorldRole(w.id,'b'),job=engine.refreshWorldRole(w.id,'a');assert.equal(job,engine.refreshWorldRole(w.id,'a'));while(!respond)await Promise.resolve();respond({content:JSON.stringify({mapId:root.id,pinId:'door',activity:'walking',mood:{text:'calm',value:70}})});await job;assert.equal(calls,1);assert.equal(before,world.getWorldRole(w.id,'b'));assert.equal(world.loadWorldActivities(w.id).length,1);});
await check('response after manual state edit is rejected without activity',async()=>{respond=null;const job=engine.refreshWorldRole(w.id,'a');while(!respond)await Promise.resolve();world.setWorldRole(world.getWorldRole(w.id,'a'));respond({content:JSON.stringify({mapId:root.id,pinId:'door',activity:'stale'})});await assert.rejects(job,/已变化/);assert.equal(world.loadWorldActivities(w.id).length,1);});
await check('aborted update keeps role and log intact',async()=>{respond=null;const abort=new AbortController(),version=world.getWorldRole(w.id,'a').version,job=engine.refreshWorldRole(w.id,'a',abort.signal);while(!respond)await Promise.resolve();abort.abort();respond({content:'{}'});await assert.rejects(job,/取消/);assert.equal(world.getWorldRole(w.id,'a').version,version);});
// Image generation stays explicit, deduplicates, and persists one asset before registering references.
await check('touch response reuses VN sprite key matching and never accepts nonexistent differences',async()=>{engineSprites=[{id:'sprite-smile',characterId:'a',key:'微笑',assetId:'sprite-image',layout:{x:42,y:95,scale:85}}];respond=undefined;const job=engine.generateWorldTouch(w.id,'a','脸颊');while(!respond)await Promise.resolve();respond({content:JSON.stringify({line:'我在呢',mood:'开心',sprite:'A/微笑'})});const result=await job;assert.equal(result.spriteId,'sprite-smile');assert.equal(assetModule.findSpriteAsset(engineSprites,'A/微笑','a').layout.scale,85);respond=undefined;const unknown=engine.generateWorldTouch(w.id,'a','手');while(!respond)await Promise.resolve();respond({content:JSON.stringify({line:'嗯',mood:'未知',sprite:'不存在'})});assert.equal((await unknown).spriteId,undefined);engineSprites=[];});
let resolveImage,imageCalls=0,blobSaves=0,sceneRefs=0,mapRefs=0,spriteRefs=0;const calendar=[];const calendarModule={loadCalendarDayRecord:()=>({experiences:calendar}),createCalendarExperienceDraft:x=>x,upsertCalendarExperience:(_o,_id,x)=>calendar.push(x)};
const images=load('lib/world-image.ts',{'./image-generation-service':{generateImageFromConfiguredApi:async opts=>{imageCalls++;assert.equal(opts.persistResult,false);assert.equal(opts.referenceImageDataUrl,'data:image/png;base64,fixture');return new Promise(r=>resolveImage=r);}},'./image-generation-binding':{applyImageGenerationBinding:s=>s},'./settings-storage':{loadImageGenerationSettings:()=>({enabled:true})},'./theme-storage':{saveOriginalThemeAssetFromBlob:async blob=>{assert.equal(blob.fixture,true);blobSaves++;return 'generated-once'},getThemeAssetDataUrl:async()=> 'data:image/png;base64,fixture'},'./world-storage':world,'./vn-asset-storage':{addVnSceneReference:()=>sceneRefs++,addVnSpriteReference:()=>spriteRefs++},'./vn-map-storage':{addVnMapReference:()=>mapRefs++},'./vn-storage':vn,'./calendar-day-storage':calendarModule});
await check('image generation shares active job and saves original once',async()=>{assert.equal(imageCalls,0);const input={kind:'cg',name:'Afternoon',prompt:'cafe light',worldId:w.id,sessionId:meet.id,chapterIndex:0,referenceAssetId:'reference',characterId:'a'},job=images.generateWorldImage(input);assert.equal(job,images.generateWorldImage(input));while(!resolveImage)await Promise.resolve();resolveImage({blob:{fixture:true}});const image=await job;assert.equal(blobSaves,1);assert.equal(sceneRefs,1);assert.equal(mapRefs+spriteRefs,0);assert.equal(image.assetId,'generated-once');assert.ok(world.loadWorldGallery({sessionId:meet.id}).some(i=>i.id===image.id));assert.equal(image.referenceAssetId,undefined);});

await check('chapter gallery includes legacy CG across world changes and excludes other chapters and sessions',()=>{
  const base={kind:'cg',prompt:'',name:'Original',assetId:'existing-cg',sessionId:legacy.id,chapterIndex:0};
  const original=world.addWorldGallery(base);
  const fromOtherWorld=world.addWorldGallery({...base,worldId:other.id});
  const differentChapter=world.addWorldGallery({...base,worldId:w.id,chapterIndex:1});
  const entries=world.loadWorldGallery({sessionId:legacy.id,chapterIndex:0,worldId:w.id});
  assert.deepEqual(Array.from(entries,image=>image.id),[original.id,fromOtherWorld.id]);
  const worldEntries=world.loadWorldGallery({worldId:w.id});
  assert.ok(worldEntries.some(image=>image.id===differentChapter.id));
  assert.ok(!worldEntries.some(image=>image.id===fromOtherWorld.id));
});
await check('CG scope preserves original scene and calendar sharing deduplicates by image ID',async()=>{const image=world.loadWorldGallery({sessionId:meet.id})[0],before=vn.getVnSessionById(meet.id).worldContext.sceneId;await images.selectWorldChapterImage(image,'scene','Cafe');assert.equal(vn.getVnSessionById(meet.id).chapters[0].visual.cgId,image.id);assert.equal(vn.getVnSessionById(meet.id).worldContext.sceneId,before);await images.shareWorldImageToCalendar(image);await images.shareWorldImageToCalendar(image);assert.equal(calendar.length,1);assert.equal(calendar[0].images[0].mediaRef,'theme-asset://generated-once');});
console.log(`${checks} world behavior checks passed`);
})().catch(e=>{console.error(e);process.exitCode=1;});
