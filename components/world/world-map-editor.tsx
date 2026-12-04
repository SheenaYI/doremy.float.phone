'use client';
import { useMemo, useRef, useState } from 'react';
import { Check, MapPin, Plus, Trash2, Upload } from 'lucide-react';
import { loadWorldGallery } from '@/lib/world-storage';
import { addVnMap, deleteVnMap, loadVnMaps, saveVnMap, type VnMap, type VnMapPin } from '@/lib/vn-map-storage';
import { loadVnScenes } from '@/lib/vn-asset-storage';
import { updateWorld, worldMaps, worldId, addWorldGallery, useVnMapForWorld } from '@/lib/world-storage';
import type { WorldDefinition } from '@/lib/world-types';
import { WorldAsset, WorldNotice } from './world-ui';
import styles from './world.module.css';
export function WorldMapEditor({ world, onChange }: {
    world: WorldDefinition;
    onChange: () => void;
}) {
    const [revision, refresh] = useState(0), [activeId, setActiveId] = useState(world.rootMapId), [pinId, setPinId] = useState<string>(), [importId, setImportId] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [confirmDelete, setConfirmDelete] = useState(false);
    const [aspect, setAspect] = useState(1);
    const file = useRef<HTMLInputElement>(null), board = useRef<HTMLDivElement>(null);
    const drag = useRef<{
        id: string;
        x: number;
        y: number;
        rect: DOMRect;
    } | null>(null);
    const maps = useMemo(() => worldMaps(world), [world, revision]);
    const active = maps.find(m => m.id === activeId) || maps.find(m => m.id === world.rootMapId);
    const pin = active?.pins.find(p => p.id === pinId);
    const sourceRoots = loadVnMaps().filter(m => !m.parentId && !maps.some(owned => owned.id === m.id));
    const scenes = loadVnScenes().filter(s => s.usage !== 'cg');
    const persist = (map: VnMap) => { try {
        saveVnMap(map);
        refresh(n => n + 1);
        setNotice('');
        onChange();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    } };
    const patchPin = (patch: Partial<VnMapPin>) => { if (active && pin)
        persist({ ...active, pins: active.pins.map(p => p.id === pin.id ? { ...p, ...patch } : p) }); };
    const depth = (map: VnMap) => { let n = 0, p = map.parentId; const seen = new Set<string>(); while (p && !seen.has(p) && n < 10) {
        seen.add(p);
        n++;
        p = maps.find(m => m.id === p)?.parentId;
    } return n; };
    const tree = useMemo(() => { const out: VnMap[] = []; const seen = new Set<string>(); const walk = (id?: string) => { for (const map of maps.filter(m => m.parentId === id || (!id && m.id === world.rootMapId))) {
        if (seen.has(map.id))
            continue;
        seen.add(map.id);
        out.push(map);
        walk(map.id);
    } }; walk(); return out; }, [maps, world.rootMapId]);
    return <section><div className={styles.sectionHead}><h2>地图层级</h2></div><p className={styles.hint}>根地图 → 区域地图 → 室内地图。每张下级地图可以通过上级地图的地标进入。</p>
    <div className={styles.mapTree}>{tree.map(m => <button key={m.id} aria-current={m.id === active?.id} style={{ paddingLeft: 12 + depth(m) * 18 }} onClick={() => { setActiveId(m.id); setPinId(undefined); setConfirmDelete(false); }}><MapPin size={16}/><span>{m.name}</span>{m.id === world.rootMapId ? <small>根地图</small> : <small>下级地图</small>}</button>)}</div>
    <div className={styles.actions}><button disabled={busy} onClick={() => file.current?.click()}><Plus size={16}/>新增地图</button><input ref={file} hidden type="file" accept="image/*" onChange={async (e) => { const blob = e.target.files?.[0]; e.target.value = ''; if (!blob)
        return; setBusy(true); setNotice(''); try {
        const map = await addVnMap(blob.name.replace(/\.[^.]+$/, ''), '', blob);
        addWorldGallery({ worldId: world.id, assetId: map.assetId, kind: 'map', name: map.name, prompt: '用户上传的地图原图' });
        if (world.rootMapId && active)
            saveVnMap({ ...map, parentId: active.id });
        else
            updateWorld({ ...world, rootMapId: map.id });
        setActiveId(map.id);
        refresh(n => n + 1);
        onChange();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '上传失败');
    }
    finally {
        setBusy(false);
    } }}/></div>
    <p className={styles.hint}>直接使用资源库里的地图、地标与上下级关系，无需重新导入。在这里编辑会同步到漫卷资源。</p>
    <label>直接使用已有漫卷地图<select value={importId} onChange={e => setImportId(e.target.value)}><option value="">选择一份地图及其下级地图</option>{sourceRoots.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><div className={styles.actions}><button disabled={!importId} onClick={() => { try {
        useVnMapForWorld(world.id, importId);
        setActiveId(importId);
        refresh(n => n + 1);
        onChange();
        setNotice('已使用原地图，原图片、地标与下级地图直接沿用');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '引用失败');
    } }}><MapPin size={16}/>设为当前世界根地图</button></div>
    {active && <>
      <div className={styles.sectionHead}><h2>{active.name}</h2><button onClick={() => { const p: VnMapPin = { id: worldId(), name: '新地点', x: 50, y: 50 }; persist({ ...active, pins: [...active.pins, p] }); setPinId(p.id); }}><Plus size={16}/>地标</button></div>
      <div className={styles.mapPreview} ref={board} style={{ aspectRatio: String(aspect), width: `min(100%,${320 * aspect}px)`, minHeight: 0, marginInline: "auto" }}><WorldAsset id={active.assetId} alt={active.name} priority onLoad={(w, h) => setAspect(w / h)}/>{active.pins.map(p => <button key={p.id} className={styles.mapPin} style={{ left: `${p.x}%`, top: `${p.y}%` }} aria-label={`编辑地标${p.name}`} onClick={() => setPinId(p.id)} onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const rect = board.current!.getBoundingClientRect(); drag.current = { id: p.id, x: p.x, y: p.y, rect }; setPinId(p.id); }} onPointerMove={e => { if (drag.current?.id !== p.id)
            return; const r = drag.current.rect; const x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100)), y = Math.max(0, Math.min(100, (e.clientY - r.top) / r.height * 100)); e.currentTarget.style.left = `${x}%`; e.currentTarget.style.top = `${y}%`; drag.current.x = x; drag.current.y = y; }} onPointerUp={() => { const d = drag.current; if (d?.id === p.id) {
            persist({ ...active, pins: active.pins.map(item => item.id === p.id ? { ...item, x: d.x, y: d.y } : item) });
        } drag.current = null; }} onPointerCancel={() => { drag.current = null; refresh(n => n + 1); }}><MapPin size={21} fill="#fff"/><span>{p.name}</span></button>)}</div>
      <div className={styles.form} style={{ marginTop: 16 }}><label>地图名称<input value={active.name} onChange={e => persist({ ...active, name: e.target.value.slice(0, 80) })}/></label><label>上级地图<select disabled={active.id === world.rootMapId} value={active.parentId || ''} onChange={e => persist({ ...active, parentId: e.target.value || undefined })}><option value="">根地图</option>{maps.filter(m => m.id !== active.id).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label></div>
      {pin && <div className={`${styles.pinForm} ${styles.form}`}><h3>地标：{pin.name}</h3><label>地点名称<input value={pin.name} onChange={e => patchPin({ name: e.target.value.slice(0, 80) })}/></label><div className={styles.row}><label>关联场景<select value={pin.sceneName || ''} onChange={e => patchPin({ sceneName: e.target.value || undefined })}><option value="">不关联</option>{scenes.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}</select></label><label>进入下级地图<select value={pin.childMapId || ''} onChange={e => patchPin({ childMapId: e.target.value || undefined })}><option value="">不进入</option>{maps.filter(m => m.parentId === active.id).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label></div><button onClick={() => { persist({ ...active, pins: active.pins.filter(p => p.id !== pin.id) }); setPinId(undefined); }}><Trash2 size={16}/>删除地标</button></div>}
      <div className={styles.actions}>{confirmDelete ? <><p className={styles.hint}>仅删除地图节点与其地标，不删除子地图。原图保存在图库，可另行删除；共享图片保留。</p><span>删除地图？图片资源和下级地图将保留。</span><button onClick={async () => { try {
            if (!loadWorldGallery({ worldId: world.id }).some(image => image.assetId === active.assetId)) addWorldGallery({ worldId: world.id, assetId: active.assetId, kind: 'map', name: active.name, prompt: '原地图图片，删除地图节点时保留' });
            await deleteVnMap(active.id);
            if (active.id === world.rootMapId)
                updateWorld({ ...world, rootMapId: undefined });
            setActiveId(undefined);
            refresh(n => n + 1);
            onChange();
            setConfirmDelete(false);
        }
        catch (e) {
            setNotice(e instanceof Error ? e.message : '删除失败');
        } }}>确认删除节点</button><button onClick={() => setConfirmDelete(false)}>取消</button></> : <button onClick={() => setConfirmDelete(true)}><Trash2 size={16}/>删除地图</button>}</div>
    </>}
    <WorldNotice text={notice}/>
  </section>;
}
