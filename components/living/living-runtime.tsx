'use client';
import { useEffect, useState } from 'react';
import { bgSetInterval } from '@/lib/bg-timer';
import { sendShellNotification } from '@/lib/shell-notify';
import { isLivingQuiet, livingRemindersDue } from '@/lib/living-reminders';
import { today, changeLiving, loadLiving, LIVING_EVENT, elapsedLife } from '@/lib/living-store';
export function LivingRuntime() { const [label, setLabel] = useState(''); useEffect(() => { let checking = false,lastNativeSync=0; const sent = new Set<string>(); const tick = async () => { if (checking)
    return; checking = true; try {
    const d = loadLiving();
    const now = new Date();
    const day = today(), time = [now.getHours(), now.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
    const quiet = isLivingQuiet(d.settings, time);
    if (d.settings.reminders && !quiet) {
        let predicted: string | null | undefined;
        if (d.settings.reminderKinds?.includes('period')) {
            const health = await import('@/lib/menstrual-storage');
            const config = health.loadMenstrualConfig();
            if (config.enabled) {
                const yesterday = new Date(now);
                yesterday.setDate(yesterday.getDate() - 1);
                const { formatIsoDate } = await import('@/lib/calendar-utils');
                const previous = formatIsoDate(yesterday);
                const days = health.buildMenstrualDayMap(previous, day, health.loadMenstrualRecords(), config);
                if (days.get(day)?.type === 'predicted_period' && days.get(previous)?.type !== 'predicted_period') predicted = day;
            }
        }
        const { postLifeNotice, LIVING_REMINDER_EVENT } = await import('@/lib/living-postbox');
        for (const {key,title,view,recordId} of livingRemindersDue(d,day,time,predicted)) {
            const snoozedUntil=d.snoozedNotices?.[key];
            if(snoozedUntil ? Date.now()<snoozedUntil : sent.has(key)||d.noticeKeys?.includes(key))continue;
            const displayTitle=d.settings.privateNotificationPreview?'有一条生活提醒':title;
            const notice=postLifeNotice('reminder-'+key,displayTitle,'有一项记录到了提醒时间。',{kind:'reminder',view,recordId,key});
            if(d.settings.inAppReminders!==false&&document.visibilityState==='visible')window.dispatchEvent(new CustomEvent(LIVING_REMINDER_EVENT,{detail:notice}));
            const systemTitle=d.settings.privateNotificationPreview?'你有一条生活提醒':title;
            let delivered=sendShellNotification('生活提醒',systemTitle);
            if(!delivered && typeof Notification!=='undefined'&&Notification.permission==='granted'){try{new Notification('生活提醒',{body:systemTitle,tag:key});}catch{}}
            sent.add(key);
            changeLiving(current=>{
                current.noticeKeys=[...(current.noticeKeys||[]),key].slice(-500);
                if(current.snoozedNotices)delete current.snoozedNotices[key];
            });
        }
    }
    if(d.settings.nativeWidgets?.length && Date.now()-lastNativeSync>60000){lastNativeSync=Date.now();const native=await import('@/lib/living-native-widget');native.syncLivingNativeWidgets(d);}
    const s = d.sessions.find(s => s.status !== 'ended');
    setLabel(s ? `共度 · ${s.theme} ${Math.floor(elapsedLife(s) / 60000)}分钟` : '');
    if (!s || s.status !== 'active')
        return;
    const focus = await import('@/lib/living-focus');
    const running = focus.livingFocusRecords().find(r => r.status === 'running' && !r.end);
    if (running) {
        changeLiving(data => { const live = data.sessions.find(x => x.id === s.id); if (!live || live.status !== 'active')
            return; const at = Math.max(live.lastResume, Math.min(Date.now(), running.start)); (live.intervals || (live.intervals = [])).push({ start: live.lastResume, end: at }); live.elapsed = elapsedLife(live, at); live.pausedAt = at; live.status = 'paused'; live.error = '专注陪伴已开始，日常陪伴自动暂停，避免重复计时。'; });
        return;
    }
    const engine = await import('@/lib/living-engine');
    if (s.until && Date.now() >= s.until) {
        await engine.finishLife(s.id);
        return;
    }
    if (!quiet && (document.visibilityState === 'visible' || s.backgroundMessages === true) && s.mode === 'interactive' && Date.now() >= s.nextAt)
        void engine.replyLife(s.id);
}
catch { }
finally {
    checking = false;
} }; void tick(); const stop = bgSetInterval(() => void tick(), 10000); const updated=()=>{lastNativeSync=0;void tick();};window.addEventListener(LIVING_EVENT, updated); return () => { stop(); window.removeEventListener(LIVING_EVENT, updated); }; }, []); return label ? <div style={{ position: 'fixed', bottom: 4, left: '50%', transform: 'translateX(-50%)', fontSize: 11, padding: '2px 10px', borderRadius: 10, background: 'var(--c-panel,#fff)', color: 'var(--c-text)', pointerEvents: 'none', zIndex: 95 }} role="status">{label}</div> : null; }
