import { kvGet, kvSet, kvRemove, isKvHydrated, registerDynamicPrefix } from './kv-db';
export type WorldTouchMask = {
    cols: number;
    rows: number;
    rle: string;
    parts: {
        id: string;
        name: string;
    }[];
};
const PREFIX = 'ai_phone_world_touch_';
registerDynamicPrefix(PREFIX);
export function encodeTouchCells(cells: Uint8Array) { const out: string[] = []; if (!cells.length)
    return ''; let value = cells[0], count = 1; for (let i = 1; i <= cells.length; i++) {
    if (i < cells.length && cells[i] === value)
        count++;
    else {
        out.push(`${value}x${count}`);
        value = cells[i];
        count = 1;
    }
} return out.join(','); }
export function decodeTouchCells(rle: string, size: number) { const cells = new Uint8Array(Math.max(0, Math.min(150000, size))); let at = 0; for (const chunk of rle.split(',')) {
    const [v, n] = chunk.split('x').map(Number);
    if (!Number.isInteger(v) || v < 0 || v > 254 || !Number.isInteger(n) || n <= 0)
        continue;
    const end = Math.min(cells.length, at + n);
    cells.fill(v, at, end);
    at = end;
    if (at >= cells.length)
        break;
} return cells; }
export function loadWorldTouchMask(characterId: string, spriteId: string): WorldTouchMask | null { try {
    const m = JSON.parse(kvGet(`${PREFIX}${characterId}:${spriteId}`) || 'null');
    if (!m || !Number.isInteger(m.cols) || !Number.isInteger(m.rows) || m.cols < 1 || m.rows < 1 || m.cols * m.rows > 150000 || !Array.isArray(m.parts) || typeof m.rle !== 'string')
        return null;
    return { ...m, parts: m.parts.slice(0, 40) };
}
catch {
    return null;
} }
export function saveWorldTouchMask(characterId: string, spriteId: string, mask: WorldTouchMask | null) {
    if (!isKvHydrated()) throw new Error('本地数据仍在加载');
    const key = `${PREFIX}${characterId}:${spriteId}`;
    if (mask) kvSet(key, JSON.stringify(mask));
    else kvRemove(key);
}
export function containImageRect(w: number, h: number, iw: number, ih: number) { const scale = Math.min(w / iw, h / ih); return { x: (w - iw * scale) / 2, y: (h - ih * scale) / 2, w: iw * scale, h: ih * scale }; }
export function touchImagePoint(clientX: number, clientY: number, rect: {
    left: number;
    top: number;
    width: number;
    height: number;
}, iw: number, ih: number) { if (!rect.width || !rect.height || !iw || !ih)
    return null; const fit = containImageRect(rect.width, rect.height, iw, ih); const x = (clientX - rect.left - fit.x) / fit.w, y = (clientY - rect.top - fit.y) / fit.h; return x >= 0 && x < 1 && y >= 0 && y < 1 ? { x, y } : null; }
export function hitWorldTouch(mask: WorldTouchMask, cells: Uint8Array, x: number, y: number) { if (x < 0 || x >= 1 || y < 0 || y >= 1)
    return null; const value = cells[Math.floor(y * mask.rows) * mask.cols + Math.floor(x * mask.cols)]; return value > 0 ? mask.parts[value - 1]?.name || null : null; }
export function paintTouchCells(cells: Uint8Array, cols: number, rows: number, x: number, y: number, radius: number, value: number) { const cx = x * cols, cy = y * rows, r = Math.max(1, radius * cols); for (let py = Math.max(0, Math.floor(cy - r)); py < Math.min(rows, Math.ceil(cy + r)); py++)
    for (let px = Math.max(0, Math.floor(cx - r)); px < Math.min(cols, Math.ceil(cx + r)); px++)
        if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r)
            cells[py * cols + px] = value; }

export type TouchView = { zoom: number; x: number; y: number };
export function touchViewRect(w: number, h: number, iw: number, ih: number, view: TouchView) {
    const fit = containImageRect(w, h, iw, ih);
    const width = fit.w * view.zoom, height = fit.h * view.zoom;
    return { x: (w - width) / 2 + view.x, y: (h - height) / 2 + view.y, w: width, h: height };
}
export function touchViewPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }, iw: number, ih: number, view: TouchView) {
    if (![rect.width,rect.height,iw,ih,view.zoom].every(v => Number.isFinite(v) && v > 0)) return null;
    const fit = touchViewRect(rect.width, rect.height, iw, ih, view);
    const x = (clientX - rect.left - fit.x) / fit.w, y = (clientY - rect.top - fit.y) / fit.h;
    return x >= 0 && x < 1 && y >= 0 && y < 1 ? { x, y } : null;
}
/** Adapted geometric eye/mouth calibration from user-supplied 贴贴.zip deriveAreas.
 * Coordinates and alpha mask remain in the original image grid, never screen pixels. */
