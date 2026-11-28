"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, MessageCircle, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type { CheckPhoneSnapshot } from "@/lib/checkphone-config";
import type { CheckPhoneChatGptPayload } from "@/lib/checkphone-chatgpt";
import { generateCheckPhoneChatGpt } from "@/lib/checkphone-engine";
import { clearPhoneSnapshot, loadPhoneSnapshot, savePhoneSnapshot } from "@/lib/checkphone-storage";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { CheckPhoneBilingualText } from "./checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "./checkphone-debug-error-card";

export function CheckPhoneChatGptPage({ character, onBack }: { character: Character; onBack: () => void }) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneChatGptPayload> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "chatgpt", setSnapshot);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [raw, setRaw] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    setLoaded(false); setSnapshot(null); setSelected(null); setError(null);
    void loadPhoneSnapshot<CheckPhoneChatGptPayload>(character.id, "chatgpt").then(value => {
      if (generation.current === token) { setSnapshot(value); setLoaded(true); }
    }).catch(() => { if (generation.current === token) { setError("记录读取失败，请返回后重试。"); setLoaded(true); } });
    return () => { generation.current++; };
  }, [character.id]);

  async function refresh() {
    if (loading || !loaded) return;
    const token = generation.current;
    setLoading(true); setError(null); setRaw("");
    try {
      const result = await generateCheckPhoneChatGpt(character.id, snapshot?.payload, snapshot?.updatedAt);
      if (!result.payload) throw Object.assign(new Error(result.error || "生成失败"), { raw: result.debugRawOutput });
      const now = new Date().toISOString();
      const next: CheckPhoneSnapshot<CheckPhoneChatGptPayload> = { id: `${character.id}:chatgpt`, characterId: character.id, appId: "chatgpt", generatedAt: snapshot?.generatedAt || now, updatedAt: now, payload: result.payload, summary: result.summary };
      await savePhoneSnapshot(next);
      if (generation.current === token) { setSnapshot(next); setSelected(null); }
    } catch (reason) {
      if (generation.current === token) { setError(reason instanceof Error ? reason.message : "生成失败"); setRaw(String((reason as { raw?: string })?.raw || "")); }
    } finally { setLoading(false); }
  }
  const conversation = snapshot?.payload.conversations.find(item => item.id === selected);
  return <div className="cp-chatgpt-module">
    <header className="cp-chatgpt-header">
      <button type="button" aria-label={conversation ? "返回聊天列表" : "返回手机"} onClick={() => conversation ? setSelected(null) : onBack()}><ChevronLeft size={20} /></button>
      <h1>ChatGPT</h1>
      <button type="button" aria-label="生成聊天记录" disabled={loading || !loaded} onClick={refresh}><RefreshCw size={18} className={loading ? "cp-spin" : ""} /></button>
      <button type="button" aria-label="清空模拟聊天记录" disabled={loading || !snapshot} onClick={() => setConfirmClear(true)}><Trash2 size={18} /></button>
    </header>
    <div className="cp-chatgpt-scroll">
      {loading && <p role="status">正在生成聊天记录，可以返回其他应用…</p>}
      {error && <CheckPhoneDebugErrorCard error={error} debugRawOutput={raw} />}
      {!loaded ? <p role="status">正在读取记录…</p> : conversation ? <>
        <h2>{conversation.title}</h2>
        <div className="cp-chatgpt-messages">{conversation.messages.map((message, index) => <article key={index} data-role={message.role}>
          <span className="cp-chatgpt-speaker">{message.role === "user" ? character.name : "ChatGPT"}</span>
          <CheckPhoneBilingualText text={message.content} />
        </article>)}</div>
      </> : <>
        <p className="cp-chatgpt-caption">{character.name}的 AI 聊天记录 · 模拟生成</p>
        {snapshot?.payload.conversations.map(item => <button className="cp-chatgpt-thread" type="button" key={item.id} onClick={() => setSelected(item.id)}>
          <MessageCircle size={18} /><span><strong>{item.title}</strong><small>{item.updatedLabel} · {item.messages.length} 条消息</small></span>
        </button>)}
        {!snapshot && <div className="cp-chatgpt-empty"><MessageCircle size={30} /><h2>角色会向 AI 问些什么？</h2><p>生成后，可以翻看每个主题中的提问与回答。</p><button type="button" disabled={loading} onClick={refresh}>生成聊天记录</button></div>}
      </>}
    </div>
    {confirmClear && <ConfirmDialog title="清空模拟记录" message="只清空当前角色在查手机中生成的 ChatGPT 记录。" onCancel={() => setConfirmClear(false)} onConfirm={async () => {
      try { await clearPhoneSnapshot(character.id, "chatgpt"); setSnapshot(null); setSelected(null); setConfirmClear(false); } catch { setError("清空失败，请重试。"); }
    }} />}
  </div>;
}
