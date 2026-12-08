import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, modules = {}) {
    const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
    const { outputText } = ts.transpileModule(readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions });
    const module = { exports: {} };
    const require = id => {
        assert.ok(id in modules, "Unexpected import " + id);
        return modules[id];
    };
    new Function("require", "module", "exports", outputText)(require, module, module.exports);
    return module.exports;
}

const market = load("lib/finance-market.ts");
const model = load("lib/world-company.ts", { "./finance-market": market });
const world = { id: "w", characterIds: ["role"], name: "青湾世界", description: "码头扩建", storyTime: "2026-12-04T09:00:00+08:00" };
const other = { ...world, id: "other" };
const activity = { id: "chapter-event", at: "2026-12-04T10:00:00+08:00", worldId: "w", characterId: "role", text: "签约码头装卸项目" };
let sourceRows = [activity];
const worldStore = {
    loadWorldActivities: id => sourceRows.filter(row => row.worldId === id),
    loadWorldData: () => ({ worlds: [world, other] }),
    worldTime: current => new Date(current.storyTime),
    getWorldRole: () => ({ work: { text: "经营运输企业" } }),
};
const saved = new Map();
let queue = Promise.resolve();
let fail = false;
const kv = {
    kvGet: key => saved.get(key) ?? null, registerKvMigration: () => {}, isKvHydrated: () => true,
    kvUpdateDurable: (key, update) => {
        const task = queue.then(() => {
            const next = update(saved.get(key) ?? null);
            if (fail) throw Error("拒绝写入");
            saved.set(key, next);
            return next;
        });
        queue = task.catch(() => {});
        return task;
    },
};
const storage = load("lib/world-company-storage.ts", { "./world-company": model, "./world-storage": worldStore, "./kv-db": kv });

const profile = {
    name: "雾港运输", industry: "运输", overview: "负责青湾港短途运力", businesses: ["港口物流"],
    equity: [{ holder: "角色", percent: 60 }, { holder: "外部股东", percent: 40 }],
    listed: true, startedOn: "2026-12-02", sharesWan: 1000, valuationWan: 10000,
    revenueWan: 4000, costsWan: 3000, cashWan: 100, debtWan: 20,
};
const impact = {
    title: "获得港口订单", detail: "已有订单预期略高，扩张前期需要现金。", type: "签约",
    duration: 2, impactPct: 3, expectedPct: 13, revenuePct: 10, costsPct: 0, cashChangeWan: -130, debtChangeWan: 10,
};
assert.throws(() => model.validateCompanyProfile({ ...profile, equity: [{ holder: "角色", percent: 99 }] }), /100%/);
assert.throws(() => model.validateCompanyProfile({ ...profile, startedOn: "2026-02-30" }), /起算日/);
assert.throws(() => model.validateCompanyImpact({ ...impact, duration: 46 }), /持续天数/);
await assert.rejects(storage.saveWorldCompany("w", "outsider", profile), /属于/);
await storage.saveWorldCompany("w", "role", profile);
await storage.saveWorldCompany("other", "role", { ...profile, name: "未上市公司", listed: false });
const company = storage.loadWorldCompanies()[0];
const draft = { id: "ephemeral", effectiveOn: "2026-12-03", activityId: activity.id, impact, origin: "manual" };
await Promise.all([
    storage.recordCompanyEvent(company.id, draft),
    storage.recordCompanyEvent(company.id, { ...draft, id: "another-attempt" }),
]);
const [journal, privateCo] = storage.loadWorldCompanies();
assert.equal(journal.events.length, 1);
assert.equal(journal.events[0].effectiveOn, "2026-12-04");
assert.equal(journal.events[0].origin, "world-activity");
assert.equal(journal.events[0].source.text, activity.text);
assert.equal(privateCo.events.length, 0);
await assert.rejects(storage.recordCompanyEvent(privateCo.id, draft), /原剧情动态/);