export function deriveTouchMask(cols: number, rows: number, alpha: Uint8Array, eye: {x:number;y:number}, mouth: {x:number;y:number}): WorldTouchMask {
    if (alpha.length !== cols * rows || mouth.y - eye.y < 2 / rows) throw new Error('请将嘴巴标在眼睛下方，并拉开足够距离。');
    let left=cols, right=-1, top=rows, bottom=-1;
    for(let y=0;y<rows;y++) for(let x=0;x<cols;x++) if(alpha[y*cols+x]>24){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    if(right<left) throw new Error('图片没有可定位的非透明区域。');
    const ex=eye.x*cols, ey=eye.y*rows, mx=mouth.x*cols, my=mouth.y*rows, unit=my-ey;
    const cells=new Uint8Array(cols*rows), parts:WorldTouchMask['parts']=[];
    const box=(name:string,x:number,y:number,w:number,h:number)=>{
        if(parts.length>=40)return;
        let i=parts.findIndex(p=>p.name===name); if(i<0){i=parts.length;parts.push({id:`auto_${i}`,name});}
        for(let py=Math.max(top,Math.floor(y));py<=Math.min(bottom,Math.ceil(y+h));py++) for(let px=Math.max(left,Math.floor(x));px<=Math.min(right,Math.ceil(x+w));px++) if(alpha[py*cols+px]>24)cells[py*cols+px]=i+1;
    };
    const half=Math.max(unit*1.6,(right-left)*.24);
    box('手臂',left,my+unit, right-left,unit*13.2);
    box('腿',left,my+unit*10.9,right-left,bottom-my-unit*10.9);
    box('右手',left,my+unit*8.3,Math.max(unit, mx-half-left),unit*5.9);
    box('左手',mx+half,my+unit*8.3,Math.max(unit,right-mx-half),unit*5.9);
    box('肩膀',left,my+unit,right-left,unit*1.6);
    for(const [name,t,b,f] of [['胸口',2.6,5.4,1],['腹部',5.4,7.8,.88],['腰',7.8,9.2,.88],['胯部',9.2,10.9,.9]] as const) box(name,mx-half*f,my+unit*t,half*f*2,unit*(b-t));
    box('头发',ex-unit*1.625,ey-unit*3.2,unit*3.25,unit*2.9);
    box('脖子',mx-unit*.7,my+unit*.75,unit*1.4,unit*1.1);
    box('脸颊',ex-unit*1.25,ey+unit*.35,unit*2.5,unit*1.4);
    box('耳朵',ex-unit*1.69,ey-unit*.2,unit*.56,unit*1.1);
    box('耳朵',ex+unit*1.125,ey-unit*.2,unit*.56,unit*1.1);
    box('眼睛',ex-unit*1.1,ey-unit*.3,unit*2.2,unit*.62);
    box('鼻子',mx-unit*.24,ey+unit*.34,unit*.48,unit*.5);
    box('嘴唇',mx-unit*.52,my-unit*.26,unit*1.04,unit*.52);
    box('头顶',ex-unit*.6,top,unit*1.2,Math.max(0,ey-unit*2.7-top));
    return {cols,rows,parts,rle:encodeTouchCells(cells)};
}

export type WorldTouchHit =
    | { kind: 'hit'; part: string }
    | { kind: 'transparent' | 'outside' | 'unconfigured' | 'miss' | 'loading' };

export function testWorldTouch(
    point: { x: number; y: number } | null,
    alpha: number | undefined,
    mask: WorldTouchMask | null,
    cells: Uint8Array | null,
): WorldTouchHit {
    if (!point) return { kind: 'outside' };
    if (alpha === undefined) return { kind: 'loading' };
    if (alpha <= 24) return { kind: 'transparent' };
    if (!mask || !cells) return { kind: 'unconfigured' };
    const part = hitWorldTouch(mask, cells, point.x, point.y);
    return part ? { kind: 'hit', part } : { kind: 'miss' };
}

export function touchPartColor(index: number, alpha = .5) {
    return `hsla(${(index * 137.5 + 160) % 360}, 75%, 60%, ${alpha})`;
}
