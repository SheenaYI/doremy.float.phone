import { kvGet, kvSet, isKvHydrated, registerKvMigration } from './kv-db';
import { loadVnMaps } from './vn-map-storage';
import type { WorldActivity, WorldData, WorldDefinition, WorldGalleryImage, WorldMeetingContext, WorldPortraitLayout, WorldPreferences, WorldReport, WorldRoleLook, WorldRoleState } from './world-types';
export const WORLD_EVENT = 'float-world-updated';
const KEY = 'ai_phone_world_v1', GALLERY = 'ai_phone_world_gallery_v1', ACTIVITY = 'ai_phone_world_activity_v1', REPORTS = 'ai_phone_world_reports_v1';
[KEY, GALLERY, ACTIVITY, REPORTS].forEach(registerKvMigration);
let rawCache: string | null | undefined;
let dataCache: WorldData;
export function worldId() { return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `world_${Date.now()}_${Math.random().toString(36).slice(2)}`; }
function empty(): WorldData { return { version: 1, worlds: [], roles: [], looks: [], prefs: { roleCard: 'avatar' } }; }
export function loadWorldData(): WorldData {
    const raw = kvGet(KEY);
    if (raw === rawCache && dataCache)
        return dataCache;
    rawCache = raw;
    try {
        const data = JSON.parse(raw || 'null');
        dataCache = data && Array.isArray(data.worlds) && Array.isArray(data.roles) && Array.isArray(data.looks) ? { ...empty(), ...data, prefs: { ...empty().prefs, ...data.prefs } } : empty();
    }
    catch {
        dataCache = empty();
    }
    return dataCache;
}
function ready() { if (!isKvHydrated())
    throw new Error('本地数据仍在加载，请稍后再试'); }
function emit(detail: {
    characterIds?: string[];
    worldId?: string;
    kind?: string;
} = {}) { if (typeof window !== 'undefined')
    window.dispatchEvent(new CustomEvent(WORLD_EVENT, { detail })); }
export function saveWorldData(data: WorldData, detail: Parameters<typeof emit>[0] = {}) { ready(); const raw = JSON.stringify(data); rawCache = raw; dataCache = data; kvSet(KEY, raw); emit(detail); }
export function getWorldDialogueAppearance(prefs: WorldPreferences) {
    const theme = prefs.dialogueTheme || 'light';
    const defaultStyle = theme === 'dark' ? 'glass' : 'plain';
    return {
        theme,
        dialogueStyle: prefs.dialogueStyle || defaultStyle,
        statusStyle: prefs.statusStyle || defaultStyle,
    };
}
export function patchWorldPreferences(patch: Partial<WorldData['prefs']>) { const d = loadWorldData(); saveWorldData({ ...d, prefs: { ...d.prefs, ...patch } }, { kind: 'preferences' }); }
export function createWorld(name: string, rootMapId?: string, characterIds: string[] = []): WorldDefinition {
    if (!name.trim())
        throw new Error('请填写世界名称');
    const world: WorldDefinition = { id: worldId(), name: name.trim().slice(0, 80), description: '', rootMapId, characterIds: [...new Set(characterIds)], weather: '晴', clock: 'real', createdAt: new Date().toISOString() };
    const d = loadWorldData();
    saveWorldData({ ...d, worlds: [...d.worlds, world], prefs: { ...d.prefs, lastWorldId: world.id } }, { worldId: world.id, kind: 'world' });
    return world;
}
export function updateWorld(world: WorldDefinition) {
    const d = loadWorldData();
    if (!d.worlds.some(w => w.id === world.id))
        throw new Error('世界已不存在');
    saveWorldData({ ...d, worlds: d.worlds.map(w => w.id === world.id ? { ...world, name: world.name.trim().slice(0, 80), characterIds: [...new Set(world.characterIds)] } : w) }, { worldId: world.id, kind: 'world' });
}
/** Create only small World entries; the existing resource maps/pins/images remain untouched. */
export function inheritWorldsFromVnMaps(characterIds: string[]): WorldDefinition[] {
    if (!isKvHydrated()) return [];
    // Unreadable World data may be recoverable; automatic inheritance must never replace it.
    const raw = kvGet(KEY);
    if (raw) { try {
        const saved = JSON.parse(raw);
        if (!saved || !Array.isArray(saved.worlds) || !Array.isArray(saved.roles) || !Array.isArray(saved.looks)) return [];
    } catch { return []; } }
    const data = loadWorldData(), maps = loadVnMaps(), mapIds = new Set(maps.map(map => map.id));
    const boundRoots = new Set(data.worlds.map(world => world.rootMapId));
    const roots = maps.filter(map => (!map.parentId || !mapIds.has(map.parentId)) && !boundRoots.has(map.id));
    if (!roots.length) return [];
    const knownCharacters = new Set(characterIds);
    const added = roots.map(root => {
        const descendants = new Set([root.id]);
        let changed = true;
        while (changed) { changed = false; for (const map of maps) {
            if (map.parentId && descendants.has(map.parentId) && !descendants.has(map.id)) { descendants.add(map.id); changed = true; }
        } }
        const members = root.characterId
            ? [...new Set(maps.filter(map => descendants.has(map.id)).map(map => map.characterId).filter(id => knownCharacters.has(id)))]
            : [...knownCharacters];
        const stableId = `vn-map-world:${root.id}`;
        return { id: data.worlds.some(world => world.id === stableId) ? worldId() : stableId,
            name: root.name, description: '', rootMapId: root.id, characterIds: members,
            weather: '晴', clock: 'real' as const, createdAt: new Date().toISOString() };
    });
    const worlds = [...data.worlds, ...added];
    const lastWorldId = worlds.some(world => world.id === data.prefs.lastWorldId) ? data.prefs.lastWorldId : worlds[0]?.id;
    saveWorldData({ ...data, worlds, prefs: { ...data.prefs, lastWorldId } }, { kind: 'world' });
    return added;
}

