export const STUDIO_LYRICS_LIMIT = 3500;
export const STUDIO_PROMPT_LIMIT = 2000;
export const STUDIO_MODEL = "music-3.0";

export const studioRegions = {
    cn: "https://api.minimax.cn/v1/music_generation",
    global: "https://api.minimax.io/v1/music_generation",
} as const;

export type StudioRegion = keyof typeof studioRegions;

export type StudioTake = {
    id: string;
    lyrics: string;
    prompt: string;
    model: string;
    artist?: string;
    duration: number;
    createdAt: string;
    releasedAt?: string;
};

export type StudioProject = {
    id: string;
    title: string;
    characterId: string;
    brief: string;
    lyrics: string;
    arrangement: string;
    vocal: string;
    suggestions: { characterId: string; lyrics: string }[];
    takes: StudioTake[];
    updatedAt: string;
};
