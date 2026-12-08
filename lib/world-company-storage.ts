import { isKvHydrated, kvGet, kvUpdateDurable, registerKvMigration } from "./kv-db";
import { loadWorldActivities, loadWorldData } from "./world-storage";
import {
    activityEventDay, addCompanyEvent, companyEventKey, validateCompanyImpact, validateCompanyProfile,
    type CompanyEvent, type WorldCompany,
} from "./world-company";

const KEY = "ai_phone_world_companies_v1";
export const COMPANY_UPDATED = "float-world-companies-updated";
registerKvMigration(KEY);

function read(raw: string | null): WorldCompany[] {
    const data = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(data)) throw Error("企业档案无法读取，请检查本机备份。");
    return data;
}

export function loadWorldCompanies() {
    return read(kvGet(KEY));
}

async function changeCompanies(update: (companies: WorldCompany[]) => WorldCompany[]) {
    if (!isKvHydrated()) throw Error("本地资料仍在加载，请稍后重试。");
    const raw = await kvUpdateDurable(KEY, current => {
        const companies = read(current);
        const next = update(companies);
        return companies === next ? current : JSON.stringify(next);
    });
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(COMPANY_UPDATED));
    return read(raw);
}

export function saveWorldCompany(worldId: string, characterId: string, input: unknown, companyId?: string | null) {
    const profile = validateCompanyProfile(input);
    return changeCompanies(companies => {
        const world = loadWorldData().worlds.find(item => item.id === worldId);
        if (!world?.characterIds.includes(characterId)) throw Error("角色须属于所选世界。");
        const existing = companies.find(item => (companyId === undefined || item.id === companyId) && item.worldId === worldId && item.characterId === characterId);
        if (companyId && !existing) throw Error("找不到这份企业档案。");
        if (!existing) return [...companies, { id: crypto.randomUUID(), worldId, characterId, profile, events: [] }];
        if (existing.events.length) {
            const { startedOn, listed, sharesWan, valuationWan, revenueWan, costsWan, cashWan, debtWan } = existing.profile;
            return companies.map(item => item.id === existing.id ? {
                ...existing, profile: { ...profile, startedOn, listed, sharesWan, valuationWan, revenueWan, costsWan, cashWan, debtWan },
            } : item);
        }
        return companies.map(item => item.id === existing.id ? { ...existing, profile } : item);
    });
}

function changeCompany(id: string, update: (company: WorldCompany) => WorldCompany) {
    return changeCompanies(companies => {
        const company = companies.find(item => item.id === id);
        if (!company) throw Error("找不到这份企业档案。");
        const next = update(company);
        return next === company ? companies : companies.map(item => item.id === id ? next : item);
    });
}

export function saveCompanyCover(id: string, cover?: string) {
    if (cover && (!/^data:image\/(?:webp|jpeg|png);base64,/.test(cover) || cover.length > 750_000)) {
        throw Error("请选择小于 550 KB 的压缩封面。");
    }
    return changeCompany(id, company => ({ ...company, cover }));
}

export function recordCompanyEvent(companyId: string, draft: {
    id: string; effectiveOn: string; impact: unknown; activityId?: string; origin: CompanyEvent["origin"];
}) {
    return changeCompany(companyId, company => {
        const id = draft.activityId ? companyEventKey(draft.activityId) : draft.id;
        if (!id) throw Error("事件缺少标识。");
        if (company.events.some(item => item.id === id)) return company;
        const source = draft.activityId
            ? loadWorldActivities(company.worldId).find(item => item.id === draft.activityId)
            : undefined;
        if (draft.activityId && !source) throw Error("原剧情动态已不存在，请重新选择。");
        const impact = validateCompanyImpact(draft.impact);
        return addCompanyEvent(company, {
            ...impact, id, effectiveOn: source ? activityEventDay(source.at) : draft.effectiveOn,
            origin: source ? "world-activity" : draft.origin === "scenario" ? "scenario" : "manual",
            source: source ? { activityId: source.id, text: source.text, at: source.at } : undefined,
            recordedAt: new Date().toISOString(),
        });
    });
}

export function setCompanyEventVoided(companyId: string, id: string, voided: boolean) {
    return changeCompany(companyId, company => ({
        ...company,
        events: company.events.map(item => item.id === id ? { ...item, voided } : item),
    }));
}
