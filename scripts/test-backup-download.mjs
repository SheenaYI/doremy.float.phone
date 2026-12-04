import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openAsBlob, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import ts from "typescript";

function load(file, modules = {}) {
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
    } });
    const module = { exports: {} };
    new Function("module", "exports", "require", outputText)(module, module.exports, id => {
        assert.ok(id in modules, "Unexpected import " + id);
        return modules[id];
    });
    return module.exports;
}

class TestFileReader {
    readAsArrayBuffer(blob) {
        void blob.arrayBuffer().then(result => this.complete(result), error => this.fail(error));
    }
    readAsDataURL(blob) {
        void blob.arrayBuffer().then(bytes => {
            this.complete(`data:${blob.type};base64,${Buffer.from(bytes).toString("base64")}`);
        }, error => this.fail(error));
    }
    complete(result) { this.result = result; this.onload({ target: this }); }
    fail(error) { this.error = error; this.onerror({ target: this }); }
}

globalThis.FileReader = TestFileReader;
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Android 16 FloatShell/1.0.33" } });
globalThis.window = { location: { origin: "http://backup-fixture.test" } };
const nativeMethods = () => ({
    appendChunkedFile() { return true; },
    finishChunkedFile() { return true; },
    abortChunkedFile() {},
});

const downloads = load("lib/download-utils.ts");
const hash = { sha256BlobHex: async blob => {
    const digest = createHash("sha256");
    for await (const chunk of blob.stream()) digest.update(chunk);
    return digest.digest("hex");
} };
const serializers = load("lib/data-management/serializers.ts", { "../sha256-stream": hash });
const source = { type: "indexeddb", dbName: "test-only", label: "模拟本地数据" };
const restored = [];
const MEDIA_COUNT = 19;
const MEDIA_BYTES = 16 * 1024 * 1024;
const base = new Blob([new Uint8Array(MEDIA_BYTES - 1)]);
const backup = load("lib/data-management/backup.ts", {
    jszip: JSZip, "../download-utils": downloads, "../sha256-stream": hash, "./serializers": serializers,
    "./modules": { DATA_MODULES: [{ id: "content", label: "内容应用", sources: [source] }], CLOUD_CREDENTIAL_KV_KEYS: [] },
    "./idb": {
        exportSource: async (_source, collector) => ({
            type: "indexeddb", dbName: source.dbName,
            stores: [{ name: "media", records: await Promise.all(Array.from({ length: MEDIA_COUNT }, async (_, index) => ({
                key: index, value: await serializers.serializeValue(new Blob([Uint8Array.of(index), base]), collector),
            }))) }],
        }),
        importSource: async (payload, overwrite, resolver) => {
            assert.equal(overwrite, false);
            const records = payload.stores[0].records;
            for (const record of records) {
                const blob = await serializers.deserializeValue(record.value, resolver);
                assert.ok(blob instanceof Blob);
                const [marker] = new Uint8Array(await blob.slice(0, 1).arrayBuffer());
                restored.push({ marker, size: blob.size });
            }
            return { added: records.length, overwritten: 0, skipped: 0, errors: [] };
        },
    },
});

const dir = mkdtempSync(join(tmpdir(), "float-backup-"));
let fd = null;
try {
    const { blob, manifest, warnings } = await backup.createBackupBlob();
    assert.equal(warnings.length, 0);
    assert.ok(blob.size > 300 * 1024 * 1024);
    const output = join(dir, "roundtrip.zip");
    let written = 0;
    let chunks = 0;
    window.AndroidShell = {
        beginChunkedFileV2(_name, expected) {
            assert.equal(expected, blob.size);
            fd = openSync(output, "wx");
            return "verified-token";
        },
        appendChunkedFile(token, base64) {
            assert.equal(token, "verified-token");
            const bytes = Buffer.from(base64, "base64");
            assert.ok(bytes.length <= 256 * 1024);
            written += writeSync(fd, bytes);
            chunks++;
            return true;
        },
        finishChunkedFile(token) {
            assert.equal(token, "verified-token");
            closeSync(fd);
            fd = null;
            return written === blob.size;
        },
        abortChunkedFile() { assert.fail("Successful save must not abort"); },
        saveBase64File() { assert.fail("Large archive must never use the one-shot bridge"); },
    };
    await backup.downloadBackupBlob(blob, manifest);
    assert.ok(chunks > 1000);
    const exported = await openAsBlob(output);
    assert.equal((await backup.readBackupManifest(exported)).version, 2);
    assert.equal((await backup.importBackupBlob(exported)).added, MEDIA_COUNT);
    assert.deepEqual(restored, Array.from({ length: MEDIA_COUNT }, (_, marker) => ({ marker, size: MEDIA_BYTES })));

    const legacy = new JSZip();
    legacy.file("manifest.json", JSON.stringify({ ...manifest, version: 1, totalRecords: 1 }));
    legacy.file("modules/content/000.json", JSON.stringify({ moduleId: "content", sources: [{
        type: "indexeddb", dbName: source.dbName,
        stores: [{ name: "media", records: [{ key: 0, value: await serializers.serializeValue(new Blob([Uint8Array.of(42, 1)])) }] }],
    }] }));
    const legacyBlob = new Blob([await legacy.generateAsync({ type: "uint8array" })]);
    assert.equal((await backup.readBackupManifest(legacyBlob)).version, 1);
    assert.equal((await backup.importBackupBlob(legacyBlob)).added, 1);
    assert.deepEqual(restored.at(-1), { marker: 42, size: 2 });

    let aborted = false;
    window.AndroidShell = {
        ...nativeMethods(), beginChunkedFileV2: () => "broken", appendChunkedFile: () => false,
        finishChunkedFile: () => assert.fail("Partial file must not be published"),
        abortChunkedFile(token) { aborted = token === "broken"; },
    };
    await assert.rejects(downloads.downloadFile(new Blob(["test"]), "failed.zip"), /保存中断/);
    assert.ok(aborted);

    window.AndroidShell = { saveBase64File: () => assert.fail("Old bridge must reject big files before encoding") };
    await assert.rejects(downloads.downloadFile(blob, "legacy-shell.zip"), /覆盖升级/);

    window.AndroidShell = {
        ...nativeMethods(), beginChunkedFile: () => "old-token",
        getDiagnosticsSnapshot: () => JSON.stringify({ sdkInt: 36 }),
    };
    await downloads.downloadFile(blob.slice(0, 5 * 1024 * 1024), "old-chunk-bridge.zip");
    window.AndroidShell.getDiagnosticsSnapshot = () => JSON.stringify({ sdkInt: 28 });
    await assert.rejects(downloads.downloadFile(blob, "old-direct-write.zip"), /覆盖升级/);
    console.log(`PASS ${(blob.size / 1024 / 1024).toFixed(1)} MiB ZIP, ${chunks} bounded chunks, verified import, v1 inline media and interrupted-save protection`);
} finally {
    if (fd !== null) closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
}
