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
let saved = null;
let failCommit = false;
let queue = Promise.resolve();
let now = Date.parse("2026-12-03T16:30:00+08:00");
class MarketDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
}

const kv = {
    isKvHydrated: () => true, kvGet: () => saved, kvSetLedger: (_key, value) => { saved = value; },
    registerKvMigration: () => {},
    kvUpdateDurable: (_key, transform) => {
        const next = queue.then(() => {
            const write = transform(saved);
            if (failCommit) throw new Error("QuotaExceededError");
            saved = write;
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

const beforeFailure = saved;
failCommit = true;
await assert.rejects(wallet.transferWalletInvestment({ direction: "deposit", id: "failed", cents: 5000 }), /Quota/);
assert.equal(saved, beforeFailure);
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
