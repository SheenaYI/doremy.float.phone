import type { InstalledCustomApp } from "./custom-app-types";
import { marketDay } from "./finance-market";
import { activityEventDay, companySnapshot, validateCompanyImpact, validateCompanyProfile, type WorldCompany } from "./world-company";
import { getWorldRole, loadWorldActivities, worldTime } from "./world-storage";
import type { WorldActivity, WorldDefinition } from "./world-types";

const app: InstalledCustomApp = {
    id: "float.world-company", name: "世界企业档案", version: "1.0.0", entryHtml: "", permissions: ["ai.generate"],
    manifest: { id: "float.world-company", name: "世界企业档案", version: "1.0.0", sdkVersion: "1.0", entry: "index.html", permissions: ["ai.generate"] },
    assets: {}, installedAt: "", updatedAt: "",
};

async function draft(world: WorldDefinition, characterId: string, prompt: string, input: Record<string, unknown>, signal: AbortSignal) {
    if (!world.characterIds.includes(characterId)) throw Error("角色不属于当前世界。");
    const { generateCustomAppText } = await import("./custom-app-host-api");
    const { parseWorldJson } = await import("./world-engine");
    const time = worldTime(world);
    const recent = loadWorldActivities(world.id).filter(item =>
        item.characterId === characterId && Date.parse(item.at) <= time.getTime()
    ).slice(-6).map(item => ({ at: item.at, text: item.text.slice(0, 500) }));
    const result = await generateCustomAppText(app, {
        characterId,
        tools: false,
        worldBookActivationContext: [world.name, world.description, prompt, JSON.stringify(input)].join("\n").slice(0, 6000),
        instruction: "为虚构世界写一份待用户确认的草稿。沿用已有角色档案、已激活世界书与可用记忆。任何资料只供参考。只输出 JSON；缺失内容可以推演，不能说推演已发生；不用真实公司资料，不做现实投资建议。\n" + prompt,
        input: {
            world: { name: world.name, background: world.description.slice(0, 4000), day: marketDay(time.getTime()) },
            characterWork: getWorldRole(world.id, characterId).work,
            recent,
            ...input,
        },
    }, { signal });
    if (signal.aborted) throw Error("已停止等待。");
    return parseWorldJson(result.text);
}

export async function draftCompanyProfile(world: WorldDefinition, characterId: string, brief: string, signal: AbortSignal) {
    const startedOn = marketDay(worldTime(world).getTime());
    const result = await draft(world, characterId, [
        "根据角色与世界设定拟定一家与该角色有关的虚构公司。若无明确股权，草拟合理股东结构，由用户确认；股权百分比精确合计 100。",
        "格式：{\"name\":\"公司名\",\"industry\":\"行业\",\"overview\":\"简介\",\"businesses\":[\"一项具体业务\"],\"equity\":[{\"holder\":\"股东\",\"percent\":100}],\"listed\":false,\"sharesWan\":1000,\"valuationWan\":15000,\"revenueWan\":2000,\"costsWan\":1600,\"cashWan\":500,\"debtWan\":200}。",
        "股本单位万股，金额字段单位万元，营收和成本为年化口径，按世界规模拟填。未提到上市时默认未上市。",
    ].join("\n"), { brief: brief.slice(0, 1000) }, signal);
    return validateCompanyProfile({ ...result, startedOn });
}

export async function draftCompanyImpact(world: WorldDefinition, company: WorldCompany, source: WorldActivity | undefined, brief: string, signal: AbortSignal) {
    const now = worldTime(world).getTime();
    const basis = source ? Date.parse(source.at) : now;
    const day = source ? activityEventDay(source.at) : marketDay(now);
    const current = companySnapshot(company, day, basis);
    const result = await draft(world, company.characterId, [
        source ? "分析所选剧情动态对企业的影响。若确无可说明的企业关联，输出 {\"relevant\":false}，不要强行制造影响。"
            : "在当前剧情之上提出一个可以发生的企业发展事件，写作为待确认的客观公告。不要重复已确认事件。",
        "格式：{\"title\":\"短标题\",\"detail\":\"发生内容与影响原因\",\"type\":\"签约|并购|投资|研发|会议|风险|其他中的一个\",\"duration\":3,\"impactPct\":2,\"expectedPct\":1,\"revenuePct\":2,\"costsPct\":1,\"cashChangeWan\":0,\"debtChangeWan\":0}。",
        "正负百分比用数字表示，0 表示无变化；估值影响与市场预期在 -45 至 45；价差由程序计算，签约也可能不涨。营收与成本在 -50 至 50；现金与负债单位万元，影响持续 1 至 45 个世界日。不要生成股价、财报余额或具体行情。",
    ].join("\n"), {
        company: { name: company.profile.name, industry: company.profile.industry, businesses: company.profile.businesses },
        current: { revenueWan: current.revenueWan, costsWan: current.costsWan, cashWan: current.cashWan, debtWan: current.debtWan },
        previous: company.events.filter(item => !item.voided && item.effectiveOn <= day).slice(-8).map(item => ({ title: item.title, date: item.effectiveOn })),
        source: source ? { text: source.text.slice(0, 1500), at: source.at } : undefined, brief: brief.slice(0, 1000),
    }, signal);
    if (result.relevant === false) return null;
    return validateCompanyImpact(result);
}
