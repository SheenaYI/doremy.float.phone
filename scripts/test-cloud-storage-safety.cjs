/* Offline behavior tests: no cloud credentials, user data, or network. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
let checks = 0;
function load(file, imports = {}, extra = {}, suffix = '') {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8') + suffix, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require: id => {
    if (!(id in imports)) throw new Error('Unexpected import: ' + id);
    return imports[id];
  }, console, Object, Blob, Response, TextEncoder, Set, Map, Date, JSON, Promise, Number, Uint8Array, atob, btoa, AbortController, setTimeout, clearTimeout, ...extra }, { filename: file });
  return exports;
}
async function test(name, fn) { await fn(); checks++; console.log('PASS', name); }
const config = { url: 'https://example.invalid', key: 'offline', enabled: true, intervalHours: 6, keepCount: 2, excludeMedia: true };
const old = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
const recent = new Date().toISOString();
function manifest(index, path = 'modules/chat/kept.gz') {
  return { format: 'ai-phone-cloud-backup', version: 2, createdAt: new Date(1700000000000 + index * 1000).toISOString(), origin: 'test', totalBytes: 10, totalRecords: 1, combinedHash: 'hash' + index,
    modules: [{ id: 'chat', label: 'chat', records: 1, bytes: 10, hash: 'hash' + index, parts: [], sources: [{ index: 0, label: 'source', records: 1, bytes: 10, hash: 'h', parts: [path] }] }] };
}
function engineFixture({ count = 3, unreadable = false, deleteFails = false, listFails = false, concurrent = false } = {}) {
  const files = new Map(Array.from({ length: count }, (_, i) => ['manifests/' + String(i).padStart(4, '0') + '.json', manifest(i)]));
  const deleted = []; let listCalls = 0;
  const storage = {
    ensureBucket: async () => {},
    listAllObjects: async (_, prefix) => {
      listCalls++;
      const names = [...files.keys()];
      if (concurrent && listCalls > 1) names.push('manifests/new.json');
      return names.filter(p => p.startsWith(prefix)).map(p => ({ name: p.slice(prefix.length), size: 1 }));
    },
    listStorageTree: async (_, prefix) => {
      if (listFails) throw new Error('listing failed');
      return prefix === 'modules/' ? [{ path: 'modules/chat/kept.gz', updatedAt: old }, { path: 'modules/chat/orphan.gz', updatedAt: old }, { path: 'modules/chat/inflight.gz', updatedAt: recent }] : [{ path: 'media/orphan.bin', updatedAt: old }];
    },
    getObject: async (_, name) => unreadable ? null : files.has(name) ? new Blob([JSON.stringify(files.get(name))]) : null,
    removeObject: async (_, name) => {
      if (deleteFails && name.startsWith('manifests/')) throw new Error('delete failed');
      deleted.push(name); files.delete(name);
    },
  };
  const kv = new Map();
  const engine = load('lib/cloud-backup/engine.ts', {
    '../data-management/backup': {}, '../data-management/idb': {}, '../data-management/serializers': {},
    '../kv-db': { registerKvMigration() {}, kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v) },
    '../sha256-stream': {}, './storage-client': storage, './storage-budget': {},
  }, {}, '\nexport const __test = { rotateAndGc, sweepUnreferencedObjects };');
  return { engine, files, deleted };
}
async function main() {
  await test('pagination reads beyond 200 entries and preserves folder/empty-file distinction', async () => {
    let calls = 0;
    const entries = Array.from({ length: 451 }, (_, i) => ({ id: String(i), name: String(i), metadata: { size: i }, updated_at: old }));
    entries[0] = { id: null, metadata: null, name: 'folder' };
    const client = load('lib/cloud-backup/storage-client.ts', { './config': { CLOUD_BACKUP_BUCKET: 'test', normalizeBackupUrl: x => x } }, { fetch: async (_, init) => {
      calls++; const { offset, limit } = JSON.parse(init.body);
      return Response.json(entries.slice(offset, offset + limit));
    } });
    const rows = await client.listAllObjects(config, '');
    assert.equal(rows.length, 451); assert.equal(calls, 3); assert.equal(rows[0].isFolder, true); assert.equal(rows[1].isFolder, false);
  });
  await test('malformed listing aborts rather than pretending the bucket is empty', async () => {
    const client = load('lib/cloud-backup/storage-client.ts', { './config': { CLOUD_BACKUP_BUCKET: 'test', normalizeBackupUrl: x => x } }, { fetch: async () => Response.json({ error: 'bad' }) });
    await assert.rejects(client.listAllObjects(config, ''), /格式异常/);
  });
  await test('budget accounts for existing files and refuses an upload before crossing its ceiling', async () => {
    const uploaded = [];
    const budget = load('lib/cloud-backup/storage-budget.ts', { './storage-client': {
      listStorageTree: async () => [{ path: 'media/old.bin', size: 800 * 1024 * 1024 - 2 }],
      putObject: async (_, path) => uploaded.push(path),
    } });
    const write = await budget.createBackupWriter(config);
    await write('module', 'ab', 'text/plain');
    await assert.rejects(write('manifest', 'x', 'text/plain'), /800 MiB/);
    assert.deepEqual(uploaded, ['module']);
    await write('module', 'a', 'text/plain'); // replacement subtracts previous size
    await write('manifest', 'x', 'text/plain');
  });
  await test('overfull existing bucket leaves old data untouched', async () => {
    let writes = 0;
    const budget = load('lib/cloud-backup/storage-budget.ts', { './storage-client': {
      listStorageTree: async () => [{ path: 'media/old.bin', size: 1200 * 1024 * 1024 }], putObject: async () => writes++,
    } });
    const write = await budget.createBackupWriter(config);
    await assert.rejects(write('new', 'x', 'text/plain'), /已停止新增上传/); assert.equal(writes, 0);
  });
  await test('GC protects kept references and 24h in-flight objects, removes expired orphans', async () => {
    const { engine, files, deleted } = engineFixture();
    await engine.__test.rotateAndGc(config, 2, 'manifests/0002.json');
    assert.equal(files.size, 2); assert.ok(deleted.includes('media/orphan.bin')); assert.ok(deleted.includes('modules/chat/orphan.gz'));
    assert.ok(!deleted.includes('modules/chat/kept.gz')); assert.ok(!deleted.includes('modules/chat/inflight.gz'));
  });
  await test('retention uses the newest manifests beyond the former 200-entry window', async () => {
    const { engine, files } = engineFixture({ count: 250 });
    await engine.__test.rotateAndGc(config, 2, 'manifests/0249.json');
    assert.deepEqual([...files.keys()], ['manifests/0248.json', 'manifests/0249.json']);
  });
  await test('unreadable retained manifest prevents every deletion', async () => {
    const { engine, deleted } = engineFixture({ unreadable: true });
    await engine.__test.rotateAndGc(config, 2, 'manifests/0002.json'); assert.equal(deleted.length, 0);
  });
  await test('failed manifest deletion stops GC before its referenced objects can be removed', async () => {
    const { engine, deleted } = engineFixture({ deleteFails: true });
    await assert.rejects(engine.__test.rotateAndGc(config, 2, 'manifests/0002.json'), /delete failed/); assert.equal(deleted.length, 0);
  });
  await test('failed directory listing aborts sweep before any deletion', async () => {
    const { engine, deleted, files } = engineFixture({ listFails: true });
    await assert.rejects(engine.__test.sweepUnreferencedObjects(config, [...files.keys()]), /listing failed/); assert.equal(deleted.length, 0);
  });
  await test('a concurrent manifest commit cancels the stale GC sweep', async () => {
    const { engine, deleted, files } = engineFixture({ concurrent: true });
    // First listing is captured by caller; second changes during GC.
    await engine.listCloudManifests(config);
    await engine.__test.sweepUnreferencedObjects(config, [...files.keys()]); assert.equal(deleted.length, 0);
  });
  await test('pre-upload GC preserves quarantine references', async () => {
    const { engine, files, deleted } = engineFixture();
    files.set('manifests/quarantine-new.json', manifest(4, 'modules/chat/orphan.gz'));
    await engine.__test.sweepUnreferencedObjects(config, [...files.keys()]);
    assert.ok(!deleted.includes('modules/chat/orphan.gz')); assert.equal(files.size, 4);
  });
  await test('trimmed backups preserve sticker/theme and VN/dwelling source media', async () => {
    const modules = [
      { id: 'characters', sources: [{ type: 'kv', keys: ['avatar'] }] },
      { id: 'desktop', sources: [{ type: 'indexeddb', dbName: 'ai_phone_theme_db_v1' }, { type: 'kv', keys: ['ai_phone_sticker_packs_v1'] }] },
      { id: 'creative', sources: [{ type: 'indexeddb', dbName: 'AiPhoneVnDB' }, { type: 'indexeddb', dbName: 'AiPhoneDwellingDB' }, { type: 'kv', keys: ['ai_phone_vn_maps_v1', 'ai_phone_vn_scenes_v1', 'ai_phone_vn_sprites_v1'] }] },
      { id: 'chat', sources: [{ type: 'indexeddb', dbName: 'chat' }] },
    ];
    const calls = [];
    const image = 'data:image/png;base64,' + 'A'.repeat(4096);
    const backup = load('lib/data-management/backup.ts', {
      jszip: {}, '../download-utils': {}, '../sha256-stream': {}, './modules': { DATA_MODULES: modules },
      './idb': { exportSource: async (source, collector, strip) => {
        calls.push({ source, collector, strip });
        return source.type === 'indexeddb' ? { type: 'indexeddb', dbName: source.dbName, stores: [{ name: 'assets', records: [{ value: { image } }] }] } : { type: 'kv', records: [{ key: source.keys[0], value: JSON.stringify({ image }) }] };
      } }, './serializers': {},
    });
    const collector = { media: new Map() };
    for (const module of modules) for (let i = 0; i < module.sources.length; i++) {
      const result = await backup.buildSingleSourcePayload(module, i, { excludeMedia: true }, collector);
      const call = calls.at(-1);
      if (module.id === 'chat') { assert.equal(call.strip, true); assert.ok(!JSON.stringify(result).includes(image)); }
      else { assert.equal(call.strip, false); assert.equal(call.collector, collector); assert.ok(JSON.stringify(result).includes(image)); }
    }
  });
  await test('cloud backup → restore keeps resource image bytes and reuses unchanged uploads', async () => {
    const { createHash } = require('node:crypto');
    const hashes = { sha256BlobHex: async blob => createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex'), sha256TextHex: async text => createHash('sha256').update(text).digest('hex') };
    const serializers = load('lib/data-management/serializers.ts', { '../sha256-stream': hashes });
    const imageBytes = Buffer.alloc(4096, 7);
    const image = 'data:image/png;base64,' + imageBytes.toString('base64');
    const modules = [
      { id: 'desktop', label: '资源', sources: [{ type: 'indexeddb', dbName: 'ai_phone_theme_db_v1', label: '素材' }] },
      { id: 'creative', label: '漫卷与栖所', sources: [{ type: 'kv', label: '资源引用' }] },
      { id: 'chat', label: '聊天', sources: [{ type: 'kv', label: '聊天' }] },
    ];
    const raw = [
      { type: 'indexeddb', dbName: 'ai_phone_theme_db_v1', stores: [{ name: 'assets', keyPath: 'id', autoIncrement: false, records: [{ value: { id: 'vn-map', blob: new Blob([imageBytes], { type: 'image/png' }) } }] }] },
      { type: 'kv', records: [{ key: 'resources', value: JSON.stringify({ sticker: image, dwelling: image, vnSprite: image, mapAssetId: 'vn-map' }) }] },
      { type: 'kv', records: [{ key: 'chat', value: JSON.stringify({ text: '你好', image }) }] },
    ];
    const backup = load('lib/data-management/backup.ts', {
      jszip: {}, '../download-utils': {}, '../sha256-stream': hashes, './modules': { DATA_MODULES: modules }, './serializers': serializers,
      './idb': { exportSource: async (source, collector, strip) => {
        const i = modules.findIndex(m => m.sources[0] === source);
        if (i === 0) {
          return { ...raw[0], stores: [{ ...raw[0].stores[0], records: [{ value: await serializers.serializeValue(raw[0].stores[0].records[0].value, collector, { excludeMedia: strip }) }] }] };
        }
        const value = raw[i].records[0].value;
        return { ...raw[i], records: [{ key: raw[i].records[0].key, value: collector ? await serializers.serializeStorageString(value, collector) : value }] };
      } },
    });
    const files = new Map(); const kv = new Map(); let uploads = 0;
    const storage = {
      ensureBucket: async () => {},
      putObject: async (_, path, body) => { files.set(path, { blob: body instanceof Blob ? body : new Blob([body]), updatedAt: recent }); uploads++; },
      getObject: async (_, path) => files.get(path)?.blob ?? null,
      removeObject: async (_, path) => { files.delete(path); },
      listAllObjects: async (_, prefix) => [...files].filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).map(([p, o]) => ({ name: p.slice(prefix.length), size: o.blob.size, updatedAt: o.updatedAt })),
      listStorageTree: async (_, prefix = '') => [...files].filter(([p]) => p.startsWith(prefix)).map(([path, o]) => ({ path, size: o.blob.size, updatedAt: o.updatedAt })),
    };
    const budget = load('lib/cloud-backup/storage-budget.ts', { './storage-client': storage });
    const restored = [];
    const engine = load('lib/cloud-backup/engine.ts', {
      '../data-management/backup': backup,
      '../data-management/idb': { importSource: async (source, overwrite, resolver) => {
        if (source.type === 'kv') {
          const records = [];
          for (const record of source.records) records.push({ ...record, value: await serializers.deserializeStorageString(record.value, resolver) });
          restored.push({ ...source, records });
        } else restored.push(await serializers.deserializeValue(source, resolver));
        return { added: 1, skipped: 0, overwritten: 0, errors: [] }; } },
      '../data-management/serializers': serializers,
      '../kv-db': { registerKvMigration() {}, kvGet: k => kv.get(k), kvSet: (k, v) => kv.set(k, v) },
      '../sha256-stream': hashes, './storage-client': storage, './storage-budget': budget,
    });
    const first = await engine.runCloudBackup(config);
    assert.equal(first.status, 'ok');
    const committed = JSON.parse(await files.get(first.manifestName).blob.text());
    assert.equal(committed.media.length, 1, 'identical images deduplicate across Blob/data-URL sources');
    const firstUploads = uploads;
    const second = await engine.runCloudBackup(config);
    assert.equal(second.status, 'skipped'); assert.equal(uploads, firstUploads);
    await engine.restoreFromCloudManifest(config, first.manifestName);
    const assets = restored.find(s => s.type === 'indexeddb');
    assert.equal(Buffer.from(await assets.stores[0].records[0].value.blob.arrayBuffer()).equals(imageBytes), true);
    const resources = JSON.parse(restored.find(s => s.type === 'kv' && s.records[0].key === 'resources').records[0].value);
    assert.equal(resources.sticker, image); assert.equal(resources.dwelling, image); assert.equal(resources.vnSprite, image); assert.equal(resources.mapAssetId, 'vn-map');
    const chat = JSON.parse(restored.find(s => s.type === 'kv' && s.records[0].key === 'chat').records[0].value);
    assert.equal(chat.text, '你好'); assert.equal(chat.image, '');
  });
  await test('whole-device backup includes memo, generic character files cannot bypass memo ACL', async () => {
    const modules = load('lib/data-management/modules.ts');
    assert.ok(modules.DATA_MODULES.find(m => m.id === 'apps').sources.some(s => s.dbName === 'floatphone-memo-archive-v1'));
    const localFiles = load('lib/local-data-fs.ts', { './data-management/modules': modules }, {}, '\nexport const __test = { matchesKey };');
    for (const path of ['/apps/indexeddb/floatphone-memo-archive-v1', '/cache/localStorage/memo-archive-timeline:character.json']) {
      await assert.rejects(localFiles.readLocalDataFile({ path }));
    }
    assert.equal(localFiles.__test.matchesKey('memo-archive-review:character', { includeAll: true }), false);
    assert.equal(localFiles.__test.matchesKey('ordinary-key', { includeAll: true }), true);
  });
  console.log(`${checks} cloud storage safety checks passed.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
