'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Activity, CalendarHeart, Dumbbell, HeartPulse, Moon, Pill, UserRound, Utensils, X } from 'lucide-react';
import { LivingAsset } from '@/components/living/living-bond';
import type { HealthPermission } from '@/lib/health-types';
import s from './health.module.css';

export const healthIcons = { sleep: Moon, activity: Activity, period: CalendarHeart, food: Utensils, medicine: Pill, feeling: HeartPulse, training: Dumbbell };
export const healthTones: Record<HealthPermission, string> = { sleep: 'sleep', activity: 'green', period: 'rose', food: 'amber', medicine: 'green', feeling: 'rose', training: 'green' };

export function Avatar({ asset, name }: { asset?: string | null; name: string }) {
  return <span className={s.avatar} aria-label={name} role="img"><UserRound aria-hidden="true" size={19}/><LivingAsset id={asset}/></span>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} className={s.sheet} aria-labelledby={titleId}
    onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => {
      if (e.target === e.currentTarget && e.clientY < e.currentTarget.getBoundingClientRect().top) onClose();
    }}>
    <div className={s.sheetHead}><h2 id={titleId}>{title}</h2><button type="button" className={s.icon} aria-label="关闭弹窗" onClick={onClose}><X size={20}/></button></div>
    {children}
  </dialog>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={s.empty}>{children}</p>;
}

export function Progress({ count, total, label }: { count: number; total: number; label: string }) {
  return <progress className={s.progress} max={Math.max(1, total)} value={Math.min(count, total)} aria-label={label}/>;
}
