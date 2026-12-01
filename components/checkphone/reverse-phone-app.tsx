"use client";
import { useEffect, useRef, useState } from "react";
import { Play, Square, History, Settings2 } from "lucide-react";
import { PageShell } from "../ui/page-shell";
import { Toggle, Input } from "../ui/form";
import { loadCharacters } from "@/lib/character-storage";
import { kvKeysWithPrefix } from "@/lib/kv-db";
import { reverseIdentityId, loadReversePermissions, saveReversePermissions, reverseAvailableSessions, runReversePhone, loadReverseRecord, REVERSE_PERMISSION_LABELS, REVERSE_UPDATED_EVENT, type ReversePermission, type ReverseRecord } from "@/lib/reverse-phone";
import styles from "./reverse-phone.module.css";

export function ReversePhoneApp({ onClose, initialCharacterId }: { onClose: () => void; initialCharacterId?: string }) {
  const [characters] = useState(loadCharacters);
  const [characterId, setCharacterId] = useState(initialCharacterId || characters[0]?.id || "");
  const [permissions, setPermissions] = useState(() => loadReversePermissions(initialCharacterId || characters[0]?.id || ""));
  const [tab, setTab] = useState<"start" | "settings" | "history">("start");
  const [records, setRecords] = useState<ReverseRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const [saveBusy, setSaveBusy] = useState(false);
  useEffect(() => {
    const refresh = () => { setPermissions(loadReversePermissions(characterId)); setRecords(kvKeysWithPrefix("ai_phone_reverse_record_v1:").map(key => loadReverseRecord(key.slice("ai_phone_reverse_record_v1:".length))).filter((record): record is ReverseRecord => Boolean(record && record.characterId === characterId && record.userIdentityId === reverseIdentityId(characterId))).sort((a, b) => b.at.localeCompare(a.at))); };
    refresh(); window.addEventListener(REVERSE_UPDATED_EVENT, refresh); return () => window.removeEventListener(REVERSE_UPDATED_EVENT, refresh);
  }, [characterId]);
  useEffect(() => () => controller.current?.abort(), []);
  async function change(patch: Partial<typeof permissions>) {
    if (!characterId || saving.current) return;
    saving.current = true; setSaveBusy(true); setError("");
    try { await saveReversePermissions(characterId, { ...loadReversePermissions(characterId), ...patch }); }
    catch (e) { setError(e instanceof Error ? e.message : "权限保存失败，请重试。"); }
    finally { saving.current = false; setSaveBusy(false); }
  }
  async function start() {
    if (controller.current) return;
    const active = new AbortController(); controller.current = active; setBusy(true); setError(""); setNotice("");
    try { await runReversePhone(characterId, active.signal); setNotice("本次反查岗已完成，操作记录已保存。"); }
    catch (e) { setError(active.signal.aborted ? "已停止，已经完成的操作保留在记录中。" : e instanceof Error ? e.message : "本次反查岗失败，请查看记录。"); }
    finally { controller.current = null; setBusy(false); }
  }
  const sessions = reverseAvailableSessions(characterId);
  return <PageShell title="反查岗" onBack={() => { controller.current?.abort(); onClose(); }}>
    <div className={styles.body}>
      <p className={styles.intro}>把虚拟手机交给角色。在你开放的范围里，TA 可以查看记录、替你发消息与动态，或用自己的余额为你买东西。</p>
      <label className={styles.select}>邀请谁<select className="ui-select" value={characterId} disabled={busy || saveBusy} onChange={e => { setCharacterId(e.target.value); setError(""); setNotice(""); }}>{characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {!characters.length ? <p>先创建一个角色，再来邀请 TA。</p> : <>
        <nav className={styles.tabs} aria-label="反查岗栏目">{([['start', '邀请', Play], ['settings', '权限', Settings2], ['history', '记录', History]] as const).map(([id, name, Icon]) => <button type="button" key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}><Icon size={15} />{name}</button>)}</nav>
        {tab === "start" && <section className={styles.section}>
          <h2>{characters.find(c => c.id === characterId)?.name}来看看我的手机</h2>
          <p>{permissions.enabled ? "TA 会先看已授权的内容，再自行决定是否操作。所有代发内容会以你的用户身份出现在相应应用。" : "先在权限页为这个角色开启反查岗，选择可以查看和操作的内容。"}</p>
          <ul>{(Object.keys(REVERSE_PERMISSION_LABELS) as ReversePermission[]).filter(key => permissions[key]).map(key => <li key={key}>{REVERSE_PERMISSION_LABELS[key]}</li>)}</ul>
          {busy ? <button type="button" className="ui-btn ui-btn-outline" onClick={() => controller.current?.abort()}><Square size={15} />停止后续操作</button> : <button type="button" className="ui-btn ui-btn-primary" disabled={!permissions.enabled || saveBusy} onClick={() => void start()}><Play size={15} />邀请 TA 查看</button>}
          {busy && <p role="status">角色正在查看和决定；可以切换到权限页撤销操作权限。</p>}
        </section>}
        {tab === "settings" && <section className={styles.section}>
          <div className={styles.row}><h2>允许这个角色反查岗</h2><Toggle label="允许这个角色反查岗" checked={permissions.enabled} onChange={enabled => void change({ enabled })} /></div>
          <p>每个角色独立设置。关闭总开关，会在下一项操作前停止当前查岗。</p>
          <fieldset disabled={saveBusy} className={styles.permissions}>
            {(Object.keys(REVERSE_PERMISSION_LABELS) as ReversePermission[]).map(key => <label className={styles.row} key={key}><span>{REVERSE_PERMISSION_LABELS[key]}</span><input type="checkbox" checked={permissions[key]} onChange={e => void change({ [key]: e.target.checked })} /></label>)}
            {permissions.messages && <div className={styles.targets}><h3>可查看与代发的聊天</h3><p>仅列出与当前角色同世界的私聊。</p>{sessions.map(session => <label key={session.id} className={styles.row}><span>{session.alias || characters.find(c => c.id === session.contactId)?.name || "私聊"}</span><input type="checkbox" checked={permissions.sessionIds.includes(session.id)} onChange={e => void change({ sessionIds: e.target.checked ? [...permissions.sessionIds, session.id] : permissions.sessionIds.filter(id => id !== session.id) })} /></label>)}{!sessions.length && <p>还没有可授权的私聊。</p>}</div>}
            {permissions.purchase && <label className={styles.select}>每次购物最高金额（元）<Input type="number" min={0} max={100000} value={permissions.purchaseLimit} onChange={e => void change({ purchaseLimit: Math.max(0, Math.min(100000, Number(e.target.value) || 0)) })} /><p>仅购买当前购物车中的商品，费用从角色账本扣除。</p></label>}
          </fieldset>
        </section>}
        {tab === "history" && <section className={styles.section}><h2>查岗记录</h2>{records.length ? records.map(record => <details key={record.id} className={styles.record}><summary>{new Date(record.at).toLocaleString("zh-CN")} · {({ planned: "进行中", completed: "完成", stopped: "停止", failed: "未全部完成" })[record.status]}</summary><p>{record.reaction || "本次未生成查看反应。"}</p><ol>{record.results.map((result, i) => <li key={i}>{result}</li>)}</ol><span>实际完成 {record.done} / {record.actions.length} 项</span></details>) : <p>还没有记录。每次邀请的结果与实际操作都会保存在这里。</p>}</section>}
      </>}
      {error && <p className={styles.error} role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    </div>
  </PageShell>;
}
