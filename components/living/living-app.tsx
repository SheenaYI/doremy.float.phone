'use client';
import { CompanionJournal, GiftGallery, Journey, TaskNotebook, TimeReceipt } from './living-editorial';
import { LifeCertificate, LifePaperReminder, LifeToast, Postbox } from './living-postbox';
import { loadLifeNotices, readLifeNotice, postLifeNotice, syncLifePostbox, LIVING_REMINDER_EVENT } from '@/lib/living-postbox';
import { CUSTOM_APP_HOST_STATE_UPDATED_EVENT, type CustomAppNotification } from '@/lib/custom-app-host-api';
import { loadLiving as currentLiving } from '@/lib/living-store';
import { LivingSettingsIndex, type LivingSettingsSection } from './living-settings-index';
import { JointAccount, WishGarden } from './living-wishes';
import { GrowthPage, HealthBrief } from './living-growth';
import { LivingPageHeading } from './living-pages';
import { LivingPreferences } from './living-preferences';
import { LivingLinksField } from './living-links-field';
import { loadStartupSettings, verifyPhonePasscode, LOCK_PHONE_EVENT } from '@/lib/startup-settings';
import { saveLivingMemory } from '@/lib/living-memory';
import type { LivingLink } from '@/lib/living-links';
import { useMusicPlayerOptional } from '@/lib/music-context';
import { loadAllTracks } from '@/lib/music-storage';
import { LivingDashboard } from './living-dashboard';
import { LivingDisplaySettings } from './living-display-settings';
import { LivingCompanionStage, LivingVoiceBubble } from './living-companion-stage';
import companionStyles from './living-companion-stage.module.css';
import { LivingRecorder } from './living-recorder';
import { generateImageFromConfiguredApi } from '@/lib/image-generation-service';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowLeft, Settings2, Plus, Mail, Trash2, ImagePlus, Loader2, Send, Sparkles } from 'lucide-react';
import { LIVING_MODULES } from '@/lib/living-modules';
import { livingPublicView, livingGoalProgress, assertLivingParent, loadLiving, changeLiving, addLifeItem, lifeId, today, elapsedLife, redeemLife, toggleLifeTask, LIVING_EVENT, type LifeKind, type LifeItem, type LifeSession } from '@/lib/living-store';
import { livingFocusRecords, isFocusRunning, settleLivingFocus } from '@/lib/living-focus';
import { lifeIsBusy, cancelLifeReply, enableLivingReminders, finishLife, prepareLivingVoice, replyLife, summarizeLife, syncLife, syncLivingMessageChange, lifeAI } from '@/lib/living-engine';
import { loadApiConfigs, loadBindingConfig, saveBindingConfig } from '@/lib/settings-storage';
import { loadCharacters } from '@/lib/character-storage';
import { saveThemeAssetFromBlob, getThemeAssetDataUrl } from '@/lib/theme-storage';
import { loadVnScenes, loadVnSprites } from '@/lib/vn-asset-storage';
import { formatIsoDate } from '@/lib/calendar-utils';
import { loadMenstrualConfig, saveMenstrualConfig, startCurrentPeriod, finishCurrentPeriod } from '@/lib/menstrual-storage';
import { toCustomAppIconId } from '@/lib/custom-app-types';
import { loadInstalledCustomApps } from '@/lib/custom-app-storage';
import styles from './living.module.css';
const DataManagement = dynamic(() => import('../settings/data-management').then(m=>m.DataManagement));
const Memo = dynamic(() => import('../memo-archive-app').then(m => m.MemoArchiveApp), { loading: () => <p>正在打开拾页…</p> });
const titles:Record<string,string>={...Object.fromEntries(LIVING_MODULES.map(m=>[m.id,m.title])),home:'THE ART OF LIVING',medicine:'用药计划',settings:'生活设置',account:'共同账户',history:'陪伴回顾',journal:'共度的时光',postbox:'THE POSTBOX'};

function Asset({ id, className = '', alt = '' }: {
    id?: string;
    className?: string;
    alt?: string;
}) { const [url, set] = useState(''); useEffect(() => { let active = true; if (id)
    void getThemeAssetDataUrl(id).then(u => { if (active)
        set(u || ''); });
else
    set(''); return () => { active = false; }; }, [id]); return url ? <img src={url} alt={alt} className={className}/> : null; }
