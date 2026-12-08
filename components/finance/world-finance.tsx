"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, ChevronRight, ImagePlus, Plus, Sparkles } from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import { marketDay } from "@/lib/finance-market";
import { draftCompanyImpact, draftCompanyProfile } from "@/lib/world-company-ai";
import { fileToCompressedDataUrl } from "@/lib/music-bg";
import {
    activityEventDay, COMPANY_EVENT_TYPES, companyEventKey, companyEventDue, companySnapshot,
    type CompanyImpact, type CompanyProfile, type WorldCompany,
} from "@/lib/world-company";
import {
    COMPANY_UPDATED, loadWorldCompanies, recordCompanyEvent, saveCompanyCover, saveWorldCompany, setCompanyEventVoided,
} from "@/lib/world-company-storage";
import { loadWorldActivities, loadWorldData, WORLD_EVENT, worldTime } from "@/lib/world-storage";
import type { WorldDefinition } from "@/lib/world-types";
import { FinanceCandleChart, FinanceSheet } from "./finance-ui";
import styles from "./finance.module.css";

export type EnterpriseFocus = { worldId: string; characterId: string; id?: string };

const coverDefault = "/images/finance/world-headquarters.jpg";
const formatNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const wan = (value: number) => `${formatNumber.format(value)} 万`;
const price = (value: number) => `¥${value.toFixed(2)}`;
const percent = (value: number | null) => value === null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const dateOf = (world: WorldDefinition) => marketDay(worldTime(world).getTime());

