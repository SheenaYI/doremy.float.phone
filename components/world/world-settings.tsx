'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronRight, Cloud, Grid2X2, ImagePlus, Map, Palette, Plus, Scan, Settings2, Trash2, Upload, UserRound, Check } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { loadCharacterWorldGroups } from '@/lib/character-world-storage';
import { loadApiConfigs, loadPresets, loadVoiceConfigs, loadBindingConfig, resolveBinding, setCharacterBinding, saveBindingConfig, loadImageGenerationSettings, saveImageGenerationSettings } from '@/lib/settings-storage';
import { getImageGenerationBindingOptions } from '@/lib/image-generation-binding';
import { loadVnScenes, loadVnSprites, VN_ASSETS_UPDATED_EVENT } from '@/lib/vn-asset-storage';
import { loadVnMaps } from '@/lib/vn-map-storage';
import { getVnSessionById, loadWorldVnSessions, loadVnMessagesForChapter, updateChapterBeats, setActiveBeatIndex, archiveChapter, updateChapterSummary, updateChapterSummaryFlags } from '@/lib/vn-storage';
import { loadVnGenerationPreferences, saveVnGenerationPreferences, type VnGenerationPreferences } from '@/lib/vn-generation-preferences';
import { saveThemeAssetFromBlob } from '@/lib/theme-storage';
import { createWorld, getWorldDialogueAppearance, updateWorld, patchWorldPreferences, getWorldLook, saveWorldLook, getWorldRole, setWorldRole, worldMaps, worldId } from '@/lib/world-storage';
import type { WorldGalleryImage } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldNotice, useWorldData, WorldBusy } from './world-ui';
import { WorldMapEditor } from './world-map-editor';
import { WorldGallery } from './world-gallery';
import type { WorldImageRequest } from './world-image-composer';
import { WorldResourcePicker } from './world-resource-picker';
import { loadWorldTouchMask } from '@/lib/world-touch';
import styles from './world.module.css';
const settingGroups = [
    { title: '通用', rows: [
        { id: 'appearance', title: '外观与主题', icon: Palette },
        { id: 'homeArt', title: '首页与入口配图', icon: Grid2X2 },
    ] },
    { title: '世界与角色', rows: [
        { id: 'map', title: '地图与世界管理', icon: Map },
        { id: 'character', title: '角色与初始状态', icon: UserRound },
        { id: 'interaction', title: '立绘与点触互动', icon: Scan },
    ] },
    { title: '叙事与服务', rows: [
        { id: 'story', title: '剧情与见面', icon: BookOpen },
        { id: 'api', title: 'API 与模型', icon: Cloud },
    ] },
] as const;
const settingsRows = settingGroups.flatMap(group => [...group.rows]);
const detailNames = {
    maps: '地图编辑',
    moods: '心情差分映射',
    generation: '生成偏好',
    chapters: '章节与节点',
    gallery: '章节图库',
    voices: '角色音色绑定',
} as const;
type SettingDetail = keyof typeof detailNames;
export type WorldSettingsTab = 'home' | typeof settingsRows[number]['id'];
const Studio = dynamic(() => import('./world-portrait-studio'), { loading: () => <WorldBusy label="正在打开立绘工作室…"/> });
const ResourceLibrary = dynamic(() => import('../vn/vn-asset-page').then(m => m.VnAssetPage), { loading: () => <WorldBusy label="正在打开漫卷资源库…"/> });
export function WorldSettings({ initialTab = 'home', worldId: initialWorldId, characterId, sessionId, chapterIndex, onClose, onMeet, onChapter, onImage, onStatus, onUseImage }: {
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
    const appearance = getWorldDialogueAppearance(data.prefs);
    const [newMood, setNewMood] = useState('');
    const [tab, setTab] = useState(initialTab);
    const [detail, setDetail] = useState<SettingDetail>();
    const [worldChoice, setWorldChoice] = useState(initialWorldId || data.prefs.lastWorldId || '');
    const [roleChoice, setRoleChoice] = useState(characterId || '');
    const [newWorld, setNewWorld] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const [revision, refresh] = useState(0);
    const [studio, setStudio] = useState<string>();
    const [library, setLibrary] = useState(false);
    const [picker, setPicker] = useState<'sprite' | 'scene'>();
    useEffect(() => {
        const update = () => refresh(n => n + 1);
        window.addEventListener(VN_ASSETS_UPDATED_EVENT, update);
        return () => window.removeEventListener(VN_ASSETS_UPDATED_EVENT, update);
    }, []);
    const characters = useMemo(loadCharacters, []), apis = useMemo(loadApiConfigs, []), presets = useMemo(loadPresets, []), voices = useMemo(loadVoiceConfigs, []);
    const file = useRef<HTMLInputElement>(null);
    const uploadAction = useRef<'mapHeroAssetId' | 'roleHeroAssetId'>('mapHeroAssetId');
    const world = data.worlds.find(w => w.id === worldChoice) || data.worlds[0];
    const role = characters.find(c => c.id === roleChoice) || characters.find(c => world?.characterIds.includes(c.id)) || characters[0];
    const look = role ? getWorldLook(role.id) : null;
    const sprites = role ? loadVnSprites(role.id) : [], scenes = role ? loadVnScenes(role.id) : loadVnScenes();
    const selectedSprite = sprites.find(s => s.id === look?.spriteId) || sprites[0];
    const selectedScene = scenes.find(s => s.id === look?.sceneId);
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
    const go = (page: WorldSettingsTab) => { setTab(page); setDetail(undefined); setNotice(''); };
    const openDetail = (value?: SettingDetail) => { setDetail(value); setNotice(''); };
    const detailLink = (value: SettingDetail, summary?: string) => <button className={styles.listRow} onClick={() => openDetail(value)}><span>{detailNames[value]}{summary && <small>{summary}</small>}</span><ChevronRight size={16}/></button>;
    const back = () => {
        if (detail) openDetail();
        else if (tab === 'home' || tab === initialTab) onClose();
        else go('home');
    };
    const selectRole = <label>当前角色<select value={role?.id || ''} onChange={e => setRoleChoice(e.target.value)}>{characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>;
    if (studio && role)
        return <Studio characterId={role.id} world={world} initialSpriteId={studio} onClose={() => { setStudio(undefined); refresh(n => n + 1); }}/>;
    if (library)
        return <section className={styles.page}><WorldHeader title="漫卷资源库" onBack={() => setLibrary(false)}/><div className={styles.libraryBody} data-world-asset-library><ResourceLibrary worldHost initialTab="sprites" initialCharacterId={role?.id} onNotice={setNotice} onGenerate={onImage && ((kind, id) => onImage({ kind, worldId: world?.id, characterId: id }))} onWorldInteraction={sprite => {
            setRoleChoice(sprite.characterId || role?.id || '');
            setStudio(sprite.id);
        }}/></div><WorldNotice text={notice}/></section>;
    const activePage = settingsRows.find(row => row.id === tab);
    const summaries: Partial<Record<WorldSettingsTab, string>> = {
        appearance: data.prefs.theme === 'dark' ? '暗色' : '亮色',
        map: world?.name,
        character: role?.name,
        interaction: selectedSprite?.key,
        api: apis.find(api => api.id === data.prefs.apiId)?.name || '系统配置',
    };
    return <section className={`${styles.page} ${styles.settingsPage}`}>
      <WorldHeader title={detail ? detailNames[detail] : activePage?.title || '世界'} onBack={back}>
        {tab !== 'home' && initialTab !== 'home' && !detail && <button aria-label="所有世界设置" onClick={() => go('home')}><Grid2X2 size={18}/></button>}
      </WorldHeader>
      <div className={`${styles.scroll} ${tab === 'home' ? styles.settingsHome : styles.settingsDetail}`} key={detail || tab}>
      {tab === 'home' && <>
        <h2 className={styles.settingsTitle}>世界设置</h2>
        <button className={styles.worldSummary} onClick={() => go('map')}>
          <WorldAsset id={mapList.find(m => m.id === world?.rootMapId)?.assetId || data.prefs.mapHeroAssetId} alt=""/>
          <span><small>当前世界</small><strong>{world?.name || '尚未建立世界'}</strong><small>当前角色 · {role?.name || '未选择'}</small></span>
          <ChevronRight size={18}/>
        </button>
        {settingGroups.map(group => <div className={styles.settingGroup} key={group.title}>
          <h3>{group.title}</h3><div className={styles.groupRows}>
          {group.rows.map(({ id, title, icon: Icon }) => <button key={id} onClick={() => go(id)}>
              <span className={styles.settingIcon} data-setting={id}><Icon size={18}/></span>
              <span>{title}</span><small>{summaries[id]}</small><ChevronRight size={16}/>
          </button>)}
          </div>
        </div>)}
      </>}
      {tab === 'appearance' && <section className={styles.section}><h2>全局主题</h2><div className={styles.segmented} aria-label="全局主题">
        {(['light', 'dark'] as const).map(theme => <button key={theme} aria-pressed={(data.prefs.theme || 'light') === theme} onClick={() => act(() => patchWorldPreferences({ theme }))}>{theme === 'light' ? '亮色' : '暗色'}</button>)}
      </div><p className={styles.hint}>应用于世界内的页面与设置。见面对白可以单独设置。</p></section>}
    <input hidden type="file" accept="image/*" ref={file} onChange={async (e) => { const blob = e.target.files?.[0]; e.target.value = ''; if (!blob)
        return; setBusy(true); try {
        const action = uploadAction.current;
        const asset = await saveThemeAssetFromBlob(blob, 'vn_scene');
        patchWorldPreferences({ [action]: asset });
        refresh(n => n + 1);
        setNotice('已保存到世界资源');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '图片保存失败');
    }
    finally {
        setBusy(false);
    } }}/>
    {tab === 'homeArt' && <section className={styles.section}><h2>首页入口配图</h2>
      {(['mapHeroAssetId', 'roleHeroAssetId'] as const).map((field, index) => <div className={styles.imageChoice} key={field}><WorldAsset id={data.prefs[field]} alt={index ? '角色' : '地图'}/><div><p>{index ? '角色入口' : '地图入口'}</p><button disabled={busy} onClick={() => chooseFile(field)}><Upload size={15}/>选择图片</button><button onClick={() => patchWorldPreferences({ [field]: undefined })}>恢复默认</button></div></div>)}
    </section>}
    {!detail && ['map', 'character', 'story', 'api'].includes(tab) && <section className={styles.section}><label>当前世界<select value={world?.id || ''} onChange={e => { setWorldChoice(e.target.value); setRoleChoice(''); patchWorldPreferences({ lastWorldId: e.target.value }); }}><option value="" disabled>选择世界</option>{data.worlds.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label></section>}
    {tab === 'map' && !detail && <>
      <section className={styles.section}><h2>建立世界</h2><div className={styles.row}><input aria-label="新世界名称" value={newWorld} placeholder="给世界起个名字" maxLength={80} onChange={e => setNewWorld(e.target.value)}/><button disabled={!newWorld.trim()} className={styles.secondary} onClick={() => act(() => { const w = createWorld(newWorld); setWorldChoice(w.id); setNewWorld(''); })}><Plus size={18}/></button></div><details style={{ marginTop: 12 }}><summary>从已有世界观建立</summary><p className={styles.hint}>导入世界名称、设定和成员，原有角色世界分组保持独立。</p>{loadCharacterWorldGroups().map(group => <button className={styles.listRow} key={group.id} onClick={() => act(() => { const w = createWorld(group.name, undefined, group.memberIds); updateWorld({ ...w, description: group.description }); setWorldChoice(w.id); })}><span>{group.name}<small>{group.memberIds.length} 位角色</small></span><ArrowUpRight size={17}/></button>)}</details></section>
      {world && <><section className={`${styles.section} ${styles.form}`}><h2>世界信息</h2><label>名称<input value={world.name} maxLength={80} onChange={e => act(() => updateWorld({ ...world, name: e.target.value }))}/></label><label>世界观与共同背景<textarea rows={4} value={world.description} onChange={e => act(() => updateWorld({ ...world, description: e.target.value.slice(0, 12000) }))}/></label><div className={styles.row}><label>时间<select value={world.clock} onChange={e => act(() => updateWorld({ ...world, clock: e.target.value as 'real' | 'story' }))}><option value="real">跟随现实</option><option value="story">独立剧情时间</option></select></label><label>天气<input value={world.weather} maxLength={30} onChange={e => act(() => updateWorld({ ...world, weather: e.target.value }))}/></label></div>{world.clock === 'story' && <label>剧情日期时间<input type="datetime-local" value={world.storyTime || ''} onChange={e => act(() => updateWorld({ ...world, storyTime: e.target.value }))}/></label>}</section>
      <section className={styles.section}><h2>世界里的角色</h2>{characters.map(c => <label key={c.id} className={styles.checkRow}><input type="checkbox" checked={world.characterIds.includes(c.id)} onChange={e => act(() => updateWorld({ ...world, characterIds: e.target.checked ? [...world.characterIds, c.id] : world.characterIds.filter(id => id !== c.id) }))}/><span>{c.name}</span></label>)}</section>
      <section className={styles.section}>{detailLink('maps', mapList.find(map => map.id === world.rootMapId)?.name || '尚未设置根地图')}</section>
      {onImage && <div className={styles.actions}><button onClick={() => onImage({ kind: 'map', worldId: world.id, referenceAssetId: mapList.find(m => m.id === world.rootMapId)?.assetId, targetMapId: world.rootMapId })}><ImagePlus size={17}/>地图生图与原图修改</button></div>}
      <section className={styles.section}><h2>动态更新规则</h2><p className={styles.hint}>位置和动态只在点击“更新”时刷新。进入地图、切换页面、经过一段时间都不会自动调用模型。</p><label>动态推演要求<textarea rows={3} value={data.prefs.activityPrompt || ''} onChange={e => patchWorldPreferences({ activityPrompt: e.target.value.slice(0, 6000) })}/></label></section></>}
    </>}
    {detail === 'maps' && world && <WorldMapEditor world={world} onChange={() => refresh(n => n + 1)}/>}
    {tab === 'character' && <>
      <section className={styles.section}><label>角色选择卡片<select value={data.prefs.roleCard} onChange={e => patchWorldPreferences({ roleCard: e.target.value as 'avatar' | 'sprite' })}><option value="avatar">使用头像</option><option value="sprite">使用立绘</option></select></label>{selectRole}</section>
    </>}
    {tab === 'interaction' && !detail && <>
      <section className={styles.section}>{selectRole}<p className={styles.hint}>立绘与点触按角色保存，适用于该角色所在的各个世界。</p></section>
      {role && look && <><section className={`${styles.section} ${styles.form}`}>
        <div className={styles.portraitSummary}>
          <WorldAsset id={selectedSprite?.assetId} contain alt=""/>
          <div><small>{role.name} · 漫卷资源库</small><strong>{selectedSprite?.key || '尚未选择立绘'}</strong><small>{selectedSprite && loadWorldTouchMask(role.id, selectedSprite.id) ? '已保存触摸区域' : '尚未配置触摸区域'}</small></div>
        </div>
        <button className={styles.listRow} onClick={() => setPicker('sprite')}>更换立绘<ChevronRight size={16}/></button>
        <button className={styles.listRow} disabled={!selectedSprite} onClick={() => selectedSprite && setStudio(selectedSprite.id)}>编辑互动<ChevronRight size={16}/></button>
        <button className={styles.listRow} onClick={() => setPicker('scene')}>默认背景 · {selectedScene?.name || '无'}<ChevronRight size={16}/></button>
        <button className={styles.listRow} onClick={() => setLibrary(true)}>漫卷资源库<ArrowUpRight size={16}/></button>
      </section>
      <section className={styles.section}><h2>角色页状态栏</h2><label className={styles.checkRow}><input type="checkbox" checked={!!data.prefs.roleStatusExpanded} onChange={e => patchWorldPreferences({ roleStatusExpanded: e.target.checked })}/><span>默认展开状态栏</span></label></section>
      <section className={styles.section}>{detailLink('moods', role.name)}</section>
      <section className={`${styles.section} ${styles.form}`}><h2>点触互动</h2><label>同一部位冷却（秒）<input type="number" min={0} max={300} value={look.cooldown} onChange={e => saveWorldLook({ ...look, cooldown: Math.max(0, Math.min(300, Number(e.target.value))) })}/></label><label className={styles.checkRow}><input type="checkbox" checked={look.voice} onChange={e => saveWorldLook({ ...look, voice: e.target.checked })}/><span>播放角色绑定音色的语音反馈</span></label><label>点触额外要求<textarea value={data.prefs.touchPrompt || ''} rows={3} onChange={e => patchWorldPreferences({ touchPrompt: e.target.value.slice(0, 6000) })}/></label></section>
      </>}
    </>}
    {detail === 'moods' && look && <section className={styles.section}><h2>心情与立绘差分</h2><p className={styles.hint}>按状态中的心情关键词调用已有立绘，不会凭空生成差分。</p>{[...new Set(['平静', '愉快', '害羞', '低落', '生气', ...Object.keys(look.moodSprites)])].map(mood => <div className={styles.row} key={mood}><label style={{ flex: 1 }}>{mood}<select value={look.moodSprites[mood] || ''} onChange={e => saveWorldLook({ ...look, moodSprites: { ...look.moodSprites, [mood]: e.target.value } })}><option value="">保留当前或默认立绘</option>{sprites.map(s => <option key={s.id} value={s.id}>{s.key}</option>)}</select></label>{Object.hasOwn(look.moodSprites, mood) && <button aria-label={`删除心情映射${mood}`} onClick={() => { const next = { ...look.moodSprites }; delete next[mood]; saveWorldLook({ ...look, moodSprites: next }); }}><Trash2 size={16}/></button>}</div>)}<div className={styles.row}><label>自定义心情<input value={newMood} maxLength={30} placeholder="例如：期待" onChange={e => setNewMood(e.target.value)}/></label><button disabled={!newMood.trim()} onClick={() => { saveWorldLook({ ...look, moodSprites: { ...look.moodSprites, [newMood.trim()]: look.moodSprites[newMood.trim()] || '' } }); setNewMood(''); }}>添加心情</button></div><p className={styles.hint}>立绘沿用原漫卷的“角色名/差分名”命名及匹配规则，也可直接匹配已上传的立绘名称。</p></section>}
    {tab === 'character' && role && <>
      {world && roleState && world.characterIds.includes(role.id) && <section className={`${styles.section} ${styles.form}`}><h2>初始位置与状态</h2><label>所在地图<select value={roleState.mapId || ''} onChange={e => act(() => setWorldRole({ ...roleState, mapId: e.target.value || undefined, pinId: undefined }))}><option value="">尚未定位</option>{mapList.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>所在地点<select value={roleState.pinId || ''} onChange={e => act(() => setWorldRole({ ...roleState, pinId: e.target.value || undefined }))}><option value="">地图中间</option>{mapList.find(m => m.id === roleState.mapId)?.pins.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{(['work', 'body', 'mood'] as const).map((key, i) => <div key={key} className={styles.row}><label>{['工作状态', '身体状态', '心情'][i]}<input value={roleState[key].text === '未记录' ? '' : roleState[key].text} onChange={e => act(() => setWorldRole({ ...roleState, [key]: { ...roleState[key], text: e.target.value.slice(0, 30) || '未记录' } }))}/></label><label>指数<input type="number" min={0} max={100} value={roleState[key].value ?? ''} onChange={e => act(() => setWorldRole({ ...roleState, [key]: { ...roleState[key], value: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) } }))}/></label></div>)}</section>}
    </>}
    {tab === 'story' && !detail && <>
      <section className={`${styles.section} ${styles.form}`}>
        <h2>对白与状态栏外观</h2>
        <label>明暗样式<select value={appearance.theme} onChange={e => patchWorldPreferences({ dialogueTheme: e.target.value as 'light' | 'dark' })}><option value="light">明色</option><option value="dark">暗色</option></select></label>
        {([{ key: 'dialogueStyle', label: '对话框样式' }, { key: 'statusStyle', label: '状态栏样式' }] as const).map(({ key, label }) => <div className={styles.appearanceRow} key={key}>
          <span>{label}</span>
          <div className={styles.segmented} role="group" aria-label={label}>
            {(['plain', 'glass'] as const).map(style => <button key={style} aria-pressed={appearance[key] === style} onClick={() => patchWorldPreferences({ [key]: style })}>{style === 'plain' ? '普通' : '玻璃'}</button>)}
          </div>
        </div>)}
        <p className={styles.hint}>样式应用于漫卷播放器，切换时会保留当前剧情进度。</p>
      </section>
      {!world && <p className={styles.hint}>先建立世界，再开始见面；原漫卷章节仍可从角色页的书本入口查看。</p>}
      {world && <section className={styles.section}><h2>参与角色</h2>{world.characterIds.map(id => <label key={id} className={styles.checkRow}><input type="checkbox" checked={participants.includes(id)} onChange={e => setParticipants(ids => e.target.checked ? [...ids, id] : ids.filter(v => v !== id))}/><span>{characters.find(c => c.id === id)?.name || '角色'}</span></label>)}{onMeet && <div className={styles.actions}><button className={styles.primary} disabled={!participants.length || participants.length > 8} onClick={() => onMeet(participants, world.id)}>{participants.length > 1 ? '进入多人见面' : '进入单人见面'}</button></div>}<p className={styles.hint}>不同参与者组合分别保存章节，最多同时出场8位角色。</p></section>}
      <section className={styles.section}>
        {meetings.length > 0 && <label>会面存档<select value={meeting?.id || ''} onChange={e => setSessionChoice(e.target.value)}>{meetings.map(s => <option value={s.id} key={s.id}>{(s.worldContext?.participantIds || [s.characterId]).map(id => characters.find(c => c.id === id)?.name || '角色').join('、')} · {s.chapters.length}章</option>)}</select></label>}
        {detailLink('generation', role?.name)}
        {chapter && detailLink('chapters', chapter.title)}
        {detailLink('gallery')}
      </section>
      {onStatus && <section className={styles.section}><button className={styles.listRow} onClick={onStatus}><span><strong>漫卷状态栏设置</strong><small>编辑章节状态字段和自定义显示</small></span><Settings2 size={18}/></button></section>}
    </>}
    {detail === 'generation' && <section className={`${styles.section} ${styles.form}`}><h2>生成偏好</h2><label>文风<input value={prefs.style} placeholder="例如：克制细腻，少用比喻" onChange={e => setPrefs(p => ({ ...p, style: e.target.value }))}/></label><div className={styles.row}><label>最少字数<input type="number" min={0} max={20000} value={prefs.minWords} onChange={e => setPrefs(p => ({ ...p, minWords: Math.max(0, Math.min(20000, Number(e.target.value))) }))}/></label><label>最多字数<input type="number" min={0} max={20000} value={prefs.maxWords} onChange={e => setPrefs(p => ({ ...p, maxWords: Math.max(0, Math.min(20000, Number(e.target.value))) }))}/></label></div><label>用户人称<select value={prefs.perspective || 'second'} onChange={e => setPrefs(p => ({ ...p, perspective: e.target.value as 'second' | 'third' | 'name' }))}><option value="second">第二人称“你”</option><option value="third">第三人称</option><option value="name">使用用户名</option></select></label><label>额外生成要求<textarea rows={4} value={prefs.customPrompt} onChange={e => setPrefs(p => ({ ...p, customPrompt: e.target.value }))}/></label>
      <div className={styles.sectionHead}><h2>专属预设条目</h2><button onClick={() => setPrefs(p => ({ ...p, entries: [...(p.entries || []), { id: worldId(), name: '新条目', content: '', enabled: true }] }))}><Plus size={16}/></button></div>{prefs.entries?.map(entry => <div key={entry.id} className={styles.form}><div className={styles.row}><input type="checkbox" aria-label={`启用${entry.name}`} checked={entry.enabled} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, enabled: e.target.checked } : v) }))}/><input aria-label="条目名称" value={entry.name} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, name: e.target.value } : v) }))}/><button aria-label="删除条目" onClick={() => setPrefs(p => ({ ...p, entries: p.entries?.filter(v => v.id !== entry.id) }))}><Trash2 size={16}/></button></div><textarea aria-label={`${entry.name}内容`} rows={3} value={entry.content} onChange={e => setPrefs(p => ({ ...p, entries: p.entries?.map(v => v.id === entry.id ? { ...v, content: e.target.value } : v) }))}/></div>)}
      <button className={styles.primary} disabled={!generationOwner} onClick={() => act(() => { if (prefs.maxWords && prefs.minWords > prefs.maxWords)
            throw new Error('最多字数不能小于最少字数'); saveVnGenerationPreferences(generationOwner, prefs, meeting?.worldContext ? meeting.id : undefined); setNotice('生成偏好已保存'); })}>保存生成偏好</button></section>}
    {detail === 'chapters' && chapter && meeting && <section className={styles.section}><h2>章节与节点</h2><div className={styles.list}>{meeting.chapters.map(ch => <button className={styles.listRow} key={ch.id} onClick={() => onChapter?.(meeting.id, ch.index)}><span>{ch.index + 1}. {ch.title}<small>{ch.archived ? '已归档' : '进行中'}</small></span><ChevronRight size={16}/></button>)}</div><p className={styles.hint}>当前第{currentChapterIndex + 1}章 · {chapter.title}</p>{chapter.beats?.map((beat, index) => <div key={beat.id} className={styles.row} style={{ marginBottom: 10 }}><button aria-label={`推进至节点${beat.title}`} aria-pressed={chapter.activeBeatIndex === index} onClick={() => act(() => setActiveBeatIndex(meeting.id, currentChapterIndex, index))}><Check size={15}/></button><label style={{ flex: 1 }}>节点名称<input value={beat.title} onChange={e => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.map(b => b.id === beat.id ? { ...b, title: e.target.value } : b)))}/><textarea aria-label="节点说明" rows={2} value={beat.description || ''} onChange={e => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.map(b => b.id === beat.id ? { ...b, description: e.target.value } : b)))}/></label><button aria-label="删除节点" onClick={() => act(() => updateChapterBeats(meeting.id, currentChapterIndex, chapter.beats!.filter(b => b.id !== beat.id)))}><Trash2 size={15}/></button></div>)}<button onClick={() => act(() => updateChapterBeats(meeting.id, currentChapterIndex, [...(chapter.beats || []), { id: worldId(), title: '新节点' }]))}><Plus size={16}/>增加节点</button>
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
    {detail === 'gallery' && <section className={styles.section}><WorldGallery worldId={world?.id} sessionId={meeting?.id} chapterIndex={chapter?.index} onUse={onUseImage}/></section>}
    {tab === 'api' && !detail && <section className={`${styles.section} ${styles.form}`}><h2>选择系统配置</h2><p className={styles.hint}>沿用系统已有配置，不在此重复保存密钥。留空时按角色的原漫卷绑定解析。</p><label>见面文字接口<select value={data.prefs.apiId || ''} onChange={e => patchWorldPreferences({ apiId: e.target.value || undefined })}><option value="">沿用系统绑定</option>{apis.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>动态、报告与 AI 帮填接口<select value={data.prefs.auxiliaryApiId || ''} onChange={e => patchWorldPreferences({ auxiliaryApiId: e.target.value || undefined })}><option value="">继承见面文字接口</option>{apis.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>剧情大预设<select value={data.prefs.presetId || ''} onChange={e => patchWorldPreferences({ presetId: e.target.value || undefined })}><option value="">沿用系统绑定</option>{presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>生图与原图修改方案<select value={data.prefs.imageBindingId || ''} onChange={e => patchWorldPreferences({ imageBindingId: e.target.value || undefined })}><option value="">沿用系统生图绑定</option>{getImageGenerationBindingOptions(loadImageGenerationSettings()).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className={styles.checkRow}><input type="checkbox" checked={loadImageGenerationSettings().enabled} onChange={e => { saveImageGenerationSettings({ ...loadImageGenerationSettings(), enabled: e.target.checked }); refresh(n => n + 1); }}/><span>启用系统生图</span></label>
      {detailLink('voices', world?.name)}
    </section>}
    {detail === 'voices' && <section className={`${styles.section} ${styles.form}`}>{characters.filter(c => !world || world.characterIds.includes(c.id)).map(c => { const config = loadBindingConfig(); const voiceId = resolveBinding(config, c.id, 'vn').voiceConfigId; return <label key={c.id}>{c.name}<select value={voiceId || ''} onChange={e => { const fresh = loadBindingConfig(), previous = fresh.characterBindings.find(b => b.characterId === c.id) || { characterId: c.id, defaults: {}, appOverrides: {} }; saveBindingConfig(setCharacterBinding(fresh, { ...previous, appOverrides: { ...previous.appOverrides, vn: { ...previous.appOverrides?.vn, voiceConfigId: e.target.value || undefined } } })); refresh(n => n + 1); }}><option value="">继承系统音色</option>{voices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>; })}<p className={styles.hint}>多人对白按实际发言角色选择音色，不会统一使用第一个角色的声音。</p>
    </section>}
    <WorldNotice text={notice}/>
  </div>
  {picker && role && look && <WorldResourcePicker kind={picker} characterId={role.id} selectedId={picker === 'sprite' ? (look.spriteId || selectedSprite?.id) : look.sceneId} onClose={() => setPicker(undefined)} onSelect={id => {
      act(() => saveWorldLook({ ...getWorldLook(role.id), [picker === 'sprite' ? 'spriteId' : 'sceneId']: id }));
      setPicker(undefined);
  }}/>}
  </section>;
}
