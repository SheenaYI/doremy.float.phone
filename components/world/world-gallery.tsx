'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, CalendarPlus, Check, Trash2 } from 'lucide-react';
import { loadWorldGallery, deleteWorldGalleryImage, WORLD_EVENT } from '@/lib/world-storage';
import { shareWorldImageToCalendar } from '@/lib/world-image';
import type { WorldGalleryImage } from '@/lib/world-types';
import { WorldAsset, WorldNotice } from './world-ui';
import styles from './world.module.css';

function GalleryOriginal({ image, onClose }: { image: WorldGalleryImage; onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const viewport = useRef<HTMLDivElement>(null);
    const title = useId();
    const [originalSize, setOriginalSize] = useState(false);

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    const close = () => {
        dialog.current?.close();
        onClose();
    };

    return <dialog ref={dialog} className={styles.galleryOriginal} aria-labelledby={title} aria-modal="true" onCancel={event => {
        event.preventDefault();
        close();
    }}>
        <header className={styles.header}>
            <button aria-label="关闭原图" onClick={close}><ArrowLeft size={21}/></button>
            <h1 id={title}>{image.name}</h1>
            <button onClick={() => {
                setOriginalSize(value => !value);
                viewport.current?.scrollTo(0, 0);
            }}>{originalSize ? '适合屏幕' : '原始尺寸'}</button>
        </header>
        <div ref={viewport} className={styles.galleryOriginalViewport} data-original={originalSize || undefined}>
            <WorldAsset id={image.assetId} alt={image.name} priority contain/>
        </div>
        <details className={styles.galleryOriginalPrompt}>
            <summary>生成提示词</summary>
            <p>{image.prompt}</p>
        </details>
    </dialog>;
}

export function WorldGallery({ sessionId, chapterIndex, worldId, onUse }: {
    sessionId?: string;
    chapterIndex?: number;
    worldId?: string;
    onUse?: (image: WorldGalleryImage) => void;
}) {
    const [images, setImages] = useState(() => loadWorldGallery({ sessionId, chapterIndex, worldId }));
    const [notice, setNotice] = useState(''), [busy, setBusy] = useState<string>(), [preview, setPreview] = useState<WorldGalleryImage>();
    const [deleting, setDeleting] = useState<string>();
    const [limit, setLimit] = useState(20);
    useEffect(() => { const update = () => setImages(loadWorldGallery({ sessionId, chapterIndex, worldId })); update(); window.addEventListener(WORLD_EVENT, update); return () => window.removeEventListener(WORLD_EVENT, update); }, [sessionId, chapterIndex, worldId]);
    return <section><WorldNotice text={notice}/>{!images.length && <p className={styles.hint}>还没有图片。在地图、角色或见面页主动生图后，会保存在这里。</p>}
    <div className={styles.gallery}>{images.slice().reverse().slice(0, limit).map(image => <figure key={image.id}><button aria-label={`查看原图：${image.name}`} onClick={() => setPreview(image)}><WorldAsset id={image.assetId} alt={image.name}/></button><figcaption>{image.name}<small>{new Date(image.createdAt).toLocaleDateString()} · {{ map: '地图', scene: '场景', portrait: '立绘', cg: '剧情插画' }[image.kind]}</small>{image.variantId && <small>所属生成版本已保留</small>}<button disabled={busy === image.id || image.inCalendar} onClick={async () => { if (busy)
        return; setBusy(image.id); try {
        await shareWorldImageToCalendar(image);
        setNotice('已挂入日历对应日期的经历，并加入本周相册');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    }
    finally {
        setBusy(undefined);
    } }}>{image.inCalendar ? <Check size={14}/> : <CalendarPlus size={14}/>} {image.inCalendar ? '已加入日历' : '挂入日历相册'}</button><button aria-label={`删除图库图片${image.name}`} disabled={!!busy} onClick={() => setDeleting(image.id)}><Trash2 size={14}/>删除</button>{deleting === image.id && <div><p className={styles.hint}>从图库删除此项；其他地图、场景、立绘和日历仍在使用的原图会保留。</p><button disabled={!!busy} onClick={async () => { setBusy(image.id); try { await deleteWorldGalleryImage(image.id); if (preview?.id === image.id) setPreview(undefined); setDeleting(undefined); setNotice('已从图库删除；共享资源保留'); } catch(e) { setNotice(e instanceof Error ? e.message : '删除失败'); } finally { setBusy(undefined); } }}>确认删除</button><button onClick={() => setDeleting(undefined)}>取消</button></div>}{onUse && image.kind === 'cg' && <button onClick={() => onUse(image)}>用于后续画面</button>}</figcaption></figure>)}</div>
    {images.length > limit && <button onClick={() => setLimit(n => n + 20)}>显示更多图片</button>}
    {preview && <GalleryOriginal key={preview.id} image={preview} onClose={() => setPreview(undefined)}/>}
  </section>;
}
