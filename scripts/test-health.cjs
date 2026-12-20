const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const storage = new Map();
const events = new EventTarget();

function load(file, deps = {}) {
  const target = { exports: {} };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    module: target,
    exports: target.exports,
    require: id => {
      if (!(id in deps)) throw Error('Unexpected dependency: ' + id);
      return deps[id];
    },
    window: events, Event, AbortController, Date, crypto: webcrypto, console,
  });
  return target.exports;
}

const kv = {
  registerKvMigration() {},
  isKvHydrated: () => true,
  kvGet: key => storage.get(key),
  kvSet: (key, value) => storage.set(key, value),
};
const calendar = load('lib/calendar-utils.ts');
const periods = load('lib/menstrual-storage.ts', { './calendar-utils': calendar, './kv-db': kv });
const living = load('lib/living-store.ts', { './living-modules': load('lib/living-modules.ts'), './calendar-utils': calendar, './kv-db': kv });
let device = null;
const xiaomiBridge = load('lib/mi-health.ts');
const health = load('lib/health-store.ts', {
  './calendar-utils': calendar, './living-store': living, './menstrual-storage': periods,
  './perception/bridge': { hasHealthPermission: () => Boolean(device), readSleep: () => device },
});
const apiCalls = [];
let rejectNext = false;
const coach = load('lib/health-coach.ts', {
  './health-store': health, './living-store': living, './settings-storage': {}, './tts-service': {},
  './custom-app-host-api': {
    generateCustomAppText: async (_app, request) => {
      apiCalls.push(request);
      if (rejectNext) throw Error('mock offline');
      return { text: request.instruction.includes('定期关心') ? '休息一下也很好。' : JSON.stringify({ text: '试试深蹲。', plan: {
        title: '下肢', date: living.today(), exercises: [{ name: '深蹲', sets: 3, reps: '8-10' }],
      } }) };
    },
  },
});

const snapshot = () => health.healthData();
const date = living.today(), prior = health.dayOffset(date, -1);
const now = Date.now();

