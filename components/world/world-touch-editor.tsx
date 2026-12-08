'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Eraser, Eye, EyeOff, Hand, Pencil, Plus, Redo2, ScanFace, Trash2, Undo2 } from 'lucide-react';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { encodeTouchCells, decodeTouchCells, touchViewRect, touchViewPoint, deriveTouchMask, paintTouchCells, touchPartColor, type TouchView, type WorldTouchMask } from '@/lib/world-touch';
import { worldId } from '@/lib/world-storage';
import { WorldNotice } from './world-ui';
import { WorldDialog } from './world-resource-picker';
import { updatePointerGesture } from './world-pointer-gesture';
import styles from './world.module.css';

type Point = { x: number; y: number };
type Drawing = { cols: number; rows: number; cells: Uint8Array; parts: WorldTouchMask['parts'] };
const initialParts = [{ id: 'hair', name: '头发' }, { id: 'face', name: '脸颊' }, { id: 'hand', name: '手' }];
const initialView = { zoom: 1, x: 0, y: 0 };
const snapshot = (drawing: Drawing) => ({ ...drawing, cells: drawing.cells.slice() });

export default function WorldTouchEditor({ assetId, initialMask, onChange }: {
    assetId: string;
    initialMask: WorldTouchMask | null;
    onChange: (mask: WorldTouchMask | null) => void;
}) {
    const [parts, setParts] = useState(initialMask?.parts || initialParts);
    const [active, setActive] = useState(0);
    const [radius, setRadius] = useState(.035);
    const [mode, setMode] = useState<'draw' | 'erase' | 'pan'>('draw');
    const [show, setShow] = useState(true);
    const [notice, setNotice] = useState('');
    const [zoom, setZoom] = useState(1);
    const [anchor, setAnchor] = useState<'eye' | 'mouth' | null>(null);
    const [replace, setReplace] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [historyVersion, updateHistory] = useState(0);
    const stage = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const image = useRef<HTMLImageElement>(null);
    const overlay = useRef<HTMLCanvasElement>(null);
    const frame = useRef<number | null>(null);
    const drawing = useRef<Drawing | null>(null);
    const past = useRef<Drawing[]>([]);
    const future = useRef<Drawing[]>([]);
    const view = useRef<TouchView>({ ...initialView });
    const eye = useRef<Point | null>(null);
    const last = useRef<Point | null>(null);
    const beforeStroke = useRef<Drawing | null>(null);
    const pointers = useRef(new Map<number, Point>());
    const navigating = useRef(false);

    const drawRef = useRef(() => {});
    drawRef.current = () => {
        const el = canvas.current, img = image.current, box = stage.current, data = drawing.current;
        if (!el || !img || !box || !data) return;
        const { width, height } = box.getBoundingClientRect();
        if (!width || !height) return;
        const ratio = Math.min(2, devicePixelRatio || 1);
        const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
        if (el.width !== pixelWidth || el.height !== pixelHeight) { el.width = pixelWidth; el.height = pixelHeight; }
        const ctx = el.getContext('2d');
        if (!ctx) return;
        const fit = touchViewRect(width, height, img.naturalWidth, img.naturalHeight, view.current);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, fit.x, fit.y, fit.w, fit.h);
        if (show) {
            const { cols, rows, cells } = data;
            const layer = overlay.current ||= document.createElement('canvas');
            layer.width = cols;
            layer.height = rows;
            const layerCtx = layer.getContext('2d');
            if (layerCtx) {
                const colors = data.parts.map((_, i) => touchPartColor(i, i === active ? .66 : .36));
                for (let i = 0; i < cells.length; i++) {
                    if (!cells[i] || !colors[cells[i] - 1]) continue;
                    layerCtx.fillStyle = colors[cells[i] - 1];
                    layerCtx.fillRect(i % cols, Math.floor(i / cols), 1, 1);
                }
                layerCtx.globalCompositeOperation = 'destination-in';
                layerCtx.drawImage(img, 0, 0, cols, rows);
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(layer, fit.x, fit.y, fit.w, fit.h);
            }
        }
        if (eye.current) {
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = '#25343d';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(fit.x + eye.current.x * fit.w, fit.y + eye.current.y * fit.h, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
    };
    const schedule = () => {
        if (frame.current !== null) return;
        frame.current = requestAnimationFrame(() => { frame.current = null; drawRef.current(); });
    };
    const original = useRef(initialMask);
    useEffect(() => {
        let alive = true;
        void getThemeAssetDataUrl(assetId).then(url => {
            if (!url) throw new Error('立绘图片已失效');
            const img = new Image();
            img.onload = () => {
                if (!alive) return;
                image.current = img;
                const saved = original.current;
                const cols = saved?.cols || 96;
                const rows = saved?.rows || Math.max(24, Math.min(384, Math.round(cols * img.naturalHeight / img.naturalWidth)));
                drawing.current = { cols, rows, cells: decodeTouchCells(saved?.rle || '', cols * rows), parts: saved?.parts || initialParts };
                setLoaded(true);
                drawRef.current();
            };
            img.onerror = () => { if (alive) setNotice('图片无法读取'); };
            img.src = url;
        }).catch(error => { if (alive) setNotice(error.message); });
        const observer = new ResizeObserver(() => drawRef.current());
        if (stage.current) observer.observe(stage.current);
        return () => {
            alive = false;
            observer.disconnect();
            if (frame.current !== null) cancelAnimationFrame(frame.current);
            frame.current = null;
        };
    }, [assetId]);
    useEffect(() => { drawRef.current(); }, [active, show, historyVersion]);

    const publish = () => {
        const data = drawing.current;
        if (!data) return;
        const { cols, rows, cells, parts: nextParts } = data;
        const rle = encodeTouchCells(cells), saved = original.current;
        const unchanged = saved
            ? saved.rle === rle && JSON.stringify(saved.parts) === JSON.stringify(nextParts)
            : !cells.some(Boolean) && JSON.stringify(nextParts) === JSON.stringify(initialParts);
        onChange(unchanged ? saved : { cols, rows, parts: nextParts, rle });
        setParts(nextParts);
        updateHistory(v => v + 1);
    };
    const commit = (before: Drawing) => {
        past.current = [...past.current.slice(-19), before];
        future.current = [];
        publish();
    };
    const edit = (update: (data: Drawing) => Drawing) => {
        if (!drawing.current) return;
        const before = snapshot(drawing.current);
        drawing.current = update(drawing.current);
        commit(before);
    };
    const history = (undo: boolean) => {
        const from = undo ? past.current : future.current;
        const to = undo ? future.current : past.current;
        const last = from.pop();
        if (!last || !drawing.current) return;
        to.push(drawing.current);
        drawing.current = last;
        setActive(index => Math.max(0, Math.min(index, last.parts.length - 1)));
        publish();
    };

    const point = (e: PointerEvent<HTMLCanvasElement>) => {
        const img = image.current, el = stage.current;
        return img && el ? touchViewPoint(e.clientX, e.clientY, el.getBoundingClientRect(), img.naturalWidth, img.naturalHeight, view.current) : null;
    };
    const paint = (e: PointerEvent<HTMLCanvasElement>) => {
        const data = drawing.current, p = point(e);
        if (!data || !parts[active] || !p) { last.current = null; return; }
        const from = last.current || p;
        const steps = Math.max(1, Math.min(200, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / .004)));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            paintTouchCells(data.cells, data.cols, data.rows, from.x + (p.x - from.x) * t, from.y + (p.y - from.y) * t, radius, mode === 'erase' ? 0 : active + 1);
        }
        last.current = p;
        schedule();
    };
    const calibrate = (e: PointerEvent<HTMLCanvasElement>) => {
        const p = point(e), img = image.current, data = drawing.current;
        if (!p || !img || !data) return;
        if (anchor === 'eye') {
            eye.current = p;
            setAnchor('mouth');
            setNotice('点击嘴巴中心');
            schedule();
            return;
        }
        if (!eye.current) return;
        try {
            const { cols, rows } = data;
            const layer = document.createElement('canvas');
            layer.width = cols;
            layer.height = rows;
            const ctx = layer.getContext('2d');
            if (!ctx) throw new Error('无法读取图片');
            ctx.drawImage(img, 0, 0, cols, rows);
            const rgba = ctx.getImageData(0, 0, cols, rows).data;
            const alpha = Uint8Array.from({ length: cols * rows }, (_, i) => rgba[i * 4 + 3]);
            const mask = deriveTouchMask(cols, rows, alpha, eye.current, p);
            edit(() => ({ cols, rows, parts: mask.parts, cells: decodeTouchCells(mask.rle, cols * rows) }));
            setActive(0);
            setAnchor(null);
            eye.current = null;
            setNotice('已推算部位，可以继续涂抹或擦除。');
        } catch (error) { setNotice(error instanceof Error ? error.message : '自动定位失败'); }
        schedule();
    };
    const begin = () => {
        setReplace(false);
        setAnchor('eye');
        eye.current = null;
        setMode('draw');
        setNotice('点击两眼之间的中心位置');
        schedule();
    };
    const end = (e: PointerEvent<HTMLCanvasElement>) => {
        if (!pointers.current.delete(e.pointerId) || pointers.current.size) return;
        if (anchor && !navigating.current && e.type === 'pointerup') calibrate(e);
        if (beforeStroke.current) {
            const old = beforeStroke.current;
            if (e.type === 'pointercancel') drawing.current = old;
            else if (drawing.current?.cells.some((value, i) => value !== old.cells[i])) commit(old);
        }
        beforeStroke.current = null;
        last.current = null;
        navigating.current = false;
        schedule();
    };

    return <div className={styles.touchEditor}>
        <div ref={stage} className={styles.editorCanvas}>
            <canvas ref={canvas} aria-label="触摸区域画布" style={{ cursor: mode === 'pan' ? 'grab' : 'crosshair' }}
                onPointerDown={e => {
                    if (!drawing.current || e.button !== 0 || pointers.current.size >= 2) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                    if (pointers.current.size === 2) {
                        if (beforeStroke.current) drawing.current = beforeStroke.current;
                        beforeStroke.current = null;
                        navigating.current = true;
                        schedule();
                    } else if (!anchor && mode !== 'pan') {
                        beforeStroke.current = snapshot(drawing.current);
                        paint(e);
                    }
                }}
                onPointerMove={e => {
                    const gesture = updatePointerGesture(pointers.current, e);
                    if (!gesture) return;
                    if (mode === 'pan' || navigating.current) {
                        const box = stage.current?.getBoundingClientRect();
                        if (!box) return;
                        const old = view.current;
                        const next = Math.max(1, Math.min(5, old.zoom * gesture.scale));
                        const ratio = next / old.zoom;
                        const x = gesture.center.x - (box.left + box.width / 2);
                        const y = gesture.center.y - (box.top + box.height / 2);
                        view.current = { zoom: next, x: x + (old.x + gesture.dx - x) * ratio, y: y + (old.y + gesture.dy - y) * ratio };
                        setZoom(next);
                        schedule();
                    } else if (!anchor) paint(e);
                }} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}/>
            <div className={styles.editorCaption}>{anchor ? (anchor === 'eye' ? '定位 · 眼睛' : '定位 · 嘴巴') : mode === 'pan' ? '移动画布' : `${mode === 'erase' ? '擦除' : '绘制'} · ${parts[active]?.name || '选择部位'}`}</div>
        </div>
        <div className={styles.editorDock}>
            <div className={styles.editorTools}>
                <button title="绘制" aria-label="绘制" aria-pressed={mode === 'draw'} onClick={() => setMode('draw')}><Pencil size={17}/></button>
                <button title="擦除" aria-label="擦除" aria-pressed={mode === 'erase'} onClick={() => setMode('erase')}><Eraser size={17}/></button>
                <button title="平移缩放" aria-label="平移缩放" aria-pressed={mode === 'pan'} onClick={() => { setMode('pan'); setAnchor(null); eye.current = null; schedule(); }}><Hand size={17}/></button>
                <button title="辅助定位" aria-label="辅助定位" disabled={!loaded} onClick={() => drawing.current?.cells.some(Boolean) ? setReplace(true) : begin()}><ScanFace size={18}/></button>
                <button title="区域辅助层" aria-label="区域辅助层" aria-pressed={show} onClick={() => setShow(value => !value)}>{show ? <Eye size={18}/> : <EyeOff size={18}/>}</button>
                <button title="撤销" aria-label="撤销" disabled={!past.current.length} onClick={() => history(true)}><Undo2 size={18}/></button>
                <button title="重做" aria-label="重做" disabled={!future.current.length} onClick={() => history(false)}><Redo2 size={18}/></button>
            </div>
            <div className={styles.brushTools}>
                {mode === 'pan' ? <><label>画布缩放 {zoom.toFixed(1)}×<input type="range" min="1" max="5" step=".1" value={zoom} onChange={e => { view.current.zoom = Number(e.target.value); setZoom(view.current.zoom); schedule(); }}/></label><button onClick={() => { view.current = { ...initialView }; setZoom(1); schedule(); }}>复位</button></>
                    : <label>笔刷大小<input type="range" min=".01" max=".12" step=".005" value={radius} onChange={e => setRadius(Number(e.target.value))}/></label>}
                {anchor && <button onClick={() => { setAnchor(null); eye.current = null; setNotice(''); schedule(); }}>取消定位</button>}
            </div>
            <div className={styles.partList}>{parts.map((part, i) => <button key={part.id} aria-pressed={active === i} onClick={() => { setActive(i); setMode('draw'); }}><i style={{ backgroundColor: touchPartColor(i, 1) }}/>{part.name || '未命名'}</button>)}
              <button disabled={!loaded || parts.length >= 40} onClick={() => { edit(data => ({ ...data, parts: [...data.parts, { id: worldId(), name: `新部位 ${data.parts.length + 1}` }] })); setActive(parts.length); }}><Plus size={16}/>部位</button>
            </div>
            {parts[active] && <details className={styles.partDetails}><summary>管理当前部位</summary><div className={styles.row}>
                <input aria-label="部位名称" value={parts[active].name} maxLength={30} onChange={e => { const name = e.target.value; edit(data => ({ ...data, parts: data.parts.map((part, i) => i === active ? { ...part, name } : part) })); }}/>
                <button aria-label="删除所选部位" onClick={() => {
                    edit(data => {
                        const remove = active + 1;
                        return { ...data, cells: data.cells.map(value => value === remove ? 0 : value > remove ? value - 1 : value), parts: data.parts.filter((_, i) => i !== active) };
                    });
                    setActive(0);
                }}><Trash2 size={17}/></button>
            </div></details>}
            <WorldNotice text={notice}/>
        </div>
        {replace && <WorldDialog title="重新定位触摸区域" onClose={() => setReplace(false)}><p>推算结果将替换当前草稿，可以撤销。</p><button onClick={begin}>开始定位</button></WorldDialog>}
    </div>;
}