export default function WorldFinance({ mode, focus, onMarket, onCompany, onWorld }: {
    mode: "market" | "enterprise";
    focus: EnterpriseFocus | null;
    onMarket: (selection: EnterpriseFocus) => void;
    onCompany: (company: EnterpriseFocus) => void;
    onWorld: () => void;
}) {
    const [worldData, setWorldData] = useState(loadWorldData);
    const [worldChoice, setWorldChoice] = useState(focus?.worldId ?? worldData.prefs.lastWorldId);
    const [roleChoice, setRoleChoice] = useState(focus?.characterId);
    const [companyChoice, setCompanyChoice] = useState(focus?.id);
    const [, setRevision] = useState(0);
    const [editor, setEditor] = useState<"profile" | "new" | "event" | null>(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const coverInput = useRef<HTMLInputElement>(null);
    const pending = useRef(false);

    useEffect(() => {
        const refresh = () => { setWorldData(loadWorldData()); setRevision(value => value + 1); };
        window.addEventListener(WORLD_EVENT, refresh);
        window.addEventListener(COMPANY_UPDATED, refresh);
        window.addEventListener("focus", refresh);
        const clock = window.setInterval(refresh, 30_000);
        return () => {
            window.removeEventListener(WORLD_EVENT, refresh);
            window.removeEventListener(COMPANY_UPDATED, refresh);
            window.removeEventListener("focus", refresh);
            window.clearInterval(clock);
        };
    }, []);

    const world = worldData.worlds.find(item => item.id === worldChoice) ?? worldData.worlds[0];
    const allCharacters = loadCharacters();
    const characters = allCharacters.filter(character => world?.characterIds.includes(character.id));
    let companies: WorldCompany[] = [];
    let unavailable = false;
    try { companies = loadWorldCompanies().filter(item => item.worldId === world?.id); } catch { unavailable = true; }
    const archivedRole = !!roleChoice && companies.some(item => item.characterId === roleChoice) && !characters.some(item => item.id === roleChoice);
    const character = archivedRole ? allCharacters.find(item => item.id === roleChoice) ?? { id: roleChoice, name: "已移除角色" }
        : characters.find(item => item.id === roleChoice) ?? characters[0];
    const owned = companies.filter(item => item.characterId === character?.id);
    const company = owned.find(item => item.id === companyChoice) ?? owned[0];
    const clock = world ? worldTime(world).getTime() : 0;
    const day = world ? marketDay(clock) : "";
    const current = company && day ? companySnapshot(company, day, clock) : null;

    function selectWorld(id: string) {
        setWorldChoice(id);
        setRoleChoice(undefined);
        setCompanyChoice(undefined);
        setEditor(null);
        setError("");
        setNotice("");
    }

    async function run(task: () => Promise<unknown>, message: string) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        try {
            await task();
            setNotice(message);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "写入未完成，请重试。");
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    return <section className={styles.worldFinance} aria-label={mode === "market" ? "世界市场" : "企业档案"}>
        <div className={styles.titleRow}>
            <div><p className={styles.kicker}>{mode === "market" ? "WORLD MARKET" : "CORPORATE PROFILE"}</p><h1>{mode === "market" ? "世界市场." : "企业档案."}</h1></div>
            {mode === "enterprise" && company && <button type="button" className={styles.secondary} onClick={() => onMarket(company)}>世界市场 <ChevronRight size={15}/></button>}
        </div>
        {world && <div className={styles.companySelectors}>
            <label>世界<select value={world.id} onChange={event => selectWorld(event.target.value)}>
                {worldData.worlds.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
            {mode === "enterprise" && (characters.length > 0 || archivedRole) && <label>角色<select value={character?.id} onChange={event => {
                setRoleChoice(event.target.value); setCompanyChoice(undefined); setEditor(null); setError(""); setNotice("");
            }}>{archivedRole && <option value={roleChoice}>{character?.name}（已归档）</option>}{characters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
            {mode === "enterprise" && owned.length > 1 && <label>企业<select value={company?.id} onChange={event => {
                setCompanyChoice(event.target.value); setEditor(null); setError(""); setNotice("");
            }}>{owned.map(item => <option key={item.id} value={item.id}>{item.profile.name}</option>)}</select></label>}
        </div>}
        {world && <p className={styles.caption}>世界日期 {day} · {world.clock === "story" ? "剧情时钟" : "现实时间映射"}</p>}
        {unavailable ? <p role="alert" className={styles.error}>企业档案无法读取，请检查本机备份。</p> :
            !world ? <div className={styles.panel}><h2>还没有世界</h2><p className={styles.caption}>在世界 App 创建世界并加入角色后，就能建立企业档案。</p><button type="button" className={styles.secondary} onClick={onWorld}>打开世界</button></div> :
            mode === "market" ? <section>
                <div className={styles.sectionTitle}><h2>世界上市公司</h2><span>剧情推演行情 · CNY</span></div>
                {companies.filter(item => item.profile.listed && item.profile.startedOn <= day).map(item => {
                    const snapshot = companySnapshot(item, day, clock);
                    return <button type="button" key={item.id} className={styles.stockRow} onClick={() => onCompany(item)}>
                        <span><strong>{item.profile.name}</strong><small>{item.profile.industry} · 世界上市</small></span>
                        <span><strong>{snapshot.price === null ? "—" : price(snapshot.price)}</strong>
                            <small data-move={Math.sign(snapshot.changePct ?? 0)}>{percent(snapshot.changePct)}</small></span>
                        <ChevronRight size={15}/>
                    </button>;
                })}
                {!companies.some(item => item.profile.listed && item.profile.startedOn <= day) &&
                    <p className={styles.empty}>这个世界还没有已生效的上市档案。</p>}
                <p className={styles.caption}>价格由已确认的世界剧情事件和市场预期推演。未上市公司估值可在企业档案查看。</p>
            </section> : !character ? <div className={styles.panel}><p>这个世界尚未加入角色。</p><button type="button" className={styles.secondary} onClick={onWorld}>打开世界</button></div>
            : !company || !current ? <div className={styles.panel}>
                <Building2 size={24} aria-hidden="true"/>
                <h2>{character.name}的企业档案</h2>
                <p className={styles.caption}>可以从角色设定和世界剧情拟稿，再确认公司资料、股权与财务基线。</p>
                <button type="button" className={styles.primary} onClick={() => setEditor("new")}><Plus size={15}/> 建立企业档案</button>
            </div> : <>
                <div className={styles.companyHero}>
                    <img src={company.cover || coverDefault} alt="企业档案封面"/>
                    <div><p className={styles.kicker}>{world.name} · {company.profile.listed ? "世界上市" : "未上市"}</p>
                        <h2>{company.profile.name}</h2><p>{company.profile.industry} · 关联角色 {character.name}</p></div>
                </div>
                <div className={styles.companyActions}>
                    <button type="button" className={styles.secondary} disabled={archivedRole} onClick={() => setEditor("new")}><Plus size={15}/> 新建企业</button>
                    <button type="button" className={styles.secondary} disabled={archivedRole} onClick={() => setEditor("profile")}>编辑档案</button>
                    <button type="button" className={styles.secondary} disabled={busy} onClick={() => coverInput.current?.click()}><ImagePlus size={15}/> 更换封面</button>
                    <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) void run(async () => saveCompanyCover(company.id, await fileToCompressedDataUrl(file, 1000, .75)), "封面已保存。");
                    }}/>
                </div>
                {current.beforeStart && <p className={styles.empty}>世界时钟尚未到达档案起算日 {company.profile.startedOn}。</p>}
                {!current.beforeStart && <>
                    <section className={styles.panel}>
                        <div className={styles.titleRow}>
                            <div><span className={styles.caption}>{company.profile.listed ? "最新股价 · 世界市场" : "当前估值 · 未上市"}</span>
                                <strong className={styles.heroValue}>{current.price === null ? wan(current.valuationWan) : price(current.price)}</strong></div>
                            {current.price !== null && <span data-move={Math.sign(current.changePct ?? 0)}>{percent(current.changePct)}</span>}
                        </div>
                        {company.profile.listed && <FinanceCandleChart key={company.id} candles={current.candles} world />}
                        <div className={styles.companyMetrics}>
                            <Metric label={company.profile.listed ? "总市值" : "股权估值"} value={wan(current.valuationWan)}/>
                            <Metric label={company.profile.listed ? "市盈率" : "估值 / 年化利润"} value={current.pe === null ? "—" : current.pe.toFixed(1)}/>
                            <Metric label="年化营收" value={wan(current.revenueWan)}/>
                            <Metric label="利润率" value={current.margin === null ? "—" : `${current.margin.toFixed(1)}%`}/>
                        </div>
                    </section>
                    <div className={styles.sectionTitle}><h2>财务指标</h2><span>金额 · CNY</span></div>
                    <div className={styles.companyMetrics}>
                        <Metric label="年化成本" value={wan(current.costsWan)}/><Metric label="年化利润" value={wan(current.profitsWan)}/>
                        <Metric label="现金" value={wan(current.cashWan)}/><Metric label="负债" value={wan(current.debtWan)}/>
                    </div>
                </>}
                <div className={styles.sectionTitle}><h2>公司资料</h2><span>{company.profile.startedOn} 起算</span></div>
                <div className={styles.panel}><p className={styles.companyOverview}>{company.profile.overview}</p>
                    <div className={styles.businesses}>{company.profile.businesses.map((item, index) => <span key={index}>{item}</span>)}</div>
                </div>
                <div className={styles.sectionTitle}><h2>股权结构</h2><span>{formatNumber.format(company.profile.sharesWan)} 万股</span></div>
                {company.profile.equity.map(item => <div className={styles.timeline} key={item.holder}><strong>{item.holder}</strong><b>{formatNumber.format(item.percent)}%</b></div>)}
                <div className={styles.sectionTitle}><h2>企业动态</h2><button type="button" className={styles.secondary} onClick={() => setEditor("event")}><Plus size={15}/> 记录或推演</button></div>
                {!company.events.length && <p className={styles.empty}>可以从世界剧情选取一条动态，或拟定一项未来事件。</p>}
                {[...company.events].sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn) || b.recordedAt.localeCompare(a.recordedAt)).map(item => {
                    const status = item.voided ? "已撤回" : !companyEventDue(item, day, clock) ? "待世界时钟推进" : "已生效";
                    return <details className={styles.companyEvent} key={item.id}>
                        <summary><time dateTime={item.effectiveOn}>{item.effectiveOn.slice(5).replace("-", ".")}</time>
                            <span><strong>{item.title}</strong><small>{item.type} · {status}</small></span><ChevronRight size={16}/></summary>
                        <p>{item.detail}</p>
                        <p className={styles.caption}>{item.source ? `世界剧情 · ${item.source.text}` : item.origin === "scenario" ? "企业发展推演" : "手动记录"}</p>
                        <p className={styles.caption}>估值影响 {percent(item.impactPct)} · 市场预期 {percent(item.expectedPct)} · 持续 {item.duration} 个世界日</p>
                        <p className={styles.caption}>营收 {percent(item.revenuePct)} · 成本 {percent(item.costsPct)} · 现金 {wan(item.cashChangeWan)} · 负债 {wan(item.debtChangeWan)}</p>
                        <button type="button" className={styles.secondary} disabled={busy} onClick={() => void run(
                            () => setCompanyEventVoided(company.id, item.id, !item.voided),
                            item.voided ? "已恢复该事件，按世界时钟重算。" : "已撤回该事件并重算历史。",
                        )}>{item.voided ? "恢复事件" : "撤回事件影响"}</button>
                    </details>;
                })}
            </>}
        <div aria-live="polite" className={styles.notice}>{error || notice}</div>
        {(editor === "profile" || editor === "new") && world && character && <ProfileEditor key={editor + (company?.id ?? character.id)} world={world} character={character}
            company={editor === "profile" ? company : undefined} onSaved={setCompanyChoice} onClose={() => setEditor(null)} />}
        {editor === "event" && world && company && <EventEditor key={company.id} world={world} company={company} onClose={() => setEditor(null)} />}
    </section>;
}