/** Direct binding: IDs, images, pins and child links stay in the original VN resource store. */
export function useVnMapForWorld(worldId: string, rootMapId: string): WorldDefinition {
    const world = loadWorldData().worlds.find(item => item.id === worldId);
    if (!world) throw new Error('世界已不存在');
    const maps = loadVnMaps(), root = maps.find(map => map.id === rootMapId);
    if (!root || (root.parentId && maps.some(map => map.id === root.parentId))) throw new Error('请选择已有的根地图');
    const next = { ...world, rootMapId: root.id };
    updateWorld(next);
    return next;
}

export function getWorldRole(worldId: string, characterId: string): WorldRoleState {
    return loadWorldData().roles.find(r => r.worldId === worldId && r.characterId === characterId) || { worldId, characterId, work: { text: '未记录' }, body: { text: '未记录' }, mood: { text: '未记录' }, version: 0 };
}
export function setWorldRole(next: WorldRoleState, expectedVersion?: number) {
    const d = loadWorldData(), world = d.worlds.find(w => w.id === next.worldId);
    if (!world?.characterIds.includes(next.characterId))
        throw new Error('角色不属于当前世界');
    const previous = getWorldRole(next.worldId, next.characterId);
    if (expectedVersion !== undefined && previous.version !== expectedVersion)
        throw new Error('角色状态已变化，请重新更新');
    saveWorldData({ ...d, roles: [...d.roles.filter(r => r.characterId !== next.characterId || r.worldId !== next.worldId), { ...next, version: previous.version + 1, updatedAt: new Date().toISOString() }] }, { worldId: next.worldId, characterIds: [next.characterId], kind: 'role' });
}
export function getWorldSpriteReferences(spriteId: string, data = loadWorldData()) {
    const current = data.roles.filter(role => role.spriteId === spriteId)
        .map(({ worldId, characterId }) => ({ worldId, characterId }));
    const looks = data.looks.flatMap(look => {
        const defaultSprite = look.spriteId === spriteId;
        const moods = Object.entries(look.moodSprites || {}).filter(([, id]) => id === spriteId).map(([mood]) => mood);
        return defaultSprite || moods.length ? [{ characterId: look.characterId, defaultSprite, moods }] : [];
    });
    return { current, looks };
}