async function main() {
  assert.equal(health.sleepMinutes(date, '23:30', '07:15'), 465);
  assert.throws(() => health.sleepMinutes(date, '25:30', '07:15'));
  assert.throws(() => health.sleepMinutes(date, '07:15', '07:15'));
  assert.equal(health.validDay('2026-02-30'), false);
  const sleep = { id: 'sleep-1', date, kind: 'sleep', start: '23:30', end: '07:15', minutes: 465, feeling: '舒适', note: '私密备注', updatedAt: new Date(now).toISOString() };
  device = { minutes: 451, startAt: now - 451 * 60000, endAt: now };
  assert.equal(health.sleepOn(snapshot(), date, device).minutes, 451);
  health.saveHealthRecord(sleep);
  assert.equal(health.sleepOn(snapshot(), date, device).minutes, 465);
  assert.throws(() => health.saveHealthRecord({ ...sleep, id: 'duplicate' }));
  assert.equal(snapshot().records.length, 1);
  const start = health.dayOffset(prior, -3);
  periods.saveManualPeriod({ id: 'history', startDate: start, endDate: prior, flow: '中', symptoms: '隐私周期备注' });
  assert.equal(periods.loadMenstrualRecords()[0].symptoms, '隐私周期备注');
  assert.throws(() => periods.saveManualPeriod({ startDate: start, endDate: start, flow: '', symptoms: '' }));
  periods.saveManualPeriod({ startDate: date, endDate: '', flow: '少', symptoms: '酸' });
  assert.equal(periods.loadMenstrualConfig().currentPeriodStartDate, date);
  periods.finishCurrentPeriod(date);
  assert.equal(periods.loadMenstrualConfig().currentPeriodStartDate, null);
  assert.equal(periods.loadMenstrualRecords()[0].symptoms, '酸');
  console.log('PASS cross-midnight sleep, device/manual precedence, duplicate protection and shared period editing');

  const ownerOnly = { ...snapshot(), records: [], settings: { ...snapshot().settings,
    displayDeviceSource: 'xiaomi', grants: { tester: ['sleep', 'activity'] }, regularChat: { tester: true } } };
  const xiaomiWorkout = { date, start: date + 'T06:30:00+08:00', minutes: 0 };
  const miState = xiaomiBridge.parseMiHealthState(JSON.stringify({
    phase: 'SYNCED', connected: true, busy: false, error: null, secret: 'fixture-must-not-cross',
    snapshot: { schemaVersion: 1, source: 'xiaomi', date, syncedAt: now, steps: 0, extra: 'fixture-must-not-cross',
      sleep: { date, start: prior + 'T23:00:00+08:00', end: date + 'T07:15:00+08:00', minutes: null },
      workouts: [xiaomiWorkout, xiaomiWorkout, { ...xiaomiWorkout, date: prior }], workoutsTruncated: false },
  }));
  assert.equal(miState.snapshot.workouts.length, 1);
  assert.equal(miState.snapshot.workouts[0].minutes, 0);
  assert.equal(JSON.stringify(miState).includes('fixture-must-not-cross'), false);
  assert.equal(health.ownerActivityTotals(ownerOnly, date, miState.snapshot).steps, 0);
  assert.equal(health.ownerActivityTotals(ownerOnly, prior, miState.snapshot).steps, undefined);
  assert.equal(health.ownerActivityTotals(ownerOnly, date, { ...miState.snapshot, steps: null }).steps, undefined);
  const manualZero = { ...ownerOnly, records: [{ kind: 'activity', date, steps: 0 }] };
  assert.equal(health.ownerActivityTotals(manualZero, date, { ...miState.snapshot, steps: 10 }).steps, 0);
  assert.equal(health.ownerSleepOn(ownerOnly, date, device, miState.snapshot).minutes, undefined);
  assert.equal(health.ownerSleepOn(ownerOnly, date, device, miState.snapshot).source, '小米运动健康');
  assert.equal(health.ownerSleepOn(snapshot(), date, device, miState.snapshot).source, '手动记录');
  assert.equal(health.ownerSleepOn(ownerOnly, date, device).source, 'Health Connect');
  assert.equal(health.healthSnapshot(ownerOnly, 'tester').some(row => /小米|0 步/.test(row.value)), false);
  assert.equal(xiaomiBridge.parseMiHealthState('{}'), null);
  assert.equal(xiaomiBridge.parseMiHealthState(JSON.stringify({ ...miState, connected: false })).snapshot, null);
  assert.equal(snapshot().records.length, 1);
  console.log('PASS Xiaomi source dates, zero/missing values, precedence, deduplication and role isolation');


  const plan = { title: '下肢', date, exercises: [{ name: '深蹲', sets: 3, reps: '8-10' }] };
  assert.throws(() => health.validatePlan({ ...plan, exercises: [{ name: '深蹲', sets: 1, reps: '12-8' }] }));
  health.savePlan(plan);
  health.savePlan({ ...plan, title: '改为明天', date: health.dayOffset(date, 1) }, date);
  assert.equal(snapshot().plans.length, 1);
  health.startTraining(plan, now);
  const id = snapshot().session.id;
  assert.throws(() => health.startTraining(plan, now));
  health.updateTraining(id, session => { session.exercises[0].sets[0].weight = 30; session.exercises[0].sets[0].done = true; session.restUntil = now + 90000; });
  health.pauseTraining(id, now + 30000);
  assert.equal(health.trainingElapsed(snapshot().session, now + 90000), 30000);
  assert.equal(snapshot().session.restRemaining, 60000);
  health.pauseTraining(id, now + 90000);
  health.finishTraining(id, now + 120000);
  health.finishTraining(id, now + 300000);
  assert.equal(snapshot().logs.length, 1);
  assert.equal(snapshot().logs[0].minutes, 1);
  assert.equal(health.completedSets(snapshot().logs[0]), 1);
  assert.equal(health.healthCalendarEntries(snapshot(), date).length, 2);
  console.log('PASS editable plans, timer/rest pause and resume, idempotent finish and shared calendar projections');

  health.saveHealthRecord({ id: 'breakfast', date, kind: 'food', meal: '早餐', calories: 440, protein: 21.5, note: '早餐的私密文字', updatedAt: sleep.updatedAt });
  health.saveHealthRecord({ id: 'lunch', date, kind: 'food', meal: '午餐', calories: 560, note: '午餐的私密文字', updatedAt: sleep.updatedAt });
  assert.equal(health.healthSnapshot(snapshot(), 'role').length, 0);
  health.changeHealth(data => {
    data.settings.characterId = 'role';
    data.settings.grants.role = ['sleep', 'food'];
    data.settings.regularChat.role = true;
  });
  const context = health.regularChatHealthContext('role');
  assert.match(context, /7h 45m/);
  assert.match(context, /蛋白质 21.5g（部分已填）/);
  assert.doesNotMatch(context, /私密|生理周期|训练/);
  await coach.askCoach('role', 'plan');
  const draft = snapshot().threads.role[0].plan;
  assert.equal(draft.exercises[0].reps, '8–10');
  assert.equal(snapshot().plans.length, 1);
  assert.ok(snapshot().readAt.role);
  rejectNext = true;
  await assert.rejects(coach.askCoach('role', 'chat'), /mock offline/);
  assert.equal(snapshot().threads.role.length, 1);
  rejectNext = false;
  health.changeHealth(data => {
    data.contextSince = { role: new Date(Date.now() + 500).toISOString() };
    data.settings.grants.role = ['food'];
  });
  await coach.askCoach('role', 'plan');
  assert.doesNotMatch(apiCalls.at(-1).instruction, /7h 45m/);
  assert.equal(apiCalls.at(-1).messages.length, 0);
  health.changeHealth(data => {
    data.settings.grants.role = ['sleep'];
    data.settings.proactiveSince = new Date(now - 1000).toISOString();
  });
  assert.equal(await coach.coachCheckIn(living.loadLiving(), date, '19:00', now + 2000), true);
  assert.equal(await coach.coachCheckIn(living.loadLiving(), date, '19:00', now + 3 * 3600000), false);
  health.changeHealth(data => {
    data.settings.grants.role = ['activity', 'sleep'];
    data.settings.regularChat.role = true;
  });
  assert.notEqual(health.readChatActivity('role'), null);
  assert.doesNotMatch(health.readChatActivity('role'), /睡眠/);
  assert.equal(health.readChatActivity('other'), null);
  health.changeHealth(data => { data.settings.regularChat.role = false; });
  assert.equal(health.readChatActivity('role'), null);
  console.log('PASS nutrition partial totals in authorized briefs, revocation, provider failure and proactive deduplication');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
