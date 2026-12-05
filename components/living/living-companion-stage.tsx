'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, Ellipsis, Loader2, Maximize, MessageCircle, Pause, Play, Plus, Square, X } from 'lucide-react';
import { loadMediaObjectUrl } from '@/lib/media-cache-storage';
import { elapsedLife, type LifeSession } from '@/lib/living-store';
import { LivingAsset } from './living-bond';
import styles from './living-companion-stage.module.css';

type View = 'immersive' | 'quiet';
const viewLabels = { immersive: '沉浸陪伴', quiet: '安静计时' };
const voiceWaveHeights = [6, 8, 11, 14, 16, 14, 11, 8, 6];
const clockText = (seconds: number, hours = false) => {
  const whole = Math.max(0, Math.floor(seconds));
  const pair = (value: number) => String(value).padStart(2, '0');
  const minutes = hours || whole >= 3600 ? whole / 60 % 60 : whole / 60;
  return (hours || whole >= 3600 ? pair(Math.floor(whole / 3600)) + ':' : '') + pair(Math.floor(minutes)) + ':' + pair(whole % 60);
};

export function LivingVoiceBubble({ id, prepare }: { id?: string; prepare?: () => Promise<string> }) {
  const player = useRef<HTMLAudioElement>(null);
  const objectUrl = useRef<string | undefined>(undefined);
  const mounted = useRef(false);
  const starting = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  const togglePlayback = async () => {
    const audio = player.current;
    if (!audio || starting.current) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    starting.current = true;
    setError('');
    try {
      if (!objectUrl.current) {
        setLoading(true);
        const ref = id || await prepare?.();
        if (!ref) throw Error('语音暂不可播放');
        const url = await loadMediaObjectUrl(ref);
        if (!url) throw Error('本地语音文件暂不可用');
        if (!mounted.current) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl.current = url;
        audio.src = url;
      }
      await audio.play();
    } catch (reason) {
      if (mounted.current) setError(reason instanceof DOMException && reason.name === 'NotAllowedError'
        ? '语音已就绪，再点一下播放'
        : reason instanceof Error ? reason.message : '语音暂不可播放，点击重试');
    } finally {
      starting.current = false;
      if (mounted.current) setLoading(false);
    }
  };

  return <div className={styles.voice}>
    <audio ref={player} preload="metadata"
      onDurationChange={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
      onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onEnded={() => { setPlaying(false); setPosition(0); }}/>
    <button type="button" className={styles.voiceBubble} aria-label={loading ? '正在准备语音' : playing ? '暂停语音' : '播放语音'}
      aria-busy={loading} disabled={loading} onClick={() => void togglePlayback()}>
      <span className={styles.voiceControl} aria-hidden="true">
        {loading ? <Loader2 size={14} className={styles.voiceLoading}/>
          : playing ? <Pause size={13} fill="currentColor" strokeWidth={0}/>
          : <Play size={14} fill="currentColor" strokeWidth={0}/>}
      </span>
      <span className={styles.voiceWave} aria-hidden="true">
        {voiceWaveHeights.map((height, index) => <i key={index} style={{ height }}
          data-played={duration > 0 && position / duration >= (index + 1) / voiceWaveHeights.length || undefined}/>)}
      </span>
      <span className={styles.voiceDuration}>{loading ? '准备中' : duration ? `${Math.ceil(duration)}″` : '语音'}</span>
    </button>
    {error && <span className={styles.voiceError} role="status">{error}</span>}
  </div>;
}

export function LivingCompanionStage({ session, now, messages, composer, tools, notice, onBack, onPause, onEnd }: {
  session: LifeSession;
  now: number;
  messages: ReactNode;
  composer: ReactNode;
  tools: ReactNode;
  notice: string;
  onBack: () => void;
  onPause: () => void;
  onEnd: () => void;
}) {
  const [view, setView] = useState<View>('immersive');
  const [clean, setClean] = useState(false);
  const [menu, setMenu] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [atLatest, setAtLatest] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const messageList = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const didSwipe = useRef(false);
  const elapsed = elapsedLife(session, now);
  const target = session.until ? Math.max(0, session.until - (session.pausedAt ?? session.lastResume) + session.elapsed) : 0;
  const progress = target ? Math.min(elapsed / target, 1) : 0;
  const paused = session.status === 'paused';
  const isLatest = useRef(true);

  useLayoutEffect(() => {
    if (isLatest.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [session.messages.length, view, chatOpen]);
  useEffect(() => {
    const element = log.current;
    if (!element || !messageList.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (isLatest.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(messageList.current);
    return () => observer.disconnect();
  }, []);

  const switchView = (next: View) => {
    setMenu(false);
    setClean(false);
    setView(next);
  };

  return <section className={styles.stage} data-perspective={view} data-clean={clean || undefined}
    onPointerDown={event => {
      start.current = null;
      didSwipe.current = false;
      if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button, input, textarea, select, [data-companion-tools]')) return;
      start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }}
    onPointerCancel={() => { start.current = null; }}
    onPointerUp={event => {
      const previous = start.current;
      start.current = null;
      if (!previous || previous.id !== event.pointerId) return;
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      didSwipe.current = true;
      switchView(dx < 0 ? 'quiet' : 'immersive');
    }}>
    <div className={styles.scenery} aria-hidden="true">
      <LivingAsset id={session.scene} className={styles.background}/>
      <LivingAsset id={session.sprite} className={styles.sprite}/>
    </div>
    {view === 'immersive' && <div className={styles.backdropAction} role="button" tabIndex={clean ? 0 : -1}
      aria-label={clean ? '退出纯净模式' : '进入纯净模式'}
      onClick={() => {
        if (didSwipe.current) return;
        if (menu) setMenu(false);
        else setClean(current => !current);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setClean(current => !current); }
      }}/>}
    <header className={styles.header} inert={clean}>
      <button type="button" aria-label="返回生活首页" onClick={onBack}><ArrowLeft size={20}/></button>
      <h1>共度此刻</h1>
      <button type="button" aria-label="共度工具" aria-expanded={menu} onClick={() => setMenu(current => !current)}><Ellipsis size={22}/></button>
    </header>
    <div className={styles.stageTitle} inert={clean}>
      <span>A MOMENT WITH YOU</span>
      <h2>{session.theme}</h2>
      {view === 'quiet' && <p>{session.userTask}</p>}
    </div>
    <div className={styles.smallClock} aria-label={paused ? '已暂停' : '已共度'}>
      <span data-paused={paused || undefined}/>{clockText(elapsed / 1000, true)}
    </div>
    <div className={styles.timer} aria-hidden={view !== 'quiet'}>
      <div className={styles.dial} style={{ '--progress': `${progress * 100}%` } as CSSProperties}>
        <div className={styles.dialCenter}>
          <span>{paused ? '已暂停' : '已共度'}</span>
          <strong>{clockText(elapsed / 1000)}</strong>
          <span>{target ? `目标 ${Math.round(target / 60000)} 分钟` : '自由计时'}</span>
        </div>
      </div>
      <div className={styles.timerControls}>
        <button type="button" aria-label="结束并结算" onClick={onEnd}><Square size={18}/></button>
        <button type="button" aria-label={paused ? '继续陪伴' : '暂停陪伴'} onClick={onPause}>{paused ? <Play size={24}/> : <Pause size={24}/>}</button>
        <button type="button" aria-label={chatOpen ? '收起聊天' : '展开聊天'} aria-expanded={chatOpen} onClick={() => setChatOpen(value => !value)}><MessageCircle size={19}/></button>
      </div>
    </div>
    <div className={styles.chat} data-collapsed={view === 'quiet' && !chatOpen || undefined} inert={clean || (view === 'quiet' && !chatOpen)}>
      <div ref={log} className={styles.log} role="log" aria-label="共度消息记录" tabIndex={0} data-fade={atLatest && session.messages.length > 0 || undefined}
        onScroll={event => {
          const element = event.currentTarget;
          const latest = element.scrollHeight - element.scrollTop - element.clientHeight < 30;
          isLatest.current = latest;
          setAtLatest(latest);
        }}>
        <div className={styles.messages} ref={messageList}>{messages}</div>
      </div>
      <div className={styles.composer}>{composer}<button type="button" aria-label="更多共度操作" aria-expanded={menu} onClick={() => setMenu(current => !current)}><Plus size={20}/></button></div>
    </div>
    <nav className={styles.switcher} aria-label="共度视角" inert={clean}>
      {(['immersive', 'quiet'] as const).map(key => <button type="button" key={key} aria-pressed={view === key} onClick={() => switchView(key)}>{viewLabels[key]}</button>)}
    </nav>
    {(notice || session.error) && <p className={styles.notice} role="status">{notice || session.error}</p>}
    <div className={styles.tools} data-companion-tools hidden={!menu || clean}>
      <div className={styles.toolsHead}><h2>共度工具</h2><button type="button" aria-label="关闭共度工具" onClick={() => setMenu(false)}><X size={18}/></button></div>
      {view === 'immersive' && <button type="button" onClick={() => { setMenu(false); setClean(true); }}><Maximize size={15}/>纯净模式</button>}
      {tools}
    </div>
  </section>;
}