function Metric({ label, value }: { label: string; value: string }) {
    return <div className={styles.companyMetric}><span>{label}</span><strong>{value}</strong></div>;
}

const profileFields = [
    ["sharesWan", "股本（万股）"], ["valuationWan", "初始估值（万元）"], ["revenueWan", "年化营收（万元）"],
    ["costsWan", "年化成本（万元）"], ["cashWan", "现金（万元）"], ["debtWan", "负债（万元）"],
] as const;

function profileDraft(day: string, character: string, existing?: CompanyProfile) {
    const baseline = existing ?? {
        name: "", industry: "", overview: "", businesses: [], equity: [{ holder: character, percent: 100 }],
        startedOn: day, listed: false, sharesWan: NaN, valuationWan: NaN, revenueWan: NaN, costsWan: NaN, cashWan: NaN, debtWan: NaN,
    };
    return { ...baseline, businessesText: baseline.businesses.join("\n"), equityText: baseline.equity.map(item => `${item.holder} | ${item.percent}`).join("\n") };
}

function useCompanyEditor(onClose: () => void) {
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const job = useRef<AbortController | null>(null);
    useEffect(() => () => job.current?.abort(), []);
    async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
        if (job.current) return;
        const controller = new AbortController();
        job.current = controller;
        setBusy(label);
        setError("");
        setNotice("");
        try { await work(controller.signal); }
        catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "操作未完成。"); }
        finally {
            if (job.current === controller) job.current = null;
            if (!controller.signal.aborted) setBusy("");
        }
    }
    return { busy, error, notice, setNotice, run, close: () => { if (!busy) onClose(); },
        cancel: () => { job.current?.abort(); job.current = null; setBusy(""); } };
}

