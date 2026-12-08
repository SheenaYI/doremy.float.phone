export type WorldStateCard = {
    text: string;
    value?: number;
};
export type WorldRoleState = {
    characterId: string;
    worldId: string;
    mapId?: string;
    pinId?: string;
    sceneId?: string;
    work: WorldStateCard;
    body: WorldStateCard;
    mood: WorldStateCard;
    spriteId?: string;
    updatedAt?: string;
    version: number;
};
export type WorldDefinition = {
    id: string;
    name: string;
    description: string;
    rootMapId?: string;
    characterIds: string[];
    weather: string;
    clock: 'real' | 'story';
    storyTime?: string;
    createdAt: string;
};
export type TouchPart = {
    id: string;
    name: string;
    points: {
        x: number;
        y: number;
    }[];
};
export type WorldPortraitLayout = { x: number; y: number; scale: number };
export type WorldRoleLook = {
    characterId: string;
    spriteId?: string;
    sceneId?: string;
    scale: number;
    x: number;
    y: number;
    portraitLayouts?: Record<string, WorldPortraitLayout>;
    meetingPortraitLayouts?: Record<string, WorldPortraitLayout>;
    storyPortraitLayouts?: Record<string, WorldPortraitLayout>;
    moodSprites: Record<string, string>;
    parts: Record<string, TouchPart[]>;
    cooldown: number;
    voice: boolean;
};
export type WorldActivity = {
    id: string;
    worldId: string;
    characterId: string;
    mapId?: string;
    pinId?: string;
    text: string;
    at: string;
    recordedAt: string;
};
export type WorldReport = {
    id: string;
    worldId: string;
    days: number;
    text: string;
    at: string;
    activityIds: string[];
};
export type WorldGalleryImage = {
    id: string;
    worldId?: string;
    sessionId?: string;
    chapterIndex?: number;
    characterId?: string;
    sourceMessageId?: string;
    variantId?: string;
    assetId: string;
    kind: 'map' | 'scene' | 'portrait' | 'cg';
    name: string;
    prompt: string;
    createdAt: string;
    inCalendar?: boolean;
};
export type VnSurfaceStyle = 'glass' | 'plain';

export type WorldPreferences = {
    theme?: 'light' | 'dark';
    dialogueTheme?: 'light' | 'dark';
    dialogueStyle?: VnSurfaceStyle;
    statusStyle?: VnSurfaceStyle;
    mapHeroAssetId?: string;
    roleHeroAssetId?: string;
    roleCard: 'avatar' | 'sprite';
    roleStatusExpanded?: boolean;
    lastWorldId?: string;
    apiId?: string;
    presetId?: string;
    auxiliaryApiId?: string;
    imageBindingId?: string;
    touchPrompt?: string;
    activityPrompt?: string;
};
export type WorldData = {
    version: 1;
    worlds: WorldDefinition[];
    roles: WorldRoleState[];
    looks: WorldRoleLook[];
    prefs: WorldPreferences;
};
export type WorldMeetingContext = {
    worldId: string;
    mapId?: string;
    pinId?: string;
    sceneId?: string;
    participantIds: string[];
};
