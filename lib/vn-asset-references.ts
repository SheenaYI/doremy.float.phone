import { kvGet } from './kv-db';
/** Conservative shared-image guard: removing a map/scene must not break gallery or other maps. */
export function hasVnAssetReference(assetId: string): boolean {
    const needle = JSON.stringify(assetId);
    return ['ai_phone_vn_maps_v1', 'ai_phone_vn_scenes_v1', 'ai_phone_vn_sprites_v1', 'ai_phone_world_v1', 'ai_phone_world_gallery_v1'].some(key => (kvGet(key) || '').includes(needle));
}