function ProfileEditor({ world, character, company, onSaved, onClose }: {
    world: WorldDefinition; character: { id: string; name: string }; company?: WorldCompany; onSaved: (id?: string) => void; onClose: () => void;
}) {
    const [form, setForm] = useState(() => profileDraft(dateOf(world), character.name, company?.profile));
    const [brief, setBrief] = useState("");
    const editor = useCompanyEditor(onClose);
    const locked = !!company?.events.length;
    function fill() {
        void editor.run("正在拟定企业档案", async signal => {
            const draft = await draftCompanyProfile(world, character.id, brief, signal);
            if (signal.aborted) return;
            const next = profileDraft(dateOf(world), character.name, draft);
            setForm(previous => locked ? {
                ...previous, name: next.name, industry: next.industry, overview: next.overview,
                businessesText: next.businessesText, equityText: next.equityText,
            } : next);
            editor.setNotice("草稿已填入，确认资料后保存。");
        });
    }
    function save() {
        void editor.run("正在保存", async () => {
            const businesses = form.businessesText.split("\n").map(text => text.trim()).filter(Boolean);
            const equity = form.equityText.split("\n").filter(line => line.trim()).map(line => {
                const [holder, percent, ...extra] = line.split(/[|｜]/);
                if (extra.length || !percent?.trim()) throw Error("股权格式为「股东名称 | 持股百分比」，每行一位。");
                return { holder, percent: Number(percent.trim().replace(/%$/, "")) };
            });
            const companies = await saveWorldCompany(world.id, character.id, { ...form, businesses, equity }, company?.id ?? null);
            onSaved(company?.id ?? companies.at(-1)?.id);
            onClose();
        });
    }
    return <FinanceSheet title={company ? "编辑企业档案" : "新建企业档案"} onClose={editor.close}>
        <form className={styles.form} onSubmit={event => { event.preventDefault(); save(); }}>
            <fieldset disabled={!!editor.busy} className={styles.companyForm}>
                <label>创作线索（选填）<textarea rows={2} maxLength={1000} value={brief} onChange={event => setBrief(event.target.value)} placeholder="例如：继承的家族企业，最近在拓展新业务"/></label>
                <button type="button" className={styles.secondary} onClick={fill}><Sparkles size={15}/> 角色 AI 拟稿</button>
                <label>公司名称<input required maxLength={60} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label>
                <label>行业<input required maxLength={40} value={form.industry} onChange={event => setForm({ ...form, industry: event.target.value })}/></label>
                <label>公司简介<textarea required rows={3} maxLength={800} value={form.overview} onChange={event => setForm({ ...form, overview: event.target.value })}/></label>
                <label>业务板块（每行一项）<textarea required rows={2} maxLength={808} value={form.businessesText} onChange={event => setForm({ ...form, businessesText: event.target.value })}/></label>
                <label>股权（每行用 | 分隔股东与百分比）<textarea required rows={3} maxLength={900} value={form.equityText} onChange={event => setForm({ ...form, equityText: event.target.value })}/></label>
                <label>档案起算日<input type="date" required disabled={locked} value={form.startedOn} onChange={event => setForm({ ...form, startedOn: event.target.value })}/></label>
                <label className={styles.companyCheck}><input type="checkbox" disabled={locked} checked={form.listed} onChange={event => setForm({ ...form, listed: event.target.checked })}/> 在世界市场上市</label>
                <div className={styles.companyFormGrid}>{profileFields.map(([key, label]) => <label key={key}>{label}
                    <input type="number" step={key === "sharesWan" ? "1" : ".01"} required disabled={locked}
                        value={Number.isFinite(form[key]) ? form[key] : ""} onChange={event => setForm({ ...form, [key]: event.target.valueAsNumber })}/>
                </label>)}</div>
                {locked && <p className={styles.caption}>已有历史事件，起算日、上市状态与财务基线已锁定。</p>}
                <button type="submit" className={styles.primary}>保存企业档案</button>
            </fieldset>
        </form>
        <EditorStatus editor={editor}/>
    </FinanceSheet>;
}

