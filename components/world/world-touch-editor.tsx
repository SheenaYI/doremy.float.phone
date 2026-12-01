'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Plus, Trash2 } from 'lucide-react';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { loadWorldTouchMask, saveWorldTouchMask, encodeTouchCells, decodeTouchCells, containImageRect, touchImagePoint, paintTouchCells } from '@/lib/world-touch';
import { worldId } from '@/lib/world-storage';
import { WorldHeader, WorldNotice } from './world-ui';
import styles from './world.module.css';
export default function WorldTouchEditor({ characterId, spriteId, assetId, onClose }: {
    characterId: string;
    spriteId: string;
    assetId: string;
    onClose: () => void;
}) {
    const original = useRef(loadWorldTouchMask(characterId, spriteId));
    const [parts, setParts] = useState(original.current?.parts || [{ id: worldId(), name: '头发' }, { id: worldId(), name: '脸颊' }, { id: worldId(), name: '手' }]);
    const [active, setActive] = useState(0), [radius, setRadius] = useState(.035), [erase, setErase] = useState(false), [dirty, setDirty] = useState(false), [notice, setNotice] = useState(''), [discard, setDiscard] = useState(false);
    const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), image = useRef<HTMLImageElement | null>(null), painting = useRef(false), lastPoint = useRef<{
        x: number;
        y: number;
    } | null>(null);
    const grid = useRef({ cols: original.current?.cols || 96, rows: original.current?.rows || 192 });
    const cells = useRef(decodeTouchCells(original.current?.rle || '', grid.current.cols * grid.current.rows));
    const pendingPaint = useRef<number | null>(null), overlay = useRef<HTMLCanvasElement | null>(null);
    const draw = () => {
        const el = canvas.current, ctx = el?.getContext('2d'), img = image.current;
        if (!el || !ctx || !img || !stage.current)
            return;
        const rect = stage.current.getBoundingClientRect(), ratio = Math.min(2, devicePixelRatio || 1), width = Math.max(1, Math.round(rect.width * ratio)), height = Math.max(1, Math.round(rect.height * ratio));
        if (el.width !== width || el.height !== height) {
            el.width = width;
            el.height = height;
        }
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        const fit = containImageRect(rect.width, rect.height, img.naturalWidth, img.naturalHeight);
        ctx.clearRect(0, 0, rect.width, rect.height);
        ctx.drawImage(img, fit.x, fit.y, fit.w, fit.h);
        const { cols, rows } = grid.current;
        const layer = overlay.current || (overlay.current = document.createElement('canvas'));
        layer.width = cols;
        layer.height = rows;
        const lc = layer.getContext('2d');
        if (!lc)
            return;
        const pixels = lc.createImageData(cols, rows), palette = [[0, 0, 0], [116, 151, 133], [174, 133, 132], [133, 146, 181], [177, 163, 112], [149, 127, 168]];
        for (let i = 0; i < cells.current.length; i++) {
            const v = cells.current[i];
            if (!v)
                continue;
            const c = palette[1 + (v - 1) % (palette.length - 1)], at = i * 4;
            pixels.data[at] = c[0];
            pixels.data[at + 1] = c[1];
            pixels.data[at + 2] = c[2];
            pixels.data[at + 3] = 125;
        }
        lc.putImageData(pixels, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(layer, fit.x, fit.y, fit.w, fit.h);
    };
    const scheduleDraw = () => { if (pendingPaint.current === null)
        pendingPaint.current = requestAnimationFrame(() => { pendingPaint.current = null; drawRef.current(); }); };
    const drawRef = useRef(draw);
    drawRef.current = draw;
    useEffect(() => { let alive = true; void getThemeAssetDataUrl(assetId).then(url => { if (!url)
        throw new Error('立绘图片已失效'); const img = new Image(); img.onload = () => { if (!alive)
        return; image.current = img; if (!original.current) {
        grid.current = { cols: 96, rows: Math.max(24, Math.min(384, Math.round(96 * img.naturalHeight / img.naturalWidth))) };
        cells.current = new Uint8Array(grid.current.cols * grid.current.rows);
    } drawRef.current(); }; img.onerror = () => setNotice('图片无法读取'); img.src = url; }).catch(e => setNotice(e.message)); const resize = new ResizeObserver(() => drawRef.current()); if (stage.current)
        resize.observe(stage.current); return () => { alive = false; resize.disconnect(); if (pendingPaint.current !== null)
        cancelAnimationFrame(pendingPaint.current); }; }, [assetId]);
    const paint = (e: React.PointerEvent) => { const img = image.current; if (!img || !stage.current)
        return; const p = touchImagePoint(e.clientX, e.clientY, stage.current.getBoundingClientRect(), img.naturalWidth, img.naturalHeight); if (!p)
        return; const last = lastPoint.current || p; const steps = Math.min(80, Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) / .008)); for (let i = 0; i <= steps; i++) {
        const t = steps ? i / steps : 1;
        paintTouchCells(cells.current, grid.current.cols, grid.current.rows, last.x + (p.x - last.x) * t, last.y + (p.y - last.y) * t, radius, erase ? 0 : active + 1);
    } lastPoint.current = p; setDirty(true); scheduleDraw(); };
    return <section className={styles.page}><WorldHeader title="触摸区域" onBack={() => { if (dirty && !discard) {
        setDiscard(true);
        setNotice('尚未保存，再次返回将放弃本次修改');
        return;
    } onClose(); }}><button aria-label="保存触摸区域" onClick={() => { try {
        saveWorldTouchMask(characterId, spriteId, { ...grid.current, parts, rle: encodeTouchCells(cells.current) });
        setDirty(false);
        onClose();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    } }}><Check size={20}/></button></WorldHeader><div className={styles.scroll}>
    <p className={styles.hint}>选择部位后，在立绘上涂出范围。笔刷大小可以直接调整，透明区域不会触发回应。</p>
    <div ref={stage} className={styles.editorCanvas}><canvas ref={canvas} aria-label="涂抹触摸区域" onPointerDown={e => { painting.current = true; lastPoint.current = null; e.currentTarget.setPointerCapture(e.pointerId); paint(e); }} onPointerMove={e => { if (painting.current)
        paint(e); }} onPointerUp={() => { painting.current = false; lastPoint.current = null; }} onPointerCancel={() => { painting.current = false; lastPoint.current = null; }}/></div>
    <div className={styles.partList}>{parts.map((p, i) => <button key={p.id} aria-pressed={active === i && !erase} onClick={() => { setActive(i); setErase(false); }}>{p.name}</button>)}<button disabled={parts.length >= 40} onClick={() => { setParts(p => [...p, { id: worldId(), name: `新部位 ${p.length + 1}` }]); setActive(parts.length); setErase(false); setDirty(true); }}><Plus size={16}/>部位</button></div>
    <div className={styles.brushTools}><label>笔刷大小<input type="range" min=".01" max=".12" step=".005" value={radius} onChange={e => setRadius(Number(e.target.value))}/></label><button aria-pressed={erase} onClick={() => setErase(v => !v)}><Eraser size={18}/>擦除</button></div>
    {parts[active] && <div className={styles.row}><label>部位名称<input value={parts[active].name} maxLength={30} onChange={e => { setParts(ps => ps.map((p, i) => i === active ? { ...p, name: e.target.value } : p)); setDirty(true); }}/></label><button aria-label="删除所选部位" onClick={() => { const remove = active + 1; for (let i = 0; i < cells.current.length; i++) {
        if (cells.current[i] === remove)
            cells.current[i] = 0;
        else if (cells.current[i] > remove)
            cells.current[i]--;
    } setParts(p => p.filter((_, i) => i !== active)); setActive(0); setDirty(true); draw(); }}><Trash2 size={18}/></button></div>}
    <WorldNotice text={notice}/><div className={styles.actions}><button className={styles.primary} disabled={!parts.length} onClick={() => { try {
        saveWorldTouchMask(characterId, spriteId, { ...grid.current, parts, rle: encodeTouchCells(cells.current) });
        onClose();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    } }}>保存区域</button></div>
  </div></section>;
}
