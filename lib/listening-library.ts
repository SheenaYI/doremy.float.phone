// Adapted from jianchu-in/momo.float.phone (AGPL-3.0).
// Keep small timing data separate from playlists: accounting never serializes covers/song lists.
import { kvGet, kvSet, isKvHydrated, registerKvMigration } from "./kv-db";
import { loadChatSessions } from "./chat-storage";
import type { MusicTrack } from "./music-storage";
export const LISTENING_LIBRARY_EVENT = "listening-library-updated";
const STATS = "listening-stats-v1", PLAYLISTS = "listening-playlists-v1";
registerKvMigration(STATS); registerKvMigration(PLAYLISTS);
export type SharedListeningSong = { id: string; title: string; artist: string; source: "local" | "netease"; coverUrl?: string; addedBy: string; addedAt: number };
export type SharedListeningPlaylist = { id: string; sessionId: string; name: string; songs: SharedListeningSong[]; updatedBy: string; updatedAt: number };
type History = { roomId: string; sessionId: string; characterIds: string[]; endedAt: number; milliseconds?: number };
type Stats = { totals: Record<string, number>; history: History[] };
let cachedStatsRaw: string | null = null, cachedStats: Stats = { totals: {}, history: [] };
let cachedPlaylistsRaw: string | null = null, cachedPlaylists: SharedListeningPlaylist[] = [];
const pending = new Map<string, number>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
function emit() { if (typeof window !== "undefined") window.dispatchEvent(new Event(LISTENING_LIBRARY_EVENT)); }
function writable() { if (!isKvHydrated()) throw new Error("本地数据仍在加载，请稍后再试"); }
function sessionAccess(sessionId: string) {
    const session = loadChatSessions().find(s => s.id === sessionId);
    if (!session || session.isSpectator) throw new Error("当前聊天不可访问共同歌单");
    return session;
}
function stats(): Stats {
    const raw = kvGet(STATS);
    if (raw !== cachedStatsRaw) {
        cachedStatsRaw = raw; cachedStats = { totals: {}, history: [] };
        try {
            const value = JSON.parse(raw || "null");
            if (value?.totals && typeof value.totals === "object") {
                for (const [id, ms] of Object.entries(value.totals)) if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) cachedStats.totals[id] = ms;
            }
            if (Array.isArray(value?.history)) cachedStats.history = value.history.filter((h: History) => h && typeof h.roomId === "string" && typeof h.sessionId === "string" && Number.isFinite(new Date(h.endedAt).getTime()) && Array.isArray(h.characterIds)).slice(-200);
        } catch { /* Invalid data never becomes an unbounded counter. */ }
    }
    return cachedStats;
}
export function loadListeningPlaylists(): SharedListeningPlaylist[] {
    const raw = kvGet(PLAYLISTS);
    if (raw !== cachedPlaylistsRaw) {
        cachedPlaylistsRaw = raw; cachedPlaylists = [];
        try { const value = JSON.parse(raw || "[]"); if (Array.isArray(value)) cachedPlaylists = value.filter(p => p && typeof p.id === "string" && typeof p.sessionId === "string" && typeof p.name === "string" && Array.isArray(p.songs)).map(p => ({ ...p, songs: p.songs.filter((s: SharedListeningSong) => s && typeof s.id === "string" && typeof s.title === "string" && typeof s.artist === "string").slice(0, 500) })); } catch { /* Empty library. */ }
    }
    return cachedPlaylists;
}
function savePlaylists(data: SharedListeningPlaylist[]) { writable(); kvSet(PLAYLISTS, JSON.stringify(data)); emit(); }
export function listeningRanking() {
    const totals = { ...stats().totals };
    for (const [id, ms] of pending) totals[id] = (totals[id] || 0) + ms;
    let rank = 0, last = -1;
    return Object.entries(totals).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([characterId, milliseconds], i) => {
        if (milliseconds !== last) { rank = i + 1; last = milliseconds; }
        return { characterId, milliseconds, rank };
    });
}
export function flushListeningTime() {
    if (flushTimer) clearTimeout(flushTimer); flushTimer = undefined;
    if (!pending.size || !isKvHydrated()) return;
    const data = stats(), totals = { ...data.totals };
    for (const [id, ms] of pending) totals[id] = (totals[id] || 0) + ms;
    kvSet(STATS, JSON.stringify({ ...data, totals })); pending.clear(); emit();
}
export function addListeningTime(ids: string[], milliseconds: number) {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return;
    for (const id of new Set(ids)) if (id) pending.set(id, (pending.get(id) || 0) + milliseconds);
    if (!flushTimer && pending.size) flushTimer = setTimeout(flushListeningTime, 30000);
}
export function loadListeningHistory(sessionId: string): History[] {
    if (!loadChatSessions().some(session => session.id === sessionId && !session.isSpectator)) return [];
    return stats().history.filter(entry => entry.sessionId === sessionId).slice().reverse();
}

