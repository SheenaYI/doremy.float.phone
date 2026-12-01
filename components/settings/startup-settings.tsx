"use client";
import { useRef, useState } from "react";
import { Check, Play, LockKeyhole } from "lucide-react";
import { Toggle, Input } from "../ui/form";
import { SplashAnimation } from "../splash-animation";
import { MapleSplash } from "../maple-splash";
import { createPhonePasscode, loadStartupSettings, LOCK_PHONE_EVENT, saveStartupSettings, verifyPhonePasscode, type StartupSettings as Settings } from "@/lib/startup-settings";
import { isFocusDeviceLockEnabled, setFocusDeviceLockEnabled } from "@/lib/focus-permissions";
import styles from "../startup.module.css";

export function StartupSettings({ onNotice }: { onNotice: (message: string) => void }) {
  const [focusLock, setFocusLock] = useState(isFocusDeviceLockEnabled);
  const [settings, setSettings] = useState(loadStartupSettings);
  const [preview, setPreview] = useState<Settings["splash"] | null>(null);
  const [editing, setEditing] = useState(false);
  const [disableMode, setDisableMode] = useState(false);
  const [digits, setDigits] = useState<4 | 6>(4);
  const [oldPin, setOldPin] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [recovery, setRecovery] = useState("");
  const [savedRecovery, setSavedRecovery] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function persist(value: Settings) { await saveStartupSettings(value); setSettings(value); }
  async function guard(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "保存失败，请重试。"); } finally { setBusy(false); }
  }
  async function configure() {
    if (pin.length !== digits || !/^\d+$/.test(pin)) throw new Error(`请输入 ${digits} 位数字密码。`);
    if (pin !== confirm) throw new Error("两次新密码不一致。");
    if (settings.lockEnabled && !await verifyPhonePasscode(oldPin)) throw new Error("当前密码不正确。");
    const result = await createPhonePasscode(pin);
    // Require the recovery code to be acknowledged before enabling the lock.
    setRecovery(result.recovery); setSavedRecovery(false);
    pending.current = result.settings;
  }
  const pending = useRef<Settings | null>(null);
  return <div className={styles.settings}>
    <section className={styles.section}>
      <h3>开屏画面</h3>
      <p>选择启动时的画面。原版始终保留，可随时切换。</p>
      <div className={styles.options}>
        {(["original", "maple"] as const).map(variant => <button type="button" className={styles.option} aria-pressed={settings.splash === variant} disabled={busy} key={variant} onClick={() => void guard(async () => { await persist({ ...loadStartupSettings(), splash: variant }); onNotice("开屏已保存，下次启动生效"); })}>
          <div className={styles.preview}>{variant === "maple" ? <MapleSplash still /> : <div className={styles.originalPreview}>float</div>}</div>
          <b>{variant === "original" ? "原版 · 气泡" : "红枫 · 涟漪"}{settings.splash === variant && <Check size={14} style={{ display: "inline", marginLeft: 5 }} />}</b>
        </button>)}
      </div>
      <button type="button" className="ui-btn ui-btn-outline" onClick={() => setPreview(settings.splash)}><Play size={15} />预览当前开屏</button>
    </section>
    <section className={styles.section}>
      <div className={styles.row}><h3>锁屏密码</h3><Toggle label="锁屏密码" checked={settings.lockEnabled} onChange={enabled => { setError(""); setEditing(true); setOldPin(""); setPin(""); setConfirm(""); setDigits(settings.digits); setRecovery(""); setDisableMode(!enabled); }} /></div>
      <p>开屏之后上滑解锁，支持 4 位或 6 位数字密码。此密码用于虚拟手机，与账号密码分开。</p>
      {settings.lockEnabled && <div className="flex gap-2 flex-wrap">
        <button type="button" className="ui-btn ui-btn-outline" onClick={() => { setDisableMode(false); setEditing(true); setOldPin(""); setPin(""); setConfirm(""); setRecovery(""); }}>更换密码</button>
        <button type="button" className="ui-btn ui-btn-outline" onClick={() => window.dispatchEvent(new Event(LOCK_PHONE_EVENT))}><LockKeyhole size={15} />立即锁屏</button>
      </div>}
      {editing && <form className={styles.form} onSubmit={e => { e.preventDefault(); void guard(async () => {
        if (disableMode) { if (!await verifyPhonePasscode(oldPin)) throw new Error("当前密码不正确。"); await persist({ ...loadStartupSettings(), lockEnabled: false, pinHash: undefined, salt: undefined, recoveryHash: undefined, failures: 0, retryAt: 0 }); setEditing(false); onNotice("锁屏已关闭"); }
        else if (recovery && pending.current) { if (!savedRecovery) throw new Error("请先保存恢复码并勾选确认。"); await persist({ ...pending.current, splash: loadStartupSettings().splash }); pending.current = null; setEditing(false); setRecovery(""); setPin(""); setConfirm(""); onNotice("锁屏密码已保存"); }
        else await configure();
      }); }}>
        <h3>{disableMode ? "关闭锁屏" : settings.lockEnabled ? "更换密码" : "设置密码"}</h3>
        {recovery ? <>
          <p>请把恢复码保存到这台虚拟手机之外。忘记密码时，可用它关闭锁屏。</p>
          <div className={styles.recovery}>{recovery.match(/.{1,4}/g)?.join("-")}</div>
          <label style={{ flexDirection: "row", alignItems: "center" }}><input type="checkbox" checked={savedRecovery} onChange={e => setSavedRecovery(e.target.checked)} />我已保存恢复码</label>
        </> : <>
          {settings.lockEnabled && <label>当前密码<Input type="password" inputMode="numeric" autoComplete="current-password" value={oldPin} maxLength={settings.digits} onChange={e => setOldPin(e.target.value.replace(/\D/g, ""))} /></label>}
          {!disableMode && <>
            <label>密码长度<select className="ui-select" value={digits} onChange={e => { setDigits(Number(e.target.value) as 4 | 6); setPin(""); setConfirm(""); }}><option value={4}>4 位数字</option><option value={6}>6 位数字</option></select></label>
            <label>新密码<Input type="password" inputMode="numeric" autoComplete="new-password" value={pin} maxLength={digits} onChange={e => setPin(e.target.value.replace(/\D/g, ""))} /></label>
            <label>确认新密码<Input type="password" inputMode="numeric" autoComplete="new-password" value={confirm} maxLength={digits} onChange={e => setConfirm(e.target.value.replace(/\D/g, ""))} /></label>
          </>}
        </>}
        <div className="flex gap-2"><button className="ui-btn ui-btn-primary" disabled={busy || Boolean(recovery && !savedRecovery)} type="submit">{busy ? "正在保存…" : disableMode ? "关闭锁屏" : recovery ? "启用密码" : "下一步"}</button><button type="button" className="ui-btn ui-btn-outline" disabled={busy} onClick={() => { setEditing(false); setRecovery(""); pending.current = null; setError(""); }}>取消</button></div>
      </form>}
    </section>
    <section className={styles.section}>
      <div className={styles.row}><h3>允许专注锁应用</h3><Toggle label="允许专注锁应用" checked={focusLock} onChange={enabled => void guard(async () => { await setFocusDeviceLockEnabled(enabled); setFocusLock(enabled); onNotice(enabled ? "已允许专注锁应用" : "已关闭专注锁应用"); })} /></div>
      <p>全局权限，默认关闭。开启后，专注陪伴可请求原生锁应用与勿扰；关闭时会停止当前锁应用。网页与旧版 APK 不具备的原生能力会显示不可用，普通专注和跳过总结不受影响。</p>
    </section>
    {error && <div className={styles.error} role="alert">{error}</div>}
    {preview && <div className="modal-overlay"><div className="modal-sheet" style={{ height: "min(760px,92dvh)" }}><div className="modal-header"><span>开屏预览</span><button type="button" className="ui-btn ui-btn-outline" onClick={() => setPreview(null)}>关闭</button></div><div style={{ position: "relative", flex: 1, overflow: "hidden" }}>{preview === "maple" ? <MapleSplash /> : <SplashAnimation />}</div></div></div>}
  </div>;
}
