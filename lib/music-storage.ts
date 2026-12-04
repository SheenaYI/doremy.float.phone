// lib/music-storage.ts — IndexedDB local music storage (audio blobs + metadata)

import { openIndexedDbAtLeast } from "./idb-open";
import type { StudioProject, StudioTake } from "./music-studio-types";

export type MusicTrack = {
    id: string;
    title: string;
    artist: string;
    album?: string;
    duration: number;        // seconds
    coverUrl?: string;       // data URL or blob URL
    lyrics?: string;         // LRC format or plain text
    source?: "original";
    liked: boolean;
    addedAt: string;         // ISO timestamp
    lastPlayedAt?: string;   // ISO timestamp
};

// ── IndexedDB Setup ──

const DB_NAME = "ai_phone_music_db_v1";
const DB_VERSION = 3;
const META_STORE = "tracks";
const AUDIO_STORE = "audio_blobs";
const STUDIO_STORE = "studio_projects";

function openDb(): Promise<IDBDatabase | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    // Open at >= DB_VERSION: a backup restore may have bumped the stored version
    // higher, and opening at a fixed lower version would throw a VersionError.
    return openIndexedDbAtLeast(DB_NAME, DB_VERSION, (db) => {
        if (!db.objectStoreNames.contains(META_STORE)) {
            db.createObjectStore(META_STORE, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
            db.createObjectStore(AUDIO_STORE);
        }
        addStudioStore(db);
    }).catch((err) => { console.warn("[Music] DB open error:", err); return null; });
}

function runRequest<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

// ── CRUD ──

export async function loadAllTracks(): Promise<MusicTrack[]> {
    const db = await openDb();
    if (!db) return [];
    const tx = db.transaction(META_STORE, "readonly");
    const tracks: MusicTrack[] = await runRequest(tx.objectStore(META_STORE).getAll());
    tracks.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    return tracks;
}

export async function saveTrack(track: MusicTrack, audioBlob: Blob): Promise<void> {
    const db = await openDb();
    if (!db) return;
    const tx = db.transaction([META_STORE, AUDIO_STORE], "readwrite");
    tx.objectStore(META_STORE).put(track);
    tx.objectStore(AUDIO_STORE).put(audioBlob, track.id);
    await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}

export async function deleteTrack(trackId: string): Promise<void> {
    const db = await openDb();
    if (!db) return;
    const tx = db.transaction([META_STORE, AUDIO_STORE], "readwrite");
    tx.objectStore(META_STORE).delete(trackId);
    tx.objectStore(AUDIO_STORE).delete(trackId);
    await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}

export async function getAudioBlob(trackId: string): Promise<Blob | null> {
    const db = await openDb();
    if (!db) return null;
    const tx = db.transaction(AUDIO_STORE, "readonly");
    const blob = await runRequest(tx.objectStore(AUDIO_STORE).get(trackId));
    return blob instanceof Blob ? blob : null;
}

export async function updateTrackMeta(trackId: string, updates: Partial<MusicTrack>): Promise<void> {
    const db = await openDb();
    if (!db) return;
    const tx = db.transaction(META_STORE, "readwrite");
    const store = tx.objectStore(META_STORE);
    const existing: MusicTrack | undefined = await runRequest(store.get(trackId));
    if (!existing) return;
    store.put({ ...existing, ...updates, id: trackId });
    await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}

export async function markTrackPlayed(trackId: string, playedAt = new Date().toISOString()): Promise<void> {
    await updateTrackMeta(trackId, { lastPlayedAt: playedAt });
}

export async function toggleLike(trackId: string): Promise<boolean> {
    const db = await openDb();
    if (!db) return false;
    const tx = db.transaction(META_STORE, "readwrite");
    const store = tx.objectStore(META_STORE);
    const track: MusicTrack | undefined = await runRequest(store.get(trackId));
    if (!track) return false;
    track.liked = !track.liked;
    store.put(track);
    await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
    return track.liked;
}

// Studio takes share the audio store. Only released take IDs appear in the library.
function addStudioStore(db: IDBDatabase) {
    if (!db.objectStoreNames.contains(STUDIO_STORE)) db.createObjectStore(STUDIO_STORE, { keyPath: "id" });
}

async function openStudioDb() {
    const db = await openDb();
    if (!db) throw new Error("本地音乐存储暂不可用。");
    if (db.objectStoreNames.contains(STUDIO_STORE)) return db;
    const version = db.version + 1;
    db.close();
    return openIndexedDbAtLeast(DB_NAME, version, addStudioStore);
}

function transactionDone(tx: IDBTransaction) {
    return new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("本地保存已中断。"));
    });
}

