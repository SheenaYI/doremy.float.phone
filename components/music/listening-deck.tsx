"use client";

import { Headphones, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useMusicControls } from "@/lib/music-context";
import { MusicVinyl } from "./music-vinyl";
import { ListeningAvatar, ListeningPlayerPresence, type useListeningPresence } from "./listening-presence";
import { ListeningNotePanel } from "./listening-note-panel";
import styles from "./listening-library.module.css";

type Props = {
    presence: ReturnType<typeof useListeningPresence>;
    companion?: { name: string; avatar?: string | null };
    noteSession: string;
    noteLabel: string;
};

export function ListeningDeck({ presence, companion, noteSession, noteLabel }: Props) {
    const player = useMusicControls();
    const room = presence.room;
    const track = player.currentTrack;
    const active = room?.status === "joined";
    const groupMember = room?.isGroup ? presence.members.find(member => member.status === "joined") : undefined;
    const partner = room ? { name: groupMember?.name ?? presence.name, avatar: room.isGroup ? groupMember?.avatar : presence.avatar } : companion;
    const playing = Boolean(track && player.isPlaying);
    const status = room?.status === "invited" ? "等待回应" : active ? "正在一起听" : "自由聆听";

    return <>
        <div className={styles.deck}>
            <div className={styles.deckTop}><h2>唱片机</h2><span><i data-joined={active ? "" : undefined}/>{status}</span></div>
            <div className={styles.recordStage}>
                <button className={styles.recordButton} type="button" disabled={!track} aria-label="打开一起听播放器" onClick={player.openFullPlayer}>
                    <MusicVinyl coverUrl={track?.coverUrl} playing={playing}/>
                </button>
                {partner && <div className={styles.orbitPath} data-orbiting={active && playing ? "" : undefined} aria-hidden="true">
                    <span className={styles.orbitDot}><span><ListeningAvatar src={presence.userAvatar} name={presence.userName}/></span></span>
                    <span className={styles.orbitDot}><span><ListeningAvatar src={partner.avatar} name={partner.name}/></span></span>
                </div>}
            </div>
            <div className={styles.deckIdentity}>
                <span>{presence.userName}{partner && <> <b>×</b> {partner.name}</>}</span>
                {room && <ListeningPlayerPresence compact/>}
            </div>
            <div className={styles.nowPlaying}>
                <div className={styles.nowText}>
                    <strong>{track?.title || "还没有点歌"}</strong>
                    <small>{track ? [track.artist, playing ? "播放中" : "已暂停"].filter(Boolean).join(" · ") : "从共同歌单选择一首歌"}</small>
                </div>
                <div className={styles.deckControls} aria-label="一起听播放控制">
                    <button type="button" aria-label="一起听上一首" disabled={!track || !player.queue.length} onClick={player.prev}><SkipBack size={18}/></button>
                    <button className={styles.deckPlay} type="button" aria-label={playing ? "暂停一起听播放" : "继续一起听播放"} disabled={!track} onClick={player.togglePlay}>
                        {playing ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}
                    </button>
                    <button type="button" aria-label="一起听下一首" disabled={!track || !player.queue.length} onClick={player.next}><SkipForward size={18}/></button>
                </div>
            </div>
            {player.queue.length > 0 && <details className={styles.deckQueue}>
                <summary><Headphones size={16} aria-hidden="true"/>播放队列 <span>{player.queue.length} 首</span></summary>
                <ol>{player.queue.map(song => <li key={song.id}>
                    <button type="button" aria-current={song.id === track?.id ? "true" : undefined} onClick={() => player.playTrack(song)}>{song.title}</button>
                </li>)}</ol>
            </details>}
        </div>
        {track && noteSession && <ListeningNotePanel key={JSON.stringify([noteSession, track.id])} sessionId={noteSession} trackId={track.id} label={noteLabel}/>}
    </>;
}
