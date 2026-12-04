import { loadApiConfigs, loadVoiceConfigs } from "./settings-storage";
import { STUDIO_LYRICS_LIMIT, STUDIO_MODEL, type StudioProject, type StudioRegion, type StudioTake } from "./music-studio-types";
import type { InstalledCustomApp } from "./custom-app-types";

const app: InstalledCustomApp = {
    id: "float.music-studio", name: "私人创作室", version: "1.0.0", entryHtml: "", permissions: ["ai.generate"],
    manifest: { id: "float.music-studio", name: "私人创作室", version: "1.0.0", sdkVersion: "1.0", entry: "index.html", permissions: ["ai.generate"] },
    assets: {}, installedAt: "", updatedAt: "",
};

export function newStudioProject(): StudioProject {
    return {
        id: crypto.randomUUID(), title: "", characterId: "", brief: "", lyrics: "", arrangement: "", vocal: "",
        suggestions: [], takes: [], updatedAt: new Date().toISOString(),
    };
}

export async function draftStudioLyrics(project: StudioProject, signal: AbortSignal) {
    const { generateCustomAppText } = await import("./custom-app-host-api");
    const result = await generateCustomAppText(app, {
        characterId: project.characterId,
        tools: false,
        instruction: "你正在和用户共同写一首私人歌曲。以你的角色视角，结合用户提供的灵感和已有手稿写一个可供接受或修改的完整歌词版本。默认用中文，遵循用户在灵感中的语言或视角要求。用 [Verse]、[Chorus]、[Bridge] 等段落标签。仅输出歌词，不要标题、解释、代码围栏或时间戳。控制在 3500 字符以内。",
        input: { title: project.title, inspiration: project.brief, currentLyrics: project.lyrics },
    }, { signal });
    const lyrics = result.text.trim().replace(/^\x60\x60\x60[^\n]*\n|\n\x60\x60\x60$/g, "").trim();
    if (!lyrics || lyrics.length > STUDIO_LYRICS_LIMIT) throw new Error("角色返回的手稿为空或过长，可以缩短灵感后再试。");
    return lyrics;
}

export function studioMusicConfigs() {
    const voices = loadVoiceConfigs();
    return [
        ...loadApiConfigs().map(config => ({ ...config, label: "对话" })),
        ...(Array.isArray(voices) ? voices : []).map(config => ({ ...config, label: "语音" })),
    ].flatMap(config => {
        if (typeof config.apiKey !== "string" || !config.apiKey.trim()) return [];
        let region: StudioRegion | undefined;
        if (!config.baseUrl && config.provider?.toLowerCase() === "minimax" && config.label === "语音") {
            region = "cn";
        } else {
            try {
                const url = new URL(config.baseUrl ?? "");
                if (url.origin === "https://api.minimax.io") region = "global";
                if (["https://api.minimax.cn", "https://api.minimaxi.com"].includes(url.origin)) region = "cn";
            } catch { /* Only official MiniMax configurations are offered. */ }
        }
        return region ? [{ id: `${config.label}:${config.id}`, label: `${config.name || "MiniMax"} · ${config.label}`, apiKey: config.apiKey, region }] : [];
    });
}

export function studioMusicPrompt(project: StudioProject) {
    return [
        project.arrangement.trim(),
        project.vocal.trim() ? `Vocals: ${project.vocal.trim()}` : "Vocals: expressive and natural singing",
    ].filter(Boolean).join("\n");
}

export async function generateStudioTake(project: StudioProject, apiKey: string, region: StudioRegion, signal: AbortSignal) {
    const lyrics = project.lyrics.trim();
    const prompt = studioMusicPrompt(project);
    const response = await fetch("/api/music/minimax", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ lyrics, prompt, region }),
        signal,
    });
    if (!response.ok) {
        const { message } = await response.json().catch(() => ({}));
        throw new Error(message || `音乐生成请求中断（${response.status}）。请先检查平台用量。`);
    }

    const audio = await response.blob();
    if (!audio.size || !audio.type.startsWith("audio/")) throw new Error("音乐服务没有返回可用音频。");
    const duration = Number(response.headers.get("X-Music-Duration"));
    const take: StudioTake = {
        id: `studio_${crypto.randomUUID()}`, lyrics, prompt, model: STUDIO_MODEL,
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        createdAt: new Date().toISOString(),
    };
    return { take, audio };
}
