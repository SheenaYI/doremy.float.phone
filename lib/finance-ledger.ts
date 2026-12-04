import { marketDay, securities, tradeBasis, type MarketBoard, type MarketQuote } from "./finance-market";

export const INVESTMENT_CATEGORY = "投资划转";
type Side = "buy" | "sell";
type Movement = "deposit" | "withdraw";

export type Position = {
    symbol: string;
    shares: number;
    costCents: number;
    pendingShares: number;
    pendingDay: string;
};

export type FinanceEntry = {
    id: string;
    kind: Movement;
    at: string;
    cents: number;
    cashAfter: number;
} | {
    id: string;
    kind: Side;
    at: string;
    quote: MarketQuote;
    basis: "session" | "close";
    shares: number;
    cents: number;
    feeCents: number;
    realizedCents: number;
    cashAfter: number;
};

export type FinanceAccount = {
    cashCents: number;
    positions: Position[];
    entries: FinanceEntry[];
};

export const emptyFinance = (): FinanceAccount => ({ cashCents: 0, positions: [], entries: [] });

export const yuan = (cents: number) => new Intl.NumberFormat("zh-CN", {
    style: "currency", currency: "CNY", minimumFractionDigits: 2,
}).format(cents / 100);

export function centsFromInput(input: string) {
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(input.trim())) return 0;
    return Math.round(Number(input) * 100);
}

export function stockAmount(quote: MarketQuote, shares: number) {
    const gross = quote.cents * shares;
    if (!Number.isSafeInteger(quote.cents) || quote.cents <= 0 || !Number.isSafeInteger(shares) ||
        shares <= 0 || shares > 10_000_000 || !Number.isSafeInteger(gross)) {
        throw new Error("请输入有效的股数或刷新报价");
    }
    // A single explicitly virtual fee schedule for this practice account.
    return { gross, fee: Math.round(gross * 0.0003) };
}

export function moveFinanceCash(account: FinanceAccount, direction: Movement, cents: number, id: string, at: string) {
    if (account.entries.some(entry => entry.id === id)) return account;
    if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("请输入大于零的有效金额，最多两位小数");
    const cashCents = account.cashCents + (direction === "deposit" ? cents : -cents);
    if (cashCents < 0) throw new Error("投资可用资金不足");
    if (!Number.isSafeInteger(cashCents)) throw new Error("资金超出可记录范围");
    return {
        ...account,
        cashCents,
        entries: [{ id, kind: direction, at, cents, cashAfter: cashCents }, ...account.entries],
    };
}

export function tradableShares(position: Position | undefined, day: string) {
    if (!position) return 0;
    return position.shares - (day <= position.pendingDay ? position.pendingShares : 0);
}

export function placeFinanceTrade(
    account: FinanceAccount,
    order: { id: string; side: Side; shares: number; quote: MarketQuote; fetchedAt: number },
    now = Date.now(),
): FinanceAccount {
    if (account.entries.some(entry => entry.id === order.id)) return account;
    const { id, side, shares, quote, fetchedAt } = order;
    const security = securities.find(item => item.symbol === quote.symbol);
    const basis = tradeBasis(quote, now);
    if (!security || security.sector === "指数") throw new Error("此标的只提供行情观察");
    if (!basis || !Number.isFinite(fetchedAt) || now - fetchedAt > 120_000 || fetchedAt > now + 60_000) {
        throw new Error("当前报价不可成交，请刷新行情");
    }
    const lot = security.symbol.startsWith("sh688") ? 200 : 100;
    if (side === "buy" && (shares < lot || (lot === 100 && shares % lot))) {
        throw new Error(lot === 200 ? "科创板至少买入 200 股" : "买入数量须为 100 股的整数倍");
    }
    const { gross, fee } = stockAmount(quote, shares);
    const day = marketDay(quote.observedAt);
    const position = account.positions.find(item => item.symbol === quote.symbol);
    const last = account.entries.find(entry => "quote" in entry && entry.quote.symbol === quote.symbol);
    if (last && "quote" in last && Date.parse(last.quote.observedAt) > Date.parse(quote.observedAt)) {
        throw new Error("该报价早于最近一笔成交，请刷新");
    }

    let updated: Position;
    let realizedCents = 0;
    const cashCents = account.cashCents + (side === "buy" ? -gross - fee : gross - fee);
    const pendingShares = position?.pendingDay === day ? position.pendingShares : 0;
    if (side === "buy") {
        if (cashCents < 0) throw new Error("投资可用资金不足，请先从钱包转入");
        updated = {
            symbol: quote.symbol, shares: (position?.shares ?? 0) + shares, costCents: (position?.costCents ?? 0) + gross + fee,
            pendingShares: pendingShares + shares, pendingDay: day,
        };
    } else {
        if (!position || shares > tradableShares(position, day)) throw new Error("可卖股数不足，新买入的股票按报价交易日 T+1 解锁");
        if (shares !== position.shares && (lot === 200 ? shares < 200 : shares % 100 !== 0)) {
            throw new Error(lot === 200 ? "科创板不足 200 股的余额须一次卖出" : "不足 100 股的余额须一次卖出");
        }
        const soldCost = shares === position.shares ? position.costCents : Math.round(position.costCents * (shares / position.shares));
        realizedCents = gross - fee - soldCost;
        updated = { ...position, shares: position.shares - shares, costCents: position.costCents - soldCost };
    }
    if (![cashCents, updated.shares, updated.costCents, updated.pendingShares].every(Number.isSafeInteger)) {
        throw new Error("金额或数量超出可记录范围");
    }

    return {
        cashCents,
        positions: [...account.positions.filter(item => item.symbol !== updated.symbol), ...(updated.shares ? [updated] : [])],
        entries: [{
            id, kind: side, at: new Date(now).toISOString(), quote, basis, shares, cents: gross,
            feeCents: fee, realizedCents, cashAfter: cashCents,
        }, ...account.entries],
    };
}

export function financeOverview(account: FinanceAccount, board: MarketBoard | null) {
    const quotes = new Map(board?.quotes.map(quote => [quote.symbol, quote.cents]));
    const positions = account.positions.map(position => {
        const price = quotes.get(position.symbol);
        const value = price === undefined ? null : price * position.shares;
        return { ...position, value, unrealized: value === null ? null : value - position.costCents };
    });
    const value = positions.some(position => position.value === null) ? null : positions.reduce((sum, position) => sum + (position.value ?? 0), 0);
    const realized = account.entries.reduce((sum, entry) => sum + ("realizedCents" in entry ? entry.realizedCents : 0), 0);
    return {
        positions, value, realized,
        equity: value === null ? null : value + account.cashCents,
        unrealized: value === null ? null : value - positions.reduce((sum, position) => sum + position.costCents, 0),
    };
}