const snapshot = (day, now) => model.companySnapshot(storage.loadWorldCompanies()[0], day, now);
assert.equal(snapshot("2026-12-02").price, 10);
assert.equal(snapshot("2026-12-04", Date.parse(world.storyTime)).price, 10, "同一天但剧情尚未发生");
const first = snapshot("2026-12-04", Date.parse("2026-12-04T10:10:00+08:00"));
assert.equal(first.revenueWan, 4400);
assert.equal(first.cashWan, 0);
assert.equal(first.debtWan, 60);
assert.ok(first.price < 10, "低于预期的签约会下跌");
const end = snapshot("2026-12-05");
assert.equal(end.price, 9);
assert.equal(end.valuationWan, 9000);
assert.equal(end.profitsWan, 1400);
assert.equal(end.revenueWan, first.revenueWan, "持续性估值影响不重复入账财务");
assert.ok(end.candles.every(bar => bar.high >= bar.open && bar.high >= bar.close && bar.low <= bar.close && bar.low <= bar.open));
assert.deepEqual(snapshot("2026-12-05"), end);
assert.equal(snapshot("2026-12-03").revenueWan, 4000);
assert.deepEqual(snapshot("2026-12-05"), end, "倒转时钟再推进不会重记");
assert.equal(model.companySnapshot(privateCo, "2026-12-05").price, null);
assert.deepEqual(model.companySnapshot(privateCo, "2026-12-05").candles, []);

const eventKey = model.companyEventKey(activity.id);
sourceRows = [];
assert.deepEqual(snapshot("2026-12-05"), end, "剧情归档后仍保留已确认的事件");
await storage.setCompanyEventVoided(company.id, eventKey, true);
assert.equal(snapshot("2026-12-05").price, 10);
assert.equal(snapshot("2026-12-05").revenueWan, 4000);
await storage.setCompanyEventVoided(company.id, eventKey, false);
assert.deepEqual(snapshot("2026-12-05"), end);
await storage.saveWorldCompany("w", "role", { ...profile, name: "雾港集团", revenueWan: 9999 });
assert.equal(snapshot("2026-12-05").revenueWan, 4400);
fail = true;
await assert.rejects(storage.recordCompanyEvent(company.id, { id: "uncommitted", effectiveOn: "2026-12-08", impact, origin: "scenario" }), /拒绝写入/);
assert.equal(storage.loadWorldCompanies()[0].events.length, 1);
fail = false;

const second = (await storage.saveWorldCompany("w", "role", { ...profile, name: "第二家企业" }, null)).at(-1);
assert.notEqual(second.id, company.id);
assert.equal(second.events.length, 0);
await storage.recordCompanyEvent(second.id, { id: "second-impact", effectiveOn: "2026-12-08", impact, origin: "manual" });
await storage.saveWorldCompany("w", "role", { ...profile, name: "第二家企业新名称" }, second.id);
assert.equal(storage.loadWorldCompanies().find(item => item.id === company.id).profile.name, "雾港集团");
assert.equal(storage.loadWorldCompanies().find(item => item.id === second.id).profile.name, "第二家企业新名称");
assert.equal(storage.loadWorldCompanies().find(item => item.id === second.id).events.length, 1);
await assert.rejects(storage.saveWorldCompany("other", "role", profile, second.id), /找不到/);

const calls = [];
const ai = load("lib/world-company-ai.ts", {
    "./world-company": model, "./world-storage": worldStore, "./finance-market": market,
    "./world-engine": { parseWorldJson: JSON.parse },
    "./custom-app-host-api": { generateCustomAppText: async (app, input, options) => {
        calls.push({ app, input, options });
        const content = input.input.source ? impact : input.input.company ? { relevant: false } : profile;
        return { text: JSON.stringify(content) };
    } },
});
const signal = new AbortController().signal;
const drafted = await ai.draftCompanyProfile(world, "role", "希望他经营物流", signal);
assert.equal(drafted.startedOn, "2026-12-04");
assert.equal(drafted.name, profile.name);
const suggested = await ai.draftCompanyImpact(world, company, activity, "", signal);
assert.equal(suggested.title, impact.title);
assert.equal(await ai.draftCompanyImpact(world, company, undefined, "", signal), null);
assert.equal(calls[0].input.characterId, "role");
assert.equal(calls[0].input.tools, false);
assert.match(calls[0].input.worldBookActivationContext, /青湾世界/);
assert.equal(calls[1].input.input.source.text, activity.text);
assert.equal(calls[1].options.signal, signal);
console.log("PASS 企业档案校验、角色 AI 请求、世界隔离、同源幂等、按剧情时钟生效、财务与日 K 复算、撤回恢复及事务回滚");
