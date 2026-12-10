#!/usr/bin/env node
/* doris.focus.companion 新功能链路 · 逻辑层冒烟测试
 * 从 index.html 主脚本按名抽取函数，在 vm 沙箱里配桩跑断言矩阵。 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// 用法: node scripts/test-focus-companion-logic.mjs [repoRoot=过程根目录]
// 验证内置「角色陪伴专注」新功能链路的纯逻辑：壁纸闸门/审批解析/通行证回收/查岗调度/闹钟兜底/催促节奏。
import { fileURLToPath } from 'node:url';
const ROOT = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'custom-apps/focus-companion/index.html'), 'utf8');
const main = html.match(/<script[^>]*>([\s\S]*?)<\/script>/g).map(s => s.replace(/<\/?script[^>]*>/g, '')).sort((a, b) => b.length - a.length)[0];

function extractFn(name) {
  const key = name.includes('(') ? name : ('function ' + name + '(');
  let i = main.indexOf(key);
  if (i < 0) {
    const ck = 'const ' + name + ' = ';
    const ci = main.indexOf(ck);
    if (ci < 0) throw new Error('找不到函数: ' + name);
    const semi = main.indexOf(';', ci);
    return main.slice(ci, semi + 1);
  }
  if (i >= 6 && main.slice(i - 6, i) === 'async ') i -= 6;
  let d = main.indexOf('{', i), depth = 0, j = d;
  for (; j < main.length; j++) {
    if (main[j] === '{') depth++;
    else if (main[j] === '}') { depth--; if (!depth) break; }
  }
  return main.slice(i, j + 1);
}

const FN = ['cfg', 'sdk', 'pad2', 'fmtDur', 'canGenWall', 'wallMode', 'wlParseVerdict',
  'activeWlPasses', 'wlTrust', 'wlTrustAdd', 'scheduleWlCheckin', 'cancelWlCheckinNative',
  'scheduleAlarm', 'scheduleMorning', 'bookSystemAlarm', 'bookSystemAlarmForAppt',
  'apptTimesOf', 'apptAdvance', 'apptGap', 'apptMaxNudge', 'sessionEndAt', 'dkey', 'lockDraftTimes', 'finishFocusWithoutQuiz', 'reviewWithoutQuiz', 'afterReview', 'settleFocusCredit', 'coinRate', 'coinBonus', 'coinBal', 'coinAdd',
  'addWishProgress', 'wishAll', 'wishOf', 'wishGain', 'wishEntries', 'wishReady', 'wishNeedOf', 'wishNeedMin', 'wishMinText',
  'focusPlanSnapshot', 'pendingFocusPlan', 'syncNextFocusPlan', 'restoreNextFocusPlan', 'indexFocusSession', 'saveSession', 'initDraft',
  'focusSessionForInvite', 'legacyInviteCoinCredit', 'canBackfillFocusSession', 'overlappingFocusSession', 'backfillFocusSession'];
const src = 'let reviewBusy = false; let sessTimer = null;\n' + FN.map(extractFn).join('\n\n');

const TASKS = [], ALARMS = [], DBU = [], TL = [], TOASTS = [];
let SETTINGS_SAVED = 0;
const sandbox = {
  T: { WLP: 'wl_passes', ALARM: 'alarms', SESSION: 'sessions' },
  clamp: (n, a, b) => Math.max(a, Math.min(b, n)),
  S: { settings: {}, wlPasses: [], session: null, chars: [{ id: 'c1', name: '小满' }] },
  API: {
    tasks: { schedule: async o => { TASKS.push(o); return { ok: true }; } },
    device: { alarmSet: async o => { ALARMS.push(o); return { ok: true }; }, dndSet: async o => ({ ok: true, on: o.on }), notify: async o => ({ ok: true }) }
  },
  DB: { update: async (t, id, d) => { DBU.push([t, id, d]); return { id }; }, list: async () => [], create: async () => ({ id: 'new1' }) },
  saveSettings: async () => { SETTINGS_SAVED++; return true; },
  syncTimeline: async (cid, txt, kind) => { TL.push([cid, String(txt).slice(0, 60), kind]); },
  charById: id => sandbox.S.chars.find(c => c.id === id) || null,
  anyCharId: () => 'c1',
  charName: id => { const c = sandbox.S.chars.find(x => x.id === id); return c ? c.name : '角色'; },
  pickOneChar: ids => (ids && ids[0]) || 'c1',
  toast: t => TOASTS.push(String(t)),
  render: () => {}, openSheet: () => {}, closeSheet: () => {}, notify: () => {},
  console, Date, JSON, Math, Promise, setTimeout, clearTimeout
};
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'extracted.js' });

let pass = 0, fail = 0;
function T(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? '  → ' + detail : '')); }
  else { fail++; console.log('  ❌ ' + name + (detail ? '  → ' + detail : '')); }
}
const run = code => vm.runInContext(code, sandbox);

console.log('== 1. 壁纸生图闸门 canGenWall / wallMode ==');
run(`S.settings = { wallGenOff: false, customWallUse: false, wallGenWithCustom: false }`);
T('无自定义壁纸 + 生成开 → 允许生图', run(`canGenWall()`) === true);
run(`S.settings.wallGenOff = true`);
T('总开关关 → 不生图', run(`canGenWall()`) === false, 'wallMode=' + run(`wallMode()`));
run(`S.settings = { wallGenOff: false, customWallUse: true, wallGenWithCustom: false }`);
T('用自定义壁纸（默认） → 暂停生图', run(`canGenWall()`) === false, 'wallMode=' + run(`wallMode()`));
run(`S.settings.wallGenWithCustom = true`);
T('AI+我的壁纸 → 允许生图', run(`canGenWall()`) === true, 'wallMode=' + run(`wallMode()`));

console.log('== 2. 白名单审批解析 wlParseVerdict ==');
T('纯 JSON', (() => { const v = run(`wlParseVerdict(JSON.stringify({decision:'approve',grantedMinutes:15,conditions:'',reply:'准了'}))`); return v && v.decision === 'approve' && v.grantedMinutes === 15; })());
T('带 ```json 围栏', (() => { const v = run("wlParseVerdict('```json\\n{\"decision\":\"counter\",\"grantedMinutes\":10}\\n```')"); return v && v.decision === 'counter'; })());
T('带前缀废话', (() => { const v = run(`wlParseVerdict('我的批复如下：{"decision":"reject","grantedMinutes":0,"reply":"不行"}')`); return v && v.decision === 'reject'; })());
T('无效输出 → null', run(`wlParseVerdict('我觉得可以吧')`) === null);

console.log('== 3. 通行证到期回收 activeWlPasses ==');
run(`S.settings.wlTrust = 0; S.wlPasses = [
  { id:'p1', dbId:'db_p1', app:'欧路词典', status:'active', expireAt: Date.now() - 1000, uses: 0 },
  { id:'p2', dbId:'db_p2', app:'地图', status:'active', expireAt: Date.now() + 600000, uses: 1 }
]`);
(async () => {
const act = run(`activeWlPasses()`);
await new Promise(r => setTimeout(r, 40));
T('过期通行证被回收', act.length === 1 && act[0].id === 'p2');
T('到期状态写库', DBU.length === 1 && DBU[0][1] === 'db_p1', DBU.length ? ('DB.update → ' + DBU[0][1]) : 'DBU空');
T('按时回收信任分 +5', sandbox.S.settings.wlTrust === 5);
T('回收留痕进时间线', TL.some(x => x[2] === 'wl_trust' && /欧路词典/.test(x[1])));

console.log('== 4. 查岗随机调度 scheduleWlCheckin ==');
TASKS.length = 0;
await run(`S.settings.wlCheckin = null; scheduleWlCheckin(S.wlPasses[1])`);
await new Promise(r => setTimeout(r, 40));
const chk = sandbox.S.settings.wlCheckin;
T('生成查岗计划（10 分钟时限）', chk && chk.passId === 'p2' && chk.deadlineAt - chk.at === 10 * 60000 && chk.deadlineAt - chk.at === 10 * 60000);
T('宿主任务已排（focus_wlchk_*）', TASKS.some(t => String(t.id).startsWith('focus_wlchk_')));
const chkTask = TASKS.find(t => String(t.id).startsWith('focus_wlchk_'));
T('查岗通知走系统通知栏（shell.notify）', chkTask && chkTask.actions.some(a => a.type === 'shell.notify'));
T('查岗时刻落在通行证窗口内', chkTask && chkTask.delayMs >= 60000 && (Date.now() + chkTask.delayMs) <= sandbox.S.wlPasses[1].expireAt);
run(`S.settings.wlCheckin = null; scheduleWlCheckin({ id:'x', status:'rejected' })`);
T('非 active 通行证不排查岗', !sandbox.S.settings.wlCheckin);

console.log('== 5. 系统闹钟兜底 scheduleAlarm / scheduleMorning ==');
ALARMS.length = 0; TASKS.length = 0;
run(`scheduleAlarm({ time: '07:30', charId: 'c1' })`).then(() => {}).catch(() => {});

  TASKS.length = 0; ALARMS.length = 0;
  await run(`scheduleAlarm({ time: '07:30', charId: 'c1' })`);
  await new Promise(r => setTimeout(r, 30));
  T('语音闹钟保存 → 立系统时钟闹钟 07:30', ALARMS.some(a => a.hour === 7 && a.minute === 30 && /叫你起床/.test(a.message)), JSON.stringify(ALARMS));
  const at = TASKS.find(t => String(t.id).startsWith('focus_alarm_'));
  T('叫早任务带 shell.notify（页面死了也能收）', at && at.actions.some(a => a.type === 'shell.notify'));
  TASKS.length = 0; ALARMS.length = 0;
  await run(`scheduleAlarm({ time: '08:00' }, true)`);
  T('boot 重排静默 → 不重复立系统闹钟', ALARMS.length === 0, 'ALARMS=' + JSON.stringify(ALARMS));
  ALARMS.length = 0; TASKS.length = 0;
  await run(`scheduleMorning({ time: '06:50', charId: 'c1', enabled: true })`);
  await new Promise(r => setTimeout(r, 30));
  T('晨间闭环 → 立系统闹钟 06:50', ALARMS.some(a => a.hour === 6 && a.minute === 50 && /晨间/.test(a.message)), JSON.stringify(ALARMS));
  const mt = TASKS.find(t => String(t.id) === 'focus_morning');
  T('晨间任务带 shell.notify', mt && mt.actions.some(a => a.type === 'shell.notify'));
  TASKS.length = 0; ALARMS.length = 0;
  await run(`scheduleMorning({ time: '06:50' }, true)`);
  T('晨间 boot 重排静默', ALARMS.length === 0);

  console.log('== 6. 预约催促节奏 apptTimesOf ==');
  run(`S.settings.apptAdvanceMin = 10; S.settings.apptGapMin = 5; S.settings.apptMaxNudge = 3;`);
  const times = run(`apptTimesOf({ startAt: 1000000 })`);
  T('默认 T-10 / T-5 / T-0 三次催促', times.length === 3 && times[2] === 1000000 && times[1] === 1000000 - 5 * 60000 && times[0] === 1000000 - 10 * 60000, JSON.stringify(times.map(t => (1000000 - t) / 60000)));

  console.log('== 7. 通行证签发 → 查岗联动（bookSystemAlarmForAppt 回归） ==');
  ALARMS.length = 0;
  await run(`bookSystemAlarmForAppt({ startAt: new Date('2026-11-21T07:30:00').getTime(), task: '背单词' })`);
  T('预约仍保留系统闹钟兜底（M2a 回归）', ALARMS.length === 1 && ALARMS[0].hour === 7 && /TA约你/.test(ALARMS[0].message), JSON.stringify(ALARMS[0]));

  console.log('== 8. 看守锁截止时间 ==');
  const lockEnd = run(`sessionEndAt({ startAt: 1000000, cycles: 2, focusMin: 25, breakMin: 5, phaseEndsAt: 1000000 + 25 * 60000, cycle: 1 })`);
  T('2 轮专注的截止 = 开始 + 2×25 分钟 + 1×5 分钟休息', lockEnd === 1000000 + 55 * 60000, String(lockEnd));
  const pausedEnd = run(`sessionEndAt({ startAt: 1000000, cycles: 2, focusMin: 25, breakMin: 5, phaseEndsAt: 1000000 + 40 * 60000, cycle: 2 })`);
  T('暂停顺延后至少覆盖当前阶段', pausedEnd >= 1000000 + 40 * 60000, String(pausedEnd));

  console.log('== 9. 定时锁机时间段 ==');
  run(`S.draft = {}; S.draft.lockDate = '2026-11-26'; S.draft.lockStart = '22:00'; S.draft.lockEnd = '23:00';`);
  const lock1 = run(`lockDraftTimes()`);
  T('同日 22:00→23:00 = 60 分钟', lock1 && lock1.endAt - lock1.startAt === 3600000, lock1 ? String((lock1.endAt - lock1.startAt) / 60000) : 'null');
  run(`S.draft.lockEnd = '06:00';`);
  const lock2 = run(`lockDraftTimes()`);
  T('跨夜 22:00→次日 06:00 = 480 分钟', lock2 && lock2.endAt - lock2.startAt === 8 * 3600000, lock2 ? String((lock2.endAt - lock2.startAt) / 60000) : 'null');

  const persistFocusSession = sandbox.saveSession;
  console.log('== 10. 跳过答题和答题通过使用同一套结算 ==');
  let sessionWrites = 0;
  let failSessionWrite = false;
  let confirmed = true;
  let gifts = 0;
  let classified = 0;
  Object.assign(sandbox, {
    confirmBox: async () => confirmed,
    ensureReview: () => (sandbox.S.review ??= {}),
    saveSession: async () => {
      if (failSessionWrite) throw new Error('fixture write failure');
      sessionWrites++;
    },
    addPublic: async () => {},
    go: view => { sandbox.S.view = view; },
    classifyWrong: async () => { classified++; },
    recordMistake: async () => { throw new Error('Skipped questions should never enter the mistake log'); },
    syncChatLine: async () => {},
    pGen: async () => '',
    createRewardGift: async () => { gifts++; return {}; },
    pushMsg: () => {},
    wishSay: () => {},
  });
  run(`S.settings = {
    coinRate: 1.5, coinBonus: 100, rewardEveryRounds: 1, wishNotice: false,
    wishes: [{ charId: 'c1', text: '去散步', gained: 0, need: 40, status: 'active' }]
  }; S.draft = {};
    S.session = { id: 'mixed', status: 'review', reviewEvery: 'focus', cycles: 2, cycle: 1,
      totalFocusSec: 20 * 60, plan: [] };
    S.review = { stage: 'quiz', questions: [{ q: '未答题', ok: false }] };`);
  confirmed = false;
  await run('finishFocusWithoutQuiz()');
  T('取消确认不改变奖励与时长', run('coinBal() === 0 && wishGain(wishOf("c1")) === 0 && S.session.status === "review"'));
  confirmed = true;
  await run('Promise.all([finishFocusWithoutQuiz(), finishFocusWithoutQuiz()])');
  T('跳过享受同等专注币与心愿分钟，重复点击只结算一次',
    run('coinBal() === 60 && wishGain(wishOf("c1")) === 20 && S.settings.coinLog.length === 1') && sessionWrites === 1);
  T('跳过首轮保留完成时长，继续休息与下一轮',
    run('S.session.totalFocusSec === 1200 && S.session.skippedReview && S.session.pendingBreak && S.review.moreRounds && S.view === "reward"'));
  T('跳过照常计入轮次奖励，未答题不进入错题本', gifts === 1 && classified === 0 && run('S.session.passedRounds === 1 && S.session.reviewQs.length === 0'));

  run(`Object.assign(S.session, { pendingBreak: false, cycle: 2, totalFocusSec: 40 * 60 }); S.review = null;`);
  await run('afterReview({ pass: true, right: 1, total: 1, questions: [{ ok: true, q: "已答题", type: "choice" }], answers: {} })');
  T('下一轮答题通过也只结算本轮新时长，币与心愿和跳过一致',
    run('coinBal() === 120 && wishGain(wishOf("c1")) === 40 && wishOf("c1").status === "ready" && S.session.status === "passed" && S.session.totalFocusSec === 2400') && gifts === 2 && classified === 1);

  run(`S.session = { id: 'retry', status: 'review', totalFocusSec: 10 * 60, plan: [] }; S.review = null;`);
  failSessionWrite = true;
  await run('finishFocusWithoutQuiz()');
  T('会话保存失败可重试', run('coinBal() === 150 && wishGain(wishOf("c1")) === 50 && S.session.status === "review"'));
  failSessionWrite = false;
  await run('finishFocusWithoutQuiz()');
  T('重试只补会话落库，专注币和心愿进度不重复增加',
    run('coinBal() === 150 && wishGain(wishOf("c1")) === 50 && S.settings.coinLog.length === 3 && S.session.status === "passed"') && gifts === 3);

  console.log('== 11. 下次专注只带入未完成任务 ==');
  sandbox.saveSession = persistFocusSession;
  run(`S.settings = { lastPlan: [{ content: '整理错题', est: 15 }, { content: '听写', est: 10 }] };
    S.sessions = [
      { dbId: 'older', startAt: 1, plan: [{ content: '整理错题', done: false }, { content: '听写', done: true }] },
      { dbId: 'latest', startAt: 2, plan: [{ content: '整理错题', est: 15, done: true }, { content: '听写', est: 10, done: false }] }
    ];
    S.session = null;`);
  await run('restoreNextFocusPlan()');
  run('initDraft()');
  T('旧数据恢复最近一次勾选，首页和下次编辑只保留未完成项',
    run('S.settings.lastPlanSessionId === "latest" && pendingFocusPlan().length === 1 && S.draft.plan.length === 1 && S.draft.plan[0].content === "听写"'));
  T('历史任务保留完成状态和内容', run('S.sessions[1].plan.length === 2 && S.sessions[1].plan[0].done'));

  run(`S.session = { id: 'active-plan', plan: [{ content: '同名', est: 10 }, { content: '同名', est: 20 }] };`);
  await run('syncNextFocusPlan(S.session, true)');
  await run('S.session.plan[0].done = true; saveSession(true)');
  T('保存当前任务时同步勾选，逐条保留同名的未完成项',
    run('pendingFocusPlan().length === 1 && pendingFocusPlan()[0].est === 20'));
  await run('S.session.plan[0].done = false; saveSession(true)');
  T('取消勾选后任务重新进入下次清单', run('pendingFocusPlan().length === 2'));
  await run('S.session.plan.forEach(task => { task.done = true; }); saveSession(true)');
  run('initDraft()');
  T('全部完成后新建专注是空白任务，旧清单不会回来',
    run('pendingFocusPlan().length === 0 && S.draft.plan.length === 1 && S.draft.plan[0].content === ""'));
  await run(`saveSession(true, { id: 'unrelated-appointment', plan: [{ content: '预约任务', done: false }] })`);
  T('预约会话不会覆盖手动专注的下次清单', run('S.settings.lastPlanSessionId === "active-plan" && pendingFocusPlan().length === 0'));

  console.log('== 12. 邀约计时台账及手动补记 ==');
  sandbox.DB.create = async () => ({ id: 'backfill-1' });
  run(`S.settings = { coinRate: 1, coinBonus: 20, rewardEveryRounds: 3,
      wishes: [{ charId: 'c1', text: '去散步', gained: 0, need: 300, status: 'active' }] };
    S.session = null; S.sessions = []; S.appts = []; S.draft = {};
    var at = Date.now() - 150 * 60000;
    var inv = { id: 'invite-1', charId: 'c1', task: '学习', acceptedAt: at };`);
  await run('backfillFocusSession({ inv, session: null, startAt: at, minutes: 125, cid: "c1", task: inv.task })');
  T('补记 125 分钟当场进入报告、心愿和专注币',
    run('S.sessions.length === 1 && S.sessions[0].totalFocusSec === 7500 && S.sessions[0].status === "passed" && coinBal() === 150 && wishGain(wishOf("c1")) === 125'));
  T('补记记录可由原邀约直接找到', run('focusSessionForInvite(inv) === S.sessions[0]'));
  let rejected = false;
  try { await run('backfillFocusSession({ session: null, startAt: at, minutes: 125, cid: "c1", task: "" })'); }
  catch { rejected = true; }
  T('重复补记同一时段被拦截', rejected && run('S.sessions.length === 1 && coinBal() === 150'));
  run(`var pending = { dbId: 'past-invite', startAt: at - 150 * 60000, status: 'review',
    date: dkey(new Date(at - 150 * 60000)), charIds: ['c1'], totalFocusSec: 7200,
    plan: [{ content: '整理笔记' }] };
    S.sessions.push(pending);
    var olderInvite = { id: 'old-invite', charId: 'c1', task: '整理笔记', acceptedAt: pending.startAt };`);
  T('旧邀约按时间、角色和任务定位原计时记录', run('focusSessionForInvite(olderInvite) === pending'));
  await run('backfillFocusSession({ inv: olderInvite, session: pending, startAt: pending.startAt, minutes: 120, cid: "c1", task: olderInvite.task })');
  T('已有待结算记录只补结算，时长和会话均不重复',
    run('S.sessions.length === 2 && pending.totalFocusSec === 7200 && coinBal() === 294 && wishGain(wishOf("c1")) === 245'));

  run(`var oldPaid = { id: 'legacy-skip', startAt: at - 300 * 60000, status: 'passed',
    skippedReview: true, totalFocusSec: 600, charIds: ['c1'], cycles: 1, plan: [{ content: '读书' }] };
    S.sessions.push(oldPaid);
    S.settings.coinLog.push({ receipt: 'focus-skip:legacy-skip', d: 10 });
    S.settings.coinBalance += 10;
    var oldPaidInvite = { id: 'old-paid-invite', charId: 'c1', task: '读书', acceptedAt: oldPaid.startAt };`);
  await run('backfillFocusSession({ inv: oldPaidInvite, session: oldPaid, startAt: oldPaid.startAt, minutes: 125, cid: "c1", task: oldPaidInvite.task })');
  T('补齐旧版跳过记录时会抵扣已发基础币，心愿补记实际时长',
    run('S.sessions.length === 3 && oldPaid.totalFocusSec === 7500 && coinBal() === 444 && wishGain(wishOf("c1")) === 370 && !canBackfillFocusSession(oldPaid)'));

  // 用户从首页发出的邀约走 sendFocusInvite，无需存在角色发来的邀约历史。
  sandbox.DB.create = async () => ({ id: 'outgoing-backfill' });
  run(`S.invites = [];
    S.sessions = [];
    S.session = null;
    S.settings = { coinRate: 1, coinBonus: 20, rewardEveryRounds: 3,
      wishes: [{ charId: 'c1', text: '去散步', gained: 0, need: 300, status: 'active' }] };`);
  await run('backfillFocusSession({ session: null, startAt: at, minutes: 125, cid: "c1", task: "首页发出的专注邀约" })');
  T('用户从首页主动发出的邀约没有来邀历史时，通用补记仍结算时长、心愿和币',
    run('S.invites.length === 0 && S.sessions[0].totalFocusSec === 7500 && S.sessions[0].status === "passed" && wishGain(wishOf("c1")) === 125 && coinBal() === 150'));

  console.log('\\n结果: PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})();
