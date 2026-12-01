"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronUp, Delete, LockKeyhole } from "lucide-react";
import { loadStartupSettings, LOCK_PHONE_EVENT, saveStartupSettings, STARTUP_SETTINGS_EVENT, verifyPhonePasscode } from "@/lib/startup-settings";
import styles from "./startup.module.css";

export function PhoneAccessGate({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(loadStartupSettings);
  const [locked, setLocked] = useState(() => loadStartupSettings().lockEnabled);
  const [entered, setEntered] = useState(() => !loadStartupSettings().lockEnabled);
  const [showPin, setShowPin] = useState(false);
  const [pin, setPin] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const touchY = useRef<number | null>(null);
  const lockRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const waiting = settings.retryAt > now.getTime();
  useEffect(() => {
    const refresh = () => { const value = loadStartupSettings(); setSettings(value); if (!value.lockEnabled) setLocked(false); };
    const lock = () => { if (!loadStartupSettings().lockEnabled) return; setPin(""); setError(""); setShowPin(false); setRecovery(false); setLocked(true); };
    window.addEventListener(STARTUP_SETTINGS_EVENT, refresh); window.addEventListener(LOCK_PHONE_EVENT, lock);
    return () => { window.removeEventListener(STARTUP_SETTINGS_EVENT, refresh); window.removeEventListener(LOCK_PHONE_EVENT, lock); };
  }, []);
  useEffect(() => { if (!locked) return; lockRef.current?.focus(); const timer = window.setInterval(() => setNow(new Date()), 1000); return () => clearInterval(timer); }, [locked]);
  async function submit(value: string) {
    if (inFlight.current || waiting) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      if (await verifyPhonePasscode(value, recovery)) {
        if (recovery) await saveStartupSettings({ ...loadStartupSettings(), lockEnabled: false, pinHash: undefined, salt: undefined, recoveryHash: undefined });
        setEntered(true); setLocked(false); setPin("");
      } else { setPin(""); setError(recovery ? "恢复码不正确。" : "密码不正确，请重试。"); }
    } catch (e) { setError(e instanceof Error ? e.message : "解锁失败，请重试。"); }
    finally { setSettings(loadStartupSettings()); setBusy(false); inFlight.current = false; }
  }
  function press(key: string) {
    if (busy || waiting || recovery) return;
    if (key === "Backspace") { setPin(p => p.slice(0, -1)); return; }
    if (!/^\d$/.test(key) || pin.length >= settings.digits) return;
    const next = pin + key; setPin(next); setError("");
    if (next.length === settings.digits) void submit(next);
  }
  return <>
    {entered && <div inert={locked || undefined} aria-hidden={locked || undefined} style={{ display: "contents", ...(locked ? { visibility: "hidden" as const } : {}) }}>{children}</div>}
    {locked && <div className="phone-shell-wrap splash-shell-wrap" style={{ position: "fixed", inset: 0, zIndex: 2147483000 }}><div className="phone-case"><div className="phone-frame"><div className="phone-shell" style={{ position: "relative" }}>
      <div ref={lockRef} className={styles.lock} role="dialog" aria-modal="true" aria-label="虚拟手机锁屏" tabIndex={-1} onKeyDown={e => { if (!showPin && (e.key === "ArrowUp" || e.key === "Enter")) { e.preventDefault(); setShowPin(true); } else if (showPin && !recovery && (/^\d$/.test(e.key) || e.key === "Backspace")) { e.preventDefault(); press(e.key); } }}>
        <LockKeyhole size={20} /><div className={styles.clock}>{now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}</div><div className={styles.date}>{now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })}</div>
        <div className={styles.unlock}>
          {!showPin ? <button type="button" className={styles.slide} onClick={() => setShowPin(true)} onTouchStart={e => { touchY.current = e.touches[0].clientY; }} onTouchEnd={e => { if (touchY.current !== null && touchY.current - e.changedTouches[0].clientY > 35) setShowPin(true); touchY.current = null; }}><ChevronUp size={22} />向上滑动或轻点解锁</button> : recovery ? <form style={{ width: "100%", display: "grid", gap: 16 }} onSubmit={e => { e.preventDefault(); void submit(pin); }}><label htmlFor="phone-recovery">输入设置锁屏时保存的恢复码</label><input id="phone-recovery" className="ui-input" autoFocus autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /><button type="submit" className="ui-btn ui-btn-primary" disabled={busy || waiting || !pin.trim()}>恢复并关闭锁屏</button></form> : <>
            <span>请输入 {settings.digits} 位密码</span><div className={styles.dots} aria-label={`已输入 ${pin.length} 位`}>{Array.from({ length: settings.digits }, (_, i) => <i key={i} data-filled={i < pin.length} />)}</div>
            <div className={styles.keypad}>{["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "Backspace"].map((key, i) => key ? <button key={key} type="button" disabled={busy || waiting} aria-label={key === "Backspace" ? "删除一位" : key} onClick={() => press(key)}>{key === "Backspace" ? <Delete size={21} style={{ margin: "auto" }} /> : key}</button> : <span key={i} />)}</div>
          </>}
          {showPin && <button type="button" className={styles.textButton} disabled={busy} onClick={() => { setRecovery(!recovery); setPin(""); setError(""); }}>{recovery ? "返回密码解锁" : "忘记密码？使用恢复码"}</button>}
          <div role="status" aria-live="polite" style={{ fontSize: 13, minHeight: 22, textAlign: "center" }}>{waiting ? `请在 ${Math.ceil((settings.retryAt - now.getTime()) / 1000)} 秒后重试` : busy ? "正在解锁…" : error}</div>
        </div>
      </div>
    </div></div></div></div>}
  </>;
}