export function unlinkWorldSprite(spriteId: string, confirmed?: ReturnType<typeof getWorldSpriteReferences>) {
    const data = loadWorldData();
    const references = getWorldSpriteReferences(spriteId, data);
    if (confirmed && JSON.stringify(confirmed) !== JSON.stringify(references))
        throw new Error('立绘关联已变化，请核对更新后的关联后再删除。');
    if (!references.current.length && !references.looks.length) return;
    if (!confirmed) throw new Error('世界角色仍在使用这张立绘，请确认解除关联后再删除。');

    const roles = data.roles.map(role => role.spriteId === spriteId
        ? { ...role, spriteId: undefined, version: role.version + 1 }
        : role);
    const looks = data.looks.map(look => {
        const reference = references.looks.find(item => item.characterId === look.characterId);
        if (!reference) return look;
        const moodSprites = Object.fromEntries(Object.entries(look.moodSprites || {}).filter(([, id]) => id !== spriteId));
        return { ...look, spriteId: reference.defaultSprite ? undefined : look.spriteId, moodSprites };
    });
    const characterIds = [...new Set([...references.current, ...references.looks].map(item => item.characterId))];
    saveWorldData({ ...data, roles, looks }, { characterIds, kind: 'look' });
}
export function getWorldLook(characterId: string): WorldRoleLook {
    return loadWorldData().looks.find(l => l.characterId === characterId) || { characterId, scale: 100, x: 50, y: 100, moodSprites: {}, parts: {}, cooldown: 30, voice: true };
}
export function getWorldPortraitLayout(look: WorldRoleLook, sprite: { id: string; layout?: { x?: number; y?: number; scale?: number } }) {
    return look.portraitLayouts?.[sprite.id] ?? {
        x: sprite.layout?.x ?? look.x,
        y: sprite.layout?.y ?? look.y,
        scale: sprite.layout?.scale ?? look.scale,
    };
}
export function getWorldScenePortraitLayout(
    look: WorldRoleLook,
    sprite: { id: string; layout?: Partial<WorldPortraitLayout> },
    surface: 'meeting' | 'story',
    defaultSprite?: { layout?: Partial<WorldPortraitLayout> },
): WorldPortraitLayout {
    const override = (surface === 'meeting' ? look.meetingPortraitLayouts : look.storyPortraitLayouts)?.[sprite.id];
    if (override) return override;
    const legacy = surface === 'meeting' || defaultSprite ? look : { x: 50, y: 100, scale: 100 };
    const world = look.portraitLayouts?.[sprite.id];
    return {
        x: sprite.layout?.x ?? defaultSprite?.layout?.x ?? world?.x ?? legacy.x,
        y: sprite.layout?.y ?? defaultSprite?.layout?.y ?? world?.y ?? legacy.y,
        scale: sprite.layout?.scale ?? defaultSprite?.layout?.scale ?? world?.scale ?? legacy.scale,
    };
}
export function saveWorldLook(look: WorldRoleLook) { const d = loadWorldData(); saveWorldData({ ...d, looks: [...d.looks.filter(l => l.characterId !== look.characterId), look] }, { characterIds: [look.characterId], kind: 'look' }); }
export function worldTime(world?: WorldDefinition) { const time = world?.clock === 'story' && world.storyTime ? new Date(world.storyTime) : new Date(); return Number.isNaN(time.getTime()) ? new Date() : time; }
export function worldMaps(world: WorldDefinition) {
    const maps = loadVnMaps();
    if (!world.rootMapId)
        return [];
    const allowed = new Set([world.rootMapId]);
    let changed = true;
    while (changed) {
        changed = false;
        for (const m of maps)
            if (m.parentId && allowed.has(m.parentId) && !allowed.has(m.id)) {
                allowed.add(m.id);
                changed = true;
            }
    }
    return maps.filter(m => allowed.has(m.id));
}
function rows<T>(key: string): T[] { try {
    const value = JSON.parse(kvGet(key) || '[]');
    return Array.isArray(value) ? value : [];
}
catch {
    return [];
} }
export function loadWorldActivities(worldId: string) { return rows<WorldActivity>(ACTIVITY).filter(a => a.worldId === worldId); }
export function addWorldActivity(activity: Omit<WorldActivity, 'id' | 'recordedAt'>) { ready(); const next = { ...activity, id: worldId(), recordedAt: new Date().toISOString() }; kvSet(ACTIVITY, JSON.stringify([...rows<WorldActivity>(ACTIVITY), next].slice(-3000))); emit({ worldId: activity.worldId, characterIds: [activity.characterId], kind: 'activity' }); return next; }
export function loadWorldReports(worldId: string) { return rows<WorldReport>(REPORTS).filter(r => r.worldId === worldId); }
export function saveWorldReport(report: Omit<WorldReport, 'id'>) { ready(); const next = { ...report, id: worldId() }; kvSet(REPORTS, JSON.stringify([...rows<WorldReport>(REPORTS), next].slice(-100))); emit({ worldId: report.worldId, kind: 'report' }); return next; }
export function loadWorldGallery(filter?: {
    sessionId?: string;
    chapterIndex?: number;
    worldId?: string;
}) {
    const images = rows<WorldGalleryImage>(GALLERY);
    if (filter?.sessionId) {
        // A reused VN chapter can be visited from different worlds, or have no world ID.
        return images.filter(image => image.sessionId === filter.sessionId
            && (filter.chapterIndex === undefined || image.chapterIndex === filter.chapterIndex));
    }
    return images.filter(image => (!filter?.worldId || image.worldId === filter.worldId)
        && (filter?.chapterIndex === undefined || image.chapterIndex === filter.chapterIndex));
}
export function addWorldGallery(image: Omit<WorldGalleryImage, 'id' | 'createdAt'>) { ready(); const next = { ...image, id: worldId(), createdAt: new Date().toISOString() }; kvSet(GALLERY, JSON.stringify([...rows<WorldGalleryImage>(GALLERY), next])); emit({ worldId: image.worldId, kind: 'gallery' }); return next; }
export function setWorldGalleryCalendar(id: string, value: boolean) { ready(); kvSet(GALLERY, JSON.stringify(rows<WorldGalleryImage>(GALLERY).map(i => i.id === id ? { ...i, inCalendar: value } : i))); emit({ kind: 'gallery' }); }
export function worldMeetingKey(context: WorldMeetingContext) { return `${context.worldId}:${[...new Set(context.participantIds)].sort().join('|')}`; }

/** Remove the gallery entry only; live scene/sprite/map/calendar references retain the image. */
export async function deleteWorldGalleryImage(id: string): Promise<void> {
    ready();
    const current = rows<WorldGalleryImage>(GALLERY), image = current.find(i => i.id === id);
    if (!image) return;
    kvSet(GALLERY, JSON.stringify(current.filter(i => i.id !== id)));
    emit({ worldId: image.worldId, kind: 'gallery' });
    const { hasVnAssetReference } = await import('./vn-asset-references');
    if (!hasVnAssetReference(image.assetId)) {
        const { deleteThemeAsset } = await import('./theme-storage');
        await deleteThemeAsset(image.assetId);
    }
}
