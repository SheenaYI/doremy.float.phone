'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, ChevronRight, Hand, ImagePlus, Plus, Settings2, Trash2, Upload } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { loadCharacterWorldGroups } from '@/lib/character-world-storage';
import { loadApiConfigs, loadPresets, loadVoiceConfigs, loadBindingConfig, resolveBinding, setCharacterBinding, saveBindingConfig, loadImageGenerationSettings, saveImageGenerationSettings } from '@/lib/settings-storage';
import { getImageGenerationBindingOptions } from '@/lib/image-generation-binding';
import { addVnScene, addVnSprite, loadVnScenes, loadVnSprites, deleteVnScene, deleteVnSprite } from '@/lib/vn-asset-storage';
import { loadVnMaps } from '@/lib/vn-map-storage';
import { getVnSessionById, loadWorldVnSessions, loadVnMessagesForChapter, updateChapterBeats, setActiveBeatIndex, archiveChapter, updateChapterSummary, updateChapterSummaryFlags } from '@/lib/vn-storage';
import { loadVnGenerationPreferences, saveVnGenerationPreferences, type VnGenerationPreferences } from '@/lib/vn-generation-preferences';
import { loadMemoryConfig, saveMemoryConfig } from '@/lib/memory-storage';
import { saveThemeAssetFromBlob } from '@/lib/theme-storage';
import { createWorld, updateWorld, patchWorldPreferences, getWorldLook, getWorldPortraitLayout, saveWorldLook, getWorldRole, setWorldRole, worldMaps, worldId } from '@/lib/world-storage';
import type { WorldDefinition, WorldGalleryImage } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldNotice, useWorldData, WorldBusy } from './world-ui';
import { WorldMapEditor } from './world-map-editor';
import { WorldGallery } from './world-gallery';
import type { WorldImageRequest } from './world-image-composer';
import styles from './world.module.css';
export type WorldSettingsTab = 'map' | 'character' | 'story' | 'api';
const TouchEditor = dynamic(() => import('./world-touch-editor'), { loading: () => <WorldBusy label="正在打开区域编辑…"/> });
export function WorldSettings({ initialTab = 'map', worldId: initialWorldId, characterId, sessionId, chapterIndex, onClose, onMeet, onChapter, onImage, onStatus, onUseImage }: {
    initialTab?: WorldSettingsTab;
    worldId?: string;
    characterId?: string;
    sessionId?: string;
    chapterIndex?: number;
    onClose: () => void;
    onMeet?: (ids: string[], worldId: string) => void;
    onChapter?: (sessionId: string, index: number) => void;
    onImage?: (r: WorldImageRequest) => void;
    onStatus?: () => void;
    onUseImage?: (image: WorldGalleryImage) => void;
}) {
    const data = useWorldData();
    const [newMood, setNewMood] = useState('');
    const [deleteResource, setDeleteResource] = useState<{id:string;kind:'scene'|'sprite';name:string}>();
    const [tab, setTab] = useState(initialTab), [worldChoice, setWorldChoice] = useState(initialWorldId || data.prefs.lastWorldId || data.worlds[0]?.id || ''), [roleChoice, setRoleChoice] = useState(characterId || ''), [newWorld, setNewWorld] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [revision, refresh] = useState(0), [touch, setTouch] = useState<{
        spriteId: string;
        assetId: string;
    } | null>(null);
    const characters = useMemo(loadCharacters, []), apis = useMemo(loadApiConfigs, []), presets = useMemo(loadPresets, []), voices = useMemo(loadVoiceConfigs, []);
    const file = useRef<HTMLInputElement>(null);
    const uploadAction = useRef<'mapHeroAssetId' | 'roleHeroAssetId' | 'sprite' | 'scene'>('mapHeroAssetId');
    const world = data.worlds.find(w => w.id === worldChoice) || data.worlds[0];
    const role = characters.find(c => c.id === roleChoice) || characters.find(c => world?.characterIds.includes(c.id)) || characters[0];
    const look = role ? getWorldLook(role.id) : null;
    const sprites = role ? loadVnSprites(role.id) : [], scenes = role ? loadVnScenes(role.id) : loadVnScenes();
    const [editSpriteId, setEditSpriteId] = useState('');
    const selectedSprite = sprites.find(s => s.id === editSpriteId) || sprites.find(s => s.id === look?.spriteId) || sprites[0];
    const portrait = selectedSprite && look ? getWorldPortraitLayout(look, selectedSprite) : undefined;
    const changeSpriteLayout = (patch: Partial<NonNullable<typeof portrait>>) => {
        if (look && selectedSprite && portrait) {
            saveWorldLook({ ...look, portraitLayouts: { ...look.portraitLayouts, [selectedSprite.id]: { ...portrait, ...patch } } });
        }
    };
    const meetings = useMemo(() => { const rows = loadWorldVnSessions(world?.id, role?.id); const explicit = sessionId ? getVnSessionById(sessionId) : undefined; return explicit && !rows.some(s => s.id === explicit.id) ? [explicit, ...rows] : rows; }, [world?.id, role?.id, sessionId, revision]);
    const [sessionChoice, setSessionChoice] = useState(sessionId || '');
    const meeting = meetings.find(s => s.id === sessionChoice) || meetings[0];
    const currentChapterIndex = meeting ? (meeting.id === sessionId ? chapterIndex ?? meeting.activeChapterIndex : meeting.activeChapterIndex) : -1;
    const chapter = meeting?.chapters[currentChapterIndex];
    const [participants, setParticipants] = useState<string[]>(meeting?.worldContext?.participantIds || role ? [...(meeting?.worldContext?.participantIds || [role!.id])] : []);
    const generationOwner = meeting?.characterId || role?.id || '';
    const [prefs, setPrefs] = useState<VnGenerationPreferences>(() => loadVnGenerationPreferences(generationOwner, meeting?.worldContext ? meeting.id : undefined));
    useEffect(() => { setPrefs(loadVnGenerationPreferences(generationOwner, meeting?.worldContext ? meeting.id : undefined)); setParticipants(meeting?.worldContext?.participantIds || (role && world?.characterIds.includes(role.id) ? [role.id] : [])); }, [generationOwner, meeting?.id, role?.id, world?.id]);
    const act = (fn: () => void) => { try {
        setNotice('');
        fn();
        refresh(n => n + 1);
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    } };
    const chooseFile = (action: typeof uploadAction.current) => { uploadAction.current = action; file.current?.click(); };
    const mapList = world ? worldMaps(world) : [];
    const roleState = world && role ? getWorldRole(world.id, role.id) : null;
    if (touch && role)
        return <TouchEditor characterId={role.id} {...touch} onClose={() => setTouch(null)}/>;
    return <section className={styles.page}><WorldHeader title="世界设置" onBack={onClose}/><nav className={styles.settingsNav} aria-label="世界设置分类">{(['map', 'character', 'story', 'api'] as const).map((id, i) => <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setNotice(''); }}>{['地图', '角色', '剧情', 'API'][i]}</button>)}</nav><div className={styles.scroll} key={tab}>
    <section className={`${styles.section} ${styles.form}`}><h2>世界外观</h2><label>全局主题<select value={data.prefs.theme === 'dark' ? 'dark' : 'light'} onChange={e => act(() => patchWorldPreferences({ theme: e.target.value as 'light' | 'dark' }))}><option value="light">亮色</option><option value="dark">暗色</option></select></label><p className={styles.hint}>应用于世界内的页面与设置，自动记住选择。见面对白仍可在剧情中单独设置。</p></section>
    <input hidden type="file" accept="image/*" ref={file} onChange={async (e) => { const blob = e.target.files?.[0]; e.target.value = ''; if (!blob)
        return; setBusy(true); try {
        const action = uploadAction.current;
        if (action === 'mapHeroAssetId' || action === 'roleHeroAssetId') {
            const asset = await saveThemeAssetFromBlob(blob, 'vn_scene');
            patchWorldPreferences({ [action]: asset });
        }
        else if (role) {
            if (action === 'sprite') {
                const sprite = await addVnSprite(role.id, blob.name.replace(/\.[^.]+$/, ''), blob);
                saveWorldLook({ ...getWorldLook(role.id), spriteId: sprite.id });
            }
            else {
                const scene = await addVnScene(role.id, blob.name.replace(/\.[^.]+$/, ''), blob);
                saveWorldLook({ ...getWorldLook(role.id), sceneId: scene.id });
            }
        }
        refresh(n => n + 1);
        setNotice('已保存到世界资源');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '图片保存失败');
    }
    finally {
        setBusy(false);
    } }}/>
    {(tab === 'map' || tab === 'character') && <section className={styles.section}><h2>首页入口配图</h2><div className={styles.imageChoice}><WorldAsset id={tab === 'map' ? data.prefs.mapHeroAssetId : data.prefs.roleHeroAssetId} alt={tab === 'map' ? '地图' : '角色'}/><div><p>{tab === 'map' ? '首页“地图”卡片的图片' : '首页“角色”卡片的图片'}</p><button disabled={busy} onClick={() => chooseFile(tab === 'map' ? 'mapHeroAssetId' : 'roleHeroAssetId')}><Upload size={15}/>选择图片</button><button onClick={() => patchWorldPreferences(tab === 'map' ? { mapHeroAssetId: undefined } : { roleHeroAssetId: undefined })}>恢复默认</button></div></div></section>}
    {tab !== 'api' && <section className={styles.section}><label>当前世界<select value={world?.id || ''} onChange={e => { setWorldChoice(e.target.value); patchWorldPreferences({ lastWorldId: e.target.value }); }}><option value="" disabled>选择世界</option>{data.worlds.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label></section>}
    {tab === 'map' && <>
      <section className={styles.section}><h2>建立世界</h2><div className={styles.row}><input aria-label="新世界名称" value={newWorld} placeholder="给世界起个名字" maxLength={80} onChange={e => setNewWorld(e.target.value)}/><button disabled={!newWorld.trim()} className={styles.secondary} onClick={() => act(() => { const w = createWorld(newWorld); setWorldChoice(w.id); setNewWorld(''); })}><Plus size={18}/></button></div><details style={{ marginTop: 12 }}><summary>从已有世界观建立</summary><p className={styles.hint}>导入世界名称、设定和成员，原有角色世界分组保持独立。</p>{loadCharacterWorldGroups().map(group => <button className={styles.listRow} key={group.id} onClick={() => act(() => { const w = createWorld(group.name, undefined, group.memberIds); updateWorld({ ...w, description: group.description }); setWorldChoice(w.id); })}><span>{group.name}<small>{group.memberIds.length} 位角色</small></span><ArrowUpRight size={17}/></button>)}</details></section>
      {world && <><section className={`${styles.section} ${styles.form}`}><h2>世界信息</h2><label>名称<input value={world.name} maxLength={80} onChange={e => act(() => updateWorld({ ...world, name: e.target.value }))}/></label><label>世界观与共同背景<textarea rows={4} value={world.description} onChange={e => act(() => updateWorld({ ...world, description: e.target.value.slice(0, 12000) }))}/></label><div className={styles.row}><label>时间<select value={world.clock} onChange={e => act(() => updateWorld({ ...world, clock: e.target.value as 'real' | 'story' }))}><option value="real">跟随现实</option><option value="story">独立剧情时间</option></select></label><label>天气<input value={world.weather} maxLength={30} onChange={e => act(() => updateWorld({ ...world, weather: e.target.value }))}/></label></div>{world.clock === 'story' && <label>剧情日期时间<input type="datetime-local" value={world.storyTime || ''} onChange={e => act(() => updateWorld({ ...world, storyTime: e.target.value }))}/></label>}</section>
      <section className={styles.section}><h2>世界里的角色</h2>{characters.map(c => <label key={c.id} className={styles.checkRow}><input type="checkbox" checked={world.characterIds.includes(c.id)} onChange={e => act(() => updateWorld({ ...world, characterIds: e.target.checked ? [...world.characterIds, c.id] : world.characterIds.filter(id => id !== c.id) }))}/><span>{c.name}</span></label>)}</section>
      <WorldMapEditor world={world} onChange={() => refresh(n => n + 1)}/>
      {onImage && <div className={styles.actions}><button onClick={() => onImage({ kind: 'map', worldId: world.id, referenceAssetId: mapList.find(m => m.id === world.rootMapId)?.assetId, targetMapId: world.rootMapId })}><ImagePlus size={17}/>地图生图与原图修改</button></div>}
      <section className={styles.section}><h2>动态更新规则</h2><p className={styles.hint}>位置和动态只在点击“更新”时刷新。进入地图、切换页面、经过一段时间都不会自动调用模型。</p><label>动态推演要求<textarea rows={3} value={data.prefs.activityPrompt || ''} onChange={e => patchWorldPreferences({ activityPrompt: e.target.value.slice(0, 6000) })}/></label></section></>}
    </>}
    {tab === 'character' && <>
      <section className={styles.section}><label>角色选择卡片<select value={data.prefs.roleCard} onChange={e => patchWorldPreferences({ roleCard: e.target.value as 'avatar' | 'sprite' })}><option value="avatar">使用头像</option><option value="sprite">使用立绘</option></select></label><label style={{ marginTop: 16 }}>当前角色<select value={role?.id || ''} onChange={e => setRoleChoice(e.target.value)}>{characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></section>
      {role && look && <><section className={`${styles.section} ${styles.form}`}><h2>立绘与背景</h2><label>默认立绘<select value={look.spriteId || ''} onChange={e => saveWorldLook({ ...look, spriteId: e.target.value || undefined })}><option value="">使用第一张可用立绘</option>{sprites.map(s => <option key={s.id} value={s.id}>{s.key}</option>)}</select></label><label>背景场景<select value={look.sceneId || ''} onChange={e => saveWorldLook({ ...look, sceneId: e.target.value || undefined })}><option value="">无背景</option>{scenes.filter(s => s.usage !== 'cg').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label><div className={styles.actions}><button disabled={busy} onClick={() => chooseFile('sprite')}><Upload size={15}/>上传立绘</button><button disabled={busy} onClick={() => chooseFile('scene')}>上传背景</button>{onImage && <button onClick={() => onImage({ kind: 'portrait', worldId: world?.id, characterId: role.id })}><ImagePlus size={16}/>生成立绘</button>}</div>
      <details><summary>管理立绘与背景图片资源</summary><p className={styles.hint}>删除资源条目后不再可选；仍被地图、图库、日历等使用的原图会保留。</p>{[...sprites.map(s => ({id:s.id,name:s.key,kind:'sprite' as const})),...scenes.map(s => ({id:s.id,name:s.name,kind:'scene' as const}))].map(resource => <div className={styles.row} key={resource.id}><span>{resource.name}</span><button aria-label={`删除资源${resource.name}`} onClick={() => setDeleteResource(resource)}><Trash2 size={16}/></button></div>)}{deleteResource && <div><p>确认移除“{deleteResource.name}”？此项无法恢复，共享原图不会删除。</p><button disabled={busy} onClick={async () => { setBusy(true); try { if (deleteResource.kind === 'sprite') await deleteVnSprite(deleteResource.id); else await deleteVnScene(deleteResource.id); setDeleteResource(undefined); refresh(n=>n+1); } catch(e) { setNotice(e instanceof Error?e.message:'删除失败'); } finally { setBusy(false); } }}>确认移除资源</button><button onClick={()=>setDeleteResource(undefined)}>取消</button></div>}</details>
      <label>编辑哪张立绘<select value={selectedSprite?.id ?? ''} disabled={!sprites.length} onChange={e => setEditSpriteId(e.target.value)}>{sprites.map(s => <option key={s.id} value={s.id}>{s.key}</option>)}</select></label>
      <p className={styles.hint}>以下位置只调整世界的角色页。漫卷和见面页的位置在漫卷资源库调整。</p><div className={styles.row}><label>立绘大小<input type="range" min={30} max={200} disabled={!selectedSprite} value={portrait?.scale ?? look.scale} onChange={e => changeSpriteLayout({ scale: Number(e.target.value) })}/></label><span>{portrait?.scale ?? look.scale}%</span></div><div className={styles.row}><label>水平位置<input type="range" min={0} max={100} disabled={!selectedSprite} value={portrait?.x ?? look.x} onChange={e => changeSpriteLayout({ x: Number(e.target.value) })}/></label><label>垂直位置<input type="range" min={50} max={150} disabled={!selectedSprite} value={portrait?.y ?? look.y} onChange={e => changeSpriteLayout({ y: Number(e.target.value) })}/></label></div>
      </section><section className={styles.section}><h2>心情与立绘差分</h2><p className={styles.hint}>按状态中的心情关键词调用已有立绘，不会凭空生成差分。</p>{[...new Set(['平静', '愉快', '害羞', '低落', '生气', ...Object.keys(look.moodSprites)])].map(mood => <div className={styles.row} key={mood}><label style={{ flex: 1 }}>{mood}<select value={look.moodSprites[mood] || ''} onChange={e => saveWorldLook({ ...look, moodSprites: { ...look.moodSprites, [mood]: e.target.value } })}><option value="">保留当前或默认立绘</option>{sprites.map(s => <option key={s.id} value={s.id}>{s.key}</option>)}</select></label>{Object.hasOwn(look.moodSprites, mood) && <button aria-label={`删除心情映射${mood}`} onClick={() => { const next = { ...look.moodSprites }; delete next[mood]; saveWorldLook({ ...look, moodSprites: next }); }}><Trash2 size={16}/></button>}</div>)}<div className={styles.row}><label>自定义心情<input value={newMood} maxLength={30} placeholder="例如：期待" onChange={e => setNewMood(e.target.value)}/></label><button disabled={!newMood.trim()} onClick={() => { saveWorldLook({ ...look, moodSprites: { ...look.moodSprites, [newMood.trim()]: look.moodSprites[newMood.trim()] || '' } }); setNewMood(''); }}>添加心情</button></div><p className={styles.hint}>立绘沿用原漫卷的“角色名/差分名”命名及匹配规则，也可直接匹配已上传的立绘名称。</p></section>
      <section className={`${styles.section} ${styles.form}`}><h2>点触互动</h2><button className={styles.listRow} disabled={!sprites.length} onClick={() => { const sprite = selectedSprite; if (sprite)
                setTouch({ spriteId: sprite.id, assetId: sprite.assetId }); }}><span><strong>编辑触摸区域{selectedSprite ? ' · ' + selectedSprite.key : ''}</strong><small>每张立绘独立保存部位，透明区域不会触发</small></span><Hand size={19}/></button><label>同一部位冷却（秒）<input type="number" min={0} max={300} value={look.cooldown} onChange={e => saveWorldLook({ ...look, cooldown: Math.max(0, Math.min(300, Number(e.target.value))) })}/></label><label className={styles.checkRow}><input type="checkbox" checked={look.voice} onChange={e => saveWorldLook({ ...look, voice: e.target.checked })}/><span>播放角色绑定音色的语音反馈</span></label><label>点触额外要求<textarea value={data.prefs.touchPrompt || ''} rows={3} onChange={e => patchWorldPreferences({ touchPrompt: e.target.value.slice(0, 6000) })}/></label></section>
      {world && roleState && world.characterIds.includes(role.id) && <section className={`${styles.section} ${styles.form}`}><h2>初始位置与状态</h2><label>所在地图<select value={roleState.mapId || ''} onChange={e => act(() => setWorldRole({ ...roleState, mapId: e.target.value || undefined, pinId: undefined }))}><option value="">尚未定位</option>{mapList.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>所在地点<select value={roleState.pinId || ''} onChange={e => act(() => setWorldRole({ ...roleState, pinId: e.target.value || undefined }))}><option value="">地图中间</option>{mapList.find(m => m.id === roleState.mapId)?.pins.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{(['work', 'body', 'mood'] as const).map((key, i) => <div key={key} className={styles.row}><label>{['工作状态', '身体状态', '心情'][i]}<input value={roleState[key].text === '未记录' ? '' : roleState[key].text} onChange={e => act(() => setWorldRole({ ...roleState, [key]: { ...roleState[key], text: e.target.value.slice(0, 30) || '未记录' } }))}/></label><label>指数<input type="number" min={0} max={100} value={roleState[key].value ?? ''} onChange={e => act(() => setWorldRole({ ...roleState, [key]: { ...roleState[key], value: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) } }))}/></label></div>)}</section>}
      </>}
    </>}
    {tab === 'story' && <>
      <section className={`${styles.section} ${styles.form}`}><h2>对话框外观</h2><label>明暗样式<select value={data.prefs.dialogueTheme || 'light'} onChange={e=>patchWorldPreferences({dialogueTheme:e.target.value as 'light'|'dark'})}><option value="light">明色</option><option value="dark">暗色</option></select></label><p className={styles.hint}>仅调整见面对白与原生状态抽屉，切换后保留当前剧情进度。自定义状态内容保留自己的样式。</p></section>
      {!world && <p className={styles.hint}>先建立世界，再开始见面；原漫卷章节仍可从角色页的书本入口查看。</p>}
      {world && <section className={styles.section}><h2>参与角色</h2>{world.characterIds.map(id => <label key={id} className={styles.checkRow}><input type="checkbox" checked={participants.includes(id)} onChange={e => setParticipants(ids => e.target.checked ? [...ids, id] : ids.filter(v => v !== id))}/><span>{characters.find(c => c.id === id)?.name || '角色'}</span></label>)}{onMeet && <div className={styles.actions}><button className={styles.primary} disabled={!participants.length || participants.length > 8} onClick={() => onMeet(participants, world.id)}>{participants.length > 1 ? '进入多人见面' : '进入单人见面'}</button></div>}<p className={styles.hint}>不同参与者组合分别保存章节，最多同时出场8位角色。</p></section>}
      <section className={`${styles.section} ${styles.form}`}><h2>生成偏好</h2>{meetings.length > 0 && <label>会面存档<select value={meeting?.id || ''} onChange={e => setSessionChoice(e.target.value)}>{meetings.map(s => <option value={s.id} key={s.id}>{(s.worldContext?.participantIds || [s.characterId]).map(id => characters.find(c => c.id === id)?.name || '角色').join('、')} · {s.chapters.length}章</option>)}</select></label>}<label>文风<input value={prefs.style} placeholder="例如：克制细腻，少用比喻" onChange={e => setPrefs(p => ({ ...p, style: e.target.value }))}/></label><div className={styles.row}><label>最少字数<input type="number" min={0} max={20000} value={prefs.minWords} onChange={e => setPrefs(p => ({ ...p, minWords: Math.max(0, Math.min(20000, Number(e.target.value))) }))}/></label><label>最多字数<input type="number" min={0} max={20000} value={prefs.maxWords} onChange={e => setPrefs(p => ({ ...p, maxWords: Math.max(0, Math.min(20000, Number(e.target.value))) }))}/></label></div><label>用户人称<select value={prefs.perspective || 'second'} onChange={e => setPrefs(p => ({ ...p, perspective: e.target.value as 'second' | 'third' | 'name' }))}><option value="second">第二人称“你”</option><option value="third">第三人称</option><option value="name">使用用户名</option></select></label><label>额外生成要求<textarea rows={4} value={prefs.customPrompt} onChange={e => setPrefs(p => ({ ...p, customPrompt: e.target.value }))}/></label>
      <div className={styles.sectionHead}><h2>专属预设条目</h2><button onClick={() => setPrefs(p => ({ ...p, entries: [...(p.entries || []), { id: worldId(), name: '新条目', content: '', enabled: true }] }))}><Plus size={16}/></button></div>{prefs.entries?.map(entry => <div key={entry.id} className={styles.form}><div className={styles.row}><input type="checkbox" aria-label={`启用${entry.name}`} checked={entry.enabled} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, enabled: e.target.checked } : v) }))}/><input aria-label="条目名称" value={entry.name} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, name: e.target.value } : v) }))}/><button aria-label="删除条目" onClick={() => setPrefs(p => ({ ...p, entries: p.entries?.filter(v => v.id !== entry.id) }))}><Trash2 size={16}/></button></div><textarea aria-label={`${entry.name}内容`} rows={3} value={entry.content} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, content: e.target.value } : v) }))}/></div>)}
      <button className={styles.primary} disabled={!generationOwner} onClick={() => act(() => { if (prefs.maxWords && prefs.minWords > prefs.maxWords)
            throw new Error('最多字数不能小于最少字数'); saveVnGenerationPreferences(generationOwner, prefs, meeting?.worldContext ? meeting.id : undefined); setNotice('生成偏好已保存'); })}>保存生成偏好</button></section>
      {chapter && meeting && <section className={styles.section}><h2>章节与节点</h2><div className={styles.list}>{meeting.chapters.map(ch => <button className={styles.listRow} key={ch.id} onClick={() => onChapter?.(meeting.id, ch.index)}><span>{ch.index + 1}. {ch.title}<small>{ch.archived ? '已归档' : '进行中'}</small></span><ChevronRight size={16}/></button>)}</div><p className={styles.hint}>当前第{currentChapterIndex + 1}章 · {chapter.title}</p>{chapter.beats?.map((beat, index) => <div key={beat.id} className={styles.row} style={{ marginBottom: 10 }}><button aria-label={`推进至节点${beat.title}`} aria-pressed={chapter.activeBeatIndex === index} onClick={() => act(() => setActiveBeatIndex(meeting.id, currentChapterIndex, index))}><Check size={15}/></button><label style={{ flex: 1 }}>节点名称<input value={beat.title} onChange={e => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.map(b => b.id === beat.id ? { ...b, title: e.target.value } : b)))}/><textarea aria-label="节点说明" rows={2} value={beat.description || ''} onChange={e => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.map(b => b.id === beat.id ? { ...b, description: e.target.value } : b)))}/></label><button aria-label="删除节点" onClick={() => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.filter(b => b.id !== beat.id)))}><Trash2 size={15}/></button></div>)}<button onClick={() => act(() => updateChapterBeats(meeting.id, currentChapterIndex, [...(chapter.beats || []), { id: worldId(), title: '新节点' }]))}><Plus size={16}/>增加节点</button>
      <label className={styles.checkRow}><input type="checkbox" checked={chapter.summaryInMemory !== false} onChange={e => act(() => updateChapterSummaryFlags(meeting.id, currentChapterIndex, { inMemory: e.target.checked }))}/><span>归档摘要写入角色记忆</span></label><label className={styles.checkRow}><input type="checkbox" checked={chapter.summaryInPrompt !== false} onChange={e => act(() => updateChapterSummaryFlags(meeting.id, currentChapterIndex, { inPrompt: e.target.checked }))}/><span>归档摘要进入后续剧情上下文</span></label><div className={styles.actions}><button disabled={busy || chapter.archived} onClick={async () => { setBusy(true); setNotice(''); try {
                const { summarizeVnChapter } = await import('@/lib/vn-engine');
                const messages = loadVnMessagesForChapter(meeting.id, currentChapterIndex);
                if (!messages.length)
                    throw new Error('当前章节还没有内容');
                const summary = await summarizeVnChapter(meeting.characterId, messages);
                updateChapterSummary(meeting.id, currentChapterIndex, summary, { inMemory: chapter.summaryInMemory !== false, inPrompt: chapter.summaryInPrompt !== false });
                archiveChapter(meeting.id, currentChapterIndex);
                refresh(n => n + 1);
                setNotice('章节已归档，原文与图片保留');
            }
            catch (e) {
                setNotice(e instanceof Error ? e.message : '归档失败');
            }
            finally {
                setBusy(false);
            } }}>{busy ? '归档中…' : '总结并归档当前章节'}</button></div>
      </section>}
      {onStatus && <section className={styles.section}><button className={styles.listRow} onClick={onStatus}><span><strong>见面状态抽屉设置</strong><small>保留原来的状态字段与自定义展示；角色页使用独立状态卡</small></span><Settings2 size={18}/></button></section>}
      <section className={styles.section}><h2>章节图库</h2><WorldGallery worldId={world?.id} sessionId={meeting?.id} chapterIndex={chapter?.index} onUse={onUseImage}/></section>
    </>}
    {tab === 'api' && <section className={`${styles.section} ${styles.form}`}><h2>选择系统配置</h2><p className={styles.hint}>沿用系统已有配置，不在此重复保存密钥。留空时按角色的原漫卷绑定解析。</p><label>见面文字接口<select value={data.prefs.apiId || ''} onChange={e => patchWorldPreferences({ apiId: e.target.value || undefined })}><option value="">沿用系统绑定</option>{apis.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>动态、报告与 AI 帮填接口<select value={data.prefs.auxiliaryApiId || ''} onChange={e => patchWorldPreferences({ auxiliaryApiId: e.target.value || undefined })}><option value="">继承见面文字接口</option>{apis.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>剧情大预设<select value={data.prefs.presetId || ''} onChange={e => patchWorldPreferences({ presetId: e.target.value || undefined })}><option value="">沿用系统绑定</option>{presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>生图与原图修改方案<select value={data.prefs.imageBindingId || ''} onChange={e => patchWorldPreferences({ imageBindingId: e.target.value || undefined })}><option value="">沿用系统生图绑定</option>{getImageGenerationBindingOptions(loadImageGenerationSettings()).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className={styles.checkRow}><input type="checkbox" checked={loadImageGenerationSettings().enabled} onChange={e => { saveImageGenerationSettings({ ...loadImageGenerationSettings(), enabled: e.target.checked }); refresh(n => n + 1); }}/><span>启用系统生图</span></label>
      <div className={styles.sectionHead}><h2>角色语音</h2></div>{characters.filter(c => !world || world.characterIds.includes(c.id)).map(c => { const config = loadBindingConfig(); const voiceId = resolveBinding(config, c.id, 'vn').voiceConfigId; return <label key={c.id}>{c.name}<select value={voiceId || ''} onChange={e => { const fresh = loadBindingConfig(), previous = fresh.characterBindings.find(b => b.characterId === c.id) || { characterId: c.id, defaults: {}, appOverrides: {} }; saveBindingConfig(setCharacterBinding(fresh, { ...previous, appOverrides: { ...previous.appOverrides, vn: { ...previous.appOverrides?.vn, voiceConfigId: e.target.value || undefined } } })); refresh(n => n + 1); }}><option value="">继承系统音色</option>{voices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>; })}<p className={styles.hint}>多人对白按实际发言角色选择音色，不会统一使用第一个角色的声音。</p>
    </section>}
    <WorldNotice text={notice}/>
  </div></section>;
}
