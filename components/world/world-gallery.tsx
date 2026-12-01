'use client';
import { useEffect, useState } from 'react';
import { CalendarPlus, Check } from 'lucide-react';
import { loadWorldGallery, WORLD_EVENT } from '@/lib/world-storage';
import { shareWorldImageToCalendar } from '@/lib/world-image';
import type { WorldGalleryImage } from '@/lib/world-types';
import { WorldAsset, WorldNotice } from './world-ui';
import styles from './world.module.css';
export function WorldGallery({ sessionId, chapterIndex, worldId, onUse }: {
    sessionId?: string;
    chapterIndex?: number;
    worldId?: string;
    onUse?: (image: WorldGalleryImage) => void;
}) {
    const [images, setImages] = useState(() => loadWorldGallery({ sessionId, chapterIndex, worldId }));
    const [notice, setNotice] = useState(''), [busy, setBusy] = useState<string>(), [preview, setPreview] = useState<WorldGalleryImage>();
    const [limit, setLimit] = useState(20);
    useEffect(() => { const update = () => setImages(loadWorldGallery({ sessionId, chapterIndex, worldId })); update(); window.addEventListener(WORLD_EVENT, update); return () => window.removeEventListener(WORLD_EVENT, update); }, [sessionId, chapterIndex, worldId]);
    return <section><WorldNotice text={notice}/>{!images.length && <p className={styles.hint}>还没有图片。在地图、角色或见面页主动生图后，会保存在这里。</p>}
    <div className={styles.gallery}>{images.slice().reverse().slice(0, limit).map(image => <figure key={image.id}><button aria-label={`预览${image.name}`} onClick={() => setPreview(image)}><WorldAsset id={image.assetId} alt={image.name}/></button><figcaption>{image.name}<small>{new Date(image.createdAt).toLocaleDateString()} · {{ map: '地图', scene: '场景', portrait: '立绘', cg: '剧情插画' }[image.kind]}</small>{image.variantId && <small>所属生成版本已保留</small>}<button disabled={busy === image.id || image.inCalendar} onClick={async () => { if (busy)
        return; setBusy(image.id); try {
        await shareWorldImageToCalendar(image);
        setNotice('已挂入日历对应日期的经历，并加入本周相册');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '保存失败');
    }
    finally {
        setBusy(undefined);
    } }}>{image.inCalendar ? <Check size={14}/> : <CalendarPlus size={14}/>} {image.inCalendar ? '已加入日历' : '挂入日历相册'}</button>{onUse && image.kind === 'cg' && <button onClick={() => onUse(image)}>用于后续画面</button>}</figcaption></figure>)}</div>
    {images.length > limit && <button onClick={() => setLimit(n => n + 20)}>显示更多图片</button>}
    {preview && <div className={styles.layer}><div className={styles.page}><header className={styles.header}><button aria-label="关闭图片预览" onClick={() => setPreview(undefined)}>返回</button><h1>{preview.name}</h1></header><div className={styles.scroll}><div className={styles.imagePreview} style={{ height: '55dvh' }}><WorldAsset id={preview.assetId} alt={preview.name} contain priority/></div><details><summary>生成提示词</summary><p style={{ whiteSpace: 'pre-wrap' }}>{preview.prompt}</p></details></div></div></div>}
  </section>;
}
