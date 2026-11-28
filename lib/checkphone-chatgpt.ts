export type CheckPhoneChatGptPayload = {
  conversations: Array<{
    id: string; title: string; updatedLabel: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
  }>;
};

export const CHECKPHONE_CHATGPT_PROMPT = [
  "为查手机生成 {{char}} 与 ChatGPT 的模拟聊天记录。这不是 {{user}} 的真实 ChatGPT 账号。",
  "根据角色的人设、近期经历与记忆，生成 3–5 个具体、有生活感的提问主题，每个主题 2–8 条交替的 user/assistant 消息。",
  "user 是 {{char}} 的提问，assistant 是 ChatGPT 的回答，不要写成角色和 {{user}} 之间的对话。",
  "可以是查资料、工作难题、生活小事、表达练习或不方便问别人的困惑；不要全部围绕恋爱，不要凭空捏造用户事实。",
  "每条正文不超过 1200 字；禁止系统消息、工具调用、HTML、账号密码和真实登录信息。",
  '只输出 JSON：{"conversations":[{"id":"c1","title":"聊天主题","updatedLabel":"今天","messages":[{"role":"user","content":"角色的提问"},{"role":"assistant","content":"AI 的回答"}]}]}',
].join("\n");

export function normalizeChatGptPayload(raw: unknown): CheckPhoneChatGptPayload | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as CheckPhoneChatGptPayload).conversations)) return null;
  const seen = new Set<string>();
  const conversations: CheckPhoneChatGptPayload["conversations"] = [];
  for (const value of (raw as CheckPhoneChatGptPayload).conversations.slice(0, 12)) {
    if (!value || typeof value !== "object" || !Array.isArray(value.messages)) continue;
    const messages = value.messages.slice(0, 16).flatMap(message => {
      if (!message || (message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string" || !message.content.trim()) return [];
      return [{ role: message.role, content: message.content.trim().slice(0, 6000) }];
    });
    if (!messages.some(item => item.role === "user") || !messages.some(item => item.role === "assistant")) continue;
    let id = typeof value.id === "string" ? value.id.slice(0, 100) : "";
    if (!id || seen.has(id)) id = `chatgpt-${conversations.length + 1}`;
    while (seen.has(id)) id += "-copy";
    seen.add(id);
    conversations.push({ id, title: typeof value.title === "string" && value.title.trim() ? value.title.trim().slice(0, 100) : "新的聊天", updatedLabel: typeof value.updatedLabel === "string" ? value.updatedLabel.slice(0, 60) : "", messages });
  }
  return conversations.length ? { conversations } : null;
}
