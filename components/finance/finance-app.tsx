"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRightLeft, ChartCandlestick, ChevronRight, RefreshCw, Settings2, Star, Wallet } from "lucide-react";
import { centsFromInput, emptyFinance, financeOverview, stockAmount, tradableShares, yuan } from "@/lib/finance-ledger";
import { marketClock, marketDay, securities, tradeBasis, type Candle, type MarketBoard, type MarketQuote, type Security } from "@/lib/finance-market";
import { kvGet, kvSet } from "@/lib/kv-db";
import { loadWalletState, tradeWalletInvestment, transferWalletInvestment, WALLET_UPDATED_EVENT } from "@/lib/wallet-storage";
import styles from "./finance.module.css";
import FinancePartners from "./finance-partners";

type Order =
    | { kind: "deposit" | "withdraw"; id: string; cents: number }
    | { kind: "buy" | "sell"; id: string; shares: number; quote: MarketQuote; fetchedAt: number };

const SECTORS = ["全部", "自选", ...new Set(securities.map(stock => stock.sector))];
const PREF_KEY = "finance-display-v1";
const DEFAULT_PREFS = { light: false, redUp: true, aliases: true, watch: [] as string[] };
const sign = (cents: number) => (cents > 0 ? "+" : cents < 0 ? "−" : "") + yuan(Math.abs(cents));
const shortDate = (timestamp: string) => `${marketDay(timestamp).slice(5)} ${marketClock(timestamp)}`;

function loadDisplay(): typeof DEFAULT_PREFS {
    try {
        const candidate = JSON.parse(kvGet(PREF_KEY) || "{}");
        return {
            light: candidate.light === true, redUp: candidate.redUp !== false, aliases: candidate.aliases !== false,
            watch: Array.isArray(candidate.watch) ? candidate.watch.filter((item: unknown): item is string => typeof item === "string") : [],
        };
    } catch { return DEFAULT_PREFS; }
}

