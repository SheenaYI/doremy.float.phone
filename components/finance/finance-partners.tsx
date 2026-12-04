"use client";

import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import type { CheckPhoneAssetsPayload } from "@/lib/checkphone-config";
import { loadPhoneSnapshot } from "@/lib/checkphone-storage";
import { financeAccountAt, investmentPerformance, yuan, type FinanceAccount } from "@/lib/finance-ledger";
import { riskProfiles, validInvestmentPreference, type InvestmentSnapshot } from "@/lib/finance-character";
import { marketClock, marketDay, securities } from "@/lib/finance-market";
import styles from "./finance.module.css";

type Props = {
    mode: "partner" | "compare";
    ownAccount: FinanceAccount;
    aliases: boolean;
    onCheckPhone: () => void;
};

export default function FinancePartners({ mode, ownAccount, aliases, onCheckPhone }: Props) {
    const [characters] = useState(loadCharacters);
    const [id, setId] = useState(characters[0]?.id ?? "");
    const [read, setRead] = useState<{ id: string; snapshot?: InvestmentSnapshot }>();
    const character = characters.find(item => item.id === id);
    const snapshot = read?.id === id ? read.snapshot : undefined;

    useEffect(() => {
        let current = true;
        if (!id) return;
        void loadPhoneSnapshot<CheckPhoneAssetsPayload>(id, "assets").then(row => {
            if (!current) return;
            const value = row?.characterId === id && row.appId === "assets" ? row.payload.investment : undefined;
            const snapshot = value && Number.isFinite(Date.parse(value.capturedAt)) && value.preference &&
                validInvestmentPreference(value.preference) && Array.isArray(value.account?.entries) && Array.isArray(value.account?.positions) ? value : undefined;
            setRead({ id, snapshot });
        });
        return () => { current = false; };
    }, [id]);

    const yours = snapshot ? investmentPerformance(financeAccountAt(ownAccount, Date.parse(snapshot.capturedAt)), snapshot.board) : null;
    const theirs = snapshot ? investmentPerformance(snapshot.account, snapshot.board) : null;
    const label = character?.name ?? "他的组合";
    const stockLabel = (symbol: string) => {
        const stock = securities.find(item => item.symbol === symbol);
        return (aliases ? stock?.alias : stock?.name) ?? symbol;
    };

    return <div className={styles.partner}>
        {characters.length > 0 && <label className={styles.partnerSelect}>角色<select value={id} onChange={event => setId(event.target.value)}>
            {characters.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select></label>}
        {!snapshot || !yours || !theirs ? <section className={styles.panel}>
            <div className={styles.titleRow}><h2>{mode === "compare" ? "组合对比" : "私人投资账户"}</h2><LockKeyhole size={17}/></div>
            <p className={styles.caption}>{!id ? "先建立角色，再从查手机查看角色投资。" :
                read?.id !== id ? "正在读取上次的资产快照…" : "还没有这位角色的投资快照。在查手机的资产页开启投资账户，再手动刷新资产。"}</p>
            {!!id && <button className={styles.secondary} type="button" onClick={onCheckPhone}>前往查手机</button>}
        </section> : <>
            <div className={styles.snapshotBar}>
                <span>查手机快照 · {marketDay(snapshot.capturedAt).slice(5)} {marketClock(snapshot.capturedAt)}</span>
                <button type="button" className={styles.secondary} onClick={onCheckPhone}>查手机</button>
            </div>
            {mode === "partner" ? <>
                <section className={styles.panel}>
                    <p className={styles.kicker}>PRIVATE PORTFOLIO</p>
                    <h2>{label}的投资账户</h2>
                    <strong className={styles.heroValue}>{theirs.equity === null ? "—" : yuan(theirs.equity)}</strong>
                    <div className={styles.metrics}><Measure label="投资现金" value={snapshot.account.cashCents}/><Measure label="累计投资损益" value={theirs.profit}/></div>
                </section>
                <div className={styles.sectionTitle}><h2>投资偏好</h2><span>按快照显示</span></div>
                <section className={styles.panel}>
                    <strong>{riskProfiles[snapshot.preference.risk].label} · {snapshot.preference.sector}</strong>
                    <p className={styles.caption}>{riskProfiles[snapshot.preference.risk].approach}，单只仓位上限 {riskProfiles[snapshot.preference.risk].cap * 100}%</p>
                </section>
                <div className={styles.sectionTitle}><h2>证券持仓</h2><span>{theirs.positions.length} 只</span></div>
                {!theirs.positions.length && <p className={styles.empty}>暂无证券持仓。</p>}
                {theirs.positions.map(position => <div className={styles.timeline} key={position.symbol}>
                    <span><strong>{stockLabel(position.symbol)}</strong><small>{position.shares} 股 · 成本 {yuan(position.costCents)}</small></span>
                    <b>{position.value === null ? "—" : yuan(position.value)}</b>
                </div>)}
                <div className={styles.sectionTitle}><h2>投资流水</h2><span>{snapshot.account.entries.length} 笔</span></div>
                {!snapshot.account.entries.length && <p className={styles.empty}>暂无投资流水。</p>}
                {snapshot.account.entries.slice(0, 30).map(entry => <div className={styles.timeline} key={entry.id}>
                    <span><strong>{"quote" in entry ? `${entry.kind === "buy" ? "买入" : "卖出"} ${stockLabel(entry.quote.symbol)}` : entry.kind === "deposit" ? "转入投资现金" : "转回角色账本"}</strong>
                        <small>{marketDay(entry.at)}{"shares" in entry && ` · ${entry.shares} 股 × ${yuan(entry.quote.cents)}`}</small>
                        {"reason" in entry && entry.reason && <small>{entry.reason}</small>}
                    </span>
                    <b>{yuan(entry.cents)}</b>
                </div>)}
            </> : <>
                <section className={styles.panel}>
                    <h2>组合表现</h2>
                    <p className={styles.caption}>同一查手机截止时间 · 同一报价快照 · CNY</p>
                    <ReturnBars yours={yours.returnPercent} theirs={theirs.returnPercent} label={label}/>
                    <p className={styles.caption}>收益率 = 累计投资损益 ÷ 累计转入资金。转入转出本身不计作收益，双方起始日可不同。</p>
                    {!snapshot.board && <p className={styles.caption}>此快照缺少报价，含持仓的资产和收益暂不可计算。</p>}
                </section>
                <div className={styles.sectionTitle}><h2>账户对比</h2></div>
                <table className={styles.comparison}>
                    <thead><tr><th scope="col">指标</th><th scope="col">我的组合</th><th scope="col">{label}</th></tr></thead>
                    <tbody>
                        <tr><th scope="row">首次入金</th><td>{yours.since ? marketDay(yours.since) : "—"}</td><td>{theirs.since ? marketDay(theirs.since) : "—"}</td></tr>
                        <CompareRow label="总资产" yours={yours.equity} theirs={theirs.equity}/>
                        <CompareRow label="证券市值" yours={yours.value} theirs={theirs.value}/>
                        <CompareRow label="累计投资损益" yours={yours.profit} theirs={theirs.profit}/>
                        <CompareRow label="已实现盈亏" yours={yours.realized} theirs={theirs.realized}/>
                        <CompareRow label="浮动盈亏" yours={yours.unrealized} theirs={theirs.unrealized}/>
                    </tbody>
                </table>
            </>}
        </>}
    </div>;
}

function amount(value: number | null) { return value === null ? "—" : yuan(value); }

function Measure({ label, value }: { label: string; value: number | null }) {
    return <div className={styles.metric}><span>{label}</span><strong>{amount(value)}</strong></div>;
}

function CompareRow({ label, yours, theirs }: { label: string; yours: number | null; theirs: number | null }) {
    return <tr><th scope="row">{label}</th><td>{amount(yours)}</td><td>{amount(theirs)}</td></tr>;
}

function formatReturn(value: number | null) {
    if (value === null) return "—";
    if (value !== 0 && Math.abs(value) < .01) return value < 0 ? "亏损 <0.01%" : "盈利 <0.01%";
    return `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function ReturnBars({ yours, theirs, label }: { yours: number | null; theirs: number | null; label: string }) {
    const scale = Math.max(1, Math.abs(yours ?? 0), Math.abs(theirs ?? 0));
    return <div className={styles.returnBars}>
        {[{ name: "我的组合", value: yours }, { name: label, value: theirs }].map(({ name, value }, index) => {
            const width = value === null ? 0 : 50 * Math.abs(value) / scale;
            return <div key={index}>
                <span>{name}</span><strong>{formatReturn(value)}</strong>
                <div className={styles.returnTrack} aria-hidden="true"><i data-owner={index ? "partner" : "self"}
                    style={{ width: `${width}%`, left: `${value !== null && value < 0 ? 50 - width : 50}%` }}/></div>
            </div>;
        })}
    </div>;
}
