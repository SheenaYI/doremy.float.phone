'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { loadVnScenes, loadVnSprites } from '@/lib/vn-asset-storage';
import { loadWorldTouchMask } from '@/lib/world-touch';
import { WorldAsset } from './world-ui';
import styles from './world.module.css';

export function WorldDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (dialog?.showModal) dialog.showModal();
        else dialog?.setAttribute('open', '');
    }, []);
    return <dialog ref={ref} className={styles.worldDialog} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
        <header><h2>{title}</h2><button autoFocus onClick={onClose}>关闭</button></header>
        {children}
    </dialog>;
}

export function WorldResourcePicker({ kind, characterId, selectedId, onSelect, onClose, allowDefault = true }: {
    kind: 'sprite' | 'scene';
    characterId: string;
    selectedId?: string;
    onSelect: (id?: string) => void;
    onClose: () => void;
    allowDefault?: boolean;
}) {
    const [filter, setFilter] = useState<'all' | 'role' | 'shared'>('all');
    const rows = kind === 'sprite'
        ? loadVnSprites(characterId).map(sprite => ({ ...sprite, name: sprite.key }))
        : loadVnScenes(characterId).filter(scene => scene.usage !== 'cg');
    const filtered = rows.filter(row => filter === 'all' || (filter === 'role' ? row.characterId === characterId : !row.characterId));
    return <WorldDialog title={kind === 'sprite' ? '从漫卷选择立绘' : '从漫卷选择背景'} onClose={onClose}>
        <div className={styles.segmented} aria-label="资源归属">
            {(['all', 'role', 'shared'] as const).map((key, i) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{['全部可用', '当前角色', '共享'][i]}</button>)}
        </div>
        <div className={styles.pickerRows}>
            {allowDefault && (kind === 'scene' || filter === 'all') && <button aria-pressed={!selectedId} onClick={() => onSelect()}>
                <span>{kind === 'sprite' ? '自动 · 第一张可用立绘' : '无背景'}</span>{!selectedId && <Check size={18}/>}
            </button>}
            {filtered.map(row => <button key={row.id} aria-pressed={row.id === selectedId} onClick={() => onSelect(row.id)}>
                <WorldAsset id={row.assetId} contain={kind === 'sprite'} alt=""/>
                <span>{row.name}<small>{row.characterId ? '当前角色' : '共享'}{kind === 'sprite' && (loadWorldTouchMask(characterId, row.id) ? ' · 已保存区域' : ' · 区域待配置')}</small></span>
                {row.id === selectedId && <Check size={18}/>}
            </button>)}
            {!filtered.length && <p className={styles.hint}>没有可选资源。可在漫卷资源库添加。</p>}
        </div>
    </WorldDialog>;
}
