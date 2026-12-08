'use client';

import { useEffect, useMemo, useRef, useState, type PointerEventHandler, type ReactNode } from 'react';
import { UserRound } from 'lucide-react';
import { containImageRect, decodeTouchCells, testWorldTouch, touchImagePoint, touchPartColor, type WorldTouchHit, type WorldTouchMask } from '@/lib/world-touch';
import type { WorldPortraitLayout } from '@/lib/world-types';
import { WorldAsset } from './world-ui';
import styles from './world.module.css';

export function portraitTransform({ x, y, scale }: WorldPortraitLayout, center = 50) {
    return `translate(${x - center}%, ${y - 100}%) scale(${scale / 100})`;
}

export function WorldPortraitStage({ sprite, scene, layout, mask, showMask, bottomAligned, name, onHit, onEdit, onPointerDown, onPointerMove, onPointerUp, children }: {
    sprite?: { assetId: string };
    scene?: { assetId: string; name: string };
    layout: WorldPortraitLayout;
    mask?: WorldTouchMask | null;
    showMask?: boolean;
    bottomAligned?: boolean;
    name?: string;
    onHit?: (hit: WorldTouchHit) => void;
    onEdit?: () => void;
    onPointerDown?: PointerEventHandler<HTMLDivElement>;
    onPointerMove?: PointerEventHandler<HTMLDivElement>;
    onPointerUp?: PointerEventHandler<HTMLDivElement>;
    children?: ReactNode;
}) {
    const portrait = useRef<HTMLDivElement>(null);
    const pixels = useRef<{ image: HTMLImageElement; ctx: CanvasRenderingContext2D } | null>(null);
    const cells = useMemo(() => mask ? decodeTouchCells(mask.rle, mask.cols * mask.rows) : null, [mask]);
    const [maskImage, setMaskImage] = useState<{ url: string; x: number; y: number; w: number; h: number }>();
    const [loadedImage, setLoadedImage] = useState<HTMLImageElement>();
    const onPortraitLoad = () => {
        const image = portrait.current?.querySelector('img');
        if (image) setLoadedImage(image);
    };
    useEffect(() => {
        if (!showMask || !mask || !cells || !loadedImage || !portrait.current?.contains(loadedImage)) {
            setMaskImage(undefined);
            return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = mask.cols;
        canvas.height = mask.rows;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const colors = mask.parts.map((_, i) => touchPartColor(i));
        for (let i = 0; i < cells.length; i++) {
            const color = colors[cells[i] - 1];
            if (!color) continue;
            ctx.fillStyle = color;
            ctx.fillRect(i % mask.cols, Math.floor(i / mask.cols), 1, 1);
        }
        const imageMask = document.createElement('canvas');
        const scale = Math.min(1, 512 / Math.max(loadedImage.naturalWidth, loadedImage.naturalHeight));
        imageMask.width = Math.max(1, Math.round(loadedImage.naturalWidth * scale));
        imageMask.height = Math.max(1, Math.round(loadedImage.naturalHeight * scale));
        const composite = imageMask.getContext('2d');
        if (!composite) return;
        composite.imageSmoothingEnabled = false;
        composite.drawImage(canvas, 0, 0, imageMask.width, imageMask.height);
        composite.globalCompositeOperation = 'destination-in';
        composite.imageSmoothingEnabled = true;
        composite.drawImage(loadedImage, 0, 0, imageMask.width, imageMask.height);
        let url: string;
        try { url = imageMask.toDataURL(); }
        catch { return; }
        const resize = () => {
            const fit = containImageRect(loadedImage.clientWidth, loadedImage.clientHeight, loadedImage.naturalWidth, loadedImage.naturalHeight);
            setMaskImage({ url, ...fit });
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(loadedImage);
        return () => observer.disconnect();
    }, [showMask, mask, cells, loadedImage, sprite?.assetId]);
    return <div className={styles.roleStage} data-positioning={!!onPointerDown} data-bottom-aligned={bottomAligned} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onLostPointerCapture={onPointerUp}
        onClick={onHit ? e => {
            const image = portrait.current?.querySelector('img');
            if (!image?.naturalWidth) { onHit({ kind: 'loading' }); return; }
            const point = touchImagePoint(e.clientX, e.clientY, image.getBoundingClientRect(), image.naturalWidth, image.naturalHeight);
            if (!point) { onHit({ kind: 'outside' }); return; }
            try {
                if (pixels.current?.image !== image) {
                    const canvas = document.createElement('canvas');
                    const scale = Math.min(1, 512 / image.naturalWidth, 512 / image.naturalHeight);
                    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    if (!ctx) { onHit({ kind: 'loading' }); return; }
                    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                    pixels.current = { image, ctx };
                }
                const { ctx } = pixels.current;
                const alpha = ctx.getImageData(Math.floor(point.x * ctx.canvas.width), Math.floor(point.y * ctx.canvas.height), 1, 1).data[3];
                onHit(testWorldTouch(point, alpha, mask ?? null, cells));
            } catch { onHit({ kind: 'loading' }); }
        } : undefined}>
        {scene && <WorldAsset id={scene.assetId} alt={scene.name} className={styles.roleBackground} priority/>}
        {sprite ? <div key={sprite.assetId} ref={portrait} className={styles.rolePortrait} style={{ transform: portraitTransform(layout) }}
            role={onEdit ? 'button' : undefined} tabIndex={onEdit ? 0 : undefined} aria-label={onEdit ? `编辑${name || '角色'}立绘的点触区域` : undefined}
            onKeyDown={onEdit ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit(); } } : undefined}>
            <WorldAsset id={sprite.assetId} alt={name} contain priority onLoad={onPortraitLoad}/>
            {showMask && maskImage && <img className={styles.portraitMask} src={maskImage.url} style={{ left: maskImage.x, top: maskImage.y, width: maskImage.w, height: maskImage.h }} alt="" aria-hidden="true"/>}
        </div> : <div className={styles.roleEmpty}><UserRound size={52} strokeWidth={1}/><p>在立绘与点触互动中选择立绘</p></div>}
        {children}
    </div>;
}
