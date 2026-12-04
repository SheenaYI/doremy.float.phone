export const securities = [
    { symbol: "sh000001", name: "上证指数", alias: "海城综指", sector: "指数" },
    { symbol: "sz399001", name: "深证成指", alias: "南湾成指", sector: "指数" },
    { symbol: "sz300750", name: "宁德时代", alias: "星锂能源", sector: "新能源" },
    { symbol: "sz002594", name: "比亚迪", alias: "远驰汽车", sector: "新能源" },
    { symbol: "sh688981", name: "中芯国际", alias: "云芯科技", sector: "科技" },
    { symbol: "sz002415", name: "海康威视", alias: "望岳智联", sector: "科技" },
    { symbol: "sh600519", name: "贵州茅台", alias: "青酿股份", sector: "消费" },
    { symbol: "sh600887", name: "伊利股份", alias: "原野乳业", sector: "消费" },
    { symbol: "sh600036", name: "招商银行", alias: "曦海银行", sector: "金融" },
    { symbol: "sh601318", name: "中国平安", alias: "安澜保险", sector: "金融" },
    { symbol: "sh600900", name: "长江电力", alias: "江澜水电", sector: "公用事业" },
    { symbol: "sh600011", name: "华能国际", alias: "北辰电力", sector: "公用事业" },
    { symbol: "sh600276", name: "恒瑞医药", alias: "和信医药", sector: "医药" },
    { symbol: "sz000538", name: "云南白药", alias: "云岭制药", sector: "医药" },
] as const;

export type Security = (typeof securities)[number];
export type MarketQuote = {
    symbol: string;
    cents: number;
    previousCents: number;
    observedAt: string;
    suspended: boolean;
};
export type Candle = { day: string; open: number; close: number; high: number; low: number; volume: number };
export type MarketBoard = { quotes: MarketQuote[]; fetchedAt: number };

export function marketDay(timestamp: number | string) {
    return new Date(new Date(timestamp).getTime() + 8 * 3600000).toISOString().slice(0, 10);
}

export function marketClock(timestamp: number | string) {
    return new Date(new Date(timestamp).getTime() + 8 * 3600000).toISOString().slice(11, 16);
}

export function tradeBasis(quote: MarketQuote, now: number): "session" | "close" | null {
    const seen = Date.parse(quote.observedAt);
    if (quote.suspended || !Number.isFinite(seen) || seen > now + 60_000 || now - seen > 10 * 86400000) return null;
    const time = marketClock(now);
    const weekday = new Date(marketDay(now)).getUTCDay();
    const active = weekday >= 1 && weekday <= 5 && ((time >= "09:30" && time < "11:30") || (time >= "13:00" && time < "15:00"));
    if (active && marketDay(seen) === marketDay(now) && now - seen <= 5 * 60_000) return "session";

    // Previous sessions can be reviewed after hours and on holidays. An old intraday quote cannot stand in for the close.
    return marketClock(seen) >= "15:00" ? "close" : null;
}

export function parseTencentQuotes(raw: string): MarketQuote[] {
    const known = new Set<string>(securities.map(item => item.symbol));
    const quotes = new Map<string, MarketQuote>();
    for (const [, symbol, payload] of raw.matchAll(/\bv_((?:sh|sz)\d{6})="([^"]*)"/g)) {
        if (!known.has(symbol)) continue;
        const fields = payload.split("~");
        const [, year, month, day, hour, minute, second] = fields[30]?.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/) ?? [];
        const observedAt = `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`;
        const cents = Math.round(Number(fields[3]) * 100);
        const previousCents = Math.round(Number(fields[4]) * 100);
        if (!Number.isFinite(Date.parse(observedAt)) || fields[2] !== symbol.slice(2) ||
            !Number.isSafeInteger(cents) || cents <= 0 || !Number.isSafeInteger(previousCents) || previousCents <= 0) continue;
        quotes.set(symbol, { symbol, cents, previousCents, observedAt, suspended: !(Number(fields[5]) > 0 && Number(fields[6]) > 0) });
    }
    return [...quotes.values()];
}

export function parseTencentCandles(rows: unknown): Candle[] {
    const candles = new Map<string, Candle>();
    if (!Array.isArray(rows)) return [];
    for (const row of rows) {
        if (!Array.isArray(row) || typeof row[0] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row[0])) continue;
        const [open, close, high, low, volume] = row.slice(1, 6).map(Number);
        if (![open, close, high, low].every(value => Number.isFinite(value) && value > 0) ||
            high < Math.max(open, close) || low > Math.min(open, close) || !Number.isFinite(volume) || volume < 0) continue;
        candles.set(row[0], { day: row[0], open, close, high, low, volume });
    }
    return [...candles.values()].sort((a, b) => a.day.localeCompare(b.day));
}
