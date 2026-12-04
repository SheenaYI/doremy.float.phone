"use client";
// Adapted from jianchu-in/momo.float.phone (AGPL-3.0), scoped to music surfaces.
import { useEffect, useState } from "react";
// lib/music-theme.ts — Day/Night theme management for the Music App
// Supports "light", "dark", or "auto" (follow system).
// Changes broadcast via window event.

import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export type MusicThemeMode = "light" | "dark" | "auto";
export type ResolvedMusicTheme = "light" | "dark";

const MUSIC_THEME_KEY = "music-theme-mode-v1";
registerKvMigration(MUSIC_THEME_KEY);
const MUSIC_LYRIC_FOLLOW_KEY = "music-lyric-follow-delay-v1";
registerKvMigration(MUSIC_LYRIC_FOLLOW_KEY);
export const MUSIC_LYRIC_FOLLOW_DELAYS = [3, 6, 10] as const;
export type MusicLyricFollowDelay = typeof MUSIC_LYRIC_FOLLOW_DELAYS[number];

export function loadLyricFollowDelay(): MusicLyricFollowDelay {
    const seconds = Number(kvGet(MUSIC_LYRIC_FOLLOW_KEY));
    return MUSIC_LYRIC_FOLLOW_DELAYS.find(delay => delay === seconds) ?? 6;
}

export function saveLyricFollowDelay(seconds: MusicLyricFollowDelay): void {
    kvSet(MUSIC_LYRIC_FOLLOW_KEY, String(seconds));
}

export const MUSIC_THEME_EVENT = "music-theme-change";

export function loadMusicThemeMode(): MusicThemeMode {
    if (typeof window === "undefined") return "dark";
    try {
        const stored = kvGet(MUSIC_THEME_KEY);
        if (stored === "light" || stored === "dark" || stored === "auto") {
            return stored;
        }
        return "dark";
    } catch {
        return "dark";
    }
}

export function saveMusicThemeMode(mode: MusicThemeMode): void {
    if (typeof window === "undefined") return;
    try {
        kvSet(MUSIC_THEME_KEY, mode);
        window.dispatchEvent(new CustomEvent(MUSIC_THEME_EVENT, { detail: { mode } }));
    } catch {
        // ignore
    }
}

export function getSystemPreferredMusicTheme(): ResolvedMusicTheme {
    if (typeof window === "undefined") return "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveMusicTheme(mode: MusicThemeMode): ResolvedMusicTheme {
    if (mode === "auto") {
        return getSystemPreferredMusicTheme();
    }
    return mode;
}

export function useMusicTheme() {
    const [mode, setMode] = useState<MusicThemeMode>(loadMusicThemeMode);
    const [resolved, setResolved] = useState<ResolvedMusicTheme>(() => resolveMusicTheme(loadMusicThemeMode()));
    useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const update = () => { const next = loadMusicThemeMode(); setMode(next); setResolved(resolveMusicTheme(next)); };
        update(); window.addEventListener(MUSIC_THEME_EVENT, update); media.addEventListener("change", update);
        return () => { window.removeEventListener(MUSIC_THEME_EVENT, update); media.removeEventListener("change", update); };
    }, []);
    return { mode, resolved };
}
