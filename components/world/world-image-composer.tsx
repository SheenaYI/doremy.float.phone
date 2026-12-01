'use client';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Sparkles, Upload } from 'lucide-react';
import { fillWorldImagePrompt } from '@/lib/world-engine';
import { generateWorldImage } from '@/lib/world-image';
import { loadVnMaps } from '@/lib/vn-map-storage';
import { loadVnScenes, loadVnSprites } from '@/lib/vn-asset-storage';
import type { WorldGalleryImage } from '@/lib/world-types';
import { WorldAsset, WorldHeader, WorldNotice } from './world-ui';
import styles from './world.module.css';
export type WorldImageRequest = {
    kind: WorldGalleryImage['kind'];
    worldId?: string;
    characterId?: string;
    sessionId?: string;
    chapterIndex?: number;
    sourceMessageId?: string;
    variantId?: string;
    referenceAssetId?: string;
    context?: string;
    targetMapId?: string;
    sceneName?: string;
};
export default function WorldImageComposer({ request, onClose, onUse }: {
    request: WorldImageRequest;
    onClose: () => void;
    onUse?: (image: WorldGalleryImage, scope?: "scene" | "chapter") => void;
}) {
    const [scope, setScope] = useState<'scene' | 'chapter'>('chapter');
    const [name, setName] = useState(''), [style, setStyle] = useState(''), [description, setDescription] = useState(''), [prompt, setPrompt] = useState(''), [reference, setReference] = useState(request.referenceAssetId || '');
    const [busy, setBusy] = useState<'fill' | 'image' | null>(null), [notice, setNotice] = useState(''), [result, setResult] = useState<WorldGalleryImage | null>(null);
    const alive = useRef(true), working = useRef(false), controller = useRef<AbortController | null>(null), upload = useRef<HTMLInputElement>(null);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    const references = [...loadVnMaps().map(m => ({ id: m.assetId, name: `地图 · ${m.name}` })), ...loadVnScenes().map(s => ({ id: s.assetId, name: `场景 · ${s.name}` })), ...loadVnSprites(request.characterId).map(s => ({ id: s.assetId, name: `立绘 · ${s.key}` }))];
    const kindName = { map: '地图', scene: '背景', portrait: '立绘', cg: '剧情插画' }[request.kind];
    return <section className={styles.page}><WorldHeader title={`${kindName}生图`} onBack={onClose}/><div className={styles.scroll}>
    <div className={styles.form}><label>图片名称<input value={name} maxLength={80} placeholder={`给这张${kindName}命名`} onChange={e => setName(e.target.value)}/></label><label>画风<input value={style} placeholder="例如：写实摄影、柔和水彩、日系背景" onChange={e => setStyle(e.target.value)}/></label><label>{request.kind === 'map' ? '地点与布局' : '画面要求'}<textarea rows={3} value={description} placeholder={request.kind === 'map' ? '例如：左侧是住宅，右侧是咖啡馆，中间由步行街连接' : '描述背景、人物、构图或需要修改的部分'} onChange={e => setDescription(e.target.value)}/></label>
    <label>原图修改／参考图<select value={reference} onChange={e => setReference(e.target.value)}><option value="">不使用原图</option>{[...new Map(references.map(r => [r.id, r])).values()].map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
    {reference && <div className={styles.imagePreview}><WorldAsset id={reference} alt="原图" contain priority/></div>}
    <div className={styles.actions}><button disabled={!!busy} onClick={async () => { if (working.current)
        return; working.current = true; setBusy('fill'); setNotice(''); const abort = new AbortController(); controller.current = abort; try {
        const text = await fillWorldImagePrompt({ ...request, description: `画风：${style}。要求：${description}`, signal: abort.signal });
        if (alive.current)
            setPrompt(text);
    }
    catch (e) {
        if (alive.current)
            setNotice(e instanceof Error ? e.message : '帮填失败');
    }
    finally {
        working.current = false;
        if (alive.current)
            setBusy(null);
    } }}><Sparkles size={17}/>{busy === 'fill' ? '整理中…' : 'AI 帮填提示词'}</button></div>
    <label>最终提示词<textarea rows={6} value={prompt} placeholder="可直接手写，也可让 AI 帮填后修改" onChange={e => setPrompt(e.target.value)}/></label></div>
    <p className={styles.hint}>点击生成才会调用生图接口。使用原图修改需要支持图像编辑的方案；离开页面后，已完成的图片仍会保存到资源与图库。</p>
    <WorldNotice text={notice}/><div className={styles.actions}><button className={styles.primary} disabled={!!busy || !name.trim() || !(prompt.trim() || description.trim())} onClick={async () => { if (working.current)
        return; working.current = true; setBusy('image'); setNotice(''); const abort = new AbortController(); controller.current = abort; try {
        const image = await generateWorldImage({ ...request, name: name.trim(), prompt: prompt.trim() || `画风：${style}\n${description}`, referenceAssetId: reference || undefined, signal: abort.signal });
        if (alive.current) {
            setResult(image);
            setNotice('图片已保存到世界资源和图库');
        }
    }
    catch (e) {
        if (alive.current)
            setNotice(e instanceof Error ? e.message : '生成失败');
    }
    finally {
        working.current = false;
        if (alive.current)
            setBusy(null);
    } }}><ImagePlus size={17}/>{busy === 'image' ? '生成中…' : '生成图片'}</button>{busy && <button onClick={() => controller.current?.abort()}>取消本次请求</button>}</div>
    {result && <><div className={styles.imagePreview}><WorldAsset id={result.assetId} alt={result.name} priority contain/></div>{request.kind === 'cg' && <label>画面保持范围<select value={scope} onChange={e => setScope(e.target.value as 'scene' | 'chapter')}><option value="chapter">当前章节，手动切回为止</option><option value="scene">当前场景，换场景后恢复</option></select></label>}{onUse && <button className={styles.primary} onClick={() => onUse(result, scope)}>{request.kind === 'map' ? '应用到当前地图' : request.kind === 'cg' ? '用于后续剧情画面' : request.kind === 'portrait' ? '设为当前立绘' : '设为当前背景'}</button>}</>}
  </div></section>;
}