export function finishListeningHistory(roomId: string, sessionId: string, characterIds: string[], milliseconds?: number) {
    flushListeningTime();
    if (!isKvHydrated() || !characterIds.length) return;
    const data = stats();
    if (data.history.some(entry => entry.roomId === roomId)) return;
    const entry = { roomId, sessionId, characterIds: [...new Set(characterIds)], endedAt: Date.now(), milliseconds };
    kvSet(STATS, JSON.stringify({ ...data, history: [...data.history, entry].slice(-200) }));
    emit();
}
export function createListeningPlaylist(sessionId: string, name: string, actorId = "self") {
    writable(); sessionAccess(sessionId); const data = loadListeningPlaylists();
    if (data.filter(p => p.sessionId === sessionId).length >= 50) throw new Error("这个聊天已有50张共同歌单");
    const playlist: SharedListeningPlaylist = { id: typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : `together_${Date.now()}_${Math.random().toString(36).slice(2)}`, sessionId, name: name.trim().slice(0, 60) || "我们一起听", songs: [], updatedBy: actorId, updatedAt: Date.now() };
    savePlaylists([...data, playlist]); return playlist;
}
export function editListeningPlaylist(sessionId: string, playlistId: string, actorId: string, edit: { name?: string; add?: SharedListeningSong; removeId?: string }) {
    writable(); sessionAccess(sessionId); const data = loadListeningPlaylists(), original = data.find(p => p.id === playlistId && p.sessionId === sessionId);
    if (!original) throw new Error("找不到这个聊天的共同歌单");
    const playlist = { ...original, songs: [...original.songs], updatedBy: actorId, updatedAt: Date.now() };
    if (edit.name !== undefined) { if (!edit.name.trim()) throw new Error("歌单名称不能为空"); playlist.name = edit.name.trim().slice(0, 60); }
    if (edit.removeId) playlist.songs = playlist.songs.filter(s => s.id !== edit.removeId);
    if (edit.add && !playlist.songs.some(s => s.id === edit.add!.id)) { if (playlist.songs.length >= 500) throw new Error("歌单最多500首歌"); playlist.songs.push(edit.add); }
    savePlaylists(data.map(p => p === original ? playlist : p)); return playlist;
}
export function deleteListeningPlaylist(sessionId: string, playlistId: string) { writable(); sessionAccess(sessionId); savePlaylists(loadListeningPlaylists().filter(p => p.sessionId !== sessionId || p.id !== playlistId)); }
export function songForListeningLibrary(track: MusicTrack, actorId = "self"): SharedListeningSong {
    // Original local artwork/audio stays in the music DB; never duplicate blobs/base64 in every playlist.
    return { id: track.id, title: track.title, artist: track.artist, source: /^(netease|ncm)[_:-]/.test(track.id) ? "netease" : "local", coverUrl: track.coverUrl && /^(https?:|asset:)/.test(track.coverUrl) ? track.coverUrl : undefined, addedBy: actorId, addedAt: Date.now() };
}
