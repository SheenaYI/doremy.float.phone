import { financeOverview, stockAmount, tradableShares, type FinanceAccount } from "./finance-ledger";
import { marketDay, securities, tradeBasis, type MarketBoard, type MarketQuote } from "./finance-market";

export const riskProfiles = {
    steady: { label: "稳健", cap: .15, approach: "优先选择当日涨跌幅绝对值较小的标的" },
    balanced: { label: "均衡", cap: .30, approach: "优先选择回落较浅的标的" },
    active: { label: "进取", cap: .45, approach: "优先选择当日相对强势的标的" },
} as const;

export const preferredSectors = ["全部行业", ...new Set(securities.flatMap(stock => stock.sector === "指数" ? [] : [stock.sector]))];
export type InvestmentPreference = { risk: keyof typeof riskProfiles; sector: string };
export type CharacterInvestment = { account: FinanceAccount; preference: InvestmentPreference };
export type InvestmentSnapshot = CharacterInvestment & { capturedAt: string; board: MarketBoard | null };
export type CharacterOrder = {
    id: string;
    side: "buy" | "sell";
    shares: number;
    quote: MarketQuote;
    fetchedAt: number;
    reason: string;
    preference: InvestmentPreference;
};

export function validInvestmentPreference(input: InvestmentPreference) {
    return Object.hasOwn(riskProfiles, input.risk) && preferredSectors.includes(input.sector);
}

export function proposeCharacterTrade(investment: CharacterInvestment, board: MarketBoard, side: CharacterOrder["side"], now = Date.now()) {
    if (!Number.isFinite(board.fetchedAt) || now - board.fetchedAt > 120_000 || board.fetchedAt > now + 60_000) throw Error("请先刷新行情");
    const { account, preference } = investment;
    const profile = riskProfiles[preference.risk];
    const equity = side === "buy" ? financeOverview(account, board).equity : null;
    const candidates = securities.flatMap(stock => {
        if (stock.sector === "指数") return [];
        const quote = board.quotes.find(row => row.symbol === stock.symbol);
        if (!quote || !tradeBasis(quote, now)) return [];
        const position = account.positions.find(item => item.symbol === stock.symbol);
        const lot = stock.symbol.startsWith("sh688") ? 200 : 100;
        const move = (quote.cents - quote.previousCents) / quote.previousCents;
        if (side === "sell") {
            const shares = tradableShares(position, marketDay(quote.observedAt));
            if (!position || shares <= 0) return [];
            const chosen = shares === position.shares ? shares : stock.symbol.startsWith("sh688") ? (shares >= 200 ? shares : 0) : Math.floor(shares / 100) * 100;
            if (!chosen) return [];
            const matchesSector = preference.sector === "全部行业" || stock.sector === preference.sector;
            const score = (matchesSector ? 0 : 10) + (preference.risk === "active" ? Math.max(-1, Math.min(1, -move)) : chosen * quote.cents / 1e12);
            const reason = `${profile.label} · ${matchesSector ? "收回部分风险敞口" : "优先退出偏好行业之外的持仓"}，卖出该标的可卖股份中的 ${chosen} 股，成交所得留在角色投资账户。`;
            return [{ stock, quote, shares: chosen, score, reason }];
        }
        if (preference.sector !== "全部行业" && stock.sector !== preference.sector) return [];
        const exposure = (position?.shares ?? 0) * quote.cents;
        if (equity === null) return [];
        const budget = Math.min(account.cashCents, Math.floor(equity * profile.cap) - exposure);
        const { gross, fee } = stockAmount(quote, lot);
        if (budget < gross + fee) return [];
        const score = preference.risk === "steady" ? -Math.abs(move) :
            preference.risk === "balanced" ? (move <= 0 ? move : -1 - move) : move;
        const reason = `${profile.label} · ${preference.sector}。偏好规则${profile.approach}，该标的涨跌幅 ${(move * 100).toFixed(2)}%，以 ${lot} 股建仓，预计单只仓位不超过组合的 ${profile.cap * 100}%。`;
        return [{ stock, quote, shares: lot, score, reason }];
    }).sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best) throw Error(side === "buy" ? "没有同时符合偏好、资金与仓位上限的标的" : "暂无符合规则的可卖持仓，请留意 T+1");
    return {
        side, quote: best.quote, shares: best.shares, reason: best.reason, preference: { ...preference },
        fetchedAt: board.fetchedAt,
    };
}