export default function FinanceApp({ onClose, onWallet, onCheckPhone, initialTab = "market", initialScope = "mine" }: {
    onClose: () => void;
    onWallet: () => void;
    onCheckPhone: () => void;
    initialScope?: "mine" | "partner" | "compare";
    initialTab?: "market" | "account";
}) {
    const [tab, setTab] = useState<"market" | "account">(initialTab);
    const [scope, setScope] = useState(initialScope);
    const [wallet, setWallet] = useState(loadWalletState);
    const [display, setDisplay] = useState(loadDisplay);
    const [sector, setSector] = useState("全部");
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState<Security | null>(null);
    const [board, setBoard] = useState<MarketBoard | null>(null);
    const [loading, setLoading] = useState(true);
    const [marketError, setMarketError] = useState("");
    const [settings, setSettings] = useState(false);
    const [entry, setEntry] = useState<Order["kind"] | null>(null);
    const [input, setInput] = useState("");
    const [review, setReview] = useState<Order | null>(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const pending = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const content = useRef<HTMLElement>(null);

    const refresh = useCallback(async () => {
        controller.current?.abort();
        const request = new AbortController();
        controller.current = request;
        setLoading(true);
        try {
            const response = await fetch("/api/finance", { cache: "no-store", signal: request.signal });
            if (!response.ok) throw new Error();
            const next: MarketBoard = await response.json();
            if (!request.signal.aborted) {
                setBoard(next);
                setMarketError("");
            }
        } catch {
            if (!request.signal.aborted) setMarketError("刷新失败，请稍后重试。");
        } finally {
            if (!request.signal.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
        const scan = window.setInterval(() => { if (!document.hidden) void refresh(); }, 60_000);
        const sync = () => setWallet(loadWalletState());
        window.addEventListener(WALLET_UPDATED_EVENT, sync);
        return () => {
            window.clearInterval(scan);
            window.removeEventListener(WALLET_UPDATED_EVENT, sync);
            controller.current?.abort();
        };
    }, [refresh]);

    const quotes = useMemo(() => new Map(board?.quotes.map(quote => [quote.symbol, quote])), [board]);
    const account = wallet.investment ?? emptyFinance();
    const overview = financeOverview(account, board);
    const quote = selected ? quotes.get(selected.symbol) : undefined;
    const basis = quote ? tradeBasis(quote, Date.now()) : null;
    const quoteReady = !!(board && Date.now() - board.fetchedAt <= 120_000 && !marketError && basis && !loading);
    const chosenPosition = account.positions.find(item => item.symbol === selected?.symbol);
    const availableShares = quote ? tradableShares(chosenPosition, marketDay(quote.observedAt)) : 0;
    const list = securities.filter(stock => {
        if (sector === "自选" && !display.watch.includes(stock.symbol)) return false;
        if (sector !== "全部" && sector !== "自选" && stock.sector !== sector) return false;
        return !query.trim() || `${stock.name} ${stock.alias} ${stock.symbol}`.toLowerCase().includes(query.trim().toLowerCase());
    });

    const stockName = (stock: Security | undefined) => stock ? (display.aliases ? stock.alias : stock.name) : undefined;

    function changeDisplay(patch: Partial<typeof display>) {
        const next = { ...display, ...patch };
        kvSet(PREF_KEY, JSON.stringify(next));
        setDisplay(next);
    }

    function rangeTop() { content.current?.scrollTo({ top: 0 }); }

    function showStock(stock: Security) {
        setSelected(stock);
        setNotice("");
        rangeTop();
    }

    function showTab(next: "market" | "account") {
        setTab(next);
        setSelected(null);
        rangeTop();
    }

    function start(kind: Order["kind"]) {
        setEntry(kind);
        setInput("");
        setError("");
        setNotice("");
        setReview(null);
    }

    function prepare() {
        if (!entry) return;
        setError("");
        const id = crypto.randomUUID();
        if (entry === "deposit" || entry === "withdraw") {
            const cents = centsFromInput(input);
            const available = entry === "deposit" ? Math.round(wallet.balance * 100) : account.cashCents;
            if (cents <= 0) { setError("请输入有效的金额，最多两位小数。"); return; }
            if (cents > available) { setError("可用余额不足。"); return; }
            setReview({ kind: entry, id, cents });
        } else if (quote && quoteReady && board) {
            const shares = /^\d+$/.test(input.trim()) ? Number(input) : 0;
            try {
                stockAmount(quote, shares);
                setReview({ kind: entry, id, shares, quote, fetchedAt: board.fetchedAt });
            } catch (reason) {
                setError((reason as Error).message);
            }
        } else {
            setError("当前报价不可成交，请关闭确认窗并刷新行情。");
        }
    }

    async function confirm() {
        if (!review || pending.current) return;
        setError("");
        setBusy(true);
        pending.current = true;
        try {
            if ("shares" in review) await tradeWalletInvestment({ ...review, side: review.kind });
            else await transferWalletInvestment({ ...review, direction: review.kind });
            setNotice("shares" in review ? "虚拟成交已记录，可在账户查看。" : "划转成功，钱包与投资流水已同步。");
            setReview(null);
            setEntry(null);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "操作未完成，请重试。");
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    const isTrade = entry === "buy" || entry === "sell";
    const entryName = entry === "buy" ? "买入" : entry === "sell" ? "卖出" : entry === "deposit" ? "从钱包转入" : "转回钱包";
    const fees = review && "shares" in review ? stockAmount(review.quote, review.shares) : null;

    return <div className={styles.app} data-light={display.light} data-red-up={display.redUp}>
        <header className={styles.header}>
            <button type="button" aria-label="返回" onClick={() => selected ? setSelected(null) : onClose()}><ArrowLeft size={21}/></button>
            <span>CAPITAL & CO.</span>
            <button type="button" aria-label="金融设置" onClick={() => setSettings(true)}><Settings2 size={20}/></button>
        </header>
        <main ref={content} className={styles.content}>
            {selected ? <>
                <div className={styles.titleRow}>
                    <div><p className={styles.kicker}>{selected.symbol.slice(2)} · {selected.sector === "指数" ? "指数" : selected.symbol.startsWith("sh") ? "上海证券交易所" : "深圳证券交易所"}</p><h1>{stockName(selected)}</h1></div>
                    <button className={styles.iconButton} type="button" aria-label="自选" aria-pressed={display.watch.includes(selected.symbol)} onClick={() => changeDisplay({ watch: display.watch.includes(selected.symbol) ? display.watch.filter(item => item !== selected.symbol) : [...display.watch, selected.symbol] })}><Star size={19} fill={display.watch.includes(selected.symbol) ? "currentColor" : "none"}/></button>
                </div>
                <section className={styles.panel}>
                    {display.aliases && <p className={styles.caption}>行情映射 · {selected.name}</p>}
                    <div className={styles.titleRow}><div><span className={styles.caption}>{selected.sector === "指数" ? "最新点位" : "最新报价 · CNY"}</span><strong className={styles.heroValue}>{quote ? (selected.sector === "指数" ? (quote.cents / 100).toFixed(2) : yuan(quote.cents)) : "—"}</strong></div><QuoteChange quote={quote}/></div>
                    <p className={styles.caption}>{quote ? `腾讯证券 · ${shortDate(quote.observedAt)} 北京时间${quote.suspended ? " · 无成交报价" : ""}` : "暂无报价"}</p>
                    <DailyChart key={selected.symbol} symbol={selected.symbol}/>
                </section>
                {selected.sector !== "指数" && <section className={styles.tradeBar}>
                    <p className={styles.caption}>{!quoteReady ? "当前报价不可用于成交" : basis === "close" ? "收盘复盘 · 按最近收盘价虚拟成交" : "盘中 · 按显示报价虚拟成交"}</p>
                    {chosenPosition && <p className={styles.caption}>持有 {chosenPosition.shares} 股 · 可卖 {availableShares} 股</p>}
                    <div className={styles.actions}><button type="button" className={styles.primary} disabled={!quoteReady} onClick={() => start("buy")}>买入</button><button type="button" className={styles.secondary} disabled={!quoteReady || !availableShares} onClick={() => start("sell")}>卖出</button></div>
                </section>}
            </> : tab === "market" ? <>
                <div className={styles.titleRow}><div><p className={styles.kicker}>MARKET WATCH</p><h1>市场.</h1></div><button type="button" className={styles.iconButton} onClick={() => void refresh()} disabled={loading} aria-label="刷新行情"><RefreshCw size={19}/></button></div>
                <div className={styles.indices}>
                    {securities.filter(stock => stock.sector === "指数").map(stock => {
                        const snapshot = quotes.get(stock.symbol);
                        return <button type="button" key={stock.symbol} className={styles.panel} onClick={() => showStock(stock)}>
                            <span>{stockName(stock)}</span><strong>{snapshot ? (snapshot.cents / 100).toFixed(2) : "—"}</strong><QuoteChange quote={snapshot}/>
                        </button>;
                    })}
                </div>
                <p className={styles.caption}>腾讯证券 · {board ? `拉取于 ${marketClock(board.fetchedAt)}（北京时间，报价可能延迟）` : loading ? "正在读取行情" : "暂无报价"}</p>
                <div className={styles.sectionTitle}><h2>精选股票</h2><span>沪深 A 股 · CNY</span></div>
                <input className={styles.search} aria-label="搜索精选股票" placeholder="搜索化名、原名或代码" value={query} onChange={event => setQuery(event.target.value)}/>
                <div className={styles.filters} aria-label="行业筛选">{SECTORS.map(item => <button type="button" key={item} aria-pressed={item === sector} onClick={() => setSector(item)}>{item}</button>)}</div>
                <div className={styles.tableHeader}><span>公司 / 代码</span><span>最新价 / 涨跌</span></div>
                {list.filter(stock => stock.sector !== "指数" || sector !== "全部").map(stock => {
                    const snapshot = quotes.get(stock.symbol);
                    return <button type="button" key={stock.symbol} className={styles.stockRow} onClick={() => showStock(stock)}>
                        <span><strong>{stockName(stock)}</strong><small>{stock.symbol.slice(2)} · {stock.sector}</small></span>
                        <span><strong>{snapshot ? (snapshot.cents / 100).toFixed(2) : "—"}</strong><QuoteChange quote={snapshot}/></span><ChevronRight size={15}/>
                    </button>;
                })}
                {!list.length && <p className={styles.empty}>{sector === "自选" && !query ? "在股票详情点星标，即可加入自选。" : "没有匹配的标的。"}</p>}
            </> : <>
                <div className={styles.titleRow}><div><p className={styles.kicker}>PORTFOLIO OVERVIEW</p><h1>财富管理.</h1></div><button className={styles.iconButton} type="button" aria-label="打开钱包" onClick={onWallet}><Wallet size={20}/></button></div>
                <div className={styles.scopes} aria-label="投资账户视图">
                    <button type="button" aria-pressed={scope === "mine"} onClick={() => setScope("mine")}>我的账户</button>
                    <button type="button" aria-pressed={scope === "partner"} onClick={() => setScope("partner")}>他的账户</button>
                    <button type="button" aria-pressed={scope === "compare"} onClick={() => setScope("compare")}>组合对比</button>
                </div>
                {scope !== "mine" ? <FinancePartners mode={scope} ownAccount={account} aliases={display.aliases} onCheckPhone={onCheckPhone} /> : <>
                <section className={styles.panel}>
                    <span className={styles.caption}>我的账户 · 总资产 / CNY</span>
                    <strong className={styles.heroValue}>{overview.equity === null ? "—" : yuan(overview.equity)}</strong>
                    <div className={styles.metrics}><Metric label="投资现金" cents={account.cashCents}/><Metric label="证券市值" cents={overview.value}/></div>
                    <div className={styles.metrics}><Metric label="已实现盈亏" cents={overview.realized} signed/><Metric label="浮动盈亏" cents={overview.unrealized} signed/></div>
                    {overview.value === null && <p className={styles.caption}>部分持仓缺少报价，市值与浮动盈亏暂不可计算。</p>}
                </section>
                {overview.equity !== null && overview.equity > 0 && overview.value !== null &&
                    <Allocation cash={account.cashCents} securitiesValue={overview.value} />}
                <section className={styles.cash}>
                    <div><span className={styles.caption}>钱包可用余额</span><strong>{yuan(Math.round(wallet.balance * 100))}</strong></div><ArrowRightLeft size={18}/>
                    <div className={styles.actions}><button type="button" className={styles.primary} onClick={() => start("deposit")}>从钱包转入</button><button type="button" className={styles.secondary} onClick={() => start("withdraw")}>转回钱包</button></div>
                </section>
                <div className={styles.sectionTitle}><h2>证券持仓</h2><span>{overview.positions.length} 只</span></div>
                {overview.positions.length === 0 && <p className={styles.empty}>暂无持仓。转入资金后，可以从市场选择股票。</p>}
                {overview.positions.map(position => {
                    const stock = securities.find(item => item.symbol === position.symbol);
                    return <button type="button" key={position.symbol} className={styles.stockRow} disabled={!stock} onClick={() => { if (stock) showStock(stock); }}>
                        <span><strong>{stockName(stock) || position.symbol}</strong><small>{position.shares} 股 · 均价 {yuan(Math.round(position.costCents / position.shares))}</small></span>
                        <span><strong>{position.value === null ? "—" : yuan(position.value)}</strong><small data-move={position.unrealized === null ? 0 : Math.sign(position.unrealized)}>{position.unrealized === null ? "—" : sign(position.unrealized)}</small></span>
                        <ChevronRight size={15}/>
                    </button>;
                })}
                <div className={styles.sectionTitle}><h2>账户流水</h2><span>{account.entries.length} 笔</span></div>
                {!account.entries.length && <p className={styles.empty}>暂无划转或成交记录。</p>}
                {account.entries.slice(0, 30).map(item => {
                    const title = item.kind === "deposit" ? "钱包转入" : item.kind === "withdraw" ? "转回钱包" :
                        `${item.kind === "buy" ? "买入" : "卖出"} ${"quote" in item ? stockName(securities.find(stock => stock.symbol === item.quote.symbol)) || item.quote.symbol : ""}`;
                    const direction = item.kind === "deposit" || item.kind === "sell" ? 1 : -1;
                    return <div className={styles.timeline} key={item.id}><span><strong>{title}</strong><small>{shortDate(item.at)}{("shares" in item) && ` · ${item.shares} 股 @ ${yuan(item.quote.cents)} · 费 ${yuan(item.feeCents)}`}</small></span>
                        <b>{sign(direction * item.cents - ("feeCents" in item ? item.feeCents : 0))}</b></div>;
                })}
                </>}
            </>}
            <div aria-live="polite" className={styles.notice}>{notice || marketError}</div>
        </main>
        <nav className={styles.nav} aria-label="金融导航">
            <button type="button" aria-pressed={tab === "market"} onClick={() => showTab("market")}><ChartCandlestick size={19}/>市场</button>
            <button type="button" aria-pressed={tab === "account"} onClick={() => showTab("account")}><Wallet size={19}/>账户</button>
        </nav>
        {settings && <Sheet title="金融设置" onClose={() => setSettings(false)}>
            <p className={styles.caption}>投资账户使用 Float 钱包内的虚拟资金，所有成交仅记在本机账本。</p>
            <div className={styles.setting}><span>浅色主题</span><input type="checkbox" checked={display.light} onChange={event => changeDisplay({ light: event.target.checked })} aria-label="浅色主题"/></div>
            <div className={styles.setting}><span>使用标的化名</span><input type="checkbox" checked={display.aliases} onChange={event => changeDisplay({ aliases: event.target.checked })} aria-label="使用标的化名"/></div>
            <div className={styles.setting}><span>红涨绿跌</span><input type="checkbox" checked={display.redUp} onChange={event => changeDisplay({ redUp: event.target.checked })} aria-label="红涨绿跌"/></div>
        </Sheet>}
        {entry && <Sheet title={review ? `确认${entryName}` : entryName} onClose={() => { if (!busy) { setEntry(null); setReview(null); } }}>
            {!review && <form className={styles.form} onSubmit={event => { event.preventDefault(); prepare(); }}>
                <p className={styles.caption}>{isTrade ? `${stockName(selected ?? undefined)} · ${quote ? yuan(quote.cents) : "—"} / 股${entry === "sell" ? ` · 可卖 ${availableShares} 股` : ""}` : `可用 ${yuan(entry === "deposit" ? Math.round(wallet.balance * 100) : account.cashCents)}`}</p>
                <label>{isTrade ? "股数" : "金额（CNY）"}<input required inputMode={isTrade ? "numeric" : "decimal"} value={input} onChange={event => setInput(event.target.value)} /></label>
                {isTrade && <p className={styles.caption}>{entry === "buy" && (selected?.symbol.startsWith("sh688") ? "至少买入 200 股。" : "按 100 股的整数倍买入。")}新买入股票按报价交易日 T+1 解锁。</p>}
                <button type="submit" className={styles.primary}>核对{isTrade ? "交易" : "划转"}</button>
            </form>}
            {review && <div className={styles.form}>
                {"shares" in review && fees ? <>
                    <p>{stockName(selected ?? undefined)} · {review.shares} 股 × {yuan(review.quote.cents)}</p>
                    <p className={styles.caption}>腾讯证券 · {shortDate(review.quote.observedAt)} 北京时间 · 练习手续费 {yuan(fees.fee)}（万分之三）</p>
                    <strong>{review.kind === "buy" ? "合计扣款 " + yuan(fees.gross + fees.fee) : "预计入账 " + yuan(fees.gross - fees.fee)}</strong>
                    <p className={styles.caption}>这是一笔本地虚拟成交，不会向证券市场发送委托。</p>
                </> : "cents" in review && <><strong>{yuan(review.cents)}</strong><p className={styles.caption}>在钱包余额和投资现金之间划转。两边都会记录同一笔流水。</p></>}
                <div className={styles.actions}><button type="button" className={styles.secondary} disabled={busy} onClick={() => { setReview(null); setError(""); }}>返回修改</button><button type="button" className={styles.primary} disabled={busy} onClick={() => void confirm()}>{busy ? "正在记账" : isTrade ? "确认虚拟成交" : "确认划转"}</button></div>
            </div>}
            {error && <p role="alert" className={styles.error}>{error}</p>}
        </Sheet>}
    </div>;
}

function Allocation({ cash, securitiesValue }: { cash: number; securitiesValue: number }) {
    const total = cash + securitiesValue;
    const stockPercent = Math.round(securitiesValue / total * 100);
    return <section className={styles.allocation} aria-label="资产配置">
        <div className={styles.allocationRing} aria-hidden="true" style={{ background: `conic-gradient(var(--fin-gold) ${stockPercent}%, var(--fin-allocation-cash) 0)` }} />
        <div><h2>资产配置</h2><p><i />证券市值 <b>{stockPercent}%</b></p><p><i />投资现金 <b>{100 - stockPercent}%</b></p></div>
    </section>;
}

function Metric({ label, cents, signed = false }: { label: string; cents: number | null; signed?: boolean }) {
    return <div className={styles.metric}><span>{label}</span><strong data-move={signed && cents !== null ? Math.sign(cents) : undefined}>{cents === null ? "—" : signed ? sign(cents) : yuan(cents)}</strong></div>;
}

function QuoteChange({ quote }: { quote?: MarketQuote }) {
    const change = quote ? (quote.cents - quote.previousCents) / quote.previousCents * 100 : 0;
    return <small data-move={Math.sign(change)}>{quote ? `${change > 0 ? "+" : ""}${change.toFixed(2)}%` : "—"}</small>;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    return <dialog ref={dialog} className={styles.sheet} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
        <div className={styles.titleRow}><h2>{title}</h2><button type="button" className={styles.iconButton} aria-label="关闭" onClick={onClose}>×</button></div>
        {children}
    </dialog>;
}

function DailyChart({ symbol }: { symbol: string }) {
    const [candles, setCandles] = useState<Candle[]>([]);
    const [failed, setFailed] = useState(false);
    const [range, setRange] = useState(22);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const request = new AbortController();
        fetch("/api/finance?symbol=" + symbol, { signal: request.signal }).then(async response => {
            if (!response.ok) throw new Error();
            const result = await response.json();
            if (!request.signal.aborted) setCandles(result.candles);
        }).catch(() => { if (!request.signal.aborted) setFailed(true); });
        return () => request.abort();
    }, [symbol, attempt]);

    const bars = candles.slice(-range);
    const peak = Math.max(...bars.map(bar => bar.high));
    const bottom = Math.min(...bars.map(bar => bar.low));
    const highestVolume = Math.max(1, ...bars.map(bar => bar.volume));
    const y = (value: number) => 135 - (value - bottom) / (peak - bottom || 1) * 116;
    const slot = 310 / bars.length;
    return <div className={styles.chart}>
        <div className={styles.titleRow}><strong>日 K 线</strong><div className={styles.ranges}>{[[5, "1周"], [22, "1月"], [66, "3月"]].map(([size, label]) =>
            <button type="button" key={size} aria-pressed={range === size} onClick={() => setRange(Number(size))}>{label}</button>)}</div></div>
        {bars.length > 0 ? <>
            <svg viewBox="0 0 350 191" role="img" aria-label="日线蜡烛图及成交量">
                {[19, 77, 135].map((height, index) => <g key={height}><line x1="0" x2="309" y1={height} y2={height} className={styles.grid}/><text x="315" y={height + 4}>{[peak, (peak + bottom) / 2, bottom][index].toFixed(1)}</text></g>)}
                {bars.map((bar, index) => {
                    const x = slot * (index + .5);
                    const move = Math.sign(bar.close - bar.open);
                    const volumeHeight = bar.volume / highestVolume * 35;
                    return <g key={bar.day} data-move={move}>
                        <line x1={x} x2={x} y1={y(bar.high)} y2={y(bar.low)} stroke="currentColor"/>
                        <rect x={x - slot * .34} width={slot * .68} y={Math.min(y(bar.open), y(bar.close))} height={Math.max(1.1, Math.abs(y(bar.open) - y(bar.close)))} fill="currentColor"/>
                        <rect x={x - slot * .34} width={slot * .68} y={187 - volumeHeight} height={volumeHeight} fill="currentColor" opacity=".42"/>
                    </g>;
                })}
            </svg>
            <div className={styles.chartDates}><span>{bars[0].day}</span><span>成交量（手） · 不复权</span><span>{bars.at(-1)?.day}</span></div>
        </> : failed ? <button type="button" className={styles.secondary} onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>日线加载失败 · 重试</button> : <p className={styles.caption}>正在读取日线…</p>}
    </div>;
}
