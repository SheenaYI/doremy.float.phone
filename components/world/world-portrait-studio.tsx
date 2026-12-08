'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Crosshair, RotateCcw } from 'lucide-react';
import { loadCharacters } from '@/lib/character-storage';
import { loadVnScenes, loadVnSprites } from '@/lib/vn-asset-storage';
import { getWorldLook, getWorldPortraitLayout, getWorldRole, getWorldScenePortraitLayout, saveWorldLook } from '@/lib/world-storage';
import { loadWorldTouchMask, saveWorldTouchMask, type WorldTouchMask } from '@/lib/world-touch';
import type { WorldDefinition, WorldPortraitLayout, WorldRoleLook } from '@/lib/world-types';
import { WorldPortraitStage } from './world-portrait-stage';
import { WorldDialog, WorldResourcePicker } from './world-resource-picker';
import { WorldRole } from './world-role';
import WorldTouchEditor from './world-touch-editor';
import { updatePointerGesture } from './world-pointer-gesture';
import { WorldAsset, WorldHeader, WorldNotice } from './world-ui';
import styles from './world.module.css';

const modes = [{ id: 'position', name: '位置调整' }, { id: 'regions', name: '触摸区域' }, { id: 'preview', name: '互动预览' }] as const;
const surfaces = [
    { id: 'role', name: '角色页', field: 'portraitLayouts' },
    { id: 'meeting', name: '见面', field: 'meetingPortraitLayouts' },
    { id: 'story', name: '漫卷剧情', field: 'storyPortraitLayouts' },
] as const;
type Surface = typeof surfaces[number]['id'];
type LayoutDraft = Partial<Record<Surface, WorldPortraitLayout | null>>;
const sliders = [
    { key: 'scale', label: '缩放比例', min: 30, max: 200 },
    { key: 'x', label: '水平位置', min: 0, max: 100 },
    { key: 'y', label: '垂直位置', min: 50, max: 150 },
] as const;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function StudioScreen({ children }: { children: ReactNode }) {
    const slot = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ width: 0, height: 0, scale: 0 });
    useEffect(() => {
        const target = slot.current;
        const page = target?.closest<HTMLElement>(`.${styles.studioPage}`);
        if (!target || !page) return;
        const resize = () => {
            const { clientWidth: width, clientHeight: height } = page;
            if (!width || !height) return;
            const scale = Math.min(target.clientWidth / width, target.clientHeight / height, 1);
            setSize(previous => previous.width === width && previous.height === height && previous.scale === scale ? previous : { width, height, scale });
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(target);
        observer.observe(page);
        return () => observer.disconnect();
    }, []);
    return <div ref={slot} className={styles.studioScreen}>
        <div className={styles.studioScreenClip} style={{ width: size.width * size.scale, height: size.height * size.scale }}>
            <div className={styles.studioScreenFrame} style={{ width: size.width, height: size.height, transform: `scale(${size.scale})` }}>{children}</div>
        </div>
    </div>;
}

