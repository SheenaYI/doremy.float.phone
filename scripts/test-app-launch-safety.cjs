/* Offline failure/retry/concurrency checks. No network or real user databases. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let checks = 0;
function load(file, imports = {}, extra = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { exports, require: id => imports[id] ?? new Proxy({}, { get: () => () => undefined }), console: { warn() {}, log() {} }, setTimeout, clearTimeout, Map, Set, Date, Promise, Object, Error, ...extra }, { filename: file });
  return exports;
}
async function test(name, fn) { await fn(); checks++; console.log('PASS', name); }
function dexieFixture() {
  const reads = {}; let fail = false;
  class FakeDexie {
    constructor(name) { this.name = name; }
    version() { return { stores: definition => {
      for (const table of Object.keys(definition)) this[table] = {
        toArray: async () => { const key = this.name + '/' + table; reads[key] = (reads[key] || 0) + 1; await Promise.resolve(); if (fail) throw new Error('database temporarily unavailable'); return []; },
        count: async () => 0,
      };
      return this;
    } }; }
  }
  return { FakeDexie, reads, setFailure: value => { fail = value; } };
}
async function main() {
  await test('prewarm and foreground share one module download', async () => {
    const module = load('lib/app-module-loader.ts'); let calls = 0, resolve;
    const loader = () => { calls++; return new Promise(r => { resolve = r; }); };
    const a = module.loadAppModule('settings', loader), b = module.loadAppModule('settings', loader);
    assert.equal(a, b); assert.equal(calls, 1); resolve({ ready: true }); await a;
    await module.loadAppModule('settings', loader); assert.equal(calls, 1);
  });
  await test('transient chunk failures retry twice and share retries across callers', async () => {
    const waits = []; let calls = 0;
    const module = load('lib/app-module-loader.ts', {}, { setTimeout: (fn, ms) => { waits.push(ms); Promise.resolve().then(fn); } });
    const loader = async () => { calls++; if (calls < 3) { const e = new Error('Loading chunk 77 failed'); e.name = 'ChunkLoadError'; throw e; } return 'ready'; };
    const [a, b] = await Promise.all([module.loadAppModule('vn', loader), module.loadAppModule('vn', loader)]);
    assert.equal(a, 'ready'); assert.equal(b, 'ready'); assert.equal(calls, 3); assert.deepEqual(waits, [400, 1200]);
  });
  await test('programming errors are not retried; a rejected cache entry can be loaded again', async () => {
    let calls = 0;
    const module = load('lib/app-module-loader.ts');
    await assert.rejects(module.loadAppModule('bad', async () => { calls++; throw new Error('broken data'); }), /broken data/);
    assert.equal(calls, 1);
    assert.equal(await module.loadAppModule('bad', async () => 'recovered'), 'recovered');
  });
  await test('concurrent hydration callers wait for the same completed table read', async () => {
    const module = load('lib/shared-hydration.ts'); let reads = 0, finish, done = false;
    const task = async () => { reads++; await new Promise(resolve => { finish = resolve; }); done = true; };
    const promises = Array.from({ length: 20 }, () => module.runSharedHydration('history', task));
    assert.ok(promises.every(p => p === promises[0])); await Promise.resolve(); assert.equal(reads, 1); assert.equal(done, false);
    finish(); await Promise.all(promises); assert.equal(done, true);
  });
  await test('failed hydration releases its in-flight entry for a later retry', async () => {
    const module = load('lib/shared-hydration.ts');
    await assert.rejects(module.runSharedHydration('history', async () => { throw new Error('disk'); }), /disk/);
    let reads = 0; await module.runSharedHydration('history', async () => { reads++; }); assert.equal(reads, 1);
  });
  for (const [file, name, database, tables] of [
    ['vn-storage.ts', 'hydrateVnStorage', 'AiPhoneVnDB', ['sessions', 'messages']],
    ['story-storage.ts', 'hydrateStoryStorage', 'AiPhoneStoryDB', ['sessions', 'messages']],
    ['dwelling-storage.ts', 'hydrateDwellingStorage', 'AiPhoneDwellingDB', ['layouts', 'itemHtml']],
    ['checkphone-storage.ts', 'hydrateCheckPhoneStorage', 'AiPhoneCheckPhoneDB', ['manifests', 'snapshots']],
    ['settings-db.ts', 'hydrateSettingsDb', 'AiPhoneSettingsDB', ['presets', 'worldBooks', 'regexes']],
  ]) await test(name + ' reads each complete table only once across 10 startup callers', async () => {
    const fixture = dexieFixture();
    const module = load('lib/' + file, {
      dexie: { default: fixture.FakeDexie },
      './shared-hydration': load('lib/shared-hydration.ts'),
      './kv-db': { hydrateKvDb: async () => {}, registerKvMigration() {}, registerDynamicPrefix() {}, kvGet: () => null },
    }, { window: { localStorage: { getItem: () => '1' } } });
    await Promise.all(Array.from({ length: 10 }, () => module[name]()));
    for (const table of tables) assert.equal(fixture.reads[database + '/' + table], 1, database + '/' + table);
  });
  for (const [file, name, database, table] of [
    ['vn-storage.ts', 'hydrateVnStorage', 'AiPhoneVnDB', 'messages'],
    ['story-storage.ts', 'hydrateStoryStorage', 'AiPhoneStoryDB', 'messages'],
    ['dwelling-storage.ts', 'hydrateDwellingStorage', 'AiPhoneDwellingDB', 'layouts'],
    ['checkphone-storage.ts', 'hydrateCheckPhoneStorage', 'AiPhoneCheckPhoneDB', 'snapshots'],
  ]) await test(name + ' can retry after a temporary database failure', async () => {
    const fixture = dexieFixture(); fixture.setFailure(true);
    const module = load('lib/' + file, {
      dexie: { default: fixture.FakeDexie }, './shared-hydration': load('lib/shared-hydration.ts'),
      './kv-db': { hydrateKvDb: async () => {}, registerKvMigration() {}, registerDynamicPrefix() {}, kvGet: () => null },
    }, { window: { localStorage: { getItem: () => '1' } } });
    await module[name](); fixture.setFailure(false); await module[name]();
    assert.equal(fixture.reads[database + '/' + table], 2);
  });
  await test('optional prewarming respects data saver and slow-network settings', async () => {
    let calls = 0;
    const imports = { '@/lib/app-module-loader': { loadAppModule: async () => { calls++; } } };
    const saver = load('components/desktop-app-preload.ts', imports, { navigator: { connection: { saveData: true } } });
    await saver.preloadDesktopApp('vn'); assert.equal(calls, 0);
    const slow = load('components/desktop-app-preload.ts', imports, { navigator: { connection: { effectiveType: 'slow-2g' } } });
    await slow.preloadDesktopApp('vn'); assert.equal(calls, 0);
    const normal = load('components/desktop-app-preload.ts', imports, { navigator: {} });
    await normal.preloadDesktopApp('memo'); assert.equal(calls, 1);
    await normal.preloadDesktopApp('unknown-app'); assert.equal(calls, 1);
  });
  console.log(checks + ' launch safety checks passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
