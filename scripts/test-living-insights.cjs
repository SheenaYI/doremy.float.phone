const fs=require('fs'),vm=require('vm'),ts=require('typescript'),assert=require('assert/strict');
process.env.TZ='Asia/Shanghai';
const local=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function load(file,deps){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:n=>{if(n in deps)return deps[n];throw Error(n)},Date,Map,Set,console,window:{dispatchEvent(){}},Event,crypto:require('crypto').webcrypto});return module.exports;}
let raw=null;const modules=load('lib/living-modules.ts',{}),store=load('lib/living-store.ts',{'./living-modules':modules,'./kv-db':{registerKvMigration(){},kvGet:()=>raw,kvSet:(_k,v)=>raw=v,isKvHydrated:()=>true},'./calendar-utils':{formatIsoDate:local}});
const insights=load('lib/living-insights.ts',{'./living-store':store,'./calendar-utils':{formatIsoDate:local}});
const at=s=>new Date(s+'+08:00').getTime(),now=at('2026-12-03T18:00:00');
let d=store.loadLiving();let empty=insights.livingInsights(d,now);assert.equal(empty.weeklyMs,0);assert.equal(empty.weeklyEarned,0);assert.equal(empty.activity.reduce((s,p)=>s+p.value,0),0);assert.equal(empty.companion.length,7);assert.equal(empty.activity.length,56);
const session={id:'cross',status:'ended',start:at('2026-12-02T23:30:00'),lastResume:at('2026-12-02T23:30:00'),end:at('2026-12-03T00:30:00'),elapsed:3600000,messages:[],intervals:[{start:at('2026-12-02T23:30:00'),end:at('2026-12-03T00:30:00')} ]};d.sessions.push(session);const assigned=insights.livingSessionDays(session,now);assert.equal(assigned.get('2026-12-02'),1800000);assert.equal(assigned.get('2026-12-03'),1800000);
const paused={...session,id:'pause',status:'paused',elapsed:1200000,intervals:[{start:at('2026-12-03T08:00:00'),end:at('2026-12-03T08:10:00')},{start:at('2026-12-03T08:30:00'),end:at('2026-12-03T08:40:00')}]};d.sessions.push(paused);assert.equal(insights.livingSessionDays(paused,now).get('2026-12-03'),1200000);
d.ledger=[{id:'earned',amount:20,at:'2026-12-01T01:00:00+08:00'},{id:'spent',amount:-8,at:'2026-12-03T10:00:00+08:00'},{id:'old',amount:99,at:'2026-11-29T10:00:00+08:00'},{id:'future',amount:500,at:'2026-12-04T10:00:00+08:00'}];
d.items=[{id:'daily',kind:'task',title:'阅读',date:'2026-12-01',createdAt:'2026-12-01T10:00:00+08:00',status:'open',repeat:'daily',checks:['2026-12-03']},{id:'weekly',kind:'task',title:'周一整理',date:'2026-11-30',createdAt:'2026-11-30T10:00:00+08:00',status:'open',repeat:'weekly',checks:[]},{id:'future',kind:'task',title:'未来事项',date:'2026-12-10',createdAt:'2026-12-04T10:00:00+08:00',status:'open',checks:[]}];
const before=JSON.stringify(d),stats=insights.livingInsights(d,now);assert.equal(stats.weeklyMs,4800000);assert.equal(stats.weeklyEarned,20);assert.equal(insights.livingTasksOn(d,'2026-12-03').length,1);assert.equal(insights.livingTaskDone(d.items[0],'2026-12-03'),true);assert.equal(JSON.stringify(d),before);assert.equal(stats.activity.find(p=>p.label==='2026-12-03').value,3);assert.equal(stats.companion.find(p=>p.label==='2026-12-03').value,50);
raw=JSON.stringify({...d,settings:{...d.settings,cards:d.settings.cards.filter(c=>c.id!=='footprint')}});const restored=store.loadLiving();assert.equal(restored.settings.cards.find(c=>c.id==='footprint').hidden,true);assert.equal(restored.ledger.length,4);assert.equal(restored.settings.display.style,'ecg');
let supported=false,pins=[],pushes=[],profiles=[{id:'user-private',template:'my original template',name:'原组件'}];
const native=load('lib/living-native-widget.ts',{'./living-store':store,'./living-insights':insights,'./widget/storage':{loadWidgetProfiles:()=>profiles,saveWidgetProfile:p=>{const i=profiles.findIndex(x=>x.id===p.id);if(i<0)profiles.push(p);else profiles[i]=p;}},'./widget/bridge':{hasWidgetBridge:()=>supported,syncWidgetProfileCatalog:()=>true,pushWidgetProfileHtml:(...args)=>{pushes.push(args);return true;},requestPinWidgetProfile:id=>{pins.push(id);return true;}}});
assert.throws(()=>native.pinLivingNativeWidget('task'));assert.equal(profiles.length,1);supported=true;native.pinLivingNativeWidget('task');assert.equal(pins[0],'living_v2_task');assert.equal(profiles[0].template,'my original template');assert.equal(profiles.length,2);assert.equal(pushes.length,1);
const html=native.renderLivingNativeWidget({...d,items:[{...d.items[0],title:'<script>alert(1)</script>{{text}}'},{id:'private',kind:'medicine',title:'健康私密内容',checks:[]}]},'task',now);assert.ok(!html.includes('<script>'));assert.ok(!html.includes('健康私密内容'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('&#123;&#123;text&#125;&#125;'));
console.log('PASS real zero states, local midnight attribution, paused intervals, weekly earnings, recurrence, immutable projection, optional-card compatibility and native profile isolation/escaping');

const reminders=load('lib/living-reminders.ts',{'./living-store':store});
const privateData={...d,settings:{...d.settings,privateKeepsakes:true,reminderTime:'09:00',reminderKinds:['anniversary','medicine','period']},items:[
 {id:'a',kind:'anniversary',title:'private anniversary',date:'2026-12-03',status:'open',checks:[]},
 {id:'med',kind:'medicine',title:'private medicine',date:'2026-12-03',status:'open',checks:[],remindAt:'10:30'},
 {id:'gift',kind:'gift',title:'private gift',checks:[]},
 {id:'history',kind:'space',link:'anniversary:a',checks:[]},
]};
const projection=store.livingPublicView(privateData);
assert.equal(projection.items.length,1);
assert.equal(privateData.items.length,4);
assert.equal(reminders.livingRemindersDue(privateData,'2026-12-03','08:59','2026-12-03').length,0);
const due=reminders.livingRemindersDue(privateData,'2026-12-03','10:00','2026-12-03');
assert.equal(due.length,2);
assert.ok(!JSON.stringify(due).includes('private'));
assert.equal(reminders.livingRemindersDue(privateData,'2026-12-03','10:30').length,2);
assert.ok(!native.renderLivingNativeWidget(privateData,'anniversary',now).includes('private anniversary'));
console.log('PASS timed reminders, generic sensitive notices, protected cards and widget projection without rewriting records');

assert.equal(reminders.isLivingQuiet({quietHoursEnabled:true,quietFrom:'22:00',quietTo:'08:00'},'00:15'),true);
assert.equal(reminders.isLivingQuiet({quietHoursEnabled:true,quietFrom:'22:00',quietTo:'08:00'},'08:00'),false);
const costBefore=store.lifeBalance(store.loadLiving());
const linked=store.addLifeItem({kind:'task',title:'共同事项',date:store.today(),status:'open',note:'',points:0});
const linkedWish=store.addLifeItem({kind:'wish',title:'测试心愿',date:store.today(),condition:'task',conditionTaskId:linked.id,status:'open',note:'',points:200});
assert.throws(()=>store.redeemLife(linkedWish.id),/请先完成关联事项/);
store.toggleLifeTask(linked.id);
store.redeemLife(linkedWish.id);
assert.equal(store.lifeBalance(store.loadLiving()),costBefore);
assert.throws(()=>store.redeemLife(linkedWish.id));
console.log('PASS overnight quiet hours and no debit for completed task condition');