export default function WorldPortraitStudio({ characterId, world, initialSpriteId, initialMode = 'position', onClose }: {
    characterId: string;
    world?: WorldDefinition;
    initialSpriteId: string;
    initialMode?: typeof modes[number]['id'];
    onClose: () => void;
}) {
    const [mode, setMode] = useState(initialMode);
    const [spriteId, setSpriteId] = useState(initialSpriteId);
    const [surface, setSurface] = useState<Surface>('role');
    const [layouts, setLayouts] = useState<LayoutDraft>({});
    const [savedMask, setSavedMask] = useState(() => loadWorldTouchMask(characterId, initialSpriteId));
    const [mask, setMask] = useState(savedMask);
    const [picker, setPicker] = useState(false);
    const [pending, setPending] = useState<{ next?: string }>();
    const [notice, setNotice] = useState('');
    const [showMask, setShowMask] = useState(false);
    const [live, setLive] = useState(false);
    const [confirmLive, setConfirmLive] = useState(false);
    const [guides, setGuides] = useState(true);
    const [editorOpened, setEditorOpened] = useState(initialMode === 'regions');
    const [editorVersion, resetEditor] = useState(0);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const look = getWorldLook(characterId);
    const name = loadCharacters().find(character => character.id === characterId)?.name;
    const sprites = loadVnSprites(characterId);
    const sprite = sprites.find(item => item.id === spriteId);
    const defaultSprite = sprites.find(item => item.id === look.spriteId) || sprites[0];
    const stateScene = world && getWorldRole(world.id, characterId).sceneId;
    const scenes = loadVnScenes(characterId);
    const scene = scenes.find(item => item.id === stateScene) || scenes.find(item => item.id === look.sceneId);
    const changedMask = JSON.stringify(mask) !== JSON.stringify(savedMask);
    const dirty = changedMask || Object.keys(layouts).length > 0;

    const mergeLayouts = (current: WorldRoleLook): WorldRoleLook => {
        const next = { ...current };
        for (const { id, field } of surfaces) {
            if (!Object.hasOwn(layouts, id)) continue;
            const table = { ...current[field] };
            const value = layouts[id];
            if (value) table[spriteId] = value;
            else delete table[spriteId];
            next[field] = table;
        }
        return next;
    };
    const draftLook = mergeLayouts(look);
    const layoutFor = (target: Surface): WorldPortraitLayout => {
        if (!sprite) return look;
        return target === 'role' ? getWorldPortraitLayout(draftLook, sprite)
            : getWorldScenePortraitLayout(draftLook, sprite, target, defaultSprite);
    };
    const layout = layoutFor(surface);
    const currentLayout = useRef(layout);
    currentLayout.current = layout;
    const save = () => {
        try {
            if (!loadVnSprites(characterId).some(item => item.id === spriteId && item.assetId === sprite?.assetId)) throw new Error('立绘资源已变化，请重新选择。');
            if (Object.keys(layouts).length) saveWorldLook(mergeLayouts(getWorldLook(characterId)));
            if (changedMask) saveWorldTouchMask(characterId, spriteId, mask);
            setLayouts({});
            setSavedMask(mask);
            resetEditor(value => value + 1);
            setNotice('已保存当前立绘的配置');
            return true;
        } catch (error) {
            setNotice(error instanceof Error ? error.message : '保存失败');
            return false;
        }
    };
    const navigate = (next?: string) => {
        setPending(undefined);
        if (!next) { onClose(); return; }
        setSpriteId(next);
        const nextMask = loadWorldTouchMask(characterId, next);
        setSavedMask(nextMask);
        setMask(nextMask);
        setLayouts({});
        setLive(false);
        setNotice('');
    };
    const requestNavigation = (next?: string) => {
        if (next === spriteId) return;
        if (dirty) { setNotice(''); setPending({ next }); }
        else navigate(next);
    };
    const setLayout = (value: WorldPortraitLayout) => {
        currentLayout.current = value;
        setNotice('');
        setLayouts(current => ({ ...current, [surface]: value }));
    };

    return <section className={`${styles.page} ${styles.studioPage}`}>
        <WorldHeader title="立绘工作室" onBack={() => requestNavigation()}>
            <button aria-label="保存立绘配置" disabled={!dirty} onClick={save}><Check size={20}/>保存</button>
        </WorldHeader>
        <div className={styles.studioHeader}>
            <button className={styles.studioSprite} onClick={() => setPicker(true)}>
                <WorldAsset id={sprite?.assetId} contain alt=""/>
                <span><small>{name || '角色'} · 漫卷立绘</small><strong>{sprite?.key || '选择立绘'}</strong></span>
                <ChevronRight size={16}/>
            </button>
            <div className={styles.segmented} aria-label="工作室模式">{modes.map(item => <button key={item.id} aria-pressed={mode === item.id} onClick={() => {
                pointers.current.clear();
                setMode(item.id);
                setNotice('');
                setLive(false);
                if (item.id === 'regions') setEditorOpened(true);
            }}>{item.name}</button>)}</div>
        </div>
        {mode === 'position' && <div className={styles.positionEditor}>
            <StudioScreen>
                <WorldPortraitStage sprite={sprite} scene={scene} layout={layout} bottomAligned={surface !== 'role'}
                    onPointerDown={e => {
                        if (e.button !== 0 || pointers.current.size >= 2) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    }}
                    onPointerMove={e => {
                        const movement = updatePointerGesture(pointers.current, e);
                        if (!movement) return;
                        const box = e.currentTarget.getBoundingClientRect();
                        const layout = currentLayout.current;
                        const scale = clamp(layout.scale * movement.scale, 30, 200);
                        const ratio = scale / layout.scale;
                        const originX = box.left + box.width * layout.x / 100;
                        const originY = box.top + box.height * layout.y / 100;
                        const x = movement.dx + (movement.center.x - originX) * (1 - ratio);
                        const y = movement.dy + (movement.center.y - originY) * (1 - ratio);
                        setLayout({ x: clamp(layout.x + x / box.width * 100, 0, 100), y: clamp(layout.y + y / box.height * 100, 50, 150), scale });
                    }}
                    onPointerUp={e => { pointers.current.delete(e.pointerId); }}>
                    {guides && <div className={styles.positionGuides} aria-hidden="true"><span/><span/><i/></div>}
                </WorldPortraitStage>
            </StudioScreen>
            <div className={styles.positionTools}>
                <div className={styles.segmented} aria-label="构图应用位置">{surfaces.map(item => <button key={item.id} aria-pressed={surface === item.id} onClick={() => setSurface(item.id)}>{item.name}</button>)}</div>
                <div className={styles.layoutSliders}>{sliders.map(({ key, label, min, max }) => <label key={key}>{label} <output>{Math.round(layout[key])}%</output><input type="range" min={min} max={max} value={layout[key]} onChange={e => setLayout({ ...layout, [key]: Number(e.target.value) })}/></label>)}</div>
                <div className={styles.positionActions}>
                    <button aria-pressed={guides} onClick={() => setGuides(value => !value)}><Crosshair size={16}/>辅助线</button>
                    <button onClick={() => setLayouts(value => ({ ...value, [surface]: null }))}><RotateCcw size={16}/>恢复默认位置</button>
                </div>
                <p className={styles.hint}>{surface === 'role' ? '拖动移动立绘，双指缩放。虚线框标出界面安全区。' : '此处保存该页面的构图。默认继承原漫卷布局或角色页位置。'}</p>
            </div>
        </div>}
        {editorOpened && sprite && <div className={styles.regionEditor} hidden={mode !== 'regions'}>
            <WorldTouchEditor key={`${sprite.id}:${editorVersion}`} assetId={sprite.assetId} initialMask={savedMask} onChange={value => { setMask(value); setNotice(''); }}/>
        </div>}
        {mode === 'preview' && <div className={styles.previewEditor}>
            <StudioScreen>
                <WorldRole key={spriteId} characterId={characterId} world={world} preview={{ spriteId, layout: layoutFor('role'), mask, showMask, live }} onTouchEdit={() => { setMode('regions'); setEditorOpened(true); setLive(false); }}/>
            </StudioScreen>
            <div className={styles.previewControls}>
                <label className={styles.checkRow}><input type="checkbox" checked={showMask} onChange={e => setShowMask(e.target.checked)}/>显示区域</label>
                <button disabled={!world?.characterIds.includes(characterId)} aria-pressed={live} onClick={() => live ? setLive(false) : setConfirmLive(true)}>{live ? '停止真实测试' : '开启真实测试'}</button>
                <p className={styles.hint}>{live ? '真实测试会调用模型，回应仅显示在此处。' : '本地命中测试 · 点击画面查看部位。'}</p>
            </div>
        </div>}
        <WorldNotice text={notice}/>
        {picker && <WorldResourcePicker kind="sprite" characterId={characterId} selectedId={spriteId} allowDefault={false} onClose={() => setPicker(false)} onSelect={next => { setPicker(false); if (next) requestNavigation(next); }}/>}
        {pending && <WorldDialog title="保存立绘修改？" onClose={() => setPending(undefined)}>
            <p>当前立绘有未保存的位置或区域。</p><div className={styles.actions}>
                <button className={styles.primary} onClick={() => { if (save()) navigate(pending.next); }}>保存并继续</button>
                <button onClick={() => navigate(pending.next)}>放弃修改</button>
            </div><WorldNotice text={notice}/>
        </WorldDialog>}
        {confirmLive && <WorldDialog title="开启真实互动测试？" onClose={() => setConfirmLive(false)}>
            <p>点触会按现有模型和语音设置消耗额度。测试回应与差分仅在本次预览中显示。</p>
            <button className={styles.primary} onClick={() => { setLive(true); setConfirmLive(false); }}>开启真实测试</button>
        </WorldDialog>}
    </section>;
}
