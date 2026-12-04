/* Wallet / investment reconciliation and real-quote contract regressions. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, modules = {}, globals = {}) {
    const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
    const { outputText } = ts.transpileModule(readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions });
    const module = { exports: {} };
    const require = id => {
        assert.ok(id in modules, "Unexpected import " + id);
        return modules[id];
    };
    new Function("require", "module", "exports", ...Object.keys(globals), outputText)(require, module, module.exports, ...Object.values(globals));
    return module.exports;
}

const market = load("lib/finance-market.ts");
const finance = load("lib/finance-ledger.ts", { "./finance-market": market });
const storage = new Map();
const walletKey = "ai_phone_wallet_state_v1";
let failCommit = false;
let queue = Promise.resolve();
let now = Date.parse("2026-12-03T16:30:00+08:00");
class MarketDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
}

const kv = {
    isKvHydrated: () => true, kvGet: key => storage.get(key) ?? null, kvSetLedger: (key, value) => { storage.set(key, value); },
    registerKvMigration: () => {},
    kvUpdateDurable: (key, transform) => {
        const next = queue.then(() => {
            const write = transform(storage.get(key) ?? null);
            if (failCommit) throw new Error("QuotaExceededError");
            storage.set(key, write);
            return write;
        });
        queue = next.catch(() => {});
        return next;
    },
};
const wallet = load("lib/wallet-storage.ts", {
    "./kv-db": kv,
    "./finance-ledger": load("lib/finance-ledger.ts", { "./finance-market": market }, { Date: MarketDate }),
}, { window: { dispatchEvent() {} }, CustomEvent: class {}, Date: MarketDate });

wallet.loadWalletState();
const deposit = { id: "funding-1", direction: "deposit", cents: 600000 };
await wallet.transferWalletInvestment(deposit);
await wallet.transferWalletInvestment(deposit);
let state = wallet.loadWalletState();
assert.equal(state.balance, 4000);
assert.equal(state.investment.cashCents, 600000);
assert.equal(state.transactions[0].id, state.investment.entries[0].id);
assert.equal(state.transactions[0].amount, -6000);
assert.equal(state.transactions[0].createdAt, state.investment.entries[0].at);
assert.equal(state.investment.entries.length, 1);
assert.equal(state.balance * 100 + state.investment.cashCents, 1_000_000);

const observedAt = "2026-12-03T16:14:50+08:00";
const quote = { symbol: "sh600011", cents: 500, previousCents: 493, observedAt, suspended: false };
assert.equal(market.tradeBasis(quote, now), "close");
assert.equal(market.tradeBasis({ ...quote, suspended: true }, now), null);
assert.equal(market.tradeBasis({ ...quote, observedAt: "2026-12-03T14:00:00+08:00" }, now), null);

const order = { id: "buy-1", side: "buy", shares: 100, quote, fetchedAt: now };
await assert.rejects(wallet.tradeWalletInvestment({ ...order, quote: { ...quote, symbol: "sh000001" } }), /只提供行情/);
await assert.rejects(wallet.tradeWalletInvestment({ ...order, shares: 99 }), /100 股/);
await assert.rejects(wallet.tradeWalletInvestment({ ...order, shares: 2000 }), /资金不足/);
await assert.rejects(wallet.tradeWalletInvestment({ ...order, fetchedAt: now - 130_000 }), /刷新/);
await wallet.tradeWalletInvestment(order);
await wallet.tradeWalletInvestment(order);
state = wallet.loadWalletState();
assert.deepEqual(state.investment.positions[0], { symbol: "sh600011", shares: 100, costCents: 50_015, pendingShares: 100, pendingDay: "2026-12-03" });
assert.equal(state.balance, 4000);
assert.equal(state.investment.cashCents, 549985);
assert.equal(finance.financeOverview(state.investment, null).equity, null);
await assert.rejects(wallet.tradeWalletInvestment({ ...order, id: "sell-1", side: "sell" }), /T\+1/);

now = Date.parse("2026-12-04T16:30:00+08:00");
const later = { ...quote, cents: 600, observedAt: "2026-12-04T16:14:00+08:00" };
await wallet.tradeWalletInvestment({ ...order, id: "sell-1", quote: later, fetchedAt: now, side: "sell" });
state = wallet.loadWalletState();
assert.equal(state.investment.positions.length, 0);
assert.equal(finance.financeOverview(state.investment, null).realized, 9967);
assert.equal(state.investment.cashCents, 609967);
await wallet.transferWalletInvestment({ direction: "withdraw", id: "out-1", cents: 109967 });
state = wallet.loadWalletState();
assert.equal(state.balance, 5099.67);
assert.equal(state.investment.cashCents, 500000);
assert.equal(state.transactions.length, 3);
assert.equal(Math.round(state.balance * 100) + state.investment.cashCents, 1_009_967);

const beforeFailure = storage.get(walletKey);
failCommit = true;
await assert.rejects(wallet.transferWalletInvestment({ direction: "deposit", id: "failed", cents: 5000 }), /Quota/);
assert.equal(storage.get(walletKey), beforeFailure);
failCommit = false;
const transfers = await Promise.allSettled(["race-a", "race-b"].map(id => wallet.transferWalletInvestment({ direction: "deposit", id, cents: 400000 })));
assert.equal(transfers.filter(result => result.status === "fulfilled").length, 1);
const beforeIncome = wallet.loadWalletState();
assert.equal(wallet.creditWalletBalance(20, "测试收入", "测试").ok, true);
state = wallet.loadWalletState();
assert.deepEqual(state.investment, beforeIncome.investment);
assert.equal(Math.round(state.balance * 100), Math.round(beforeIncome.balance * 100) + 2000);

const fields = ["1", "华能国际", "600011", "5", "4.93", "4.95", "12000"];
while (fields.length < 30) fields.push("");
fields.push("20261203161450");
const feed = market.parseTencentQuotes(`v_sh600011="${fields.join("~")}"; v_sh000002="${fields.join("~")}";`);
assert.deepEqual(feed, [quote]);
assert.equal(market.parseTencentCandles([["2026-12-03", "4.95", "5", "5.12", "4.9", "12000"]]).length, 1);
assert.equal(market.parseTencentCandles([["2026-12-03", "4.95", "5", "4.97", "4.9", "12000"]]).length, 0);
console.log("PASS 真实行情解析、资金守恒、重复提交、失败回滚、并发扣款、T+1 卖出与钱包日常记账兼容");

const roleFinance = load("lib/finance-character.ts", { "./finance-market": market, "./finance-ledger": finance }, { Date: MarketDate });
const roleLedger = load("lib/economy/character-ledger.ts", {
    "@/lib/kv-db": kv, "../finance-ledger": load("lib/finance-ledger.ts", { "./finance-market": market }, { Date: MarketDate }),
    "../finance-character": roleFinance,
}, { window: { dispatchEvent() {} }, CustomEvent: class {}, Date: MarketDate });

const userBefore = storage.get(walletKey);
roleLedger.characterEarn("role-a", 10_000, "工资", "甲的本金");
roleLedger.characterEarn("role-b", 2_000, "工资", "乙的本金");
await roleLedger.setCharacterInvestmentPreference("role-a", { risk: "steady", sector: "公用事业" });
await roleLedger.setCharacterInvestmentPreference("role-b", { risk: "active", sector: "消费" });
const roleDeposit = { id: "funding-1", direction: "deposit", cents: 900_000 };
await roleLedger.transferCharacterInvestment("role-a", roleDeposit);
await roleLedger.transferCharacterInvestment("role-a", roleDeposit);
const aFunded = roleLedger.loadCharacterLedger("role-a");
assert.equal(aFunded.balance, 1000);
assert.equal(aFunded.investment.account.cashCents, 900_000);
assert.equal(aFunded.statements[0].expense, 0);
assert.equal(aFunded.transactions.at(-1).ref, aFunded.investment.account.entries[0].id);
assert.equal(aFunded.transactions.at(-1).at, Date.parse(aFunded.investment.account.entries[0].at));
assert.equal(roleLedger.loadCharacterLedger("role-b").balance, 2000);
assert.equal(roleLedger.loadCharacterLedger("role-b").investment.account.cashCents, 0);
assert.equal(storage.get(walletKey), userBefore);

const board = { quotes: [later], fetchedAt: now };
const roleOrder = { ...roleFinance.proposeCharacterTrade(aFunded.investment, board, "buy"), id: "role-buy" };
assert.equal(roleOrder.quote.symbol, "sh600011");
assert.match(roleOrder.reason, /稳健.*公用事业/);
assert.throws(() => roleFinance.proposeCharacterTrade(roleLedger.loadCharacterLedger("role-b").investment, board, "buy"), /符合偏好/);
await roleLedger.confirmCharacterInvestmentTrade("role-a", roleOrder, board);
await roleLedger.confirmCharacterInvestmentTrade("role-a", roleOrder, board);
const roleSnapshot = roleLedger.loadCharacterLedger("role-a").investment;
assert.equal(roleSnapshot.account.positions[0].shares, 100);
assert.equal(roleSnapshot.account.entries[0].reason, roleOrder.reason);
assert.equal(roleSnapshot.account.entries.length, 2);
assert.throws(() => roleFinance.proposeCharacterTrade(roleSnapshot, board, "sell"), /T\+1/);

const beforeUserTrade = finance.financeAccountAt(state.investment, Date.parse("2026-12-03T16:00:00+08:00"));
assert.equal(beforeUserTrade.positions.length, 0);
assert.equal(beforeUserTrade.cashCents, 0);
await roleLedger.transferCharacterInvestment("role-a", { id: "withdraw-role", direction: "withdraw", cents: 700_000 });
const currentRole = roleLedger.loadCharacterLedger("role-a");
assert.equal(currentRole.balance, 8000);
assert.notEqual(currentRole.investment.account.cashCents, roleSnapshot.account.cashCents);
assert.equal(finance.investmentPerformance(currentRole.investment.account, board).returnPercent,
    finance.investmentPerformance(roleSnapshot.account, board).returnPercent, "账户划转不改变累计投资收益");
assert.equal(storage.get(walletKey), userBefore);

const appCode = readFileSync(new URL("../components/finance/finance-partners.tsx", import.meta.url), "utf8");
assert.match(appCode, /loadPhoneSnapshot<CheckPhoneAssetsPayload>\(id, "assets"\)/);
assert.doesNotMatch(appCode, /character-ledger|loadCharacterLedger/);
console.log("PASS 角色本金与用户钱包隔离、偏好驱动、成交理由、T+1、只读查手机快照和同截止日复算");
