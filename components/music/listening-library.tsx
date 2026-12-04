"use client";
// Selectively adapted from momo's listening space; existing chat presentation stays intact.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Headphones, Music2, Pause, Play, Plus, Search, Trash2, Pencil } from "lucide-react";
import { useMusicControls } from "@/lib/music-context";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatSessions } from "@/lib/chat-storage";
import { getListeningRoom, sendListeningInvitation } from "@/lib/listen-together";
import { LISTENING_LIBRARY_EVENT, createListeningPlaylist, deleteListeningPlaylist, editListeningPlaylist, listeningRanking, loadListeningHistory, loadListeningPlaylists, songForListeningLibrary, type SharedListeningSong } from "@/lib/listening-library";
import type { MusicTrack } from "@/lib/music-storage";
import { ListeningAvatar, useListeningPresence } from "./listening-presence";
import { ListeningNoteReplay } from "./listening-note-panel";
import { ListeningDeck } from "./listening-deck";
import ListeningAlbumShelf from "./listening-album-shelf";
import styles from "./listening-library.module.css";

const PAGE_SIZE = 40;
export default function ListeningLibrary({ tracks }: { tracks: MusicTrack[] }) {
    const player = useMusicControls(), presence = useListeningPresence();
    const [revision, refresh] = useState(0);
    const [tab, setTab] = useState<"rank" | "library">("library");
    const [scope, setScope] = useState(() => getListeningRoom()?.sessionId || "");
    const [albumId, setAlbumId] = useState<string | null>(null);
    const [editing, setEditing] = useState(false), [name, setName] = useState("");
    const [deleting, setDeleting] = useState(false);
    const [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
    const [picker, setPicker] = useState(false), [query, setQuery] = useState("");
    const [searchResults, setSearchResults] = useState<MusicTrack[]>([]);
    const [limit, setLimit] = useState(PAGE_SIZE), [pickLimit, setPickLimit] = useState(PAGE_SIZE);
    useEffect(() => {
        const update = () => refresh(n => n + 1);
        const events = [LISTENING_LIBRARY_EVENT, "chat-sessions-updated", "chat-characters-updated", "kv-db-hydrated"];
        events.forEach(e => window.addEventListener(e, update)); return () => events.forEach(e => window.removeEventListener(e, update));
    }, []);
    const characters = useMemo(() => loadCharacters(), [revision]);
    const sessions = useMemo(() => loadChatSessions().filter(s => !s.isSpectator), [revision]);
    const label = (id: string) => { const s = sessions.find(s => s.id === id); return s?.isGroup ? s.groupName || "群聊" : s?.alias || characters.find(c => c.id === s?.contactId)?.name || "选择聊天"; };
    const selectedId = sessions.find(item => item.id === scope)?.id || presence.room?.sessionId || sessions[0]?.id || "";
    const session = sessions.find(s => s.id === selectedId);
    const contact = characters.find(character => character.id === session?.contactId);
    const noteSession = sessions.find(item => item.id === presence.room?.sessionId) || session;
    const playlists = useMemo(() => loadListeningPlaylists().filter(p => session && p.sessionId === selectedId), [revision, selectedId]);
    const album = playlists.find(p => p.id === albumId);
    const recentHistory = useMemo(() => loadListeningHistory(selectedId).slice(0, 8), [revision, selectedId]);
    const ranking = useMemo(() => listeningRanking().filter(r => characters.some(c => c.id === r.characterId)), [revision, characters]);
    const selectable = useMemo(() => {
        const map = new Map([...tracks, ...player.queue, ...searchResults].map(t => [t.id, t]));
        return [...map.values()].filter(t => `${t.title} ${t.artist}`.toLowerCase().includes(query.trim().toLowerCase()));
    }, [tracks, player.queue, searchResults, query]);
    useEffect(() => { setAlbumId(null); setEditing(false); setDeleting(false); setPicker(false); setLimit(PAGE_SIZE); setNotice(""); }, [selectedId]);
    useEffect(() => { setPickLimit(PAGE_SIZE); }, [query]);
    useEffect(() => {
        if (presence.room?.status !== "invited") setNotice(value => value.startsWith("邀请已发送") ? "" : value);
    }, [presence.room?.status]);
    const act = (fn: () => void) => { try { fn(); setNotice(""); } catch (e) { setNotice(e instanceof Error ? e.message : "操作失败，请重试"); } };
    const add = (track: MusicTrack) => { if (album) act(() => editListeningPlaylist(selectedId, album.id, "self", { add: songForListeningLibrary(track) })); };
    const artwork = (songs: SharedListeningSong[]) => { const song = songs.at(-1); return song?.coverUrl || tracks.find(t => t.id === song?.id)?.coverUrl; };
    const play = async (song: SharedListeningSong) => {
        if (busy) return; setBusy(true); setNotice("");
        try {
            const { getMusicControlBridge } = await import("@/lib/music-control-bridge"); const bridge = getMusicControlBridge();
            if (!bridge) throw new Error("播放器尚未准备好，请重试");
            const current = bridge.getState();
            if (current.currentTrack?.id === song.id) { if (current.isPlaying) bridge.pause(); else bridge.resume(); return; }
            const track = song.source === "local" ? tracks.find(t => t.id === song.id) : { id: song.id, title: song.title, artist: song.artist, coverUrl: song.coverUrl, duration: 0, liked: false, addedAt: new Date().toISOString() };
            if (!track) throw new Error("本地歌曲已移除，请重新导入");
            const result = await bridge.playTrack(track); if (!result.ok) throw new Error(result.message);
        } catch (e) { setNotice(e instanceof Error ? e.message : "播放失败，请重试"); } finally { setBusy(false); }
    };
    const search = async () => {
        if (busy || !query.trim()) return; setBusy(true); setNotice("");
        try {
            const service = await import("@/lib/music-service");
            if (!service.isNeteaseConfigured()) throw new Error("在线搜索需要先在音乐设置中配置网易云接口；也可直接选本地歌曲");
            const results = await service.searchNetease(query.trim());
            setSearchResults(results.map(r => ({ id: `netease_${r.id}`, title: r.name, artist: r.artists, duration: r.duration / 1000, coverUrl: r.coverUrl, liked: false, addedAt: new Date().toISOString() })));
            if (!results.length) setNotice("没有找到歌曲，换个关键词试试");
        } catch (e) { setNotice(e instanceof Error ? e.message : "搜索失败，请重试"); } finally { setBusy(false); }
    };
    const invite = () => {
        if (!session) return;
        try { sendListeningInvitation(selectedId, player.currentTrack || undefined); setNotice("邀请已发送，等待角色回应"); }
        catch (error) { setNotice(error instanceof Error ? error.message : "邀请失败，请重试"); }
    };
    return <section className={styles.page} aria-label="一起听空间">
        {!album && <>
            <ListeningDeck presence={presence} companion={session ? { name: label(selectedId), avatar: contact?.avatar } : undefined}
                noteSession={noteSession?.id || ""} noteLabel={noteSession ? label(noteSession.id) : ""}/>
            <label className={styles.scope}>选择聊天<select value={session ? selectedId : ""} onChange={e => setScope(e.target.value)}><option value="" disabled>选择聊天</option>{sessions.map(s => <option key={s.id} value={s.id}>{label(s.id)}{s.isGroup ? " · 群聊" : ""}</option>)}</select></label>
            {!presence.room && <button className={styles.invite} disabled={!session} onClick={invite}><Headphones size={17}/>邀请一起听</button>}
            <nav className={styles.tabs} aria-label="一起听内容"><button aria-pressed={tab === "library"} onClick={() => setTab("library")}>共同歌单</button><button aria-pressed={tab === "rank"} onClick={() => setTab("rank")}>陪伴时光</button></nav>
        </>}
        {album ? <>
            <header className={styles.detailHeader}><button aria-label="返回共同歌单" onClick={() => { setAlbumId(null); setEditing(false); setDeleting(false); setPicker(false); }}><ArrowLeft size={22}/></button><h2>{album.name}</h2><button aria-label="重命名歌单" onClick={() => { setEditing(true); setName(album.name); }}><Pencil size={18}/></button></header>
            {editing && <form className={styles.form} onSubmit={e => { e.preventDefault(); act(() => { editListeningPlaylist(selectedId, album.id, "self", { name }); setEditing(false); }); }}><input aria-label="歌单名称" maxLength={60} value={name} onChange={e => setName(e.target.value)} autoFocus/><button type="submit" disabled={!name.trim()}>保存</button><button type="button" onClick={() => setEditing(false)}>取消</button></form>}
            <div className={styles.detailIdentity}><span className={styles.detailArt}>{artwork(album.songs) ? <img src={artwork(album.songs)} alt=""/> : <Music2 size={42} strokeWidth={1}/>}</span><span>{label(selectedId)}<small>{album.songs.length} 首共同收藏</small></span></div>
            <div className={styles.actions}><button onClick={() => setPicker(!picker)} aria-expanded={picker}><Plus size={17}/>添加歌曲</button><button disabled={!player.currentTrack} onClick={() => player.currentTrack && add(player.currentTrack)}>加入当前播放</button></div>
            {picker && <div className={styles.picker}>
                <form className={styles.form} onSubmit={e => { e.preventDefault(); void search(); }}><input aria-label="搜索本地或在线歌曲" placeholder="歌名或歌手" value={query} onChange={e => setQuery(e.target.value)}/><button disabled={busy || !query.trim()} type="submit"><Search size={18}/>在线搜</button></form>
                <p>本地音乐、播放队列与在线搜索结果</p>
                {selectable.slice(0, pickLimit).map(t => { const included = album.songs.some(s => s.id === t.id); return <div className={styles.song} key={t.id}><span><strong>{t.title}</strong><small>{t.artist}</small></span><button disabled={included} aria-label={`${included ? "已添加" : "添加"}${t.title}`} onClick={() => add(t)}>{included ? <Check size={19}/> : <Plus size={19}/>}</button></div>; })}
                {selectable.length > pickLimit && <button onClick={() => setPickLimit(n => n + PAGE_SIZE)}>显示更多歌曲</button>}
                {!selectable.length && <p>没有匹配的本地歌曲，可以输入歌名在线搜索。</p>}
            </div>}
            {!album.songs.length && <p className={styles.empty}>歌单还是空的，加入第一首歌吧。</p>}
            <ol className={styles.songs}>{album.songs.slice(0, limit).map(song => <li className={styles.song} key={song.id}><button className={styles.play} aria-label={`${player.currentTrack?.id === song.id && player.isPlaying ? "暂停" : "播放"}${song.title}`} disabled={busy} onClick={() => void play(song)}>{player.currentTrack?.id === song.id && player.isPlaying ? <Pause size={18}/> : <Play size={18}/>}</button><span><strong>{song.title}</strong><small>{song.artist} · {song.addedBy === "self" ? "你" : characters.find(c => c.id === song.addedBy)?.name || "成员"}加入</small></span><button aria-label={`移除${song.title}`} onClick={() => act(() => editListeningPlaylist(selectedId, album.id, "self", { removeId: song.id }))}><Trash2 size={17}/></button></li>)}</ol>
            {album.songs.length > limit && <button onClick={() => setLimit(n => n + PAGE_SIZE)}>显示更多歌曲</button>}
            <div className={styles.delete}>{deleting ? <><span>删除这张共同歌单？本地音乐会保留。</span><button onClick={() => act(() => { deleteListeningPlaylist(selectedId, album.id); setAlbumId(null); setDeleting(false); })}>确认删除</button><button onClick={() => setDeleting(false)}>取消</button></> : <button onClick={() => setDeleting(true)}>删除歌单</button>}</div>
        </> : tab === "library" ? <>
            <div className={styles.sectionHead}><h3>{session ? label(selectedId) : "共同歌单"}</h3><button disabled={!session} onClick={() => { setEditing(!editing); setName(""); }}><Plus size={17}/>新歌单</button></div>
            {editing && <form className={styles.form} onSubmit={e => { e.preventDefault(); act(() => { const p = createListeningPlaylist(selectedId, name); setAlbumId(p.id); setEditing(false); }); }}><input autoFocus aria-label="新歌单名称" placeholder="给歌单起个名字" maxLength={60} value={name} onChange={e => setName(e.target.value)}/><button disabled={!name.trim()} type="submit">创建</button><button type="button" onClick={() => setEditing(false)}>取消</button></form>}
            {!playlists.length && <p className={styles.empty}>{session ? "还没有共同歌单。为你们喜欢的歌留一个位置。" : "先建立一个聊天，再收藏共同的歌曲。"}</p>}
            <ListeningAlbumShelf>{playlists.map(p => <div key={p.id} className={styles.albumCard}><button onClick={() => { setAlbumId(p.id); setLimit(PAGE_SIZE); }}><span className={styles.albumArt}>{artwork(p.songs) ? <img src={artwork(p.songs)} alt="" loading="lazy"/> : <Music2 size={36} strokeWidth={1}/>}</span><strong>{p.name}</strong><small>{p.songs.length} 首 · 共同收藏</small></button></div>)}</ListeningAlbumShelf>
        </> : <>
            <div className={styles.sectionHead}><h3>累计一起听时长</h3></div><p className={styles.caption}>只累计你与已加入成员实际播放的时间，暂停和跳转不会增加时长。</p>
            {!ranking.length && <p className={styles.empty}>还没有一起听的时光。下一首歌，邀请喜欢的人一起听。</p>}
            <ol className={styles.ranking}>{ranking.slice(0, limit).map(r => { const c = characters.find(c => c.id === r.characterId)!; return <li key={c.id}><span className={styles.rank}>{r.rank}</span><span className={styles.avatar}><ListeningAvatar src={c.avatar} name={c.name}/></span><strong>{c.name}</strong><span className={styles.time}>{r.milliseconds < 60000 ? "不足1分钟" : `${Math.floor(r.milliseconds / 60000)} 分钟`}</span></li>; })}</ol>
            {ranking.length > limit && <button onClick={() => setLimit(n => n + PAGE_SIZE)}>显示更多成员</button>}
            {recentHistory.length > 0 && <section aria-label="这个聊天的共听记录">
                <div className={styles.sectionHead}><h3>这个聊天的共听记录</h3></div>
                <ul className={styles.sessionHistory}>{recentHistory.map(entry => {
                    const date = new Date(entry.endedAt), seconds = Math.floor((entry.milliseconds || 0) / 1000);
                    const time = seconds < 60 ? `${Math.max(1, seconds)} 秒` : `${Math.floor(seconds / 60)} 分钟`;
                    return <li key={entry.roomId}>
                        <time dateTime={date.toISOString()}>{date.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}</time>
                        <span>{entry.milliseconds && entry.milliseconds > 0 ? `实际播放 ${time}` : "已留存共听记录"}</span>
                    </li>;
                })}</ul>
            </section>}
        </>}
        {noteSession && <ListeningNoteReplay sessionId={noteSession.id}/>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
    </section>;
}
