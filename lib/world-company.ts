import { marketDay, type Candle } from "./finance-market";

export const COMPANY_EVENT_TYPES = ["签约", "并购", "投资", "研发", "会议", "风险", "其他"] as const;
export type CompanyEventType = (typeof COMPANY_EVENT_TYPES)[number];

export type CompanyProfile = {
    name: string;
    industry: string;
    overview: string;
    businesses: string[];
    equity: { holder: string; percent: number }[];
    listed: boolean;
    startedOn: string;
    sharesWan: number;
    valuationWan: number;
    revenueWan: number;
    costsWan: number;
    cashWan: number;
    debtWan: number;
};

export type CompanyImpact = {
    title: string;
    detail: string;
    type: CompanyEventType;
    duration: number;
    impactPct: number;
    expectedPct: number;
    revenuePct: number;
    costsPct: number;
    cashChangeWan: number;
    debtChangeWan: number;
};

export type CompanyEvent = CompanyImpact & {
    id: string;
    effectiveOn: string;
    source?: { activityId: string; text: string; at: string };
    origin: "world-activity" | "scenario" | "manual";
    recordedAt: string;
    voided?: boolean;
};

export type WorldCompany = {
    id: string;
    worldId: string;
    characterId: string;
    profile: CompanyProfile;
    events: CompanyEvent[];
    cover?: string;
};

const DAY_MS = 86_400_000;
const PRICE_CAP = 1_000_000_000;
const METRIC_CAP = 100_000_000_000;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("请填写有效的结构化资料。");
    return value as Record<string, unknown>;
}

function cleanText(value: unknown, label: string, limit: number) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > limit) throw Error(`请填写${label}，最多 ${limit} 字符。`);
    return value.trim();
}

function bounded(value: unknown, label: string, low: number, high: number, precision = 2) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < low || value > high) {
        throw Error(`${label}须在 ${low} 至 ${high} 之间。`);
    }
    const scale = 10 ** precision;
    return Math.round(value * scale) / scale;
}

