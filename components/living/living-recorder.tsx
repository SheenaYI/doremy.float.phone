'use client';
import { useEffect, useRef, useState } from 'react';
import { storeMediaBlob } from '@/lib/media-cache-storage';
export function LivingRecorder({ onSave, onError }: {
    onSave: (ref: string) => void;
    onError: (s: string) => void;
}) { const [recording, set] = useState(false), recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null); useEffect(() => () => { if(recorder.current&&recorder.current.state!=='inactive')recorder.current.stop(); stream.current?.getTracks().forEach(t => t.stop()); }, []); return <button type="button" onClick={async () => { if (recording) {
    recorder.current?.stop();
    return;
} try {
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined')
        throw Error('当前环境不支持录音，可继续使用文字与图片');
    stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    const r = new MediaRecorder(stream.current), chunks: Blob[] = [];
    r.ondataavailable = e => { if (e.data.size)
        chunks.push(e.data); };
    r.onstop = () => { stream.current?.getTracks().forEach(t => t.stop()); set(false); const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' }); if (blob.size)
        void storeMediaBlob(blob, blob.type, 'audio').then(onSave).catch(e => onError(e.message)); };
    recorder.current = r;
    r.start();
    set(true);
}
catch (e) {
    onError(e instanceof Error ? e.message : '无法录音');
} }}>{recording ? '结束并发送录音' : '录制语音'}</button>; }
