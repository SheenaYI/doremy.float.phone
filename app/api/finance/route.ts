import { parseTencentCandles, parseTencentQuotes, securities, type MarketBoard } from "@/lib/finance-market";

export const runtime = "nodejs";

const cacheHeaders = { "Cache-Control": "public, max-age=0, s-maxage=30" };
let board: MarketBoard | undefined;
let inFlight: Promise<MarketBoard> | undefined;

async function requestProvider(url: string) {
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6500) });
    if (!response.ok) throw new Error("行情服务暂不可用");
    return response;
}

async function getBoard() {
    if (board && Date.now() - board.fetchedAt < 25_000) return board;
    if (!inFlight) {
        inFlight = (async () => {
            const response = await requestProvider("https://qt.gtimg.cn/q=" + securities.map(item => item.symbol).join(","));
            const quotes = parseTencentQuotes(new TextDecoder("gb18030").decode(await response.arrayBuffer()));
            if (!quotes.length) throw new Error("行情源暂未返回有效报价");
            board = { quotes, fetchedAt: Date.now() };
            return board;
        })().finally(() => { inFlight = undefined; });
    }
    return inFlight;
}

export async function GET(request: Request) {
    const symbol = new URL(request.url).searchParams.get("symbol");
    if (symbol !== null && !securities.some(item => item.symbol === symbol)) {
        return Response.json({ error: "标的不在精选列表中" }, { status: 400 });
    }
    try {
        if (symbol === null) return Response.json(await getBoard(), { headers: cacheHeaders });
        const history = await requestProvider(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,,,66,`);
        const data = await history.json();
        const candles = parseTencentCandles(data?.data?.[symbol]?.day);
        if (!candles.length) throw new Error("暂无有效日线");
        return Response.json({ candles }, { headers: { "Cache-Control": "no-store" } });
    } catch {
        return Response.json({ error: "腾讯证券行情暂不可用，请稍后刷新" }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
}