export default function LivingApp({ onClose, onNavigate }: {
    onClose: () => void;
    onNavigate?: (id: 'calendar' | 'vnmode' | 'music') => void;
}) {
    const [data, setData] = useState(loadLiving), [view, setView] = useState(()=>{if(typeof window==='undefined')return 'home';const initial=sessionStorage.getItem('float-living-launch');return initial&&['home','anniversary','together','wish','task','medicine','settings'].includes(initial)?initial:'home';}), [selectedDate, setDate] = useState(today()), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [editing, setEditing] = useState<Partial<LifeItem> | null>(null), [remove, setRemove] = useState<string>(), [search, setSearch] = useState(''), [sceneDraft,setSceneDraft]=useState(''),[spriteDraft,setSpriteDraft]=useState(''),[sessionId, setSessionId] = useState<string>(), [draft, setDraft] = useState(''), [zoomImage, setZoomImage] = useState<string>(), [previewScale, setPreviewScale] = useState(1), [aiDraft, setAiDraft] = useState<string[]>([]), [aiGoal, setAiGoal] = useState<string>(), [clock, setClock] = useState(Date.now());
    useEffect(()=>{sessionStorage.removeItem('float-living-launch');},[]);
    const [unlocked, setUnlocked] = useState(false);
    const [pin, setPin] = useState('');
    const [privacyChange, setPrivacyChange] = useState<boolean>();
    const [memoryText, setMemoryText] = useState<string>();
    const [memoNoteId, setMemoNoteId] = useState<string>();
    const [sourceNote, setSourceNote] = useState<{ id: string; title: string; body: string }>();
    const [toast,setToast] = useState('');
    const [reminder,setReminder] = useState<CustomAppNotification>();
    const [certificate,setCertificate] = useState<{id:string;title:string;body:string}>();
    const [notifications,setNotifications] = useState(loadLifeNotices);
    useEffect(()=>{
        const refresh=()=>setNotifications(loadLifeNotices());
        const onReminder=(event:Event)=>setReminder((event as CustomEvent<CustomAppNotification>).detail);
        window.addEventListener(CUSTOM_APP_HOST_STATE_UPDATED_EVENT,refresh);
        window.addEventListener(LIVING_REMINDER_EVENT,onReminder);
        return()=>{window.removeEventListener(CUSTOM_APP_HOST_STATE_UPDATED_EVENT,refresh);window.removeEventListener(LIVING_REMINDER_EVENT,onReminder);};
    },[]);
    useEffect(()=>{syncLifePostbox(data);},[data]);
    useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),2800);return()=>clearTimeout(timer);},[toast]);
    const [settingsSection, setSettingsSection] = useState<LivingSettingsSection>();
    const [openLetter, setOpenLetter] = useState<string>();
    const [targetId, setTargetId] = useState<string>();
    const music = useMusicPlayerOptional();
    const protectedView = ['anniversary', 'gift'].includes(view);
    const locked = protectedView && !!data.settings.privateKeepsakes && !unlocked;
    useEffect(() => {
        const lock = () => { setUnlocked(false); setPin(''); setEditing(null); setZoomImage(undefined); setRemove(undefined); };
        window.addEventListener(LOCK_PHONE_EVENT, lock);
        return () => window.removeEventListener(LOCK_PHONE_EVENT, lock);
    }, []);
    const [systemDark,setSystemDark]=useState(false);
    useEffect(()=>{const media=window.matchMedia('(prefers-color-scheme: dark)');const update=()=>setSystemDark(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
    const resolvedTheme=data.settings.theme==='auto'?(systemDark?'dark':'light'):data.settings.theme;
    const scroll = useRef<HTMLDivElement>(null);
    useEffect(() => { scroll.current?.scrollTo({ top: 0 }); }, [view]);
    const upload = useRef<HTMLInputElement>(null), uploadFor = useRef<(id: string) => void>(() => { }), generating = useRef(false);
    useEffect(() => { const sync = () => { try {
        setData(loadLiving());
    }
    catch (e) {
        setNotice(String(e));
    } }; window.addEventListener(LIVING_EVENT, sync); const t = setInterval(() => setClock(Date.now()), 1000); return () => { window.removeEventListener(LIVING_EVENT, sync); clearInterval(t); }; }, []);
    const chars = loadCharacters(), active = data.sessions.find(s => s.status !== 'ended'),
        session = view === 'together' ? active : data.sessions.find(s => s.id === sessionId) || active,
        character = chars.find(c => c.id === (session?.characterId || data.settings.characterId));
    const act = (fn: () => void) => { try {
        fn();
        setNotice('');
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '操作失败');
    } };
    const run = async (fn: () => Promise<void>) => { if (generating.current)
        return; generating.current = true; setBusy(true); setNotice(''); try {
        await fn();
    }
    catch (e) {
        setNotice(e instanceof Error ? e.message : '操作失败，原始记录已保留');
    }
    finally {
        generating.current = false;
        setBusy(false);
    } };
    const go = (v: string) => { setUnlocked(false); setPin(''); setPrivacyChange(undefined); setTargetId(undefined); setMemoNoteId(undefined); setView(v); setReminder(undefined); setSettingsSection(undefined); setOpenLetter(undefined); setMemoryText(undefined); setAiDraft([]); setSourceNote(undefined); setNotice(''); setSearch(''); };
    const pick = (done: (id: string) => void) => { uploadFor.current = done; upload.current?.click(); };
    const patchSettings = (patch: Partial<typeof data.settings>) => act(() => { changeLiving(d => Object.assign(d.settings, patch)); });
    const rows = data.items.filter(item => item.kind===view && (unlocked || !data.settings.privateKeepsakes || !item.link?.startsWith('anniversary:')) && (view==='gift'||!search||[item.title,item.note,item.tags].some(value=>value?.toLowerCase().includes(search.toLowerCase()))));
    const openSession = (s: LifeSession) => { setSessionId(s.id); go(s.status==='ended'?'history':'together'); };
    const newItem = (kind: LifeKind) => setEditing({ kind, title: '', note: '', date: selectedDate, status: 'open', owner: 'user', points: 0, repeat: 'none', priority: 'normal' });
    const form = (label: string, key: keyof LifeItem, type = 'text') => <label>{label}<input type={type} value={String(editing?.[key] ?? '')} onChange={e => setEditing(v => ({ ...v, [key]: type === 'number' ? Number(e.target.value) : e.target.value }))}/></label>;
    const verify = async () => {
        if (!loadStartupSettings().lockEnabled) {
            if (privacyChange !== false) throw Error('请先在 F 设置启用锁屏密码');
        } else if (!await verifyPhonePasscode(pin)) {
            throw Error('密码错误或暂时无法验证');
        }
        setPin('');
        if (privacyChange !== undefined) {
            const enabled = privacyChange;
            patchSettings({ privateKeepsakes: enabled });
            setPrivacyChange(undefined);
            setUnlocked(false);
            const { syncLivingNativeWidgets } = await import('@/lib/living-native-widget');
            syncLivingNativeWidgets(loadLiving(), enabled);
        } else setUnlocked(true);
    };
    const openLink = async (reference: LivingLink) => {
        if (reference.kind === 'song') {
            const track = (await loadAllTracks()).find(item => item.id === reference.id);
            if (!track || !music) throw Error('关联歌曲暂不可用');
            music.playTrack(track);
            onNavigate?.('music');
        } else if (reference.kind === 'chat') {
            const { hydrateChatStorage, loadChatSessions } = await import('@/lib/chat-storage');
            await hydrateChatStorage();
            if (!loadChatSessions().some(item => item.id === reference.id && !item.isGroup)) throw Error('关联聊天暂不可用');
            window.dispatchEvent(new CustomEvent('open-app', { detail: { appId: 'chat', sessionId: reference.id } }));
        } else if (reference.kind === 'chapter') {
            sessionStorage.setItem('float-living-chapter', JSON.stringify(reference));
            onNavigate?.('vnmode');
        } else if (reference.kind === 'memo') {
            go('memo');
            setMemoNoteId(reference.id);
        } else {
            if (!data.items.some(item => item.id === reference.id && item.kind === reference.kind)) throw Error('关联记录已删除');
            go(reference.kind);
            setTargetId(reference.id);
        }
    };
    useEffect(() => {
        if (targetId && !locked) document.getElementById('living-record-' + targetId)?.scrollIntoView({ block: 'center' });
    }, [targetId, locked]);
    const celebrate = (id:string,title:string,body:string,view:string,recordId:string) => {
        const key='achievement-'+id;
        if(loadLifeNotices().some(note=>note.id===key))return;
        postLifeNotice(key,title,body,{kind:'achievement',view,recordId});
        if(!currentLiving().settings.reducedCeremony)setCertificate({id:key,title,body});
    };
    const toggleTaskWithFeedback=(id:string)=>act(()=>{
        const before=currentLiving(), item=before.items.find(record=>record.id===id);
        if(!item)return;
        toggleLifeTask(id,selectedDate);
        const after=currentLiving(), next=after.items.find(record=>record.id===id);
        if(!next?.checks.includes(selectedDate))return;
        setToast('已完成今日事项');
        const ancestors=new Set<string>();
        let parent=item.parentId;
        while(parent&&!ancestors.has(parent)){
            ancestors.add(parent);
            const goal=after.items.find(record=>record.id===parent);
            if(!goal)break;
            if(goal.kind==='goal'&&livingGoalProgress(before,goal.id)<100&&livingGoalProgress(after,goal.id)===100)celebrate('goal-'+goal.id,'正中靶心',goal.title,'goal',goal.id);
            parent=goal.parentId;
        }
    });
    const openNotice=(notice:CustomAppNotification,showReminder=true)=>{
        const kind=notice.data?.kind, view=notice.data?.view, recordId=notice.data?.recordId;
        if(typeof view!=='string'||!['task','medicine','health','anniversary','wish','account','goal','history'].includes(view))return;
        if(kind==='reminder'&&showReminder){setReminder(notice);return;}
        if(kind!=='letter')readLifeNotice(notice.id);
        go(view);
        if(typeof recordId==='string'){
            if(kind==='letter')setOpenLetter(recordId);
            else if(view==='history')setSessionId(recordId);
            else setTargetId(recordId);
        }
    };
    const actionsFor = (kind: LifeKind) => ({
        create: () => newItem(kind), edit: setEditing, remove: (item: LifeItem) => setRemove(item.id),
        preview: setZoomImage, link: (item: LifeItem) => { if (item.reference) void run(() => openLink(item.reference!)); },
    });
    const onStage = view === 'together' && !!session && session.status !== 'ended';
    const pauseTogether = () => {
        if (!session) return;
        if (session.status === 'active') cancelLifeReply(session.id);
        act(() => changeLiving(d => {
            const current = d.sessions.find(item => item.id === session.id);
            if (!current || current.status === 'ended') return;
            const now = Date.now();
            if (current.status === 'active') {
                const end = Math.max(current.lastResume, Math.min(now, current.until ?? now));
                (current.intervals ||= []).push({ start: current.lastResume, end });
                current.elapsed = elapsedLife(current, end);
                current.pausedAt = now;
                current.status = 'paused';
                return;
            }
            if (isFocusRunning()) throw Error('专注仍在进行，请结束后恢复日常陪伴');
            if (current.until) current.until += Math.max(0, now - (current.pausedAt ?? now));
            current.lastResume = now;
            current.nextAt = now + current.interval * 60000;
            current.pausedAt = undefined;
            current.status = 'active';
        }));
    };
    const replyTogether = () => {
        if (session?.status === 'active') void run(() => replyLife(session.id));
    };
    const appendTogetherMessage = (message: Pick<LifeSession['messages'][number], 'text' | 'image' | 'audio'>) => {
        if (!session) return false;
        let added = false;
        act(() => changeLiving(d => {
            const current = d.sessions.find(item => item.id === session.id);
            if (current?.status !== 'active') return;
            current.messages.push({ id: lifeId(), role: 'user', at: new Date().toISOString(), ...message });
            added = true;
        }));
        if (added && session.sync === 'full')
            void syncLivingMessageChange(session.id).catch(error => setNotice(error.message));
        return added;
    };
    const updateReplyImages = (patch: Pick<Partial<LifeSession>, 'replyImages' | 'imageEvery'>) => {
        if (!session) return;
        act(() => changeLiving(d => {
            const current = d.sessions.find(item => item.id === session.id);
            if (current && current.status !== 'ended') Object.assign(current, patch);
        }));
    };
    const makeKeepsake = () => {
        if (session?.status !== 'active') return;
        void run(async () => {
            const prompt = await lifeAI(session.characterId, `为主题“${session.theme}”写一段适合送给用户的纪念图片提示词，只输出画面描述。`, session);
            const result = await generateImageFromConfiguredApi({ description: prompt, characterId: session.characterId, appId: 'custom_app:float.living', persistResult: false });
            if (!result) throw Error('请先在系统设置启用生图方案');
            const image = await saveThemeAssetFromBlob(result.blob, 'bg');
            changeLiving(d => d.sessions.find(item => item.id === session.id)?.messages.push({
                id: lifeId(), role: 'assistant', kind: 'keepsake', text: '把这一刻送给你。', image, at: new Date().toISOString()
            }));
            await syncLife(session.id);
        });
    };
    const showMessages = (current: LifeSession, compact: boolean) => current.messages.map(message => <article key={message.id}
        className={compact ? companionStyles.bubble : styles.bubble} data-role={message.role} data-voice={message.role === 'assistant' && !!(message.audio || message.voiceOnPlay) || undefined}>
        <small>{message.role === 'user' ? '我' : character?.name || 'TA'} · {new Date(message.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</small>
        {message.role === 'assistant' && (message.audio || message.voiceOnPlay) &&
            <LivingVoiceBubble id={message.audio} prepare={() => prepareLivingVoice(current.id, message.id)}/>}
        <p>{message.text}</p>
        {message.image && <button type="button" className={compact ? companionStyles.messageImage : undefined} aria-label="查看附图" onClick={() => setZoomImage(message.image)}><Asset id={message.image} alt="共度附图"/></button>}
        {message.role === 'user' && message.audio && <LivingVoiceBubble id={message.audio}/>}
        <details className={companionStyles.messageOptions}>
            <summary aria-label="消息操作">···</summary>
            {message.image && <button type="button" onClick={() => act(() => {
                addLifeItem({ kind: 'gift', title: current.theme, note: message.text, cover: message.image, date: formatIsoDate(new Date(message.at)), status: 'open', owner: message.role === 'user' ? 'user' : 'character', points: 0 });
                setToast('已收入珍藏');
            })}>放入礼物馆</button>}
            <button type="button" aria-pressed={!!message.favorite} onClick={() => act(() => changeLiving(d => {
                const item = d.sessions.find(item => item.id === current.id)?.messages.find(item => item.id === message.id);
                if (item) item.favorite = !item.favorite;
            }))}>{message.favorite ? '已收藏' : '收藏'}</button>
        </details>
    </article>);
    const editorialList = ['anniversary', 'gift', 'task', 'goal', 'wish'].includes(view);
    if (view === 'memo')
        return <Memo initialNoteId={memoNoteId} livingTheme={resolvedTheme} onClose={() => go('home')} onNotice={setNotice} onMakeLifeTasks={note => { go('task'); setSourceNote(note); }}/>;
    return <div className={styles.app} data-quiet-motion={!!data.settings.reducedCeremony} data-theme={resolvedTheme} data-view={view}>
 {!onStage && <header className={styles.header} inert={!!(editing||remove||zoomImage||reminder||certificate)}><button aria-label="返回" onClick={() => view === 'home' ? onClose() : go('home')}><ArrowLeft size={21}/></button><h1>{({anniversary:'OUR JOURNEY',gift:'THE COLLECTION',task:'DAILY NOTES',goal:'RIPPLE & AIM',health:'RHYTHM OF LIFE',wish:'THE WISH GARDEN',account:'JOINT ACCOUNT',history:'TIME RECEIPT',journal:'MOMENTS WITH YOU'} as Record<string,string>)[view] || titles[view] || '生活'}</h1><button aria-label="生活设置" onClick={() => go('settings')}><Settings2 size={21}/></button></header>}
 <div ref={scroll} className={onStage ? companionStyles.host : styles.scroll} inert={!!(editing||remove||zoomImage||reminder||certificate)}>{notice && !onStage && <div className={styles.notice} role="alert">{notice}</div>}
 {view==='home'&&<div className={styles.postboxEntry}><button aria-label="来信" onClick={()=>go('postbox')}><Mail size={16}/>{notifications.some(note=>!note.readAt)&&<i/>}</button></div>}
 {view==='postbox'&&<Postbox notices={notifications} readAll={()=>readLifeNotice()} open={openNotice}/>}
 {view === 'home' && <LivingDashboard data={livingPublicView(data)} now={clock} selectedDate={selectedDate} onDate={setDate} onOpen={go} onSession={openSession} onCalendar={()=>onNavigate?.('calendar')} onError={setNotice} onTaskToggle={toggleTaskWithFeedback}/>} 
 {!['home','journal','history','health','account','settings','postbox'].includes(view) && (!editorialList || locked) && <LivingPageHeading view={view} data={data} date={selectedDate} locked={locked}/>}
 {(locked || privacyChange !== undefined) && <form className={styles.form} onSubmit={event => {event.preventDefault(); void run(verify);}}>
    <label>F 锁屏密码<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={event => setPin(event.target.value)}/></label>
    <button className={styles.primary} disabled={busy}>{locked ? '解锁珍藏' : '确认隐私设置'}</button>
    {locked && !loadStartupSettings().lockEnabled && <button type="button" onClick={() => {go('settings');setPrivacyChange(false);}}>锁屏已关闭 · 解除珍藏锁</button>}
    {privacyChange !== undefined && <button type="button" onClick={() => {setPin('');setPrivacyChange(undefined);}}>取消</button>}
 </form>}
 {view === 'task' && sourceNote && <section className={styles.notice}>
   <p>用所选角色的模型整理《{sourceNote.title}》中的待办。确认后才会写入事项。</p>
   <button disabled={busy || !data.settings.characterId} onClick={() => void run(async () => {
     const output = await lifeAI(data.settings.characterId, '将这篇用户主动选择的手记拆成行动事项，仅返回 JSON 字符串数组。\n' + sourceNote.body.replace(/<[^>]+>/g, '').slice(0, 6000));
     const parsed: unknown = JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, ''));
     if (!Array.isArray(parsed) || !parsed.every(item => typeof item === 'string')) throw Error('没有收到有效的事项草稿');
     setAiGoal(undefined);
     setAiDraft(parsed.map(item => item.trim()).filter(Boolean).slice(0, 30));
   })}>生成事项草稿</button>
   <button onClick={() => {setSourceNote(undefined);setAiDraft([]);}}>取消整理</button>
 </section>}
 {aiDraft.length > 0 && <section className={styles.notice}><h3>待确认的任务草稿</h3>{aiDraft.map((title, index) => <label key={index}>事项 {index + 1}<input value={title} onChange={event => setAiDraft(previous => previous.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}/></label>)}<button onClick={() => act(() => { changeLiving(current => {
    if (aiGoal && !current.items.some(item => item.id === aiGoal && item.kind === 'goal')) throw Error('目标已删除，请重新选择');
    const createdAt = new Date().toISOString();
    current.items.push(...aiDraft.map(title=>title.trim()).filter(Boolean).map(title => ({ id: lifeId(), kind: 'task' as const, title, note: '', date: selectedDate, status: 'open' as const, points: 0, parentId: aiGoal, checks: [], createdAt, reference: sourceNote ? {kind:'memo' as const,id:sourceNote.id} : undefined })));
}); setAiDraft([]); setSourceNote(undefined); })}>确认加入任务</button><button onClick={() => setAiDraft([])}>放弃草稿</button></section>}
 {view === 'anniversary' && !locked && <Journey data={data} actions={actionsFor('anniversary')} log={item=>setEditing({kind:'space',title:selectedDate.slice(0,4)+' · '+item.title,note:'',date:selectedDate,parentId:item.id,link:'anniversary:'+item.id,status:'open',owner:'both',points:0})}/>}
 {view === 'gift' && !locked && <GiftGallery items={rows} actions={actionsFor('gift')} feature={item=>act(()=>changeLiving(current=>{for(const gift of current.items) if(gift.kind==='gift') gift.featured=gift.id===item.id;}))}/>}
 {view === 'task' && <TaskNotebook data={data} date={selectedDate} actions={actionsFor('task')} selectDate={setDate} toggle={item=>toggleTaskWithFeedback(item.id)}/>}
 {view === 'journal' && <CompanionJournal data={data} open={openSession} onAccount={()=>go('account')}/>}
 {['medicine','space'].includes(view)&&<>
    <div className={styles.actions}><button className={styles.primary} onClick={()=>newItem(view as LifeKind)}><Plus size={17}/>新增{titles[view]}</button></div>
    <input aria-label="搜索生活记录" placeholder="搜索名称、故事与分类" value={search} onChange={e=>setSearch(e.target.value)}/>
    {!rows.length&&<p className={styles.muted}>还没有记录。</p>}
    {rows.map(item=><article className={styles.row} key={item.id} id={'living-record-'+item.id}>
      {item.cover&&<button aria-label={'预览'+item.title} onClick={()=>setZoomImage(item.cover)}><Asset id={item.cover}/></button>}
      <div><strong>{item.title}</strong><small>{item.date}</small>{item.note&&<p style={{whiteSpace:'pre-wrap'}}>{item.note}</p>}
        {item.kind==='medicine'&&<button aria-pressed={item.checks.includes(selectedDate)} onClick={()=>act(()=>toggleLifeTask(item.id,selectedDate))}>{item.checks.includes(selectedDate)?'撤销确认':'确认用药记录'}</button>}
        {item.reference&&<button onClick={()=>void run(()=>openLink(item.reference!))}>打开关联记录</button>}
        <div className={styles.actions}><button onClick={()=>setEditing(item)}>编辑</button><button aria-label={'删除'+item.title} onClick={()=>setRemove(item.id)}><Trash2 size={15}/></button></div>
      </div>
    </article>)}
 </>}
 {view === 'wish' && <WishGarden data={data} busy={busy} letter={openLetter} onLetterClose={()=>setOpenLetter(undefined)} onRead={item=>readLifeNotice('letter-'+item.id)} actions={{
    ...actionsFor('wish'), account:()=>go('account'), world:()=>onNavigate?.('vnmode'),music:()=>onNavigate?.('music'),
    propose:()=>void run(async()=>{
        const text=await lifeAI(data.settings.characterId,'提出一个非强制的共同心愿，只返回 JSON 物件，字段为 title、note、points。');
        const result=JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g,''));
        if(typeof result.title!=='string'||!result.title.trim())throw Error('没有收到有效心愿');
        const wish=addLifeItem({kind:'wish',title:result.title.trim().slice(0,100),note:String(result.note||'').slice(0,3000),status:'pending',owner:'character',date:selectedDate,points:Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.floor(Number(result.points)||0)))});
        setOpenLetter(wish.id);
    }),
    decide:(item,accept)=>act(()=>changeLiving(current=>{const wish=current.items.find(row=>row.id===item.id);if(wish?.status==='pending')wish.status=accept?'open':'rejected';})),
    redeem:item=>setRemove('redeem:'+item.id),
    goal:item=>act(()=>{if(data.items.some(goal=>goal.link==='wish:'+item.id))throw Error('这个心愿已有关联目标');addLifeItem({kind:'goal',title:item.title,note:item.note,date:item.date,status:'open',points:0,cover:item.cover,link:'wish:'+item.id});}),
 }}/>}
 {view === 'account' && <JointAccount data={data} focus={livingFocusRecords().filter(record=>record.end&&['done','passed'].includes(record.status))} settle={id=>act(()=>settleLivingFocus(id))} open={entry=>{
    if(entry.id.startsWith('session:')){const record=data.sessions.find(item=>item.id===entry.id.slice(8));if(record){openSession(record);return;}}
    if(entry.id.startsWith('wish:')&&data.items.some(item=>item.id===entry.id.slice(5))){go('wish');setTargetId(entry.id.slice(5));return;}
    if(entry.id.startsWith('focus:')){const record=livingFocusRecords().find(item=>item.id===entry.id.slice(6));if(record){
        const app=loadInstalledCustomApps().find(item=>item.manifest.id==='doris.focus.companion'&&record.id.startsWith(item.id+':'));
        if(app){window.dispatchEvent(new CustomEvent('open-app',{detail:{appId:toCustomAppIconId(app.id)}}));return;}
    }}
    setNotice('这笔流水没有可打开的来源记录。');
 }}/>}
 {view === 'health' && <HealthBrief data={data} date={selectedDate} toggle={item=>act(()=>toggleLifeTask(item.id,selectedDate))} start={()=>act(()=>{startCurrentPeriod(selectedDate);setClock(Date.now());})} finish={()=>act(()=>{finishCurrentPeriod(selectedDate);setClock(Date.now());})} onMedicine={()=>go('medicine')} onConfig={enabled=>act(()=>{saveMenstrualConfig({...loadMenstrualConfig(),enabled});setClock(Date.now());})}/>}
 {view === 'goal' && <GrowthPage data={data} date={selectedDate} targetId={targetId} edit={setEditing} create={()=>newItem('goal')} remove={setRemove} openRecord={actionsFor('goal').link} savePlan={plan=>{
    changeLiving(current=>{
        if(current.items.some(item=>item.id===plan.stages[0]?.id))return;
        const createdAt=new Date().toISOString();
        const base={note:'',status:'open' as const,points:0,checks:[],createdAt};
        if(!plan.stages.every(stage=>stage.title.trim()&&stage.tasks.some(task=>task.trim())))throw Error('每个阶段都需要名称和至少一项事项');
        if(plan.goalId&&!current.items.some(item=>item.id===plan.goalId&&item.kind==='goal'))throw Error('原目标已不存在');
        const goalId=plan.goalId||plan.id;
        if(!plan.goalId)current.items.push({...base,id:goalId,kind:'goal',title:plan.title,date:plan.date});
        for(const stage of plan.stages){
            current.items.push({...base,id:stage.id,kind:'goal',title:stage.title.trim(),note:stage.reason,date:stage.date,parentId:goalId});
            current.items.push(...stage.tasks.map(task=>task.trim()).filter(Boolean).map(title=>({...base,id:lifeId(),kind:'task' as const,title,date:stage.date,parentId:stage.id})));
        }
    });
 }}/>}
 {view === 'together' && !onStage && <button onClick={()=>go('journal')}>往日时光 · 陪伴档案</button>}
 {view === 'together' && (!session || session.status === 'ended' ? <><h2>留一段时间，给彼此。</h2><form className={styles.form} onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); act(() => { const role = String(f.get('characterId')); if (!role)
        throw Error('先选择一个角色'); if (isFocusRunning())
        throw Error('专注陪伴正在进行，请先结束后再开启日常陪伴'); if (loadLiving().sessions.some(s => s.status !== 'ended'))
        throw Error('已有陪伴进行中'); const id = lifeId(), now = Date.now(), duration = Number(f.get('duration')); changeLiving(d => d.sessions.push({ id, characterId: role, theme: String(f.get('theme')), userTask: String(f.get('userTask')), roleTask: String(f.get('roleTask')), scene: String(f.get('scene')), sprite: String(f.get('sprite')), status: 'active', start: now, lastResume: now, elapsed: 0, until: duration ? now + duration * 60000 : undefined, mode: String(f.get('mode')) as LifeSession['mode'], voice: f.get('voice') === 'on', voiceEvery: Math.max(1,Math.min(20,Number(f.get('voiceEvery'))||1)), replyImages: f.get('replyImages') === 'on', imageEvery: Math.max(1, Math.min(20, Math.floor(Number(f.get('imageEvery')) || 3))), backgroundMessages: f.get('backgroundMessages') === 'on', interval: Number(f.get('interval')), sync: String(f.get('sync')) as LifeSession['sync'], messages: [], intervals: [], nextAt: now + Number(f.get('interval')) * 60000, rate: d.settings.rate, settled: false })); setSessionId(id); }); }}><label>陪伴角色<select name="characterId" defaultValue={data.settings.characterId}>{chars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>主题<input name="theme" required defaultValue="共度一个平静的下午"/></label><label>我正在做<input required name="userTask" placeholder="例如：整理房间"/></label><label>角色正在做<input required name="roleTask" placeholder="例如：读书"/></label><label>场景<select name="scene" value={sceneDraft} onChange={e=>setSceneDraft(e.target.value)}>{sceneDraft&&!loadVnScenes().some(s=>s.assetId===sceneDraft)&&<option value={sceneDraft}>自定义背景</option>}<option value="">纯色场景</option>{loadVnScenes().map(s => <option key={s.id} value={s.assetId}>{s.name}</option>)}</select><button type="button" onClick={()=>pick(setSceneDraft)}>上传独立背景</button></label><label>立绘<select name="sprite" value={spriteDraft} onChange={e=>setSpriteDraft(e.target.value)}>{spriteDraft&&!loadVnSprites().some(s=>s.assetId===spriteDraft)&&<option value={spriteDraft}>自定义立绘</option>}<option value="">不显示</option>{loadVnSprites().map(s => <option key={s.id} value={s.assetId}>{s.key}</option>)}</select><button type="button" onClick={()=>pick(setSpriteDraft)}>上传独立立绘</button></label><label>模式<select name="mode"><option value="silent">静默陪伴</option><option value="interactive">定期互动</option></select></label><label>消息间隔（分钟）<input type="number" min={1} max={180} name="interval" defaultValue={data.settings.interval}/></label><label>结束时间（分钟，0为不限时）<input name="duration" type="number" min={0} max={1440} defaultValue={0}/></label><label>聊天同步<select name="sync" defaultValue={data.settings.sync}><option value="summary">摘要同步</option><option value="full">完整同步</option><option value="none">独立记录</option></select></label><label><input name="voice" type="checkbox"/>开启角色语音（点击气泡后合成）</label><label>每几条角色回复显示一次语音气泡<input type="number" min={1} max={20} name="voiceEvery" defaultValue={data.settings.voiceEvery||1}/></label><label><input type="checkbox" name="replyImages"/>允许角色回复附上已有场景图</label><label>每几条角色回复可附图一次<input type="number" min={1} max={20} name="imageEvery" defaultValue={3}/></label><label><input type="checkbox" name="backgroundMessages" defaultChecked={data.settings.backgroundMessages===true}/>退到后台后继续定期互动（需要保持F运行）</label><p className={styles.muted}>离开页面仍计时；应用被系统关闭时不会假定后台消息已送达。暂停不计时，结束结算不依赖AI成功。</p><button className={styles.primary}>开始共度</button></form><h3>往日时光</h3>{data.sessions.filter(s => s.status === 'ended').slice().reverse().map(s => <button className={styles.row} key={s.id} onClick={() => { setSessionId(s.id); go('history'); }}>{s.theme} · {Math.floor(s.elapsed / 60000)}分钟</button>)}</> : null)}
 {view === 'history' && session && <TimeReceipt session={session} data={data} onAccount={()=>go('account')}/>}
 {onStage && session && <LivingCompanionStage key={session.id} session={session} now={clock} messages={showMessages(session, true)}
    onBack={() => go('home')} onPause={pauseTogether} onEnd={() => setRemove(`end:${session.id}`)} notice={notice}
    composer={<form className={companionStyles.send} onSubmit={event => {
        event.preventDefault();
        if (busy || !draft.trim() || !appendTogetherMessage({ text: draft.trim() })) return;
        setDraft('');
    }}>
        <input aria-label="陪伴消息" value={draft} onChange={event => setDraft(event.target.value)} placeholder="想和 TA 说些什么…" disabled={session.status === 'paused'}/>
        <button type="submit" aria-label="发送" title="发送" disabled={busy || session.status === 'paused' || !draft.trim()}><Send size={18}/></button>
        <button type="button" className={companionStyles.generate} aria-label="生成角色回复" title="生成角色回复" aria-busy={lifeIsBusy(session.id)}
            disabled={busy || lifeIsBusy(session.id) || session.status !== 'active'} onClick={replyTogether}>
            {lifeIsBusy(session.id) ? <Loader2 size={18} className={companionStyles.voiceLoading}/> : <Sparkles size={18}/>}
        </button>
    </form>}
    tools={<>
        <div className={styles.actions}>
            <button type="button" onClick={pauseTogether}>{session.status === 'paused' ? '继续陪伴' : '暂停'}</button>
            <button type="button" onClick={() => setRemove(`end:${session.id}`)}>结束并结算</button>
            {lifeIsBusy(session.id) && <button type="button" onClick={() => cancelLifeReply(session.id)}>停止当前回应</button>}
        </div>
        <div className={styles.actions} inert={session.status !== 'active'}>
            <button type="button" disabled={busy} onClick={() => pick(id => {
                appendTogetherMessage({ text: '分享一张图片', image: id });
            })}><ImagePlus size={16}/>发送图片</button>
            <LivingRecorder onSave={ref => {
                appendTogetherMessage({ text: '语音消息（原音留档，未自动转写）', audio: ref });
            }} onError={setNotice}/>
            <button type="button" disabled={busy || session.status !== 'active'} onClick={makeKeepsake}>制作纪念图片</button>
        </div>
        <label><input type="checkbox" checked={session.replyImages === true} onChange={event => updateReplyImages({ replyImages: event.target.checked })}/>允许角色回复附图</label>
        {session.replyImages && <label>每几条角色回复可附图一次
            <select value={session.imageEvery || 3} onChange={event => updateReplyImages({ imageEvery: Number(event.target.value) })}>
                {Array.from({ length: 20 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} 条</option>)}
            </select>
        </label>}
        <button type="button" onClick={() => void run(() => syncLife(session.id))}>重试同步</button>
        <button type="button" onClick={() => go('journal')}>往日时光 · 陪伴档案</button>
    </>}/>}
 {view === 'history' && session && <>
    {(session.scene || session.sprite) && <div className={styles.scene}>
        {session.scene && <Asset id={session.scene}/>}
        {session.sprite && <Asset id={session.sprite} className={styles.sprite}/>}
        <div><strong>{session.theme}</strong><p>{character?.name} · {Math.floor(elapsedLife(session, clock) / 60000)}分钟</p></div>
    </div>}
    <div className={styles.actions}>
        <button disabled={busy} onClick={() => void run(() => summarizeLife(session.id))}>生成／重试AI回顾</button>
        <button onClick={() => void run(() => syncLife(session.id))}>重试同步</button>
        <button onClick={() => setMemoryText(session.summary || '')}>存入角色记忆</button>
    </div>
    {session.error && <p className={styles.notice}>{session.error}</p>}
    {session.summary && <div className={styles.notice}>{session.summary}</div>}
    {memoryText !== undefined && <form className={styles.form} onSubmit={event => { event.preventDefault(); void run(async () => {
        await saveLivingMemory(session.id, memoryText);
        setMemoryText(undefined);
        setNotice('已保存到该角色的长期记忆');
    }); }}>
        <label>角色会在后续互动中使用这段文字<textarea required maxLength={6000} value={memoryText} onChange={event => setMemoryText(event.target.value)}/></label>
        <button className={styles.primary} type="submit">确认保存记忆</button>
        <button type="button" onClick={() => setMemoryText(undefined)}>取消</button>
    </form>}
    {showMessages(session, false)}
 </>}
 {view==='settings'&&!settingsSection&&<LivingSettingsIndex theme={data.settings.theme} open={section=>{setSettingsSection(section);scroll.current?.scrollTo({top:0});}}/>}
 {view==='settings'&&settingsSection&&<div className={styles.form}>
    <button onClick={()=>{setSettingsSection(undefined);setPin('');setPrivacyChange(undefined);scroll.current?.scrollTo({top:0});}}>返回设置</button>
    {(['appearance','anniversary','widgets','notices'] as LivingSettingsSection[]).includes(settingsSection)&&<LivingDisplaySettings section={settingsSection as 'appearance'|'anniversary'|'widgets'|'notices'} data={data} patch={patchSettings} pick={pick} onNotice={setNotice}/>}
    {(['calendar','notices','privacy','api'] as LivingSettingsSection[]).includes(settingsSection)&&<LivingPreferences section={settingsSection as 'calendar'|'notices'|'privacy'|'api'} settings={data.settings} patch={patchSettings} onPrivacy={enabled=>{setPin('');setPrivacyChange(enabled);scroll.current?.scrollTo({top:0});}}/>}
    {settingsSection==='appearance'&&<><label>外观<select value={data.settings.theme} onChange={e => patchSettings({ theme: e.target.value as 'light' | 'dark' | 'auto' })}><option value="auto">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></label><h3>首页卡片</h3>{data.settings.cards.map((card, i) => <div className={styles.notice} key={card.id}><label><input type="checkbox" checked={!card.hidden} onChange={() => act(() => { changeLiving(d => { d.settings.cards[i].hidden = !card.hidden; }); })}/>{titles[card.id]}</label><select aria-label={`${titles[card.id]}卡片尺寸`} value={card.size} onChange={e => act(() => { changeLiving(d => { d.settings.cards[i].size = e.target.value as typeof card.size; }); })}><option value="small">小</option><option value="medium">中</option><option value="large">大</option></select><button disabled={i === 0} onClick={() => act(() => { changeLiving(d => { [d.settings.cards[i - 1], d.settings.cards[i]] = [d.settings.cards[i], d.settings.cards[i - 1]]; }); })}>上移</button><button onClick={() => pick(id => act(() => { changeLiving(d => { d.settings.cards.find(c => c.id === card.id)!.cover = id; }); }))}>自定义封面</button>{card.cover && <button onClick={() => act(() => { changeLiving(d => { delete d.settings.cards.find(c => c.id === card.id)!.cover; }); })}>移除封面</button>}</div>)}</>}
    {settingsSection==='anniversary'&&<><label>相识日期<input type="date" value={data.settings.since} onChange={e => patchSettings({ since: e.target.value })}/></label></>}
    {settingsSection==='notices'&&<>
    <label><input type="checkbox" checked={data.settings.inAppReminders!==false} onChange={e=>patchSettings({inAppReminders:e.target.checked})}/>应用内提醒</label>
    <label><input type="checkbox" checked={!!data.settings.quietHoursEnabled} onChange={e=>patchSettings({quietHoursEnabled:e.target.checked,quietFrom:data.settings.quietFrom||'22:00',quietTo:data.settings.quietTo||'08:00'})}/>勿扰时段</label>
    {data.settings.quietHoursEnabled&&<><label>勿扰开始<input type="time" value={data.settings.quietFrom||'22:00'} onChange={e=>patchSettings({quietFrom:e.target.value})}/></label><label>勿扰结束<input type="time" value={data.settings.quietTo||'08:00'} onChange={e=>patchSettings({quietTo:e.target.value})}/></label></>}
    <label><input type="checkbox" checked={!!data.settings.privateNotificationPreview} onChange={e=>patchSettings({privateNotificationPreview:e.target.checked})}/>隐藏通知预览内容</label>
    <label><input type="checkbox" checked={!!data.settings.reducedCeremony} onChange={e=>patchSettings({reducedCeremony:e.target.checked})}/>跳过纪念弹窗</label>
 <label>默认角色<select value={data.settings.characterId} onChange={e => patchSettings({ characterId: e.target.value })}><option value="">请选择</option>{chars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><button onClick={() => data.settings.reminders ? patchSettings({reminders:false}) : void run(() => enableLivingReminders())}>{data.settings.reminders?'关闭生活通知':'启用到期与后台消息通知'}</button><p className={styles.muted}>沿用F后台计时与安卓系统通知通道；进程关闭后不保证消息生成或送达。</p></>}
    {settingsSection==='account'&&<><label>每分钟时光币<input type="number" min={0} max={100} value={data.settings.rate} onChange={e => patchSettings({ rate: Math.max(0, Math.min(100, Number(e.target.value))) })}/></label><label>专注每分钟时光币<input type="number" min={0} max={100} value={data.settings.focusRate} onChange={e => patchSettings({ focusRate: Math.max(0, Math.min(100, Number(e.target.value))) })}/></label></>}
    {settingsSection==='memory'&&<><label>默认同步<select value={data.settings.sync} onChange={e => patchSettings({ sync: e.target.value as LifeSession['sync'] })}><option value="summary">摘要同步</option><option value="full">完整同步</option><option value="none">独立记录</option></select></label></>}
    {settingsSection==='privacy'&&<><label><input type="checkbox" checked={data.settings.healthAI} onChange={e=>patchSettings({healthAI:e.target.checked})}/>允许我主动请求角色整理当前用药说明</label><p className={styles.muted}>默认关闭；不自动向角色提供全部健康历史，不生成诊断或用药剂量。</p></>}
    {settingsSection==='api'&&<><h3>系统API方案</h3>{[['float.living', '陪伴文字／图片理解'], ['float.living.summary', '陪伴总结']].map(([id, label]) => <label key={id}>{label}<select value={loadBindingConfig().appDefaults?.[`custom_app:${id}`]?.apiConfigId || ''} onChange={e => act(() => { const binding = loadBindingConfig(); saveBindingConfig({ ...binding, appDefaults: { ...binding.appDefaults, [`custom_app:${id}`]: { ...binding.appDefaults?.[`custom_app:${id}`], apiConfigId: e.target.value || undefined } } }); setClock(Date.now()); })}><option value="">继承系统／角色绑定</option>{loadApiConfigs().map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}</>}
    {settingsSection==='data'&&<DataManagement onNotice={setNotice}/>}
 </div>}

 </div>
 <input ref={upload} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f)
        void run(async () => { const id = await saveThemeAssetFromBlob(f, 'bg'); uploadFor.current(id); }); }}/>
 {toast&&<LifeToast message={toast} close={()=>setToast('')}/>}
 {reminder&&!editing&&!remove&&<LifePaperReminder notice={reminder} close={()=>setReminder(undefined)} open={()=>openNotice(reminder,false)} snooze={()=>{const key=reminder.data?.key;if(typeof key==='string')act(()=>changeLiving(current=>{current.snoozedNotices={...current.snoozedNotices,[key]:Date.now()+10*60000};}));setReminder(undefined);setToast('10 分钟后再次提醒');}}/>}
 {certificate&&!editing&&!remove&&<LifeCertificate title={certificate.title} body={certificate.body} close={()=>setCertificate(undefined)} save={()=>{act(()=>{if(!currentLiving().items.some(item=>item.link===certificate.id))addLifeItem({kind:'space',title:certificate.title,note:certificate.body,link:certificate.id,date:today(),status:'done',points:0});});setToast('已收进生活空间');setCertificate(undefined);}}/>}
 {editing && <section className={styles.modal} data-sheet role="dialog" aria-modal="true" aria-label="编辑生活记录" onKeyDown={event=>{if(event.key==='Escape')setEditing(null);}}><header className={styles.header}><button onClick={() => setEditing(null)}>取消</button><h1>{editing.id ? '编辑' : '新增'}{titles[editing.kind || 'task']}</h1></header><form className={`${styles.scroll} ${styles.form}`} onSubmit={e => { e.preventDefault(); act(() => { assertLivingParent(data,editing.id,editing.parentId);if (!editing.title?.trim())
        throw Error('请填写名称'); if (editing.kind === 'wish' && editing.status === 'done' && !data.items.some(i => i.id === editing.id && i.status === 'done'))
        throw Error('请通过“兑现心愿”确认并扣款'); if (!editing.date || !/^\d{4}-\d{2}-\d{2}$/.test(editing.date))
        throw Error('请选择日期'); const value = { ...editing, title: editing.title.trim(), status: editing.kind === 'wish' && editing.owner === 'character' && editing.status === 'open' ? 'pending' : editing.status || 'open', points: Math.max(0, Math.floor(Number(editing.points) || 0)) } as LifeItem; const original=data.items.find(i=>i.id===editing.id);if(original?.kind==='wish'&&data.ledger.some(t=>t.id===`wish:${original.id}`)){value.points=original.points;value.status=original.status;value.owner=original.owner;}
        if (editing.id)
        changeLiving(d => { const index = d.items.findIndex(i => i.id === editing.id); if (index < 0)
            throw Error('记录已不存在'); d.items[index] = { ...d.items[index], ...value }; });
    else
        addLifeItem(value); setEditing(null);
    setToast(value.kind==='gift'?'已收入珍藏':'已保存');
    if (editing.id && value.kind==='goal' && value.status==='done' && original?.status!=='done') celebrate('goal-'+editing.id,'正中靶心',value.title,'goal',editing.id);
    if (value.link?.startsWith('anniversary:')) celebrate('arrival-'+value.link.slice(12)+'-'+value.date,'旅程抵达','已写下这次纪念','anniversary',value.link.slice(12)); }); }}>{notice && <div className={styles.notice} role="alert">{notice}</div>}{form('名称', 'title')}{form('日期／截止日期', 'date', 'date')}<label>故事／说明<textarea value={editing.note || ''} onChange={e => setEditing(v => ({ ...v, note: e.target.value }))}/></label>{form('分类与标签', 'tags')}{editing.kind==='gift'&&<>{form('赠送者','from')}{form('接收者','to')}<label>礼物来源<select value={editing.giftType||'real'} onChange={e=>setEditing(v=>({...v,giftType:e.target.value as LifeItem['giftType']}))}><option value="real">现实礼物</option><option value="virtual">虚拟礼物</option><option value="world">世界物品</option></select></label></>}<button type="button" disabled={busy || !data.settings.characterId || (editing.kind==='medicine'&&!data.settings.healthAI)} onClick={() => void run(async () => { const note = await lifeAI(data.settings.characterId, `为${titles[editing.kind || 'task']}“${editing.title}”写一段${editing.kind === 'anniversary' ? '祝福或信件' : '简短故事或建议'}，不虚构已经发生的事。用户说明：${editing.note || ''}`); setEditing(v => v ? ({ ...v, note }) : null); })}>角色帮我写（保存前可修改）</button><label>归属<select value={editing.owner || 'user'} onChange={e => setEditing(v => ({ ...v, owner: e.target.value as LifeItem['owner'] }))}><option value="user">我的</option><option value="character">角色的</option><option value="both">共同</option></select></label>{editing.kind === 'wish' && <><label>实现条件<select value={editing.condition||'points'} onChange={e=>setEditing(value=>({...value,condition:e.target.value as LifeItem['condition']}))}><option value="points">时光币</option><option value="date">到约定日期</option><option value="task">完成共同事项</option><option value="none">无条件</option></select></label>{(!editing.condition||editing.condition==='points')&&form('所需时光币','points','number')}{editing.condition==='task'&&<label>关联事项<select required value={editing.conditionTaskId||''} onChange={e=>setEditing(value=>({...value,conditionTaskId:e.target.value}))}><option value="">选择事项</option>{data.items.filter(item=>item.kind==='task'&&(!item.repeat||item.repeat==='none')).map(item=><option value={item.id} key={item.id}>{item.title}</option>)}</select></label>}</>}{['task', 'medicine', 'anniversary'].includes(editing.kind || '') && <label>重复<select value={editing.repeat || 'none'} onChange={e => setEditing(v => ({ ...v, repeat: e.target.value as LifeItem['repeat'] }))}><option value="none">不重复</option><option value="daily">每天</option><option value="weekly">每周</option><option value="yearly">每年</option></select></label>}{['task','goal'].includes(editing.kind||'') && <><label>关联目标／上级任务<select value={editing.parentId || ''} onChange={e => setEditing(v => ({ ...v, parentId: e.target.value || undefined }))}><option value="">独立任务</option>{data.items.filter(i => (i.kind === 'goal'||(editing.kind==='task'&&i.kind==='task'))&&i.id!==editing.id).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></label><label>优先级<select value={editing.priority || 'normal'} onChange={e => setEditing(v => ({ ...v, priority: e.target.value as LifeItem['priority'] }))}><option value="low">低</option><option value="normal">普通</option><option value="high">高</option></select></label></>}{editing.kind==='goal'&&<label>目标复盘<textarea value={editing.review||''} onChange={e=>setEditing(v=>({...v,review:e.target.value}))}/></label>}{['task','medicine','anniversary'].includes(editing.kind || '') && form('单项提醒时间（可选）', 'remindAt', 'time')}
 <LivingLinksField items={unlocked ? data.items : livingPublicView(data).items} item={editing} onChange={reference=>setEditing(value=>value ? {...value, reference} : null)}/>
 {form('关联说明', 'link')}<button type="button" disabled={busy||!editing.title?.trim()} onClick={()=>void run(async()=>{const result=await generateImageFromConfiguredApi({description:`为生活珍藏“${editing.title}”制作封面。${editing.note||''}`,characterId:data.settings.characterId||undefined,appId:'custom_app:float.living',persistResult:false});if(!result)throw Error('请先启用系统生图方案');const cover=await saveThemeAssetFromBlob(result.blob,'bg');setEditing(v=>v?{...v,cover}:null);})}>生成封面（预览后保存）</button><button type="button" onClick={() => pick(id => setEditing(v => v ? ({ ...v, cover: id }) : null))}>选择封面照片</button>{editing.cover && <Asset id={editing.cover}/>}<label>状态<select value={editing.status || 'open'} onChange={e => setEditing(v => ({ ...v, status: e.target.value as LifeItem['status'] }))}><option value="open">进行中</option>{editing.kind === 'wish' && <option value="pending">等待确认</option>}<option value="done">已完成</option><option value="archived">归档</option></select></label><button className={styles.primary}>保存</button></form></section>}
 {remove && <section className={styles.modal} data-sheet role="dialog" aria-modal="true" aria-label="确认操作" onKeyDown={event=>{if(event.key==='Escape')setRemove(undefined);}}><div className={styles.scroll}><h2>确认操作</h2>{notice && <p role="alert">{notice}</p>}<p>{remove.startsWith('redeem:') ? '将心愿标记为已实现。若条件为时光币，只会扣款一次。' : remove.startsWith('end:') ? '结束陪伴并结算有效时长，原始互动记录会保留。' : '删除这条记录？关联的媒体原图和其他记录会保留。'}</p><div className={styles.actions}><button className={styles.primary} disabled={busy && !remove.startsWith('end:')} onClick={() => { if (remove.startsWith('end:')) {
        const id = remove.slice(4);
        void finishLife(id).then(() => { setSessionId(id); go('history'); setRemove(undefined);setToast('时光收据已入档'); }).catch(e => setNotice(e.message));
    }
    else
        act(() => { if (remove.startsWith('redeem:'))
            {
                const id=remove.slice(7);const item=currentLiving().items.find(record=>record.id===id);
                redeemLife(id);
                if(item)celebrate('wish-'+id,'心愿盛放',item.title,'wish',id);
            }
        else
            changeLiving(d => { d.items = d.items.filter(i => i.id !== remove); d.items.forEach(i => { if (i.parentId === remove)
                delete i.parentId; }); }); setRemove(undefined); }); }}>{remove.startsWith('redeem:')?'确认兑现':remove.startsWith('end:')?'确认结束':'删除记录'}</button><button onClick={() => setRemove(undefined)}>取消</button></div></div></section>}
 {zoomImage && <section className={styles.modal}><header className={styles.header}><button onClick={() => setZoomImage(undefined)}>关闭预览</button><button onClick={() => void run(async () => { const url = await getThemeAssetDataUrl(zoomImage); if (url) {
        const a = document.createElement('a');
        a.href = url;
        a.download = '生活珍藏.png';
        a.click();
    } })}>保存图片</button></header><div className={styles.scroll}><label>图片缩放<input type="range" min={1} max={3} step={.1} value={previewScale} onChange={e => setPreviewScale(Number(e.target.value))}/></label><div style={{ width: `${previewScale * 100}%` }}><Asset id={zoomImage}/></div></div></section>}
 </div>;
}
