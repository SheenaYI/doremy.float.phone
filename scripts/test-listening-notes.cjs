const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, dependencies = {}) {
    const module = { exports: {} };
    const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    vm.runInNewContext(outputText, { module, exports: module.exports, require: path => {
        if (!(path in dependencies)) throw new Error(`Unexpected dependency: ${path}`);
        return dependencies[path];
    }, Event, window: new EventTarget() });
    return module.exports;
}

const values = new Map();
const sessions = [{ id: "duet" }, { id: "other" }, { id: "spectator", isSpectator: true }];
let hydrated = true;
let failure = false;
const deps = {
    "./chat-storage": { getChatSessionSnapshot: id => sessions.find(session => session.id === id) },
    "./kv-db": {
        registerKvMigration() {},
        isKvHydrated: () => hydrated,
        kvGet: key => values.get(key) ?? null,
        kvSetAsync: async (key, value) => {
            if (failure) throw Error("IndexedDB test failure");
            values.set(key, value);
        },
    },
    "./listening-clock": load("lib/listening-clock.ts"),
};
const library = load("lib/listening-notes.ts", deps);
const note = { id: "note-1", sessionId: "duet", trackId: "song-1", timeMs: 5000, text: " 第一段副歌 ", createdAt: 100 };
const at = (time, extra = {}) => ({
    roomId: "duet", trackId: "song-1", at: time * 1000, time, playing: true, progressEpoch: 1, members: [], ...extra,
});
const list = (app = library, session = "duet", track = "song-1") => app.loadListeningNotes(session, track);
async function main() {
    assert.equal(list().replay, false);
    hydrated = false;
    await assert.rejects(library.saveListeningNote(note), /加载/);
    hydrated = true;
    await assert.rejects(library.saveListeningNote({ ...note, sessionId: "spectator" }), /不可访问/);
    await assert.rejects(library.saveListeningNote({ ...note, timeMs: -1 }), /播放位置/);
    await Promise.all([
        library.saveListeningNote(note),
        library.saveListeningNote({ ...note, id: "second", trackId: "song-2", text: "第二首的留言" }),
        library.setListeningNoteReplay("duet", true),
    ]);
    assert.equal(list().notes.length, 1);
    assert.equal(list().notes[0].text, "第一段副歌");
    const reloaded = load("lib/listening-notes.ts", deps);
    assert.equal(list(reloaded).replay, true);
    assert.equal(list(reloaded, "duet", "song-2").notes[0].text, "第二首的留言");
    assert.equal(list(reloaded, "other").notes.length, 0);
    assert.equal(list(reloaded, "other").replay, false);
    await library.setListeningNoteReplay("duet", false);
    assert.equal(list().replay, false);
    assert.equal(list().notes.length, 1);
    console.log("PASS local note save, concurrent writes, durable opt-in and chat/track separation");

    const notes = list().notes;
    const reached = (before, after) => library.notesReachedDuringPlayback(before, after, notes);
    assert.equal(reached(at(4.9), at(5.1)).length, 1);
    assert.equal(reached(at(5.1), at(5.3)).length, 0);
    assert.equal(reached(null, at(5.1)).length, 0);
    assert.equal(reached(at(4.9), at(5.1, { progressEpoch: 2 })).length, 0);
    assert.equal(reached(at(2), at(10, { at: 2100 })).length, 0);
    assert.equal(reached(at(6), at(1, { at: 6200 })).length, 0);
    assert.equal(reached(at(4.9, { playing: false }), at(5.1)).length, 0);
    assert.equal(reached(at(4.9), at(5.1, { playing: false })).length, 0);
    assert.equal(reached(at(4.9), at(5.1, { roomId: "other" })).length, 0);
    assert.equal(reached(at(4.9), at(5.1, { trackId: "song-2" })).length, 0);
    assert.equal(library.notesReachedDuringPlayback(at(0), at(0.14), [{ ...note, timeMs: 0 }]).length, 1);
    console.log("PASS timed recall for natural crossing only, including the start of a track");

    failure = true;
    await assert.rejects(library.saveListeningNote({ ...note, text: "写入失败" }), /IndexedDB/);
    failure = false;
    await library.saveListeningNote({ ...note, text: "修改后的留言" });
    assert.equal(list().notes[0].timeMs, note.timeMs);
    assert.equal(list().notes[0].text, "修改后的留言");
    await library.removeListeningNote("other", "song-1", note.id);
    assert.equal(list().notes.length, 1);
    await library.removeListeningNote("duet", "song-1", note.id);
    assert.equal(list().notes.length, 0);
    assert.equal(list(library, "duet", "song-2").notes.length, 1);
    console.log("PASS retry after failure, idempotent edit and scoped deletion");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
