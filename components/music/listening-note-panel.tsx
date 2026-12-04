"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Clock3, MessageSquarePlus } from "lucide-react";
import { useMusicControls, useMusicPlayer } from "@/lib/music-context";
import { getListeningRoom, subscribeListeningRoom } from "@/lib/listen-together";
import { getMusicControlBridge } from "@/lib/music-control-bridge";
import type { ListeningSample } from "@/lib/listening-clock";
import {
    LISTENING_NOTES_EVENT, LISTENING_NOTE_MAX_LENGTH, loadListeningNotes, notesReachedDuringPlayback,
    removeListeningNote, saveListeningNote, setListeningNoteReplay, type ListeningNote,
} from "@/lib/listening-notes";
import { lyricTimestamp } from "@/lib/music-listening";
import styles from "./listening-library.module.css";

const emptyNotes = { notes: [] as ListeningNote[], replay: false };
const timeLabel = (timeMs: number) => lyricTimestamp(timeMs / 1000);

function useStoredNotes(sessionId: string, trackId: string) {
    const [stored, setStored] = useState(emptyNotes);
    const [readError, setReadError] = useState("");
    useEffect(() => {
        const update = () => {
            try {
                setStored(loadListeningNotes(sessionId, trackId));
                setReadError("");
            } catch (error) {
                setStored(emptyNotes);
                setReadError(error instanceof Error ? error.message : "无法读取本地留言");
            }
        };
        update();
        window.addEventListener(LISTENING_NOTES_EVENT, update);
        window.addEventListener("kv-db-hydrated", update);
        return () => {
            window.removeEventListener(LISTENING_NOTES_EVENT, update);
            window.removeEventListener("kv-db-hydrated", update);
        };
    }, [sessionId, trackId]);
    return { stored, readError };
}

export function ListeningNotePanel({ sessionId, trackId, label }: { sessionId: string; trackId: string; label: string }) {
    const player = useMusicControls();
    const { stored, readError } = useStoredNotes(sessionId, trackId);
    const [draft, setDraft] = useState<ListeningNote | null>(null);
    const [confirmDelete, setConfirmDelete] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const id = useId();

    const write = async (operation: () => Promise<void>, success: () => void = () => {}) => {
        if (busy) return;
        setBusy(true);
        setNotice("");
        try { await operation(); success(); }
        catch (error) { setNotice(error instanceof Error ? error.message : "无法确认已保存，请重试"); }
        finally { setBusy(false); }
    };
    const capture = () => {
        const playback = getMusicControlBridge()?.getState();
        if (!playback || playback.currentTrack?.id !== trackId || !Number.isFinite(playback.currentTime)
            || !Number.isFinite(playback.duration) || playback.duration <= 0) {
            setNotice("歌曲尚未准备好，请稍后再试");
            return;
        }
        const now = Date.now();
        setNotice("");
        setDraft({
            id: globalThis.crypto?.randomUUID?.() ?? `listening-note-${now}-${Math.random().toString(36).slice(2)}`,
            trackId, sessionId, createdAt: now, text: "",
            timeMs: Math.round(Math.max(0, Math.min(playback.duration, playback.currentTime)) * 1000),
        });
    };
    const save = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (draft) void write(() => saveListeningNote(draft), () => { setDraft(null); setNotice("留言已保存到本机"); });
    };

    return <section className={styles.notes} aria-labelledby={id}>
        <div className={styles.noteHead}>
            <div><h3 id={id}>时间戳留言</h3><p>{label} · 仅保存在本机</p></div>
            <button type="button" disabled={busy || !player.duration} onClick={capture}><MessageSquarePlus size={17} aria-hidden="true"/>记下此刻</button>
        </div>
        <label className={styles.replayChoice}>
            <input type="checkbox" checked={stored.replay} disabled={busy} onChange={event => {
                const checked = event.currentTarget.checked;
                void write(() => setListeningNoteReplay(sessionId, checked));
            }}/>
            再听时显示留言
        </label>
        {draft && <form className={styles.noteForm} onSubmit={save}>
            <label htmlFor={`${id}-draft`}>留言 · {timeLabel(draft.timeMs)}</label>
            <textarea id={`${id}-draft`} autoFocus rows={3} value={draft.text} maxLength={LISTENING_NOTE_MAX_LENGTH}
                onChange={event => setDraft({ ...draft, text: event.target.value })}/>
            <div>
                <button type="submit" disabled={busy || !draft.text.trim()}>保存留言</button>
                <button type="button" disabled={busy} onClick={() => setDraft(null)}>取消</button>
            </div>
        </form>}
        {(notice || readError) && <p className={styles.noteNotice} role="status">{notice || readError}</p>}
        {stored.notes.length > 0 && <details className={styles.noteList}>
            <summary>本曲留言 · {stored.notes.length} 条</summary>
            <ul>{stored.notes.map(note => <li key={note.id}>
                <button type="button" aria-label={`跳到 ${timeLabel(note.timeMs)} 的留言`} onClick={() => player.seek(note.timeMs / 1000)}>
                    <Clock3 size={14} aria-hidden="true"/> {timeLabel(note.timeMs)}
                </button>
                <p>{note.text}</p>
                {confirmDelete === note.id ? <div className={styles.noteConfirm}>
                    <button type="button" disabled={busy} onClick={() => void write(() => removeListeningNote(sessionId, trackId, note.id), () => {
                        setConfirmDelete("");
                        if (draft?.id === note.id) setDraft(null);
                    })}>确认删除</button>
                    <button type="button" disabled={busy} onClick={() => setConfirmDelete("")}>取消</button>
                </div> : <div className={styles.noteConfirm}>
                    <button type="button" aria-label={`编辑 ${timeLabel(note.timeMs)} 的留言`} disabled={busy} onClick={() => { setDraft(note); setNotice(""); }}>编辑</button>
                    <button type="button" aria-label={`删除 ${timeLabel(note.timeMs)} 的留言`} disabled={busy} onClick={() => setConfirmDelete(note.id)}>删除</button>
                </div>}
            </li>)}</ul>
        </details>}
    </section>;
}

