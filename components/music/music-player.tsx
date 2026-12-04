// components/music/music-player.tsx — Full-screen immersive music player
// Switch between artwork and centered lyrics, with an optional vinyl style.
// A vinyl mode is kept as a switchable style for nostalgia.
"use client";

import privateStyles from "./music-private.module.css";
import { loadLyricFollowDelay, useMusicTheme } from "@/lib/music-theme";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMusicPlayer, type PlayMode } from "@/lib/music-context";
import { scrollElementWithinContainer } from "@/lib/dom-scroll";
import { kvGet, kvSet } from "@/lib/kv-db";
import { extractCoverPalette, DEFAULT_COVER_PALETTE, type CoverPalette } from "@/lib/cover-color";
import {
    getUserPlaylists, addTracksToPlaylist, removeTracksFromPlaylist, getNeteasePlayInfo,
    isNeteaseConfigured, recordTrackPlaylist, removeTrackPlaylistRecord, getTrackPlaylistId,
    getSongCommentPage, getNeteaseSongDetail,
    type NeteasePlaylist,
} from "@/lib/music-service";
import MusicCommentsPage from "./music-comments";
import MusicArtistPage from "./music-artist";
import { ListeningPlayerPresence } from "./listening-presence";
import { MusicMarquee } from "@/components/widgets/music-marquee";
import { loadMusicBg, playerBgStyle, MUSIC_BG_EVENT, type MusicBgConfig } from "@/lib/music-bg";
import { createMusicListeningContext, lyricTimestamp, type MusicListeningContext, type TimedLyric } from "@/lib/music-listening";
import { LyricShareCard } from "./lyric-share-card";
import { Image as CoverIcon, ListMusic, Send } from "lucide-react";
import { lyricRange, activeLyricIndex } from "@/lib/lyric-selection";
import { getMusicControlBridge } from "@/lib/music-control-bridge";
import { LOCAL_IDENTITY_ID } from "@/lib/local-identity";

const PLAY_MODE_ICONS: Record<PlayMode, { svg: string; label: string }> = {
    sequence: {
        svg: `<path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
        label: "顺序播放",
    },
    shuffle: {
        svg: `<path d="M18 4l3 3-3 3M18 14l3 3-3 3M3 7h3a5 5 0 0 1 5 5 5 5 0 0 0 5 5h5M21 7h-5a5 5 0 0 0-3.16 1.13M3 17h3a5 5 0 0 0 3.16-1.13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
        label: "随机播放",
    },
    "repeat-one": {
        svg: `<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><text x="12" y="15" text-anchor="middle" fill="currentColor" font-size="8" font-weight="bold">1</text>`,
        label: "单曲循环",
    },
};

function formatCount(value: number): string {
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value >= 100000000) return `${Math.round(value / 10000000) / 10}亿`;
    if (value >= 10000) return `${Math.round(value / 1000) / 10}万`;
    return String(value);
}

type PlayerStyle = "modern" | "vinyl";
type BodyView = "cover" | "lyrics";

