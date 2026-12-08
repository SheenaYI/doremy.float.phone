"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Candle } from "@/lib/finance-market";
import styles from "./finance.module.css";

export function FinanceSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        dialog.current?.showModal();
    }, []);
    return <dialog ref={dialog} className={styles.sheet} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
        <div className={styles.titleRow}><h2>{title}</h2><button type="button" className={styles.iconButton} aria-label="关闭" onClick={onClose}>×</button></div>
        {children}
    </dialog>;
}

export function FinanceCandleChart({ candles, world = false, emptyText = "暂无行情" }: {
    candles: Candle[]; world?: boolean; emptyText?: string;
}) {
    const [range, setRange] = useState(world ? 30 : 22);
    const bars = Array.isArray(candles) ? candles.slice(-range) : [];
    const peak = Math.max(...bars.map(bar => bar.high));
    const bottom = Math.min(...bars.map(bar => bar.low));
    const highestVolume = Math.max(1, ...bars.map(bar => bar.volume));
    const y = (value: number) => 135 - (value - bottom) / (peak - bottom || 1) * 116;
    const slot = 310 / bars.length;
    return <div className={styles.chart}>
        <div className={styles.titleRow}><strong>日 K 线</strong><div className={styles.ranges}>{(world ? [[7, "1周"], [30, "1月"], [90, "3月"]] : [[5, "1周"], [22, "1月"], [66, "3月"]]).map(([size, label]) =>
            <button type="button" key={size} aria-pressed={range === size} onClick={() => setRange(Number(size))}>{label}</button>)}</div></div>
        {bars.length > 0 ? <>
            <svg viewBox="0 0 350 191" role="img" aria-label={world ? "世界行情日 K 线及推演成交量" : "日线蜡烛图及成交量"}>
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
            <div className={styles.chartDates}><span>{bars[0].day}</span><span>{world ? "推演成交量（手）" : "成交量（手） · 不复权"}</span><span>{bars.at(-1)?.day}</span></div>
        </> : <p className={styles.caption}>{emptyText}</p>}
    </div>;
}
