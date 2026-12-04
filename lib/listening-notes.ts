import { getChatSessionSnapshot } from "./chat-storage";
import { isKvHydrated, kvGet, kvSetAsync, registerKvMigration } from "./kv-db";
import { listeningDelta, type ListeningSample } from "./listening-clock";

export const LISTENING_NOTES_KEY = "listening-local-notes-v1";
export const LISTENING_NOTES_EVENT = "listening-local-notes-updated";
export const LISTENING_NOTE_MAX_LENGTH = 300;
const MAX_NOTES = 800;
registerKvMigration(LISTENING_NOTES_KEY);

export type ListeningNote = {
    id: string;
    sessionId: string;
    trackId: string;
    timeMs: number;
    text: string;
    createdAt: number;
};

type ListeningNotesData = { notes: ListeningNote[]; replaySessions: string[] };
const empty = (): ListeningNotesData => ({ notes: [], replaySessions: [] });

function readNotes(): ListeningNotesData {
    const stored = kvGet(LISTENING_NOTES_KEY);
    if (!stored) return empty();
    const data = JSON.parse(stored) as Partial<ListeningNotesData> | null;
    if (!Array.isArray(data?.notes) || !Array.isArray(data.replaySessions)) {
        throw new Error("无法读取本地留言，已保留原记录");
    }
    return {
        notes: data.notes.filter(note => note && typeof note.id === "string" && typeof note.trackId === "string"
            && typeof note.sessionId === "string" && typeof note.text === "string" && note.text.trim()
            && Number.isSafeInteger(note.timeMs) && note.timeMs >= 0 && Number.isFinite(note.createdAt)),
        replaySessions: data.replaySessions.filter(id => typeof id === "string" && id),
    };
}

function allowSession(sessionId: string) {
    const session = sessionId ? getChatSessionSnapshot(sessionId) : null;
    return Boolean(session && !session.isSpectator);
}

export function loadListeningNotes(sessionId: string, trackId: string) {
    if (!allowSession(sessionId)) return { notes: [], replay: false };
    const data = readNotes();
    return {
        notes: data.notes.filter(note => note.sessionId === sessionId && note.trackId === trackId)
            .sort((left, right) => left.timeMs - right.timeMs || left.createdAt - right.createdAt),
        replay: data.replaySessions.includes(sessionId),
    };
}

// Serialize writes so preference changes and note edits based on the same snapshot don't overwrite each other.
let previousWrite = Promise.resolve();
function changeNotes(sessionId: string, edit: (data: ListeningNotesData) => void) {
    const write = previousWrite.then(async () => {
        if (!isKvHydrated()) throw new Error("本地数据仍在加载，请稍后再试");
        if (!allowSession(sessionId)) throw new Error("当前聊天不可访问本地留言");
        const data = readNotes();
        edit(data);
        await kvSetAsync(LISTENING_NOTES_KEY, JSON.stringify(data));
        if (typeof window !== "undefined") window.dispatchEvent(new Event(LISTENING_NOTES_EVENT));
    });
    previousWrite = write.catch(() => {});
    return write;
}

export function saveListeningNote(note: ListeningNote) {
    const text = note.text.trim();
    if (!note.trackId || !note.id || !Number.isSafeInteger(note.timeMs) || note.timeMs < 0 || !Number.isFinite(note.createdAt)) {
        return Promise.reject(new Error("请先选择歌曲和有效的播放位置"));
    }
    if (!text || text.length > LISTENING_NOTE_MAX_LENGTH) {
        return Promise.reject(new Error(`请输入 1–${LISTENING_NOTE_MAX_LENGTH} 字的留言`));
    }
    return changeNotes(note.sessionId, data => {
        const existing = data.notes.findIndex(item => item.id === note.id);
        if (existing >= 0) {
            const prior = data.notes[existing];
            if (prior.sessionId !== note.sessionId || prior.trackId !== note.trackId || prior.timeMs !== note.timeMs) {
                throw new Error("留言位置已变更，请重新打开");
            }
            data.notes[existing] = { ...prior, text };
            return;
        }
        if (data.notes.length >= MAX_NOTES) throw new Error(`本地留言最多 ${MAX_NOTES} 条，请先整理旧留言`);
        data.notes.push({ ...note, text });
    });
}

export function removeListeningNote(sessionId: string, trackId: string, noteId: string) {
    return changeNotes(sessionId, data => {
        data.notes = data.notes.filter(note => !(note.sessionId === sessionId && note.trackId === trackId && note.id === noteId));
    });
}

export function setListeningNoteReplay(sessionId: string, replay: boolean) {
    return changeNotes(sessionId, data => {
        const enabled = new Set(data.replaySessions);
        if (replay) enabled.add(sessionId);
        else enabled.delete(sessionId);
        data.replaySessions = [...enabled];
    });
}

export function notesReachedDuringPlayback(
    previous: ListeningSample | null,
    current: ListeningSample,
    notes: ListeningNote[],
) {
    if (!previous || !current.playing || !listeningDelta(previous, current)) return [];
    const from = previous.time * 1000;
    const to = current.time * 1000;
    return notes.filter(note => note.sessionId === current.roomId && note.trackId === current.trackId
        && (note.timeMs > from || (note.timeMs === 0 && from === 0)) && note.timeMs <= to);
}
