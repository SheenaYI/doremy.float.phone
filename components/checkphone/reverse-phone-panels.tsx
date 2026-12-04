"use client";
import { useEffect, useRef, useState } from "react";
import { Toggle, Input } from "../ui/form";
import { loadCharacters } from "@/lib/character-storage";
import { kvKeysWithPrefix } from "@/lib/kv-db";
import { reverseIdentityId, loadReversePermissions, saveReversePermissions, reverseAvailableSessions, loadReverseRecord, REVERSE_PERMISSION_LABELS, REVERSE_UPDATED_EVENT, type ReversePermission, type ReverseRecord } from "@/lib/reverse-phone";
import styles from "./reverse-phone.module.css";

export function ReversePhonePanel({ mode, characterId: fixedCharacterId }: { mode: "settings" | "history"; characterId?: string }) {
  const [characters] = useState(loadCharacters);
  const [choice, setChoice] = useState(characters[0]?.id || "");
  const characterId = fixedCharacterId || choice;
  const [permissions, setPermissions] = useState(() => loadReversePermissions(characterId));
  const [records, setRecords] = useState<ReverseRecord[]>([]);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const [saveBusy, setSaveBusy] = useState(false);
  useEffect(() => {
    const refresh = () => { setPermissions(loadReversePermissions(characterId)); setRecords(kvKeysWithPrefix("ai_phone_reverse_record_v1:").map(key => loadReverseRecord(key.slice("ai_phone_reverse_record_v1:".length))).filter((record): record is ReverseRecord => Boolean(record && record.characterId === characterId && record.userIdentityId === reverseIdentityId(characterId))).sort((a, b) => b.at.localeCompare(a.at))); };
    refresh(); window.addEventListener(REVERSE_UPDATED_EVENT, refresh); return () => window.removeEventListener(REVERSE_UPDATED_EVENT, refresh);
  }, [characterId]);
  async function change(patch: Partial<typeof permissions>) {
    if (!characterId || saving.current) return;
    saving.current = true; setSaveBusy(true); setError("");
    try { await saveReversePermissions(characterId, { ...loadReversePermissions(characterId), ...patch }); }
    catch (e) { setError(e instanceof Error ? e.message : "权限保存失败，请重试。"); }
    finally { saving.current = false; setSaveBusy(false); }
  }
  const sessions = reverseAvailableSessions(characterId);
  return <div className={styles.body}>
    {!fixedCharacterId && <label className={styles.select}>选择角色<select className="ui-select" value={characterId} disabled={saveBusy} onChange={e => { setChoice(e.target.value); setError(""); }}>{characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    {!characters.length ? <p>先创建一个角色，再设置反查岗权限。</p> : mode === "settings" ? <section className={styles.section}>
          <div className={styles.row}><h2>允许这个角色反查岗</h2><Toggle label="允许这个角色反查岗" checked={permissions.enabled} disabled={saveBusy} onChange={enabled => void change({ enabled })} /></div>
          <p>每个角色独立设置。关闭总开关，会在下一项操作前停止当前查岗。</p>
          <fieldset disabled={saveBusy} className={styles.permissions}>
            {(Object.keys(REVERSE_PERMISSION_LABELS) as ReversePermission[]).map(key => <label className={styles.row} key={key}><span>{REVERSE_PERMISSION_LABELS[key]}</span><input type="checkbox" checked={permissions[key]} onChange={e => void change({ [key]: e.target.checked })} /></label>)}
            {permissions.messages && <div className={styles.targets}><h3>可查看与代发的聊天</h3><p>仅列出与当前角色同世界的私聊。</p>{sessions.map(session => <label key={session.id} className={styles.row}><span>{session.alias || characters.find(c => c.id === session.contactId)?.name || "私聊"}</span><input type="checkbox" checked={permissions.sessionIds.includes(session.id)} onChange={e => void change({ sessionIds: e.target.checked ? [...permissions.sessionIds, session.id] : permissions.sessionIds.filter(id => id !== session.id) })} /></label>)}{!sessions.length && <p>还没有可授权的私聊。</p>}</div>}
            {permissions.purchase && <label className={styles.select}>每次购物最高金额（元）<Input type="number" min={0} max={100000} value={permissions.purchaseLimit} onChange={e => void change({ purchaseLimit: Math.max(0, Math.min(100000, Number(e.target.value) || 0)) })} /><p>仅购买当前购物车中的商品，费用从角色账本扣除。</p></label>}
          </fieldset>
        </section> : <section className={styles.section}><h2>查岗记录</h2>{records.length ? records.map(record => <details key={record.id} className={styles.record}><summary>{new Date(record.at).toLocaleString("zh-CN")} · {({ planned: "进行中", completed: "完成", stopped: "停止", failed: "未全部完成" })[record.status]}</summary><p>{record.reaction || "本次未生成查看反应。"}</p><ol>{record.results.map((result, i) => <li key={i}>{result}</li>)}</ol>{record.actions.length > 0 && <div><h3>操作详情</h3><ol>{record.actions.map((action, index) => <li key={index}><strong>{({ message: '发送消息', moment: '发布动态', xiaohongshu: '发布小红书', purchase: '购物' })[action.type] || '操作'} · {index < record.done ? '已完成' : '未完成'}</strong>{action.title && <p>{action.title}</p>}{action.content && <p>{action.content}</p>}{action.sessionId && <p>目标聊天：{sessions.find(s => s.id === action.sessionId)?.alias || characters.find(c => c.id === sessions.find(s => s.id === action.sessionId)?.contactId)?.name || action.sessionId}</p>}{action.cartIds?.length ? <p>商品编号：{action.cartIds.join('、')}</p> : null}</li>)}</ol></div>}<span>实际完成 {record.done} / {record.actions.length} 项</span></details>) : <p>还没有记录。每次邀请的结果与实际操作都会保存在这里。</p>}</section>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </div>;
}