export function ListeningNoteReplay({ sessionId, fullPlayer = false }: { sessionId: string; fullPlayer?: boolean }) {
    const player = useMusicControls();
    const trackId = player.currentTrack?.id;
    if (!trackId || player.showFullPlayer !== fullPlayer) return null;
    return <ListeningNoteReplayForTrack key={JSON.stringify([sessionId, trackId])}
        sessionId={sessionId} trackId={trackId} fullPlayer={fullPlayer}/>;
}

function ListeningNoteReplayForTrack({ sessionId, trackId, fullPlayer }: { sessionId: string; trackId: string; fullPlayer: boolean }) {
    const { stored } = useStoredNotes(sessionId, trackId);
    return stored.replay && stored.notes.length > 0
        ? <ListeningNoteRecall sessionId={sessionId} trackId={trackId} notes={stored.notes} fullPlayer={fullPlayer}/>
        : null;
}

const serverRoom = () => null;
export function PlayerListeningNoteReplay() {
    const room = useSyncExternalStore(subscribeListeningRoom, getListeningRoom, serverRoom);
    return room?.status === "joined" ? <ListeningNoteReplay sessionId={room.sessionId} fullPlayer/> : null;
}

/** Only the optional recall strip subscribes to the audio clock. */
function ListeningNoteRecall({ sessionId, trackId, notes, fullPlayer }: { sessionId: string; trackId: string; notes: ListeningNote[]; fullPlayer: boolean }) {
    const player = useMusicPlayer();
    const [recalled, setRecalled] = useState<ListeningNote[]>([]);
    const previousSample = useRef<ListeningSample | null>(null);
    const recallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const clearRecall = useCallback(() => {
        if (recallTimer.current) clearTimeout(recallTimer.current);
        recallTimer.current = null;
        setRecalled([]);
    }, []);

    useEffect(() => {
        if (player.currentTrack?.id !== trackId) {
            previousSample.current = null;
            clearRecall();
            return;
        }
        const current: ListeningSample = {
            roomId: sessionId, trackId, at: performance.now(), time: player.currentTime,
            playing: player.isPlaying, progressEpoch: player.progressEpoch, members: [],
        };
        const previous = previousSample.current;
        previousSample.current = current;
        if (previous && previous.progressEpoch !== current.progressEpoch) clearRecall();
        const reached = notesReachedDuringPlayback(previous, current, notes);
        if (reached.length) {
            if (recallTimer.current) clearTimeout(recallTimer.current);
            setRecalled(reached);
            recallTimer.current = setTimeout(() => { setRecalled([]); recallTimer.current = null; }, 5500);
        }
    }, [sessionId, trackId, player.currentTrack?.id, player.currentTime, player.isPlaying, player.progressEpoch, notes, clearRecall]);

    useEffect(() => () => { if (recallTimer.current) clearTimeout(recallTimer.current); }, []);

    return <div className={styles.recall} data-full-player={fullPlayer ? "" : undefined} aria-live="polite">
        {recalled.map(note => notes.find(saved => saved.id === note.id)).filter(note => note !== undefined).map(note =>
            <p key={note.id}><strong>{timeLabel(note.timeMs)}</strong><span>{note.text}</span></p>)}
    </div>;
}