export async function loadStudioProjects(): Promise<StudioProject[]> {
    const db = await openStudioDb();
    try {
        const projects: StudioProject[] = await runRequest(db.transaction(STUDIO_STORE).objectStore(STUDIO_STORE).getAll());
        return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } finally {
        db.close();
    }
}

type StudioEdits = Pick<StudioProject, "title" | "characterId" | "brief" | "lyrics" | "arrangement" | "vocal">;

export async function saveStudioDraft(project: StudioProject, edits: Partial<StudioEdits>) {
    await updateStudioProject(project, [STUDIO_STORE], current => ({ ...current, ...edits }));
}

export async function saveStudioSuggestion(project: StudioProject, lyrics: string) {
    await updateStudioProject(project, [STUDIO_STORE], current => ({
        ...current,
        suggestions: [...current.suggestions, { characterId: project.characterId, lyrics }].slice(-8),
    }));
}

export async function saveStudioTake(project: StudioProject, take: StudioTake, audio: Blob) {
    await updateStudioProject(project, [STUDIO_STORE, AUDIO_STORE], (current, tx) => {
        tx.objectStore(AUDIO_STORE).add(audio, take.id);
        return { ...current, takes: [...current.takes, take] };
    });
}

export async function releaseStudioTake(project: StudioProject, takeId: string, playedDuration: number) {
    const title = project.title.trim();
    if (!title) throw new Error("请先给作品取一个名字。");
    await updateStudioProject(project, [STUDIO_STORE, META_STORE, AUDIO_STORE], async (current, tx) => {
        const take = current.takes.find(item => item.id === takeId);
        if (!take) throw new Error("找不到这次录音。");
        const library = tx.objectStore(META_STORE);
        const audioKey = await runRequest(tx.objectStore(AUDIO_STORE).getKey(takeId));
        if (!audioKey) throw new Error("这次录音的本地音频已不存在。");
        const existing = await runRequest(library.get(takeId)) as MusicTrack | undefined;
        const releasedAt = existing?.addedAt ?? new Date().toISOString();
        const duration = Number.isFinite(playedDuration) && playedDuration > 0 ? playedDuration : take.duration;
        if (!existing) {
            const track: MusicTrack = {
                id: takeId, title, artist: take.artist || "我", duration, lyrics: take.lyrics, source: "original",
                album: "私人唱片", liked: false, addedAt: releasedAt,
            };
            library.add(track);
        }
        return { ...current, takes: current.takes.map(item => item.id === takeId ? { ...item, releasedAt } : item) };
    });
}

export async function removeStudioTake(project: StudioProject, takeId: string) {
    await updateStudioProject(project, [STUDIO_STORE, META_STORE, AUDIO_STORE], async (current, tx) => {
        const published = await runRequest(tx.objectStore(META_STORE).getKey(takeId));
        if (!published) tx.objectStore(AUDIO_STORE).delete(takeId);
        return { ...current, takes: current.takes.filter(item => item.id !== takeId) };
    });
}

async function updateStudioProject(
    project: StudioProject,
    stores: string[],
    update: (current: StudioProject, tx: IDBTransaction) => StudioProject | Promise<StudioProject>,
) {
    const db = await openStudioDb();
    try {
        const tx = db.transaction(stores, "readwrite");
        const done = transactionDone(tx);
        const store = tx.objectStore(STUDIO_STORE);
        try {
            const current = await runRequest(store.get(project.id)) as StudioProject | undefined;
            const updated = await update(current ?? project, tx);
            store.put({ ...updated, updatedAt: new Date().toISOString() });
        } catch (error) {
            try { tx.abort(); } catch { /* A failed request may have already aborted it. */ }
            await done.catch(() => {});
            throw error;
        }
        await done;
    } finally {
        db.close();
    }
}

// ── Helpers ──

export function generateTrackId(): string {
    return `trk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Parse filename into title and artist: "Artist - Title.mp3" */
export function parseFilename(filename: string): { title: string; artist: string } {
    const name = filename.replace(/\.[^.]+$/, "").trim();
    const sep = name.indexOf(" - ");
    if (sep > 0) {
        return { artist: name.slice(0, sep).trim(), title: name.slice(sep + 3).trim() };
    }
    return { title: name, artist: "未知歌手" };
}

/** Get audio duration from a blob */
export function getAudioDuration(blob: Blob): Promise<number> {
    return new Promise((resolve) => {
        const audio = new Audio();
        audio.addEventListener("loadedmetadata", () => {
            resolve(audio.duration || 0);
            URL.revokeObjectURL(audio.src);
        });
        audio.addEventListener("error", () => {
            resolve(0);
            URL.revokeObjectURL(audio.src);
        });
        audio.src = URL.createObjectURL(blob);
    });
}
