'use client';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ImageOff, Loader2 } from 'lucide-react';
import { getThemeAssetDataUrl } from '@/lib/theme-storage';
import { VN_ASSETS_UPDATED_EVENT } from '@/lib/vn-asset-storage';
import { loadWorldData, WORLD_EVENT } from '@/lib/world-storage';
import type { WorldRoleState } from '@/lib/world-types';
import styles from './world.module.css';
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
if (typeof window !== 'undefined') window.addEventListener(VN_ASSETS_UPDATED_EVENT, event => {
    const id = (event as CustomEvent<{ assetId: string }>).detail?.assetId;
    if (id) { cache.delete(id); pending.delete(id); }
});
async function assetUrl(id: string) {
    if (/^(https?:|data:|blob:)/.test(id))
        return id;
    if (cache.has(id))
        return cache.get(id)!;
    if (pending.has(id))
        return pending.get(id)!;
    const task = getThemeAssetDataUrl(id).then(url => { if (url && pending.get(id) === task) {
        if (cache.size >= 10)
            cache.delete(cache.keys().next().value!);
        cache.set(id, url);
    } return url; }).finally(() => { if (pending.get(id) === task) pending.delete(id); });
    pending.set(id, task);
    return task;
}
export const WorldAsset = memo(function WorldAsset({ id, alt = '', className = '', priority = false, contain = false, onLoad }: {
    id?: string | null;
    alt?: string;
    className?: string;
    priority?: boolean;
    contain?: boolean;
    onLoad?: (width: number, height: number) => void;
}) {
    const node = useRef<HTMLSpanElement>(null);
    const [visible, setVisible] = useState(priority);
    const [source, setSource] = useState<{
        id: string;
        url: string;
        revision: number;
    } | null>(null);
    const [failed, setFailed] = useState(false);
    const [revision, refresh] = useState(0);
    useEffect(() => {
        if (!id) return;
        const update = (event: Event) => { if ((event as CustomEvent<{ assetId: string }>).detail?.assetId === id) refresh(value => value + 1); };
        window.addEventListener(VN_ASSETS_UPDATED_EVENT, update);
        return () => window.removeEventListener(VN_ASSETS_UPDATED_EVENT, update);
    }, [id]);
    useEffect(() => { if (priority || visible) {
        setVisible(true);
        return;
    } const el = node.current; if (!el)
        return; if (typeof IntersectionObserver === 'undefined') {
        setVisible(true);
        return;
    } const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
    } }, { rootMargin: '80px' }); observer.observe(el); return () => observer.disconnect(); }, [priority, visible]);
    useEffect(() => { let alive = true; setFailed(false); if (id && visible)
        void assetUrl(id).then(url => { if (alive) {
            if (url)
                setSource({ id, url, revision });
            else
                setFailed(true);
        } }).catch(() => { if (alive)
            setFailed(true); }); return () => { alive = false; }; }, [id, visible, revision]);
    return <span ref={node} className={`${styles.asset} ${className}`} data-contain={contain || undefined}>{id && source?.id === id && !failed ? <img key={source.revision} src={source.url} alt={alt} loading={priority ? 'eager' : 'lazy'} decoding="async" onLoad={e => onLoad?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} onError={() => setFailed(true)}/> : <span className={styles.assetFallback} aria-label={alt || undefined}>{failed ? <ImageOff size={22} strokeWidth={1}/> : alt?.slice(0, 1)}</span>}</span>;
});
export function useWorldData() { const [data, setData] = useState(loadWorldData); useEffect(() => { const update = () => setData(loadWorldData()); window.addEventListener(WORLD_EVENT, update); return () => window.removeEventListener(WORLD_EVENT, update); }, []); return data; }
export function WorldHeader({ title, onBack, children }: {
    title: string;
    onBack: () => void;
    children?: ReactNode;
}) {
    const header = useRef<HTMLElement>(null), back = useRef(onBack);
    back.current = onBack;
    useEffect(() => {
        const node = header.current, page = node?.closest('section');
        if (!node || !page)
            return;
        const before = document.activeElement as HTMLElement | null;
        const frame = requestAnimationFrame(() => node.querySelector('button')?.focus({ preventScroll: true }));
        const trap = (event: KeyboardEvent) => {
            if (event.target instanceof Element && event.target.closest('dialog[open]'))
                return;
            if (event.key === 'Escape') {
                event.preventDefault();
                back.current();
                return;
            }
            if (event.key !== 'Tab')
                return;
            const items = [...page.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled):not([hidden]),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')].filter(el => el.getClientRects().length && !el.closest('[inert]'));
            if (!items.length)
                return;
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && (document.activeElement === first || !page.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            }
            else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        page.addEventListener('keydown', trap);
        return () => { cancelAnimationFrame(frame); page.removeEventListener('keydown', trap); if (before?.isConnected)
            before.focus({ preventScroll: true }); };
    }, []);
    return <header ref={header} className={styles.header}><button aria-label="返回" onClick={onBack}><ArrowLeft size={21}/></button><h1>{title}</h1><div>{children}</div></header>;
}
export function WorldBusy({ label = '正在打开…' }: {
    label?: string;
}) { return <div className={styles.empty} role="status"><Loader2 className={styles.spinner} size={20}/><p>{label}</p></div>; }
export const WorldStateCards = memo(function WorldStateCards({ state }: {
    state: WorldRoleState;
}) { return <div className={styles.stateCards} aria-label="角色状态">{(['work', 'body', 'mood'] as const).map((key, index) => { const card = state[key]; return <article key={key}><h3>{['工作', '身体', '心情'][index]}</h3><strong>{card.text || '未记录'}</strong><div><span>{card.value === undefined ? '—' : card.value}<small>{card.value === undefined ? '' : ' / 100'}</small></span><i aria-hidden="true"><b style={{ width: `${card.value || 0}%` }}/></i></div></article>; })}</div>; });
export function WorldNotice({ text }: {
    text: string;
}) { return text ? <p className={styles.notice} role="status">{text}</p> : null; }