export default function MusicPlayer() {
    const player = useMusicPlayer();
    const musicTheme = useMusicTheme();
    const seekPointer = useRef<number | null>(null);
    const [dragTime, setDragTime] = useState<number | null>(null);
    const [view, setView] = useState<BodyView>("cover");
    const [playerStyle, setPlayerStyle] = useState<PlayerStyle>(() =>
        (typeof window !== "undefined" && kvGet("music-player-style") === "vinyl") ? "vinyl" : "modern");
    const [showQueue, setShowQueue] = useState(false);
    const [showComments, setShowComments] = useState(false);
    const [artistView, setArtistView] = useState<{ id: number; name: string } | null>(null);
    const [palette, setPalette] = useState<CoverPalette>(DEFAULT_COVER_PALETTE);
    const [bgCfg, setBgCfg] = useState<MusicBgConfig>(() => loadMusicBg());
    const [commentTotal, setCommentTotal] = useState(0);

    useEffect(() => {
        const handleBgChange = () => setBgCfg(loadMusicBg());
        window.addEventListener(MUSIC_BG_EVENT, handleBgChange);
        return () => window.removeEventListener(MUSIC_BG_EVENT, handleBgChange);
    }, []);

    // kv cache hydrates asynchronously from IndexedDB — the initial read above
    // may run before it's ready, silently dropping the saved vinyl preference
    // and custom background. Re-read a few times until hydration has settled.
    useEffect(() => {
        const timers = [300, 1200, 3000].map(ms => setTimeout(() => {
            const stored = kvGet("music-player-style");
            if (stored === "vinyl" || stored === "modern") {
                setPlayerStyle(prev => (prev === stored ? prev : stored));
            }
            setBgCfg(prev => {
                const fresh = loadMusicBg();
                return JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh;
            });
        }, ms));
        return () => timers.forEach(clearTimeout);
    }, []);
    const [musicToast, setMusicToast] = useState<string | null>(null);
    const [pendingPlayTrackId, setPendingPlayTrackId] = useState<string | null>(null);
    const musicToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const musicLoadingFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentTime = dragTime ?? player.currentTime;
    const progress = player.duration > 0 ? currentTime / player.duration : 0;

    const formatTime = (s: number) => {
        if (!s || !isFinite(s)) return "0:00";
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, "0")}`;
    };

    const clearMusicToast = useCallback(() => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setMusicToast(null);
        setPendingPlayTrackId(null);
    }, []);

    const showMusicToast = useCallback((text: string, duration = 2000) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setPendingPlayTrackId(null);
        setMusicToast(text);
        if (duration > 0) {
            musicToastTimerRef.current = setTimeout(() => {
                setMusicToast(null);
                musicToastTimerRef.current = null;
            }, duration);
        }
    }, []);

    const beginMusicLoadingToast = useCallback((trackId: string) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        setPendingPlayTrackId(trackId);
        setMusicToast("加载音乐中...");
        musicLoadingFallbackRef.current = setTimeout(() => {
            setMusicToast(null);
            setPendingPlayTrackId(null);
            musicLoadingFallbackRef.current = null;
        }, 8000);
    }, []);

    useEffect(() => {
        if (!pendingPlayTrackId || player.currentTrack?.id !== pendingPlayTrackId) return;
        clearMusicToast();
    }, [clearMusicToast, pendingPlayTrackId, player.currentTrack?.id]);

    useEffect(() => () => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
    }, []);

    // ── Ambient palette from cover art ──
    const coverUrl = player.currentTrack?.coverUrl;
    useEffect(() => {
        let cancelled = false;
        extractCoverPalette(coverUrl).then(p => { if (!cancelled) setPalette(p); });
        return () => { cancelled = true; };
    }, [coverUrl]);

    // ── Comment count for current track ──
    const isNeteaseTrack = player.currentTrack?.id?.startsWith("netease_") ?? false;
    const neteaseId = isNeteaseTrack ? parseInt(player.currentTrack!.id.replace("netease_", ""), 10) : 0;

    useEffect(() => {
        setCommentTotal(0);
        setShowComments(false);
        setArtistView(null);
        if (!neteaseId || !isNeteaseConfigured()) return;
        let cancelled = false;
        getSongCommentPage(neteaseId, 0, 1).then(page => {
            if (!cancelled) setCommentTotal(page.total);
        });
        return () => { cancelled = true; };
    }, [neteaseId]);

    const seekAtPointer = (element: HTMLInputElement, clientX: number) => {
        const { left, width } = element.getBoundingClientRect();
        return Math.max(0, Math.min(1, (clientX - left) / Math.max(1, width))) * player.duration;
    };

    useEffect(() => {
        seekPointer.current = null;
        setDragTime(null);
    }, [player.currentTrack?.id]);

    const cyclePlayMode = useCallback(() => {
        const modes: PlayMode[] = ["sequence", "shuffle", "repeat-one"];
        const idx = modes.indexOf(player.playMode);
        player.setPlayMode(modes[(idx + 1) % modes.length]);
    }, [player]);

    const togglePlayerStyle = useCallback(() => {
        setPlayerStyle(prev => {
            const next: PlayerStyle = prev === "modern" ? "vinyl" : "modern";
            try { kvSet("music-player-style", next); } catch { /* ignore */ }
            showMusicToast(next === "vinyl" ? "已切换为黑胶唱片样式" : "已切换为现代封面样式");
            return next;
        });
    }, [showMusicToast]);

    const lyrics = useMemo<TimedLyric[]>(() => {
        const lines: TimedLyric[] = [];
        for (const line of (player.currentTrack?.lyrics || "").split("\n")) {
            const times = Array.from(line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g));
            const text = line.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g, "").trim();
            for (const [, minutes, seconds] of times) {
                if (text) lines.push({ time: Number(minutes) * 60 + Number(seconds), text });
            }
        }
        return lines.sort((a, b) => a.time - b.time);
    }, [player.currentTrack?.lyrics]);
    const activeLyricIdx = activeLyricIndex(lyrics, player.currentTime);
    const lyricsContainerRef = useRef<HTMLDivElement>(null);
    const [manualLyrics, setManualLyrics] = useState(false);
    const followTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [lyricSelection, setLyricSelection] = useState<[number, number] | null>(null);
    const [selectedLyric, setSelectedLyric] = useState<MusicListeningContext | null>(null);
    const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const tapTimer = useRef<{ index: number | null; timer: ReturnType<typeof setTimeout> } | null>(null);
    const lyricPointer = useRef<{ id: number; x: number; y: number; moved: boolean; selecting: boolean } | null>(null);
    const suppressLyricClick = useRef(false);
    const selectionRef = useRef<[number, number] | null>(null);

    const cancelLyricTap = useCallback(() => {
        if (tapTimer.current) clearTimeout(tapTimer.current.timer);
        tapTimer.current = null;
    }, []);

    const cancelLyricPress = useCallback(() => {
        if (pressTimer.current) clearTimeout(pressTimer.current);
        pressTimer.current = null;
    }, []);

    const followLyrics = useCallback(() => {
        if (followTimer.current) clearTimeout(followTimer.current);
        followTimer.current = null;
        setManualLyrics(false);
    }, []);

    const browseLyrics = useCallback(() => {
        cancelLyricTap();
        if (followTimer.current) clearTimeout(followTimer.current);
        setManualLyrics(true);
        followTimer.current = setTimeout(followLyrics, loadLyricFollowDelay() * 1000);
    }, [cancelLyricTap, followLyrics]);

    useEffect(() => {
        if (view !== "lyrics" || manualLyrics || lyricSelection || activeLyricIdx < 0) return;
        const container = lyricsContainerRef.current;
        const line = container?.children[activeLyricIdx] as HTMLElement | undefined;
        if (container && line) scrollElementWithinContainer(container, line, {
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
            block: "center",
        });
    }, [activeLyricIdx, lyricSelection, lyrics, manualLyrics, view]);

    useEffect(() => {
        cancelLyricTap();
        cancelLyricPress();
        followLyrics();
        lyricPointer.current = null;
        suppressLyricClick.current = false;
        selectionRef.current = null;
        setLyricSelection(null);
        setSelectedLyric(null);
        return () => {
            cancelLyricTap();
            cancelLyricPress();
            if (followTimer.current) clearTimeout(followTimer.current);
        };
    }, [player.currentTrack?.id, view, cancelLyricTap, cancelLyricPress, followLyrics]);

    // A stationary long press reserves the remaining touch movement for range selection.
    useEffect(() => {
        const container = lyricsContainerRef.current;
        if (!container) return;
        const preventSelectionScroll = (event: TouchEvent) => {
            if (lyricPointer.current?.selecting && event.cancelable) event.preventDefault();
        };
        container.addEventListener("touchmove", preventSelectionScroll, { passive: false });
        return () => container.removeEventListener("touchmove", preventSelectionScroll);
    }, [view, lyrics.length]);

    const seekLyric = (index: number) => {
        const line = lyrics[index];
        if (line) {
            followLyrics();
            player.seek(line.time);
        }
    };

    const handleLyricTap = (event: React.MouseEvent<HTMLDivElement>) => {
        if (suppressLyricClick.current || selectionRef.current) return;
        const target = (event.target as HTMLElement).closest<HTMLElement>("[data-lyric-index]");
        const index = target ? Number(target.dataset.lyricIndex) : null;
        if (event.detail === 0 && index !== null) {
            cancelLyricTap();
            seekLyric(index);
            return;
        }
        const previous = tapTimer.current;
        cancelLyricTap();
        if (index !== null && previous?.index === index) {
            seekLyric(index);
            return;
        }
        tapTimer.current = {
            index,
            timer: setTimeout(() => {
                tapTimer.current = null;
                setView("cover");
            }, 320),
        };
    };

    /** 由当前播放快照生成歌词上下文；拿不到桥时退回播放器自身状态。 */
    const buildLyricContext = useCallback((reference?: TimedLyric, selectedLines?: TimedLyric[]) => {
        const bridge = getMusicControlBridge();
        const snapshot = bridge?.getState();
        const source = snapshot && snapshot.currentTrack?.id === player.currentTrack?.id ? snapshot : null;
        if (!source) return null;
        const context = createMusicListeningContext(source, LOCAL_IDENTITY_ID, new Date().toISOString(), reference);
        if (!context) return null;
        return selectedLines?.length ? { ...context, selectedLines, reference: reference ?? context.reference } : context;
    }, [player.currentTrack?.id]);

    const finishLyricRange = () => {
        const range = selectionRef.current;
        const picked = range ? lyricRange(lyrics, ...range) : [];
        if (!picked.length) return;
        const context = buildLyricContext({ time: picked[0].time, text: picked.map(line => line.text).join("\n") }, picked);
        if (context) setSelectedLyric(context);
        else {
            selectionRef.current = null;
            setLyricSelection(null);
        }
    };

    const startLyricPointer = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressLyricClick.current = false;
        cancelLyricPress();
        const pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, selecting: false };
        lyricPointer.current = pointer;
        const line = (event.target as HTMLElement).closest<HTMLElement>("[data-lyric-index]");
        if (!line) return;
        const index = Number(line.dataset.lyricIndex);
        const container = event.currentTarget;
        const capturePointer = event.pointerType === "mouse";
        pressTimer.current = setTimeout(() => {
            if (lyricPointer.current !== pointer || pointer.moved) return;
            cancelLyricTap();
            pointer.selecting = true;
            suppressLyricClick.current = true;
            if (capturePointer) container.setPointerCapture(pointer.id);
            selectionRef.current = [index, index];
            setLyricSelection([index, index]);
            setSelectedLyric(null);
        }, 420);
    };

    const moveLyricPointer = (event: React.PointerEvent<HTMLDivElement>) => {
        const pointer = lyricPointer.current;
        if (!pointer || pointer.id !== event.pointerId) return;
        if (pointer.selecting && selectionRef.current) {
            const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-lyric-index]");
            if (!hit || !event.currentTarget.contains(hit)) return;
            const range: [number, number] = [selectionRef.current[0], Number(hit.dataset.lyricIndex)];
            selectionRef.current = range;
            setLyricSelection(range);
            return;
        }
        if (!pointer.moved && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) {
            pointer.moved = true;
            suppressLyricClick.current = true;
            cancelLyricPress();
            browseLyrics();
        }
    };

    const endLyricPointer = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
        const pointer = lyricPointer.current;
        if (!pointer || pointer.id !== event.pointerId) return;
        lyricPointer.current = null;
        cancelLyricPress();
        if (pointer.selecting) finishLyricRange();
        if (cancelled || pointer.moved) {
            suppressLyricClick.current = true;
            browseLyrics();
        }
    };

    const sendSelectedLyric = useCallback(() => {
        if (!selectedLyric) return;
        window.dispatchEvent(new CustomEvent("open-mini-chat", {
            detail: {
                share: {
                    type: "music",
                    title: selectedLyric.title,
                    artist: selectedLyric.artist,
                    coverUrl: player.currentTrack?.coverUrl,
                    lyricMode: "share",
                    // 带上上下文，聊天侧据此渲染成取色歌词卡而不是普通分享卡
                    listeningContext: selectedLyric,
                },
            },
        }));
        setSelectedLyric(null);
        setLyricSelection(null);
        selectionRef.current = null;
    }, [selectedLyric, player.currentTrack?.coverUrl]);

    const [liked, setLiked] = useState(false);
    const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
    const [playlists, setPlaylists] = useState<NeteasePlaylist[]>([]);
    const [loadingPlaylists, setLoadingPlaylists] = useState(false);
    const [addResult, setAddResult] = useState<{ ok: boolean; message: string } | null>(null);

    // Sync liked state with current track
    useEffect(() => {
        setLiked(player.currentTrack?.liked ?? false);
    }, [player.currentTrack?.id, player.currentTrack?.liked]);

    // Clear add result after 2s
    useEffect(() => {
        if (!addResult) return;
        const t = setTimeout(() => setAddResult(null), 2000);
        return () => clearTimeout(t);
    }, [addResult]);

    const handleLike = useCallback(async () => {
        if (!player.currentTrack) return;
        const newLiked = !liked;
        setLiked(newLiked);
        if (newLiked) {
            // For Netease tracks, open playlist picker to add to a playlist
            if (isNeteaseTrack && isNeteaseConfigured()) {
                setShowPlaylistPicker(true);
                setLoadingPlaylists(true);
                getUserPlaylists().then(p => { setPlaylists(p); setLoadingPlaylists(false); });
            }
        } else {
            // Unlike — remove from Netease playlist if previously added
            if (isNeteaseTrack && neteaseId) {
                const pid = getTrackPlaylistId(neteaseId);
                if (pid) {
                    const result = await removeTracksFromPlaylist(pid, [neteaseId]);
                    removeTrackPlaylistRecord(neteaseId);
                    setAddResult(result);
                }
            }
        }
    }, [liked, player.currentTrack, isNeteaseTrack, neteaseId]);

    const handleAddToPlaylist = useCallback(async (playlist: NeteasePlaylist) => {
        if (!neteaseId) return;
        const result = await addTracksToPlaylist(playlist.id, [neteaseId]);
        if (result.ok) {
            recordTrackPlaylist(neteaseId, playlist.id);
        }
        setAddResult(result);
        setShowPlaylistPicker(false);
    }, [neteaseId]);

    const openShareViaChat = useCallback(() => {
        if (!player.currentTrack) return;
        window.dispatchEvent(new CustomEvent("open-mini-chat", {
            detail: { share: { type: "music", title: player.currentTrack.title, artist: player.currentTrack.artist } },
        }));
    }, [player.currentTrack]);

    const openMiniChat = useCallback(() => {
        window.dispatchEvent(new CustomEvent("open-mini-chat"));
    }, []);

    const openArtistPage = useCallback(async () => {
        if (!player.currentTrack) return;
        if (!isNeteaseTrack || !isNeteaseConfigured()) {
            showMusicToast("本地歌曲暂无歌手主页");
            return;
        }
        const detail = await getNeteaseSongDetail(neteaseId);
        const first = detail?.artistList?.[0];
        if (!first) {
            showMusicToast("没有找到歌手信息");
            return;
        }
        setArtistView(first);
    }, [player.currentTrack, isNeteaseTrack, neteaseId, showMusicToast]);

    const track = player.currentTrack;

    const getAdjacentTrack = (direction: "prev" | "next") => {
        if (player.queue.length === 0 || !player.currentTrack) return null;
        const idx = player.queue.findIndex(t => t.id === player.currentTrack!.id);
        if (idx < 0) return null;
        if (player.playMode === "shuffle") {
            return player.queue[Math.floor(Math.random() * player.queue.length)] ?? null;
        }
        const offset = direction === "next" ? 1 : -1;
        const nextIdx = (idx + offset + player.queue.length) % player.queue.length;
        return player.queue[nextIdx] ?? null;
    };

    const handleSwitchToTrack = useCallback(async (target: typeof player.currentTrack) => {
        if (!target) return;
        if (target.id.startsWith("netease_")) {
            beginMusicLoadingToast(target.id);
            const nid = parseInt(target.id.replace("netease_", ""), 10);
            const info = await getNeteasePlayInfo(nid);
            if (!info.url) {
                showMusicToast(info.reason || "加载失败，请稍后重试", 2600);
                return;
            }
            player.playUrl(info.url, target);
            if (info.trial) showMusicToast("VIP 歌曲，当前播放 30 秒试听", 2600);
            return;
        }
        player.playTrack(target);
    }, [beginMusicLoadingToast, player, showMusicToast]);

    const handlePrev = useCallback(() => {
        const target = getAdjacentTrack("prev");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.prev();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    const handleNext = useCallback(() => {
        const target = getAdjacentTrack("next");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.next();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    if (!track) return null;

    const hasLyrics = lyrics.length > 0;
    const modeInfo = PLAY_MODE_ICONS[player.playMode];
    const activeLyricText = activeLyricIdx >= 0 ? lyrics[activeLyricIdx]?.text : "";
    const customBg = playerBgStyle(bgCfg, musicTheme.resolved);
    const ambientVars = {
        "--mp-cover-tone": palette[0],
        ...(customBg || {}),
    } as React.CSSProperties;

    return (
        <div className={`music-player mp-lumen ${privateStyles.player}`} data-music-theme={musicTheme.resolved} style={ambientVars}>
            {musicToast && (
                <div className="music-toast-overlay">
                    <div className="music-toast-chip">
                        {musicToast === "加载音乐中..." ? (
                            <span className="ui-loading-toast-content">
                                <span className="ui-loading-spinner" />
                                <span>{musicToast}</span>
                            </span>
                        ) : musicToast}
                    </div>
                </div>
            )}

            {!customBg && coverUrl && <div className="mp-cover-tint" aria-hidden="true" />}

            {/* Header */}
            <div className="mp-top">
                <button className="music-player-close" aria-label="收起播放器" onClick={player.closeFullPlayer}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M15 19 8 12l7-7" />
                    </svg>
                </button>
                <div className="mp-titles">
                    <div className="mp-song"><MusicMarquee text={track.title} /></div>
                    <button className="mp-artist" onClick={openArtistPage}>
                        {track.artist || "未知歌手"}
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m9 5 7 7-7 7" /></svg>
                    </button>
                </div>
                <div className="mp-top-actions">
                    {/* 一起听存在感：只在与某人共听时出现（组件内部判空）。
                        放在操作按钮最前 —— "正在和谁一起听"是状态，优先于工具按钮。 */}
                    <ListeningPlayerPresence />
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={togglePlayerStyle} title={playerStyle === "vinyl" ? "切换现代样式" : "切换黑胶样式"}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
                        </svg>
                    </button>
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={openMiniChat} title="聊天小窗">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                    </button>
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={openShareViaChat} title="分享到聊天">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* Body — cover / vinyl / glow lyrics */}
            <div className="mp-body">
                {view === "lyrics" ? (
                    <div className="mp-lyrics-wrap">
                        <div
                            className={hasLyrics ? "mp-lyrics" : "mp-lyrics mp-lyrics-empty"}
                            ref={lyricsContainerRef}
                            onClick={handleLyricTap}
                            onPointerDown={startLyricPointer}
                            onPointerMove={moveLyricPointer}
                            onPointerUp={endLyricPointer}
                            onPointerLeave={event => { if (!lyricPointer.current?.selecting) endLyricPointer(event, true); }}
                            onPointerCancel={event => endLyricPointer(event, true)}
                            onLostPointerCapture={event => { if (event.target === event.currentTarget) endLyricPointer(event, true); }}
                            onWheel={browseLyrics}
                            onKeyDown={event => {
                                if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) browseLyrics();
                            }}
                        >
                            {hasLyrics ? lyrics.map((line, i) => {
                                    const dist = Math.abs(i - activeLyricIdx);
                                    // 选中态：范围两端与中间用不同标记，方便看清选了哪几句
                                    const inSelection = lyricSelection
                                        ? i >= Math.min(...lyricSelection) && i <= Math.max(...lyricSelection)
                                        : false;
                                    const isEdge = lyricSelection ? i === lyricSelection[0] || i === lyricSelection[1] : false;
                                    return (
                                        <button
                                            type="button"
                                            key={i}
                                            className="mp-lyric-line"
                                            data-lyric-index={i}
                                            aria-label={`跳到 ${lyricTimestamp(line.time)} · ${line.text}`}
                                            aria-current={i === activeLyricIdx ? "true" : undefined}
                                            {...(i === activeLyricIdx ? { "data-active": "" } : dist === 1 ? { "data-near": "" } : {})}
                                            {...(inSelection ? { "data-selected": "" } : {})}
                                            {...(isEdge ? { "data-selected-edge": "" } : {})}
                                        >
                                            {line.text}
                                        </button>
                                    );
                                }) : <p className="mp-lyric-line">暂无歌词</p>}
                        </div>
                        {/* 选句后的操作条：先给一张歌词卡预览，确认无误再分享。
                            做成"先预览后发送"而不是直接发，是因为拖选很容易多选一句或少选一句，
                            发出去就收不回来了。 */}
                        {selectedLyric?.reference && (
                            <div className="mp-lyric-actions" onClick={(event) => event.stopPropagation()} role="group" aria-label="歌词分享">
                                <div className="mp-lyric-sheet-heading">
                                    <span>歌词片段 · {lyricTimestamp(selectedLyric.reference.time)}</span>
                                    <button
                                        type="button"
                                        aria-label="取消选择"
                                        onClick={() => { setSelectedLyric(null); setLyricSelection(null); selectionRef.current = null; }}
                                    >
                                        取消
                                    </button>
                                </div>
                                <LyricShareCard
                                    title={track.title}
                                    artist={track.artist || "未知歌手"}
                                    coverUrl={track.coverUrl}
                                    text={selectedLyric.reference.text}
                                />
                                <div className="mp-lyric-action-buttons">
                                    <button type="button" onClick={sendSelectedLyric}>
                                        <Send size={18} strokeWidth={1.7} /><span>分享歌词</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                ) : playerStyle === "vinyl" ? (
                    <div className="music-player-vinyl-area" onClick={() => setView("lyrics")}>
                        <div className="music-player-vinyl-glow" />
                        <div className="music-player-vinyl" {...(player.isPlaying ? { "data-spinning": "" } : {})}>
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-1" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-2" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-3" />
                            <div className="music-player-vinyl-center">
                                {track.coverUrl ? (
                                    <img src={track.coverUrl} alt="" className="music-player-vinyl-cover" />
                                ) : (
                                    <div className="music-player-vinyl-cover-placeholder">
                                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                        </svg>
                                    </div>
                                )}
                            </div>
                            <div className="music-player-vinyl-dot" />
                        </div>
                        <div className="music-player-tonearm" {...(player.isPlaying ? { "data-playing": "" } : {})}>
                            <div className="music-player-tonearm-pivot" />
                            <div className="music-player-tonearm-arm" />
                            <div className="music-player-tonearm-joint" />
                            <div className="music-player-tonearm-head" />
                        </div>
                    </div>
                ) : (
                    <div className="mp-cover-area" onClick={() => setView("lyrics")}>
                        <div className="mp-cover" {...(player.isPlaying ? {} : { "data-paused": "" })}>
                            {track.coverUrl ? (
                                <img src={track.coverUrl} alt="" />
                            ) : (
                                <div className="mp-cover-placeholder">
                                    <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                        <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                    </svg>
                                </div>
                            )}
                        </div>
                        {activeLyricText && <div className="mp-lyric-peek">「{activeLyricText}」</div>}
                    </div>
                )}
            </div>

            <div className="mp-view-tools">
                <button className="music-player-lyrics-toggle" type="button" onClick={() => setView(view === "cover" ? "lyrics" : "cover")}>
                    {view === "cover" ? <ListMusic size={18} aria-hidden="true" /> : <CoverIcon size={17} aria-hidden="true" />}
                    {view === "cover" ? "查看歌词" : "返回封面"}
                </button>
                {view === "lyrics" && manualLyrics && !lyricSelection && <button className="music-player-lyrics-toggle" type="button" onClick={followLyrics}>恢复跟随</button>}
            </div>

            <div className="mp-progress-area">
                <input
                    className="mp-seek"
                    type="range"
                    aria-label="播放进度"
                    aria-valuetext={`${formatTime(currentTime)} / ${formatTime(player.duration)}`}
                    min={0}
                    max={player.duration > 0 ? player.duration : 1}
                    value={Math.min(currentTime, player.duration || 0)}
                    step="any"
                    disabled={player.duration <= 0}
                    style={{ "--mp-progress": `${Math.min(1, Math.max(0, progress)) * 100}%` } as React.CSSProperties}
                    onPointerDown={event => {
                        if (!event.isPrimary || event.button !== 0) return;
                        event.preventDefault();
                        event.currentTarget.focus();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        seekPointer.current = event.pointerId;
                        setDragTime(seekAtPointer(event.currentTarget, event.clientX));
                    }}
                    onPointerMove={event => {
                        if (seekPointer.current === event.pointerId) setDragTime(seekAtPointer(event.currentTarget, event.clientX));
                    }}
                    onPointerUp={event => {
                        if (seekPointer.current !== event.pointerId) return;
                        seekPointer.current = null;
                        setDragTime(null);
                        player.seek(seekAtPointer(event.currentTarget, event.clientX));
                    }}
                    onPointerCancel={() => { seekPointer.current = null; setDragTime(null); }}
                    onLostPointerCapture={() => { seekPointer.current = null; setDragTime(null); }}
                    onChange={event => { if (seekPointer.current === null) player.seek(event.currentTarget.valueAsNumber); }}
                    onKeyDown={event => {
                        const moves: Record<string, number> = {
                            ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5,
                            PageDown: -player.duration / 10, PageUp: player.duration / 10,
                        };
                        const next = event.key === "Home" ? 0 : event.key === "End" ? player.duration
                            : Object.hasOwn(moves, event.key) ? currentTime + moves[event.key] : undefined;
                        if (next === undefined) return;
                        event.preventDefault();
                        player.seek(Math.max(0, Math.min(player.duration, next)));
                    }}
                />
                <div className="mp-times">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(player.duration)}</span>
                </div>
            </div>

            {/* Controls */}
            <div className="mp-controls">
                <button className="music-player-ctrl-btn mp-ctrl-side" onClick={cyclePlayMode} title={modeInfo.label}>
                    <svg width="20" height="20" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: modeInfo.svg }} />
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" aria-label="上一首" onClick={handlePrev}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                </button>
                <button className="music-player-ctrl-btn mp-ctrl-play" aria-label={player.isPlaying ? "暂停" : "播放"} onClick={player.togglePlay}>
                    {player.isPlaying ? (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M6 4h4v16H6zm8 0h4v16h-4z" />
                        </svg>
                    ) : (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M8 5v14l11-7z" />
                        </svg>
                    )}
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" aria-label="下一首" onClick={handleNext}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 18l8.5-6L6 6v12zm8.5 0h2V6h-2v12z" />
                    </svg>
                </button>
                <button
                    className="music-player-ctrl-btn mp-ctrl-side"
                    onClick={() => setShowQueue(true)}
                    disabled={player.queue.length === 0}
                    title="播放列表"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                    </svg>
                </button>
            </div>

            {/* Social row: like / comments / share */}
            <div className="mp-social">
                <button className="mp-social-btn" {...(liked ? { "data-liked": "" } : {})} onClick={handleLike}>
                    {liked ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    )}
                    <span>喜欢</span>
                </button>
                <button
                    className="mp-social-btn"
                    onClick={() => {
                        if (!isNeteaseTrack) { showMusicToast("本地歌曲暂无评论区"); return; }
                        setShowComments(true);
                    }}
                >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L4 21l1.5-4.3A8.5 8.5 0 1 1 21 12z" />
                    </svg>
                    <span>{commentTotal > 0 ? formatCount(commentTotal) : "评论"}</span>
                </button>
                <button className="mp-social-btn" onClick={openShareViaChat}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                    </svg>
                    <span>分享</span>
                </button>
            </div>

            {/* Queue drawer */}
            {showQueue && (
                <div className="music-queue-overlay" onClick={() => setShowQueue(false)}>
                    <div className="music-queue-drawer" onClick={e => e.stopPropagation()}>
                        <div className="music-queue-header">
                            <span>播放列表</span>
                            <span className="music-queue-count">{player.queue.length}首</span>
                            <button className="music-playlist-picker-close" onClick={() => setShowQueue(false)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                        </div>
                        <div className="music-queue-list">
                            {player.queue.map((t, idx) => {
                                const isCurrent = t.id === track.id;
                                return (
                                    <div
                                        key={t.id}
                                        className="music-queue-item"
                                        role="button"
                                        tabIndex={0}
                                        {...(isCurrent ? { "data-current": "" } : {})}
                                        onClick={() => { void handleSwitchToTrack(t); }}
                                    >
                                        <span className="music-queue-item-idx">{idx + 1}</span>
                                        <div className="music-queue-item-info">
                                            <div className="music-queue-item-title">{t.title}</div>
                                            <div className="music-queue-item-artist">{t.artist}</div>
                                        </div>
                                        {isCurrent && player.isPlaying && (
                                            <div className="music-wave music-queue-wave">{[0, 1, 2].map(i => <span key={i} className="music-wave-bar" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
                                        )}
                                        {!isCurrent && (
                                            <button
                                                className="music-queue-item-del"
                                                onClick={e => { e.stopPropagation(); player.removeFromQueue(t.id); }}
                                            >
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Playlist picker overlay */}
            {showPlaylistPicker && (
                <div className="music-playlist-picker-overlay" onClick={() => setShowPlaylistPicker(false)}>
                    <div className="music-playlist-picker" onClick={e => e.stopPropagation()}>
                        <div className="music-playlist-picker-header">
                            <span>收藏到歌单</span>
                            <button className="music-playlist-picker-close" onClick={() => setShowPlaylistPicker(false)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                        </div>
                        <div className="music-playlist-picker-list">
                            {loadingPlaylists ? (
                                <div className="music-playlist-picker-loading">加载歌单...</div>
                            ) : playlists.length === 0 ? (
                                <div className="music-playlist-picker-loading">没有找到歌单</div>
                            ) : playlists.map(pl => (
                                <button key={pl.id} className="music-playlist-picker-item" onClick={() => handleAddToPlaylist(pl)}>
                                    <img src={pl.coverUrl} alt="" className="music-playlist-picker-cover" />
                                    <div className="music-playlist-picker-info">
                                        <div className="music-playlist-picker-name">{pl.name}</div>
                                        <div className="music-playlist-picker-count">{pl.trackCount}首</div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Comments overlay */}
            {showComments && neteaseId > 0 && (
                <MusicCommentsPage
                    songId={neteaseId}
                    title={track.title}
                    artist={track.artist}
                    coverUrl={track.coverUrl}
                    onClose={() => setShowComments(false)}
                />
            )}

            {/* Artist overlay */}
            {artistView && (
                <MusicArtistPage
                    artistId={artistView.id}
                    artistName={artistView.name}
                    onClose={() => setArtistView(null)}
                />
            )}

            {/* Add result toast */}
            {addResult && (
                <div className={`music-toast ${addResult.ok ? "music-toast-ok" : "music-toast-err"}`}>
                    {addResult.ok ? "✓ " : "✗ "}{addResult.message}
                </div>
            )}

        </div>
    );
}
