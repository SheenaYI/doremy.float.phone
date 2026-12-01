'use client';
import { memo, useEffect, useState } from 'react';
import { worldTime } from '@/lib/world-storage';
import type { WorldDefinition } from '@/lib/world-types';
import styles from './world.module.css';

/** A local minute clock; it never refreshes map state or calls a model. */
export const WorldMeetingInfo = memo(function WorldMeetingInfo({ world, place }: { world?: WorldDefinition; place: string }) {
    const [now, setNow] = useState(() => worldTime(world));
    useEffect(() => {
        setNow(worldTime(world));
        if (world?.clock === 'story') return;
        let timer: ReturnType<typeof setTimeout>;
        const tick = () => { setNow(new Date()); timer = setTimeout(tick, 60000 - Date.now() % 60000 + 30); };
        timer = setTimeout(tick, 60000 - Date.now() % 60000 + 30);
        return () => clearTimeout(timer);
    }, [world?.clock, world?.storyTime]);
    return <div className={styles.meetingInfo} role="group" aria-label="剧情时间与地点">
        <time className={styles.meetingClock} dateTime={now.toISOString()}>{now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</time>
        <div className={styles.meetingMeta}>
            <time dateTime={now.toISOString()}>{now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</time>
            <span>{now.toLocaleDateString('zh-CN', { weekday: 'long' })}</span>
            <span className={styles.meetingPlace} title={place}>{place}</span>
        </div>
    </div>;
});
