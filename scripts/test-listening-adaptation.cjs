/* Behaviour tests: real room, progress and playlist modules; isolated storage/audio/clock. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let now=100000, uid=0, checks=0;
const intervals=new Map(), timeouts=new Map();let timerId=0;
const events=new EventTarget(), doc=new EventTarget();doc.hidden=false;
class CE extends Event { constructor(name,options){super(name);this.detail=options?.detail;} }
class TestDate extends Date { static now() { return now; } }
function load(file,deps={}){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,require:id=>{if(!(id in deps))throw Error('Unexpected dependency '+id);return deps[id];},window:events,document:doc,CustomEvent:CE,Event,Date:TestDate,console,crypto:{randomUUID:()=>`uuid-${++uid}`},process:{env:{NODE_ENV:'production'}},setInterval:fn=>{const id=++timerId;intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id),setTimeout:fn=>{const id=++timerId;timeouts.set(id,fn);return id;},clearTimeout:id=>timeouts.delete(id)});return module.exports;}
function check(name,fn){fn();console.log('PASS',name);checks++;}
const clockModule=load('lib/listening-clock.ts');
const sample={roomId:'room',trackId:'song',at:1000,time:1,playing:true,members:['a'],progressEpoch:0};
check('progress uses audio delta bounded by elapsed wall time',()=>assert.equal(clockModule.listeningDelta(sample,{...sample,at:6000,time:5}),4000));
check('pause, seek, new track, new room and suspended tab cannot inflate totals',()=>{
for(const next of [{...sample,at:6000,time:40},{...sample,at:6000,time:2,progressEpoch:1},{...sample,at:6000,time:0},{...sample,at:6000,time:6,trackId:'other'},{...sample,at:6000,time:6,roomId:'other'},{...sample,at:61000,time:1}])assert.equal(clockModule.listeningDelta(sample,next),0);
assert.equal(clockModule.listeningDelta({...sample,playing:false},{...sample,at:6000,time:6}),0);
});
check('background playback counts real audio progress rather than the whole wall-clock gap',()=>{assert.equal(clockModule.listeningDelta(sample,{...sample,at:61000,time:31}),30000);});
const kv=new Map(), writes=[];let hydrated=true;
let sessions=[{id:'g',isGroup:true,participantIds:['a','b'],groupName:'朋友们'},{id:'s',contactId:'a'},{id:'sp',isGroup:true,isSpectator:true,participantIds:['a']}];
const storage={getChatSessionSnapshot:id=>sessions.find(s=>s.id===id),loadChatSessions:()=>sessions};
const kvModule={kvGet:key=>kv.get(key)||null,kvSet:(key,value)=>{kv.set(key,value);writes.push(key);},isKvHydrated:()=>hydrated,registerKvMigration:()=>{}};
const library=load('lib/listening-library.ts',{'./kv-db':kvModule,'./chat-storage':storage});
check('playlist create/edit/delete and session isolation',()=>{
const a=library.createListeningPlaylist('g','夜晚'),b=library.createListeningPlaylist('s','路上');
const song=library.songForListeningLibrary({id:'local-1',title:'雨',artist:'歌手',coverUrl:'data:image/png;base64,large'});
assert.equal(song.coverUrl,undefined);library.editListeningPlaylist('g',a.id,'self',{add:song});library.editListeningPlaylist('g',a.id,'self',{add:song});
assert.equal(library.loadListeningPlaylists().find(p=>p.id===a.id).songs.length,1);
assert.throws(()=>library.editListeningPlaylist('s',a.id,'self',{name:'wrong'}));assert.throws(()=>library.createListeningPlaylist('sp','no'));
library.deleteListeningPlaylist('g',a.id);assert.equal(library.loadListeningPlaylists().find(p=>p.id===b.id).name,'路上');
});
check('hydration failure cannot overwrite stored playlists',()=>{hydrated=false;const old=kv.get('listening-playlists-v1');assert.throws(()=>library.createListeningPlaylist('s','blocked'));assert.equal(kv.get('listening-playlists-v1'),old);hydrated=true;});
check('accounting batches stats and never rewrites playlist data',()=>{writes.length=0;library.addListeningTime(['a','a','b'],5000);library.addListeningTime(['b'],5000);assert.equal(writes.length,0);library.flushListeningTime();assert.deepEqual(writes,['listening-stats-v1']);const rank=library.listeningRanking();assert.equal(rank[0].characterId,'b');assert.equal(rank[0].milliseconds,10000);assert.equal(rank[1].milliseconds,5000);});
check('saved stats and playlists survive a fresh module load',()=>{const reloaded=load('lib/listening-library.ts',{'./kv-db':kvModule,'./chat-storage':storage});assert.equal(reloaded.listeningRanking()[0].milliseconds,10000);assert.equal(reloaded.loadListeningPlaylists()[0].name,'路上');});
check('malformed stats do not produce NaN or negative rankings',()=>{const raw=kv.get('listening-stats-v1');kv.set('listening-stats-v1',JSON.stringify({totals:{bad:'many',negative:-1,good:10},history:[]}));assert.equal(library.listeningRanking().length,1);kv.set('listening-stats-v1',raw);});
let audio={identityId:'local',currentTrack:{id:'song',title:'雨',artist:'歌手'},currentTime:0,isPlaying:true,progressEpoch:0};const messages=[];
const deps={'./listening-library':library,'./listening-clock':clockModule,'./character-storage':{loadCharacters:()=>[{id:'a',name:'甲'},{id:'b',name:'乙'}]},'./local-identity':{assertIdentityActive(){},getCurrentIdentityId:()=> 'local',canCurrentIdentityInteract:()=>true,assertCharacterIdentityAccess(){}},'./music-control-bridge':{getMusicControlBridge:()=>({getState:()=>audio,resume(){audio.isPlaying=true;},playByQuery:async()=>({ok:true})})},'./chat-storage':{...storage,loadChatSessions:()=>{throw Error('Accounting must not scan chat history');},pushChatMessage:m=>{const saved={...m,id:`message-${++uid}`};messages.push(saved);return saved;},loadChatMessages:()=>messages,updateMessageMediaData:(id,mediaData)=>{messages.find(m=>m.id===id).mediaData=mediaData;},CHAT_REQUEST_REPLY_EVENT:'reply'}};
events.addEventListener('reply',e=>e.detail.handled=true);
const room=load('lib/listen-together.ts',deps);
check('spectator and outsider invitations rejected',()=>{assert.throws(()=>room.inviteGroupListeningRoom('sp'));assert.throws(()=>room.inviteGroupListeningRoom('g','outsider'));});
let invitation;
check('group invite does not start a timer before anyone accepts',()=>{invitation=room.inviteGroupListeningRoom('g');assert.equal(intervals.size,0);assert.equal(invitation.members.length,2);});
check('only the actual speaker can accept, stale room/session markers ignored',()=>{
const marker=`[一起听:${invitation.id}:接受]`;assert.equal(room.applyListeningRoomReply('好'+marker,'g','outsider'),'好');room.applyListeningRoomReply(marker,'wrong','a');room.applyListeningRoomReply('[一起听:stale:接受]','g','a');assert.equal(intervals.size,0);
room.applyListeningRoomReply(marker,'g','a');assert.equal(room.getListeningRoom().members[0].status,'joined');assert.equal(room.getListeningRoom().members[1].status,'invited');assert.equal(intervals.size,1);
const count=messages.length;room.applyListeningRoomReply(marker,'g','a');assert.equal(messages.length,count);assert.equal(intervals.size,1);
});
check('a group member can decline independently',()=>{room.applyListeningRoomReply(`[一起听:${invitation.id}:拒绝]`,'g','b');assert.equal(room.getListeningRoom().members[1].status,'declined');assert.equal(room.getListeningRoom().status,'joined');});
check('only joined members accrue actual progress; ticks emit no room updates',()=>{const before=library.listeningRanking();let emits=0;const off=room.subscribeListeningRoom(()=>emits++);now+=5000;audio.currentTime+=5;[...intervals.values()][0]();off();assert.equal(emits,0);assert.equal(library.listeningRanking().find(r=>r.characterId==='a').milliseconds,before.find(r=>r.characterId==='a').milliseconds+5000);assert.equal(library.listeningRanking().find(r=>r.characterId==='b').milliseconds,before.find(r=>r.characterId==='b').milliseconds);});
check('small seek is excluded using playback epoch',()=>{const total=library.listeningRanking().find(r=>r.characterId==='a').milliseconds;now+=5000;audio.currentTime+=2;audio.progressEpoch++;room.settleListeningTime();assert.equal(library.listeningRanking().find(r=>r.characterId==='a').milliseconds,total);});
check('member removal reconciles from cache and stops the only timer',()=>{sessions[0]={...sessions[0],participantIds:['b']};room.reconcileListeningMembers();assert.equal(room.getListeningRoom().members.length,1);assert.equal(intervals.size,0);});
check('ending a room flushes progress and removes lifecycle listeners',()=>{room.exitListeningRoom('g');assert.equal(room.getListeningRoom(),null);assert.equal(intervals.size,0);assert.equal(timeouts.size,0);});
check('completed history preserves actual playback and scopes it to the chat',()=>{
const [entry]=library.loadListeningHistory('g');assert.equal(entry.roomId,invitation.id);assert.equal(entry.milliseconds,5000);assert.equal(library.loadListeningHistory('s').length,0);
const reloaded=load('lib/listening-library.ts',{'./kv-db':kvModule,'./chat-storage':storage});assert.equal(reloaded.loadListeningHistory('g')[0].milliseconds,5000);
});
check('private listening still supports accept and exit',()=>{const invite=room.inviteListeningRoom('s','a');room.applyListeningRoomReply(`[一起听:${invite.id}:接受]`,'s');assert.equal(room.getListeningRoom().status,'joined');assert.equal(intervals.size,1);room.applyListeningRoomReply(`[一起听:${invite.id}:退出]`,'s');assert.equal(room.getListeningRoom(),null);assert.equal(intervals.size,0);});
check('only one active room; failed cross-chat invite does not replace it',()=>{room.inviteListeningRoom('s','a');assert.throws(()=>room.inviteGroupListeningRoom('g'));assert.equal(room.getListeningRoom().sessionId,'s');room.leaveListeningRoom('s');});
check('raw response metadata stripping has no invitation side effects',()=>{assert.equal(room.stripListeningRoomMarkers('hi[一起听邀请:雨|歌手][一起听:abc:接受]'),'hi');assert.equal(room.getListeningRoom(),null);});
check('deleted session stops accounting on next tick',()=>{const invite=room.inviteListeningRoom('s','a');room.applyListeningRoomReply(`[一起听:${invite.id}:接受]`,'s');sessions=sessions.filter(s=>s.id!=='s');[...intervals.values()][0]();assert.equal(intervals.size,0);assert.equal(room.getListeningRoom(),null);});
(async()=>{
  sessions=[{id:'g',isGroup:true,participantIds:['a','b']}];
  audio.currentTrack.coverUrl='https://example.com/cover.jpg';
  room.applyListeningRoomReply('[一起听邀请]','g','a');
  const roleInvite=room.getListeningRoom();assert.equal(roleInvite.userJoined,false);assert.equal(intervals.size,0);
  await room.respondToListeningInvitation(roleInvite.id,'g',true);
  assert.equal(room.getListeningRoom().userJoined,true);assert.equal(room.getListeningRoom().status,'joined');assert.equal(intervals.size,1);
  room.exitListeningRoom('g');assert.equal(intervals.size,0);
  console.log('PASS character-originated group invitation waits for user consent');checks++;
  assert.equal(load('lib/listen-together.ts',deps).getListeningRoom(),null);
  console.log('PASS reload cannot revive an expired active room');checks++;

  const active=room.inviteGroupListeningRoom('g');
  const groupSource=fs.readFileSync('lib/group-chat-engine.ts','utf8');
  const groupAst=ts.createSourceFile('group.ts',groupSource,ts.ScriptTarget.Latest,true);
  const builder=groupAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='buildGroupChatPromptMessages');
  const promptContext={exports:{},Date,console,Map,Promise,ChatEngineError:Error,groupListeningRoomPrompt:room.groupListeningRoomPrompt,
    loadCharacters:()=>[{id:'a',name:'甲'}],loadBindingConfig:()=>({}),resolveBinding:()=>({apiConfigId:'api',presetId:'old',worldBookIds:[]}),loadApiConfigs:()=>[{id:'api'}],loadPresets:()=>[{id:'old',prompts:[],prompt_order:[]}],loadRegexes:()=>[],resolveUserIdentity:()=>({name:'用户'}),loadMemoryConfig:()=>({}),loadWorldBooks:()=>[],prepareShortTermContext:()=>({wbActivationContext:{}}),loadCoreMemories:async()=>[],retrieveMemoriesForPrompt:async()=>[],getLatestCharacterStateValues:()=>[],getEnabledTools:()=>[],nativeToolProtocolForConfig:()=>null,prepareGroupShortTermContext:()=>({truncatedHistory:[],wbActivationContext:{},unifiedRecentItems:[]}),applyVisionImagePromptLimit:()=>[],loadCustomStickers:()=>[],isNeteaseConfigured:()=>false,runChatPluginTransform:async()=>({}),loadChatAppSettings:()=>({}),getStatusRegionConfig:()=>({}),assembleGroupPromptPayload:()=>[{role:'system',content:'old preset without any application macros'}],appendEmptyGenerateGuardMessage:()=>{}};
  for(const name of ['buildCharacterTimeContext','buildGroupTimeContext','getPromptTimestampOptionsForTimeContext'])promptContext[name]=()=>({});
  for(const name of ['formatCoreMemories','formatLongTermMemories','buildChatCalendarContext','getCurrentCalendarScheduleForPrompt','getCustomStickerExample','buildMusicLocalMacro','buildMusicCloudMacro','buildChatPluginPromptFragments','formatCustomAppChatDirectivesForPrompt','buildScreenEffectPromptHint','formatToolsForPrompt','formatGroupToolsForPrompt','buildChatBilingualInstruction','buildOfflineBilingualInstruction','buildGroupRosterMacro','resolveStatusRegionSection','resolveStatusRegionExampleLine','resolveStatusRegionComposition','resolveStatusRegionFullExample'])promptContext[name]=()=>'';
  promptContext.annotateGroupHistory=()=>[];promptContext.resolveVisionImagePromptLimit=()=>20;
  vm.runInNewContext(ts.transpileModule(builder.getText(groupAst)+'\nexports.build=buildGroupChatPromptMessages;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,promptContext);
  const groupPrompt=await promptContext.exports.build(sessions[0],[]);
  assert.equal(groupPrompt.llmMessages.filter(m=>m.content.includes(active.id)).length,1);
  const offlinePrompt=await promptContext.exports.build(sessions[0],[],{appTags:['group_chat','offline']});assert.equal(offlinePrompt.llmMessages.some(m=>m.content.includes(active.id)),false);
  const otherAppPrompt=await promptContext.exports.build(sessions[0],[],{appTags:['custom_task']});assert.equal(otherAppPrompt.llmMessages.some(m=>m.content.includes(active.id)),false);
  room.exitListeningRoom('g');console.log('PASS actual group prompt builder supports old presets without macros, excluding offline/custom app tasks');checks++;
  let generatingOther=true, dispatches=0;
  let fakeRoom={id:'queued',sessionId:'g',status:'invited'};
  const roomListeners=new Set();
  const queued=load('lib/listening-reply.ts',{'./chat-storage':storage,'./listen-together':{getListeningRoom:()=>fakeRoom,subscribeListeningRoom:fn=>{roomListeners.add(fn);return ()=>roomListeners.delete(fn);}},'./follow-up-service':{isBackgroundReplyGenerating:()=>generatingOther,requestBackgroundGroupListeningReply:async()=>{dispatches++;}}});
  const waiting=queued.replyToListeningInvitation('g');await Promise.resolve();await Promise.resolve();
  await queued.replyToListeningInvitation('g');assert.equal(dispatches,0);
  generatingOther=false;events.dispatchEvent(new CE('followup-fired',{detail:{sessionId:'g'}}));await waiting;assert.equal(dispatches,1);assert.equal(roomListeners.size,0);
  console.log('PASS invitation waits for an existing background reply and dispatches only once');checks++;
  generatingOther=true;fakeRoom={id:'cancel-queued',sessionId:'g',status:'invited'};
  const cancelledWait=queued.replyToListeningInvitation('g');await Promise.resolve();await Promise.resolve();fakeRoom=null;for(const listener of roomListeners)listener();await cancelledWait;assert.equal(dispatches,1);assert.equal(roomListeners.size,0);
  console.log('PASS cancelled queued invitation removes listeners and never calls model');checks++;
  const callbackSaves=[];let finish;
  const wait=new Promise(resolve=>{finish=resolve;});
  const pending=new Set(),generating=new Set(),cancelled=new Set();
  // Execute the actual service function, isolating its existing generation owner and model boundary.
  const source=fs.readFileSync('lib/follow-up-service.ts','utf8');
  const ast=ts.createSourceFile('service.ts',source,ts.ScriptTarget.Latest,true);
  const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='requestBackgroundGroupListeningReply');
  const sandbox={exports:{},require:id=>{assert.equal(id,'./group-chat-engine');return {generateGroupChatCompletion:async(session,history,callbacks)=>{await wait;await callbacks.onTextPart('first',{characterId:'a',characterName:'甲'},{responseBatchId:'batch'});return [{characterId:'b',characterName:'乙',responseText:'last'}];}};},backgroundReplyFiringSet:pending,backgroundGeneratingSessions:generating,cancelledBackgroundSessions:cancelled,loadChatSessions:()=>sessions,loadChatMessages:()=>[],isBackgroundGenerationCancelled:()=>false,parseAndSaveResponse:async(text,id,count,follow,history,options)=>{callbackSaves.push({text,...options});return {newCount:count+1};},window:events,CustomEvent:CE};
  vm.runInNewContext(ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,sandbox);
  const first=sandbox.exports.requestBackgroundGroupListeningReply('g');
  await sandbox.exports.requestBackgroundGroupListeningReply('g');
  assert.equal(pending.size,1);assert.equal(generating.size,1);finish();await first;
  assert.equal(callbackSaves.length,2);assert.equal(callbackSaves[0].senderCharacterId,'a');assert.equal(callbackSaves[0].responseBatchId,'batch');assert.equal(callbackSaves[1].senderCharacterId,'b');assert.equal(pending.size,0);assert.equal(generating.size,0);
  console.log('PASS background group reply keeps actor/batch identity and one shared generation owner');checks++;
  console.log(`${checks} listening adaptation checks passed`);
})().catch(error=>{console.error(error);process.exitCode=1;});
