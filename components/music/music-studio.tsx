"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, AudioLines, ChevronDown, Disc3, LockKeyhole, PenLine, Plus, SlidersHorizontal } from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import { draftStudioLyrics, generateStudioTake, newStudioProject, studioMusicConfigs, studioMusicPrompt } from "@/lib/music-studio";
import { getAudioBlob, loadStudioProjects, releaseStudioTake, removeStudioTake, saveStudioDraft, saveStudioSuggestion, saveStudioTake, type MusicTrack } from "@/lib/music-storage";
import { STUDIO_LYRICS_LIMIT, STUDIO_MODEL, STUDIO_PROMPT_LIMIT, type StudioProject, type StudioRegion, type StudioTake } from "@/lib/music-studio-types";
import styles from "./music-studio.module.css";

type Edit = "title" | "characterId" | "brief" | "lyrics" | "arrangement" | "vocal";
type SectionId = "lyrics" | "arrangement" | "generation" | "archive";

const sections = [
    { id: "lyrics", title: "歌词手稿", subtitle: "Lyrics & stories", icon: PenLine },
    { id: "arrangement", title: "作曲与编曲", subtitle: "Composition & arrangement", icon: SlidersHorizontal },
    { id: "generation", title: "声音与演唱", subtitle: "Voice & vocal", icon: AudioLines },
    { id: "archive", title: "作品档案", subtitle: "Discography", icon: Disc3 },
] as const;

