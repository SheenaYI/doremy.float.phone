"use client";
import { useEffect, useRef, useState } from "react";
import { Search, Square } from "lucide-react";
import { loadChatMessages, pushChatMessage, updateMessageMediaData, type ChatMessage } from "@/lib/chat-storage";
import { loadReversePermissions, reverseIdentityId, runReversePhone, REVERSE_UPDATED_EVENT } from "@/lib/reverse-phone";
import styles from "../checkphone/reverse-phone.module.css";

export function ReversePhoneInviteCard({ msg, characterId }: { msg: ChatMessage; characterId?: string }) {
  const invite = msg.mediaData?.reversePhoneInvite;
  const [state, setState] = useState(invite);
  const [enabled, setEnabled] = useState(() => !!invite && loadReversePermissions(invite.characterId).enabled);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { const refresh = () => setEnabled(!!invite && loadReversePermissions(invite.characterId).enabled); window.addEventListener(REVERSE_UPDATED_EVENT, refresh); return () => { window.removeEventListener(REVERSE_UPDATED_EVENT, refresh); controller.current?.abort(); }; }, [invite?.characterId]);
  if (!state) return null;
  const matching = characterId === state.characterId && state.userIdentityId === reverseIdentityId(state.characterId);
  const save = (next: NonNullable<typeof state>) => { updateMessageMediaData(msg.id, { reversePhoneInvite: next }); setState(next); };
  async function start() {
    if (!state || controller.current || !matching || !enabled) return;
    const latest = loadChatMessages(msg.sessionId).find(m => m.id === msg.id)?.mediaData?.reversePhoneInvite;
    if (!latest || latest.status !== "pending") { setError("这份邀请已处理，请在聊天设置中查看操作记录。"); return; }
    const active = new AbortController(); controller.current = active; setError(""); save({ ...state, status: "running" });
    try {
      const record = await runReversePhone(state.characterId, active.signal, false);
      save({ ...state, status: "completed", recordId: record.id });
      pushChatMessage({ sessionId: msg.sessionId, role: "assistant", content: [record.reaction, record.results.length ? `【反查岗记录】${record.results.join("；")}` : "【反查岗记录】这次没有操作。"].filter(Boolean).join("\n"), status: "sent" });
    } catch (e) {
      const message = active.signal.aborted ? "已停止，已完成的操作保留在记录中。" : e instanceof Error ? e.message : "本次查看失败，请查看记录。";
      save({ ...state, status: active.signal.aborted ? "stopped" : "failed", error: message }); setError(message);
    } finally { controller.current = null; }
  }
  const label = { pending: "等待开始", running: "正在查看", completed: "已完成", stopped: "已停止", failed: "未完成" }[state.status];
  return <div className={styles.invite}>
    <div className={styles.inviteHeading}><Search size={21}/><strong>邀请反查岗</strong><span>{label}</span></div>
    <p>来看看我的虚拟手机，在我允许的范围里自由决定。</p>
    {state.status === "pending" && <><button type="button" className="ui-btn ui-btn-outline" disabled={!enabled || !matching} onClick={() => void start()}>邀请 TA 查看</button>{!enabled && <p>先到设置 → 聊天工具箱 → 反查岗，为这个角色选择权限。</p>}{!matching && <p>角色或用户身份已切换，这份邀请不可使用。</p>}</>}
    {state.status === "running" && controller.current && <button type="button" className="ui-btn ui-btn-outline" onClick={() => controller.current?.abort()}><Square size={14}/>停止后续操作</button>}
    {state.status !== "pending" && <p>详细操作可在本聊天室设置 → 反查岗操作记录中查看。</p>}
    {(error || state.error) && <p className={styles.error} role="alert">{error || state.error}</p>}
  </div>;
}
