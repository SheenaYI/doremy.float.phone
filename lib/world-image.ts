import { generateImageFromConfiguredApi } from './image-generation-service';
import { applyImageGenerationBinding } from './image-generation-binding';
import { loadImageGenerationSettings } from './settings-storage';
import { saveOriginalThemeAssetFromBlob, getThemeAssetDataUrl } from './theme-storage';
import { addWorldGallery, loadWorldData, setWorldGalleryCalendar } from './world-storage';
import { addVnSceneReference, addVnSpriteReference } from './vn-asset-storage';
import { addVnMapReference } from './vn-map-storage';
import type { WorldGalleryImage } from './world-types';
const jobs = new Map<string, Promise<WorldGalleryImage>>();
export function generateWorldImage(input: Omit<WorldGalleryImage, 'id' | 'createdAt' | 'assetId'> & {
    referenceAssetId?: string;
    signal?: AbortSignal;
}) {
    const key = JSON.stringify([input.worldId,input.characterId,input.sessionId,input.chapterIndex,input.kind,input.referenceAssetId,input.name,input.prompt,input.sourceMessageId,input.variantId]);
    const existing = jobs.get(key);
    if (existing)
        return existing;
    const task = (async () => {
        const referenceImageDataUrl = input.referenceAssetId ? await getThemeAssetDataUrl(input.referenceAssetId) : undefined;
        if (input.referenceAssetId && !referenceImageDataUrl)
            throw new Error('参考图片已失效，请重新选择');
        const binding = loadWorldData().prefs.imageBindingId;
        const settings = binding ? applyImageGenerationBinding(loadImageGenerationSettings(), binding) : undefined;
        const result = await generateImageFromConfiguredApi({ description: input.prompt, characterId: input.characterId, appId: 'vn', referenceImageDataUrl: referenceImageDataUrl || undefined, useReferenceImage: input.kind === 'portrait' || input.kind === 'cg', settings, persistResult: false, includeCharacterFeatures: input.kind === 'portrait' || input.kind === 'cg', signal: input.signal });
        if (!result)
            throw new Error('请在世界设置 → API 中选择并启用生图方案');
        const assetId = await saveOriginalThemeAssetFromBlob(result.blob, input.kind === 'map' ? 'vn_map' : input.kind === 'portrait' ? 'vn_sprite' : 'vn_scene');
        // Save the completed result before touching UI state, even if its page has been closed.
        const image = addWorldGallery({ worldId: input.worldId, sessionId: input.sessionId, chapterIndex: input.chapterIndex, characterId: input.characterId, sourceMessageId: input.sourceMessageId, variantId: input.variantId, kind: input.kind, name: input.name, prompt: input.prompt, assetId });
        if (input.kind === 'map')
            addVnMapReference(input.name, assetId);
        else if (input.kind === 'portrait')
            addVnSpriteReference(input.characterId || '', input.name, assetId);
        else
            addVnSceneReference(input.characterId || '', input.name, assetId, input.kind === 'cg' ? 'cg' : undefined);
        return image;
    })().finally(() => jobs.delete(key));
    jobs.set(key, task);
    return task;
}
export async function shareWorldImageToCalendar(image: WorldGalleryImage) {
    const { loadCalendarDayRecord, upsertCalendarExperience, createCalendarExperienceDraft } = await import('./calendar-day-storage');
    const created = new Date(image.createdAt);
    const date = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}`, id = `world_gallery_${image.id}`;
    const current = loadCalendarDayRecord('user', 'self', date);
    if (!current?.experiences.some(e => e.id === id)) {
        const experience = createCalendarExperienceDraft({ date, title: image.name, startTime: new Date(image.createdAt).toTimeString().slice(0, 5) });
        upsertCalendarExperience('user', 'self', { ...experience, id, note: '世界 · 章节图库', images: [{ id: image.id, mediaRef: `theme-asset://${image.assetId}`, source: 'generated', caption: image.name, createdAt: image.createdAt }] });
    }
    setWorldGalleryCalendar(image.id, true);
}
export const WORLD_CG_EVENT = 'world-chapter-image-updated';
export async function selectWorldChapterImage(image: WorldGalleryImage, scope: 'scene' | 'chapter' = 'chapter', sceneName?: string) {
    if (!image.sessionId || image.chapterIndex === undefined || image.kind !== 'cg')
        throw new Error('这张图片不属于可应用的剧情章节');
    const { getVnSessionById, updateVnSession } = await import('./vn-storage');
    const session = getVnSessionById(image.sessionId);
    if (!session?.chapters[image.chapterIndex])
        throw new Error('图片所属章节已不存在');
    updateVnSession(session.id, { chapters: session.chapters.map(ch => ch.index === image.chapterIndex ? { ...ch, visual: { cgId: image.id, scope, sceneName } } : ch) });
    if (typeof window !== 'undefined')
        window.dispatchEvent(new CustomEvent(WORLD_CG_EVENT, { detail: { sessionId: session.id, chapterIndex: image.chapterIndex } }));
}
