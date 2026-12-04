"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import {
    CHARACTER_LEDGER_UPDATED_EVENT, confirmCharacterInvestmentTrade, loadCharacterLedger,
    setCharacterInvestmentPreference, transferCharacterInvestment,
} from "@/lib/economy/character-ledger";
import { preferredSectors, proposeCharacterTrade, riskProfiles, type CharacterOrder, type InvestmentPreference } from "@/lib/finance-character";
import { centsFromInput, stockAmount, yuan } from "@/lib/finance-ledger";
import { marketClock, marketDay, securities, tradeBasis, type MarketBoard } from "@/lib/finance-market";
import styles from "./checkphone-investment.module.css";

export function CheckPhoneInvestmentPanel({ characterId, name, onBack }: {
    characterId: string; name: string; onBack: () => void;
}) {
    const [ledger, setLedger] = useState(() => loadCharacterLedger(characterId));
    const [risk, setRisk] = useState<InvestmentPreference["risk"]>(ledger?.investment?.preference.risk ?? "balanced");
    const [sector, setSector] = useState(ledger?.investment?.preference.sector ?? "全部行业");
    const [direction, setDirection] = useState<"deposit" | "withdraw">("deposit");
    const [amount, setAmount] = useState("");
    const [proposal, setProposal] = useState<{ order: CharacterOrder; board: MarketBoard } | null>(null);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const investment = ledger?.investment;
    const profileChanged = !investment || investment.preference.risk !== risk || investment.preference.sector !== sector;

    useEffect(() => {
        const sync = () => setLedger(loadCharacterLedger(characterId));
        window.addEventListener(CHARACTER_LEDGER_UPDATED_EVENT, sync);
        return () => window.removeEventListener(CHARACTER_LEDGER_UPDATED_EVENT, sync);
    }, [characterId]);

    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        setNotice("");
        try { await action(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : "操作未完成，请重试"); }
        finally { pending.current = false; setBusy(false); }
    }

    function transfer() {
        const cents = centsFromInput(amount);
        const id = crypto.randomUUID();
        void run(async () => {
            await transferCharacterInvestment(characterId, { id, direction, cents });
            setAmount("");
            setProposal(null);
            setNotice("角色资金划转已记账。");
        });
    }

    function draft(side: CharacterOrder["side"]) {
        if (!investment || profileChanged) return;
        setProposal(null);
        void run(async () => {
            const response = await fetch("/api/finance", { signal: AbortSignal.timeout(8000), cache: "no-store" });
            if (!response.ok) throw Error("行情暂不可用");
            const board: MarketBoard = await response.json();
            const order = proposeCharacterTrade(investment, board, side);
            setProposal({ order: { ...order, id: crypto.randomUUID() }, board });
        });
    }

    const order = proposal?.order;
    const stock = order && securities.find(item => item.symbol === order.quote.symbol);
    const fees = order && stockAmount(order.quote, order.shares);
    return <section className={styles.workspace} aria-label="角色投资账户">
        <header><button type="button" aria-label="返回查手机资产" onClick={onBack} disabled={busy}><ChevronLeft size={19}/></button><span>PRIVATE PORTFOLIO</span></header>
        <h1>{name}的投资账户</h1>
        <div className={styles.balance}>
            <div><small>角色账本余额</small><strong>{yuan(Math.round((ledger?.balance ?? 0) * 100))}</strong></div>
            <div><small>投资现金</small><strong>{yuan(investment?.account.cashCents ?? 0)}</strong></div>
        </div>
        <fieldset disabled={busy}>
            <legend>投资偏好</legend>
            <label>风险风格<select value={risk} onChange={event => { setRisk(event.target.value as InvestmentPreference["risk"]); setProposal(null); }}>
                {Object.entries(riskProfiles).map(([key, profile]) => <option key={key} value={key}>{profile.label}</option>)}
            </select></label>
            <label>偏好行业<select value={sector} onChange={event => { setSector(event.target.value); setProposal(null); }}>
                {preferredSectors.map(item => <option key={item}>{item}</option>)}
            </select></label>
            <p>{riskProfiles[risk].approach}，单只仓位上限 {riskProfiles[risk].cap * 100}%。</p>
            <button type="button" disabled={!profileChanged} onClick={() => void run(async () => {
                await setCharacterInvestmentPreference(characterId, { risk, sector });
                setNotice("投资偏好已保存。");
            })}>保存投资偏好</button>
        </fieldset>
        {investment && <>
            <form onSubmit={event => { event.preventDefault(); transfer(); }}>
                <fieldset disabled={busy}>
                    <legend>角色资金划转</legend>
                    <label>划转方向<select value={direction} onChange={event => setDirection(event.target.value === "withdraw" ? "withdraw" : "deposit")}>
                        <option value="deposit">从角色账本转入</option><option value="withdraw">转回角色账本</option>
                    </select></label>
                    <label>划转金额（CNY）<input value={amount} inputMode="decimal" onChange={event => setAmount(event.target.value)} required /></label>
                    <button type="submit">确认角色划转</button>
                </fieldset>
            </form>
            <fieldset disabled={busy}>
                <legend>交易提案</legend>
                <div className={styles.actions}>
                    <button type="button" disabled={profileChanged} onClick={() => draft("buy")}>拟定买入</button>
                    <button type="button" disabled={profileChanged || !investment.account.positions.length} onClick={() => draft("sell")}>拟定卖出</button>
                </div>
                {proposal && order && stock && fees && <div className={styles.proposal}>
                    <strong>{order.side === "buy" ? "买入" : "卖出"} {stock.alias} · {order.shares} 股</strong>
                    <p>行情映射 {stock.name} {stock.symbol.slice(2)} · {yuan(order.quote.cents)} / 股</p>
                    <p>腾讯证券 · {marketDay(order.quote.observedAt).slice(5)} {marketClock(order.quote.observedAt)} 北京时间 · {tradeBasis(order.quote, Date.now()) === "close" ? "收盘复盘" : "报价快照"}</p>
                    <p>{order.reason}</p>
                    <p>{order.side === "buy" ? "合计扣款" : "预计入账"} {yuan(order.side === "buy" ? fees.gross + fees.fee : fees.gross - fees.fee)} · 练习手续费 {yuan(fees.fee)}</p>
                    <div className={styles.actions}>
                        <button type="button" onClick={() => setProposal(null)}>取消提案</button>
                        <button type="button" onClick={() => void run(async () => {
                            await confirmCharacterInvestmentTrade(characterId, order, proposal.board);
                            setProposal(null);
                            setNotice("虚拟成交已记入角色账户。");
                        })}>确认角色虚拟成交</button>
                    </div>
                </div>}
            </fieldset>
        </>}
        <p className={styles.help}>修改只写入角色账本。返回查手机资产页并手动刷新后，金融页才会看到新的投资快照。</p>
        {busy && <p role="status">正在处理…</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