export default function MusicStudio({ tracks, playing, onPause, onLibrary }: {
    tracks: MusicTrack[];
    playing: boolean;
    onPause: () => void;
    onLibrary: () => void;
}) {
    const [projects, setProjects] = useState<StudioProject[]>([]);
    const [projectId, setProjectId] = useState("");
    const [takeId, setTakeId] = useState("");
    const [section, setSection] = useState<SectionId | null>("lyrics");
    const [ready, setReady] = useState(false);
    const [job, setJob] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [apiKey, setApiKey] = useState("");
    const [region, setRegion] = useState<StudioRegion>("cn");
    const [configId, setConfigId] = useState("");
    const [unsaved, setUnsaved] = useState<{ project: StudioProject; take: StudioTake; blob: Blob } | null>(null);
    const [audioUrl, setAudioUrl] = useState("");
    const [audioError, setAudioError] = useState("");
    const [suggestionIndex, setSuggestionIndex] = useState<number | null>(null);
    const [characters] = useState(loadCharacters);
    const [configs] = useState(studioMusicConfigs);
    const activeJob = useRef<AbortController | null>(null);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingEdits = useRef<{ project: StudioProject; values: Partial<Record<Edit, string>> } | null>(null);
    const saving = useRef(Promise.resolve());
    const audio = useRef<HTMLAudioElement>(null);
    const preview = useRef<HTMLDivElement>(null);

    const project = projects.find(item => item.id === projectId);
    const take = project?.takes.find(item => item.id === takeId) ?? project?.takes.at(-1);
    const published = !!take && tracks.some(track => track.id === take.id);
    const collaborator = characters.find(character => character.id === project?.characterId);
    const matchingSuggestions = project?.suggestions.filter(item => item.characterId === project.characterId) ?? [];
    const suggestion = matchingSuggestions[suggestionIndex ?? matchingSuggestions.length - 1];
    const config = configs.find(item => item.id === configId);
    const audioId = take?.id;

    useEffect(() => {
        let active = true;
        loadStudioProjects().then(saved => {
            if (!active) return;
            const drafts = saved.length ? saved : [newStudioProject()];
            setProjects(drafts);
            setProjectId(drafts[0].id);
            setReady(true);
        }).catch(reason => { if (active) setError(reason.message || "无法打开作品档案。"); });
        return () => {
            active = false;
            activeJob.current?.abort();
            void flushDraft().catch(() => {});
        };
    }, []);

    useEffect(() => {
        setAudioUrl("");
        setAudioError("");
        if (!audioId) return;
        let active = true;
        let url = "";
        getAudioBlob(audioId).then(blob => {
            if (!active) return;
            if (!blob) {
                setAudioError("这次录音的本地音频已不存在。");
                return;
            }
            url = URL.createObjectURL(blob);
            setAudioUrl(url);
        }).catch(() => { if (active) setAudioError("无法读取本地音频。"); });
        return () => {
            active = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [audioId]);

    useEffect(() => {
        if (playing) audio.current?.pause();
    }, [playing]);

    function flushDraft() {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = null;
        const pending = pendingEdits.current;
        if (pending) {
            pendingEdits.current = null;
            saving.current = saving.current.catch(() => {}).then(() => saveStudioDraft(pending.project, pending.values)).catch(reason => {
                const latest = pendingEdits.current;
                if (!latest || latest.project.id === pending.project.id) {
                    pendingEdits.current = { project: pending.project, values: { ...pending.values, ...latest?.values } };
                }
                throw reason;
            });
        }
        return saving.current;
    }

    function edit(field: Edit, value: string) {
        if (!project) return;
        const next = { ...project, [field]: value };
        setProjects(current => current.map(item => item.id === project.id ? next : item));
        pendingEdits.current = { project: next, values: { ...pendingEdits.current?.values, [field]: value } };
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
            void flushDraft().catch(() => setError("草稿保存失败。请检查本地存储后再试。"));
        }, 300);
    }

    async function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
        if (activeJob.current) return;
        const controller = new AbortController();
        activeJob.current = controller;
        setJob(label);
        setError("");
        setMessage("");
        try {
            await flushDraft();
            if (!controller.signal.aborted) await task(controller.signal);
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "操作未完成，请重试。");
        } finally {
            activeJob.current = null;
            if (!controller.signal.aborted) setJob("");
        }
    }

    function selectProject(id: string) {
        setProjectId(id);
        setTakeId("");
        setSuggestionIndex(null);
        setSection("lyrics");
    }

    function addProject() {
        void run("新建手稿", async () => {
            const fresh = newStudioProject();
            await saveStudioDraft(fresh, {});
            setProjects(current => [fresh, ...current]);
            selectProject(fresh.id);
        });
    }

    function coWrite() {
        if (!project || !collaborator) return;
        void run("角色正在写词", async signal => {
            const lyrics = await draftStudioLyrics(project, signal);
            if (signal.aborted) return;
            await saveStudioSuggestion(project, lyrics);
            setProjects(await loadStudioProjects());
            setSuggestionIndex(null);
            setMessage(`${collaborator.name}写了一版手稿。`);
        });
    }

    function generate() {
        if (!project) return;
        const key = config?.apiKey || apiKey;
        if (!key.trim()) { setError("请选择系统中的 MiniMax 配置，或填写音乐生成 Key。"); return; }
        if (!project.lyrics.trim()) { setError("请先写好歌词。"); return; }
        if (studioMusicPrompt(project).length > STUDIO_PROMPT_LIMIT) { setError("编曲与演唱描述合计最多 2000 字符。"); return; }
        void run("正在生成带演唱的歌曲", async signal => {
            const { take: generated, audio: blob } = await generateStudioTake(project, key, config?.region ?? region, signal);
            const generatedTake = { ...generated, artist: collaborator ? `我 · ${collaborator.name}` : "我" };
            const recording = { project, take: generatedTake, blob };
            if (!signal.aborted) setUnsaved(recording);
            await storeRecording(recording, signal);
        });
    }

    async function storeRecording(recording: NonNullable<typeof unsaved>, signal: AbortSignal) {
        try {
            await saveStudioTake(recording.project, recording.take, recording.blob);
        } catch {
            throw new Error("录音已生成，但写入本机失败。请检查剩余空间并重试保存。");
        }
        if (signal.aborted) return;
        setUnsaved(null);
        setProjects(await loadStudioProjects());
        setTakeId(recording.take.id);
        setSection("archive");
        setMessage("录音已保存，可以试听。");
        requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "nearest" }));
    }

    function publish() {
        if (!project || !take) return;
        void run("正在私人发行", async () => {
            await releaseStudioTake(project, take.id, audio.current?.duration ?? 0);
            window.dispatchEvent(new Event("music-library-updated"));
            setProjects(await loadStudioProjects());
            setMessage("已收入本地音乐库。");
        });
    }

    function removeTake() {
        if (!project || !take || !window.confirm("从作品档案移除这次录音？")) return;
        void run("正在移除录音", async () => {
            await removeStudioTake(project, take.id);
            setProjects(await loadStudioProjects());
            setTakeId("");
        });
    }

    const state = published ? "已发行" : job === "正在生成带演唱的歌曲" ? "制作中" : take ? "可试听" : "构思中";
    const content: Record<SectionId, ReactNode> = project ? {
        lyrics: <>
            <label>作品名称<input maxLength={100} value={project.title} placeholder="给这首歌取个名字" onChange={event => edit("title", event.target.value)} /></label>
            <label>共写搭档<select value={project.characterId} onChange={event => { edit("characterId", event.target.value); setSuggestionIndex(null); }}>
                <option value="">{characters.length ? "选择一个角色" : "暂无角色，仍可手动写词"}</option>
                {project.characterId && !collaborator && <option value={project.characterId}>角色已移除</option>}
                {characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
            </select></label>
            <label>创作灵感<textarea rows={2} maxLength={1200} value={project.brief} placeholder="一段回忆、一句对白，或想写给彼此的话" onChange={event => edit("brief", event.target.value)} /></label>
            <button type="button" className={styles.secondary} disabled={!collaborator || !(project.brief.trim() || project.lyrics.trim() || project.title.trim())} onClick={coWrite}><PenLine size={15} />和角色一起写</button>
            {suggestion && <div className={styles.suggestion}>
                <div className={styles.row}>
                    <strong>{collaborator?.name || "角色"}的手稿</strong>
                    {matchingSuggestions.length > 1 && <select aria-label="选择角色手稿版本" value={suggestionIndex ?? matchingSuggestions.length - 1} onChange={event => setSuggestionIndex(Number(event.target.value))}>
                        {matchingSuggestions.map((_, index) => <option key={index} value={index}>版本 {index + 1}</option>)}
                    </select>}
                </div>
                <pre>{suggestion.lyrics}</pre>
                <button type="button" className={styles.secondary} onClick={() => edit("lyrics", suggestion.lyrics)}>采用这版歌词</button>
            </div>}
            <label>歌词<textarea rows={6} maxLength={STUDIO_LYRICS_LIMIT} value={project.lyrics} placeholder={"[Verse]\n写下第一句…\n\n[Chorus]"} onChange={event => edit("lyrics", event.target.value)} /><small>{project.lyrics.length} / {STUDIO_LYRICS_LIMIT}</small></label>
            <button type="button" className={styles.secondary} onClick={() => setSection("arrangement")}>下一步 · 编曲 <ArrowDownRight size={15}/></button>
        </>,
        arrangement: <>
            <label>音乐描述<textarea rows={4} maxLength={1500} value={project.arrangement} placeholder="例如：慢速独立民谣，木吉他和大提琴，留白的主歌，副歌渐强" onChange={event => edit("arrangement", event.target.value)} /></label>
            <button type="button" className={styles.secondary} onClick={() => setSection("generation")}>下一步 · 演唱 <ArrowDownRight size={15}/></button>
        </>,
        generation: <>
            <label>演唱风格<textarea rows={3} maxLength={480} value={project.vocal} placeholder="例如：温柔低声部，亲近的气声，副歌自然抬高" onChange={event => edit("vocal", event.target.value)} /></label>
            {configs.length > 0 && <label>MiniMax 配置<select value={configId} onChange={event => setConfigId(event.target.value)}>
                <option value="">使用临时 Key</option>
                {configs.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select></label>}
            {!config && <>
                <label>API 地区<select value={region} onChange={event => setRegion(event.target.value === "global" ? "global" : "cn")}><option value="cn">国内版</option><option value="global">国际版</option></select></label>
                <label>MiniMax API Key<input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="off" spellCheck={false} placeholder="仅用于本次打开创作室" /></label>
            </>}
            <p className={styles.help}>{STUDIO_MODEL} · 生成会将歌词、编曲和演唱描述发送给 MiniMax，可能消耗账户额度。</p>
            {unsaved
                ? <button type="button" className={styles.primary} onClick={() => void run("正在保存录音", signal => storeRecording(unsaved, signal))}>重试保存录音</button>
                : <button type="button" className={styles.primary} onClick={generate}><AudioLines size={17} />生成带演唱的歌曲</button>}
        </>,
        archive: take ? <div className={styles.fields} ref={preview}>
            <label>试听版本<select value={take.id} onChange={event => { setTakeId(event.target.value); setMessage(""); }}>
                {project.takes.map((item, index) => <option key={item.id} value={item.id}>录音 {index + 1}{tracks.some(track => track.id === item.id) ? " · 已发行" : ""}</option>)}
            </select></label>
            {audioUrl && <audio ref={audio} key={audioId} aria-label="试听作品" controls preload="metadata" src={audioUrl} onPlay={onPause} onError={() => setAudioError("设备无法播放这份音频。")} />}
            {audioError && <p className={styles.help} role="alert">{audioError}</p>}
            <details className={styles.takeDetails}><summary>录音使用的歌词与编曲</summary><pre>{take.lyrics}</pre><p>{take.prompt}</p></details>
            {published
                ? <button type="button" className={styles.primary} onClick={onLibrary}>前往本地音乐 <ArrowUpRight size={17}/></button>
                : <><p className={styles.help}>私人发行将这次录音收入本地音乐库。{!project.title.trim() && "请先在歌词手稿中填写作品名称。"}</p>
                    <button type="button" className={styles.primary} disabled={!audioUrl || !!audioError || !project.title.trim()} onClick={publish}><LockKeyhole size={16} />私人发行</button></>}
            {!published && <button type="button" className={styles.secondary} onClick={removeTake}>移除这次录音</button>}
        </div> : <p className={styles.help}>生成歌曲后，可以在这里试听和私人发行。</p>,
    } : { lyrics: null, arrangement: null, generation: null, archive: null };

    return <main className={styles.studio} aria-label="私人创作室">
        <div className={styles.inner}>
            <header className={styles.heading}>
                <span>PRIVATE RECORDS</span>
                <h1>创作室<span>.</span></h1>
            </header>
            <div className={styles.art} data-state={state} aria-hidden="true">
                <div className={styles.disc} />
                <div className={styles.sleeve}><span>PRIVATE RECORDS</span><div className={styles.print}><i /></div><span>FLOAT STUDIO</span></div>
            </div>
            {ready && project && <>
                <div className={styles.project}>
                    <div><h2>{project.title.trim() || "我们的第一张唱片"}</h2><p><i />{state}{collaborator ? ` · 我和${collaborator.name}` : ""}</p></div>
                    <button type="button" className={styles.add} aria-label="新建作品" title="新建作品" onClick={addProject} disabled={!!job || !!unsaved}><Plus size={20}/></button>
                </div>
                {projects.length > 1 && <label className={styles.projectPicker}>切换作品<select value={projectId} disabled={!!job || !!unsaved} onChange={event => { const id = event.target.value; void run("正在打开", async () => selectProject(id)); }}>
                    {projects.map((item, index) => <option key={item.id} value={item.id}>{item.title.trim() || `未命名手稿 ${projects.length - index}`}</option>)}
                </select></label>}
            </>}
            <div className={styles.status} aria-live="polite">
                {job && <p role="status">{job}…</p>}
                {message && <p>{message}</p>}
                {error && <p role="alert">{error}</p>}
            </div>
            {ready && sections.map(({ id, title, subtitle, icon: Icon }) => <section key={id} className={styles.section}>
                <button type="button" className={styles.sectionToggle} aria-expanded={section === id} aria-controls={`studio-${id}`} onClick={() => { setSection(section === id ? null : id); setError(""); setMessage(""); }}>
                    <Icon size={20} strokeWidth={1.6}/><span><strong>{title}</strong><small>{subtitle}</small></span><ChevronDown size={17}/>
                </button>
                {section === id && <fieldset id={`studio-${id}`} className={styles.fields} disabled={!!job}>{content[id]}</fieldset>}
            </section>)}
            {!ready && !error && <p role="status" className={styles.help}>正在打开作品档案…</p>}
        </div>
    </main>;
}