export function validWorldDay(day: unknown): day is string {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const date = new Date(day);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function offsetDay(day: string, offset: number) {
    return new Date(Date.parse(day) + offset * DAY_MS).toISOString().slice(0, 10);
}

export function validateCompanyProfile(input: unknown): CompanyProfile {
    const row = object(input);
    if (!validWorldDay(row.startedOn)) throw Error("请填写有效的档案起算日。");
    if (!Array.isArray(row.equity) || !row.equity.length || row.equity.length > 12) throw Error("请填写 1 至 12 位股东。");
    const equity = row.equity.map(item => {
        const stake = object(item);
        return { holder: cleanText(stake.holder, "股东名称", 50), percent: bounded(stake.percent, "持股百分比", .01, 100) };
    });
    if (new Set(equity.map(item => item.holder.toLowerCase())).size !== equity.length ||
        equity.reduce((sum, item) => sum + Math.round(item.percent * 100), 0) !== 10_000) throw Error("股东名称须各不相同，持股比例合计须为 100%。");
    if (typeof row.listed !== "boolean") throw Error("请选择企业是否在世界市场上市。");
    if (!Array.isArray(row.businesses) || !row.businesses.length || row.businesses.length > 8) throw Error("请填写 1 至 8 项业务。");
    const sharesWan = bounded(row.sharesWan, "股本（万股）", 1, 1_000_000, 0);
    const valuationWan = bounded(row.valuationWan, "初始估值（万元）", 1, 100_000_000);
    if (valuationWan * 100 / sharesWan > PRICE_CAP || (row.listed && valuationWan * 100 / sharesWan < 1)) {
        throw Error("初始估值与股本的比例须满足世界市场的股价范围。");
    }
    return {
        name: cleanText(row.name, "公司名称", 60), industry: cleanText(row.industry, "行业", 40),
        overview: cleanText(row.overview, "公司简介", 800),
        businesses: row.businesses.map(item => cleanText(item, "业务名称", 100)), equity,
        listed: row.listed, startedOn: row.startedOn, sharesWan, valuationWan,
        revenueWan: bounded(row.revenueWan, "年化营收", 0, 100_000_000),
        costsWan: bounded(row.costsWan, "年化成本", 0, 100_000_000),
        cashWan: bounded(row.cashWan, "现金", 0, 100_000_000),
        debtWan: bounded(row.debtWan, "负债", 0, 100_000_000),
    };
}

export function validateCompanyImpact(input: unknown): CompanyImpact {
    const row = object(input);
    const type = COMPANY_EVENT_TYPES.find(type => type === row.type);
    if (!type) throw Error("请选择有效的事件类型。");
    return {
        title: cleanText(row.title, "事件标题", 60), detail: cleanText(row.detail, "事件说明", 700), type,
        duration: bounded(row.duration, "影响持续天数", 1, 45, 0),
        impactPct: bounded(row.impactPct, "估值影响", -45, 45), expectedPct: bounded(row.expectedPct, "市场预期", -45, 45),
        revenuePct: bounded(row.revenuePct, "营收变化", -50, 50), costsPct: bounded(row.costsPct, "成本变化", -50, 50),
        cashChangeWan: bounded(row.cashChangeWan, "现金变化（万元）", -10_000_000, 10_000_000),
        debtChangeWan: bounded(row.debtChangeWan, "负债变化（万元）", -10_000_000, 10_000_000),
    };
}

export function companyEventKey(activityId: string) { return "activity:" + activityId; }
export function activityEventDay(at: string) { return marketDay(at); }

export function addCompanyEvent(company: WorldCompany, event: CompanyEvent): WorldCompany {
    if (company.events.some(item => item.id === event.id)) return company;
    if (!validWorldDay(event.effectiveOn) || event.effectiveOn < company.profile.startedOn) {
        throw Error("事件日期须在企业档案起算日或之后。");
    }
    return { ...company, events: [...company.events, event] };
}

type Financials = { revenueWan: number; costsWan: number; cashWan: number; debtWan: number };
const roundWan = (n: number) => Math.round(clamp(n, 0, METRIC_CAP) * 100) / 100;

function operatingImpact(previous: Financials, event: CompanyEvent): Financials {
    const cash = previous.cashWan + event.cashChangeWan;
    return {
        revenueWan: roundWan(previous.revenueWan * (1 + event.revenuePct / 100)),
        costsWan: roundWan(previous.costsWan * (1 + event.costsPct / 100)),
        cashWan: roundWan(cash),
        debtWan: roundWan(previous.debtWan + event.debtChangeWan + Math.max(0, -cash)),
    };
}

export function companyEventDue(event: CompanyEvent, asOf: string, now: number) {
    return !event.voided && event.effectiveOn <= asOf && (!event.source || Date.parse(event.source.at) <= now);
}

export function companySnapshot(company: WorldCompany, asOf: string, now = Infinity) {
    const p = company.profile;
    const beforeStart = asOf < p.startedOn;
    const opening = Math.max(1, Math.round(p.valuationWan * 100 / p.sharesWan));
    let price = opening;
    let pricePrecise = opening;
    let financials: Financials = { revenueWan: p.revenueWan, costsWan: p.costsWan, cashWan: p.cashWan, debtWan: p.debtWan };
    const applied = company.events.filter(item => companyEventDue(item, asOf, now))
        .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn) || a.recordedAt.localeCompare(b.recordedAt) || a.id.localeCompare(b.id));

    // Replay immutable events from the baseline. Days without an event keep their last close.
    const pulses = new Map<string, number[]>();
    for (const event of applied) {
        financials = operatingImpact(financials, event);
        const surprise = clamp(event.impactPct - event.expectedPct, -50, 50) / 100;
        const pulse = (1 + surprise) ** (1 / event.duration) - 1;
        if (pulse === 0) continue;
        for (let step = 0; step < event.duration; step++) {
            const day = offsetDay(event.effectiveOn, step);
            if (day > asOf) break;
            const changes = pulses.get(day) ?? [];
            changes.push(pulse);
            pulses.set(day, changes);
        }
    }

    const days = new Set(pulses.keys());
    for (let index = 90; index >= 0; index--) {
        const day = offsetDay(asOf, -index);
        if (!beforeStart && day >= p.startedOn) days.add(day);
    }
    const tape: Candle[] = [];
    let unlistedIndex = 1;
    for (const day of [...days].sort()) {
        const open = price;
        let high = open, low = open, volume = 0;
        for (const pulse of pulses.get(day) ?? []) {
            pricePrecise = clamp(pricePrecise * (1 + pulse), 1, PRICE_CAP);
            price = Math.round(pricePrecise);
            unlistedIndex = clamp(unlistedIndex * (1 + pulse), .0001, METRIC_CAP);
            high = Math.max(high, price);
            low = Math.min(low, price);
            volume += Math.round(Math.abs(pulse) * p.sharesWan * 100);
        }
        tape.push({ day, open: open / 100, close: price / 100, high: high / 100, low: low / 100, volume });
    }
    const valuationWan = p.listed ? price * p.sharesWan / 100 : roundWan(p.valuationWan * unlistedIndex);
    const profitsWan = financials.revenueWan - financials.costsWan;
    const latest = tape.at(-1);
    return {
        ...financials, asOf, beforeStart, valuationWan, profitsWan, appliedCount: applied.length,
        price: p.listed && !beforeStart ? price / 100 : null,
        changePct: p.listed && latest ? (latest.close / latest.open - 1) * 100 : null,
        margin: financials.revenueWan > 0 ? profitsWan / financials.revenueWan * 100 : null,
        pe: profitsWan > 0 ? valuationWan / profitsWan : null,
        candles: p.listed ? tape.slice(-90) : [],
    };
}
