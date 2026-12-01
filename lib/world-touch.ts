import { kvGet, kvSet, isKvHydrated, registerDynamicPrefix } from './kv-db';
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
export function saveWorldTouchMask(characterId: string, spriteId: string, mask: WorldTouchMask) { if (!isKvHydrated())
    throw new Error('本地数据仍在加载'); kvSet(`${PREFIX}${characterId}:${spriteId}`, JSON.stringify(mask)); }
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