const newImpact = (): CompanyImpact => ({
    title: "", detail: "", type: "其他", duration: 1, impactPct: 0, expectedPct: 0,
    revenuePct: 0, costsPct: 0, cashChangeWan: 0, debtChangeWan: 0,
});
const impactFields = [
    ["duration", "持续（世界日）"], ["impactPct", "估值影响（%）"], ["expectedPct", "市场预期（%）"], ["revenuePct", "年化营收变化（%）"],
    ["costsPct", "年化成本变化（%）"], ["cashChangeWan", "现金变化（万元）"], ["debtChangeWan", "负债变化（万元）"],
] as const;

function EventEditor({ world, company, onClose }: {
    world: WorldDefinition; company: WorldCompany; onClose: () => void;
}) {
    const [form, setForm] = useState(newImpact);
    const [date, setDate] = useState(() => dateOf(world));
    const [brief, setBrief] = useState("");
    const [sourceId, setSourceId] = useState("");
    const [scenario, setScenario] = useState(false);
    const [id] = useState(() => "event:" + crypto.randomUUID());
    const editor = useCompanyEditor(onClose);
    const activities = loadWorldActivities(world.id).filter(item => Number.isFinite(Date.parse(item.at)) && activityEventDay(item.at) >= company.profile.startedOn).reverse();
    const source = activities.find(item => item.id === sourceId);
    const day = source ? activityEventDay(source.at) : date;
    const clock = worldTime(world).getTime();
    const future = day > marketDay(clock) || (!!source && Date.parse(source.at) > clock);
    const occupied = !!sourceId && company.events.some(item => item.id === companyEventKey(sourceId));

    function fill() {
        void editor.run(source ? "正在分析剧情影响" : "正在推演企业发展", async signal => {
            const result = await draftCompanyImpact(world, company, source, brief, signal);
            if (signal.aborted) return;
            if (!result) {
                editor.setNotice("角色判断这条剧情暂无明确企业影响，可以换一条或自行记录。");
                return;
            }
            setForm(result);
            setScenario(!source);
            editor.setNotice("推演已填入，请核对日期、影响和预期后确认。");
        });
    }
    function save() {
        if (sourceId && !source) { editor.setNotice("原剧情已不可选，请重新选择。"); return; }
        void editor.run("正在记录事件", async () => {
            await recordCompanyEvent(company.id, { id, effectiveOn: day, impact: form, activityId: source?.id, origin: scenario ? "scenario" : "manual" });
            onClose();
        });
    }

    return <FinanceSheet title="企业动态" onClose={editor.close}>
        <form className={styles.form} onSubmit={event => { event.preventDefault(); save(); }}>
            <fieldset className={styles.companyForm} disabled={!!editor.busy}>
                <label>关联世界剧情<select value={sourceId} onChange={event => {
                    setSourceId(event.target.value); setForm(newImpact()); setScenario(false);
                }}><option value="">独立企业事件</option>{activities.map(item => {
                    const linked = company.events.find(entry => entry.id === companyEventKey(item.id));
                    return <option key={item.id} value={item.id} disabled={!!linked}>{activityEventDay(item.at)} · {item.text.slice(0, 38)}{linked ? "（已关联）" : ""}</option>;
                })}</select></label>
                {source && <p className={styles.caption}>{source.text}</p>}
                <label>发展线索（选填）<textarea rows={2} maxLength={1000} value={brief} onChange={event => setBrief(event.target.value)} placeholder="例如：合作方案、研发受阻或新的经营机会"/></label>
                <button className={styles.secondary} type="button" disabled={occupied} onClick={fill}><Sparkles size={15}/> {source ? "AI 分析剧情影响" : "AI 推演发展事件"}</button>
                <label>生效日期<input type="date" required min={company.profile.startedOn} disabled={!!source} value={day} onChange={event => setDate(event.target.value)}/></label>
                <label>标题<input required maxLength={60} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })}/></label>
                <label>事件类型<select value={form.type} onChange={event => setForm({ ...form, type: event.target.value as CompanyImpact["type"] })}>
                    {COMPANY_EVENT_TYPES.map(type => <option key={type}>{type}</option>)}
                </select></label>
                <label>企业公告或影响说明<textarea required rows={3} maxLength={700} value={form.detail} onChange={event => setForm({ ...form, detail: event.target.value })}/></label>
                <div className={styles.companyFormGrid}>{impactFields.map(([key, label]) => <label key={key}>{label}
                    <input type="number" required step={key === "duration" ? "1" : ".01"} value={Number.isFinite(form[key]) ? form[key] : ""}
                        onChange={event => setForm({ ...form, [key]: event.target.valueAsNumber })}/>
                </label>)}</div>
                <p className={styles.caption}>经营指标在生效日更新，估值影响扣除市场预期后分日计入。现金不足的部分计入负债。</p>
                <button type="submit" className={styles.primary} disabled={occupied}>{future ? "确认并排期" : "确认并结算"}</button>
            </fieldset>
        </form>
        <EditorStatus editor={editor}/>
    </FinanceSheet>;
}

function EditorStatus({ editor }: { editor: ReturnType<typeof useCompanyEditor> }) {
    return <>
        {editor.busy && <p role="status">{editor.busy}…</p>}
        {["正在拟定企业档案", "正在分析剧情影响", "正在推演企业发展"].includes(editor.busy) &&
            <button type="button" className={styles.secondary} onClick={editor.cancel}>停止等待</button>}
        {editor.notice && <p role="status">{editor.notice}</p>}
        {editor.error && <p role="alert" className={styles.error}>{editor.error}</p>}
    </>;
}
