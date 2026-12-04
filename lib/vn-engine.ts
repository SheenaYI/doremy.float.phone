import { measureAsync } from "./performance-diagnostics";
import { buildVnGenerationInstruction } from "./vn-generation-preferences";
import { loadCharacters } from "./character-storage";
import {
  loadBindingConfig,
  loadApiConfigs,
  loadPresets,
  loadRegexes,
  loadWorldBooks,
  resolveBinding,
  resolveUserIdentity,
  resolveAuxiliaryApiConfig,
} from "./settings-storage";
import type { ApiConfig, PresetConfig, RegexConfig, WorldBookConfig } from "./settings-types";
import { assemblePromptPayload, type LLMMessage } from "./llm-prompt-assembler";
import { previewMessagesForApi, sendLLMRequest, ChatEngineError } from "./chat-engine";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { buildCalendarScheduleMarker } from "./calendar-storage";
import { getWeekStartIso } from "./calendar-utils";
import { parseVnResponse } from "./vn-parser";
import { loadWorldData } from "./world-storage";
import type { VnMessage } from "./vn-storage";
import { createOrGetVnSession, getVnSessionById, formatBeatsForPrompt, loadVnConfig } from "./vn-storage";
import { DEFAULT_VN_BILINGUAL_PROMPT, resolveBilingualPrompt } from "./bilingual-prompt-defaults";

export const DEFAULT_VN_SUMMARY_PROMPT = "以下是{{char}}与{{user}}在漫卷模式中的一段对话。请用 200 字以内的中文纯文本总结关键剧情、关系变化和情感走向。若提供了此前的章节总结，请结合此前总结与这段最新对话，输出更新后的完整章节总结，不要遗漏此前已发生的重要事件。只输出一段连续纯文本，不要 Markdown 标题、加粗、列表、分隔线，也不要写「章节归档」「一、重要情节」这类分节标题。";
import { getVnSceneNames, getVnSpriteNames } from "./vn-asset-storage";
import type { ChatMessage } from "./chat-storage";
import type { VnFrame, VnOptions } from "./vn-types";
import { simpleLLMCall } from "./api-helpers";
import { buildVnStatusInstruction, getVnStatusConfig, isVnStatusActive } from "./vn-status-region";

const VN_RAW_HISTORY_LIMIT = 40;
const VN_RECAP_ROUND_LIMIT = 12;

export type VnGenerationResult = {
  rawText: string;
  frames: VnFrame[];
  options: VnOptions | null;
  promptMessages: LLMMessage[];
  model: string;
  presetName: string;
  summaryText: string;
  statusText: string;
};

function buildVnBilingualInstruction(enabled: boolean, customPrompt?: string): string {
  return resolveBilingualPrompt(enabled, customPrompt, DEFAULT_VN_BILINGUAL_PROMPT);
}

function toHistoryMessage(message: VnMessage): ChatMessage {
  return {
    id: message.id,
    sessionId: message.sessionId,
    role: message.role,
    content: message.rawContent,
    status: "sent",
    createdAt: message.createdAt,
  };
}

export function resolveVnConfigs(characterId: string, worldMode = false): {
  apiConfig: ApiConfig;
  preset: PresetConfig | null;
  regexes: RegexConfig[];
  worldBooks: WorldBookConfig[];
} {
  const character = loadCharacters().find((c) => c.id === characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const bindings = loadBindingConfig();
  const bindingSlot = resolveBinding(bindings, characterId, "vn");
  const worldPrefs: Partial<import("./world-types").WorldPreferences> = worldMode ? loadWorldData().prefs : {};
  const activeSlot = { ...bindingSlot, apiConfigId: worldPrefs.apiId || bindingSlot.apiConfigId, presetId: worldPrefs.presetId || bindingSlot.presetId };
  if (!activeSlot.apiConfigId) {
    throw new ChatEngineError(
      `No API Configuration bound for ${character.name}. Please go to Settings -> 绑定管理 -> 漫卷 to assign one.`
    );
  }

  const apiConfig = loadApiConfigs().find((c) => c.id === activeSlot.apiConfigId);
  if (!apiConfig) {
    throw new ChatEngineError(`API Configuration not found for ${character.name}.`);
  }

  const presets = loadPresets();
  let preset = activeSlot.presetId
    ? presets.find((p) => p.id === activeSlot.presetId) || null
    : null;
  if (!preset) {
    preset = presets.find((p) => p.builtIn) ?? null;
  }

  const allRegexes = loadRegexes();
  const regexes = (activeSlot.regexIds || [])
    .map((id) => allRegexes.find((r) => r.id === id))
    .filter(Boolean) as RegexConfig[];

  const allWorldBooks = loadWorldBooks();
  const worldBooks = (activeSlot.worldBookIds || [])
    .map((id) => allWorldBooks.find((wb) => wb.id === id))
    .filter(Boolean) as WorldBookConfig[];

  return { apiConfig, preset, regexes, worldBooks };
}

export async function generateVnCompletion(
  characterId: string,
  history: VnMessage[],
  options?: { chapterIndex?: number; directorPrompt?: string; sessionId?: string; signal?: AbortSignal }
): Promise<VnGenerationResult> {
  const character = loadCharacters().find((c) => c.id === characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const { apiConfig, preset, regexes, worldBooks } = resolveVnConfigs(characterId, Boolean(options?.sessionId && (getVnSessionById(options.sessionId)?.worldContext || getVnSessionById(options.sessionId)?.meetingContext)));
  const llmMessages = await measureAsync("prompt.vn.total", () => buildVnPromptMessages(characterId, history, preset, regexes, worldBooks, options?.chapterIndex, options?.sessionId));

  if (options?.directorPrompt?.trim()) llmMessages.push({ role: "system", content: `本轮导演要求（保留输出结构）：\n${options.directorPrompt.trim()}` });
  const rawOutput = await sendLLMRequest(apiConfig, preset, llmMessages, regexes, {
    characterName: character.name,
  }, {
    appId: "vn",
    appTags: ["vn"],
    signal: options?.signal,
  });

  const parsed = parseVnResponse(rawOutput);
  return {
    rawText: parsed.rawText,
    frames: parsed.frames,
    options: parsed.options,
    promptMessages: llmMessages,
    model: apiConfig.defaultModel,
    presetName: preset?.name || "默认预设",
    summaryText: parsed.summaryText,
    statusText: parsed.statusText,
  };
}

export async function buildVnPromptMessages(
  characterId: string,
  history: VnMessage[],
  preset: PresetConfig | null,
  regexes: RegexConfig[],
  worldBooks: WorldBookConfig[],
  chapterIndex?: number,
  sessionId?: string
): Promise<LLMMessage[]> {
  const character = loadCharacters().find((c) => c.id === characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }

  const userIdentity = resolveUserIdentity(characterId, "vn");
  const vnSession = sessionId ? getVnSessionById(sessionId) : createOrGetVnSession(characterId);
  if (!vnSession || vnSession.characterId !== characterId) throw new ChatEngineError("会面存档不存在或角色不匹配");
  const activeChapterIndex = typeof chapterIndex === "number" ? chapterIndex : vnSession.activeChapterIndex;
  // 只把当前章节的最近窗口送进 prompt；更早内容由章节摘要/每轮 summary 承担。
  const chapterHistory = history.filter((message) => message.chapterIndex === activeChapterIndex);
  const currentHistory = chapterHistory.slice(-VN_RAW_HISTORY_LIMIT);
  // 只给被原文窗口挤出去的旧轮次做摘要；窗口内的内容已经在原文里，重复注入没有意义。
  const olderHistory = chapterHistory.slice(0, -VN_RAW_HISTORY_LIMIT);
  const historyMessages = currentHistory.map(toHistoryMessage);
  const memConfig = loadMemoryConfig();
  const { recentBlocks, truncatedHistory, wbActivationContext, unifiedRecentItems } = prepareShortTermContext(
    characterId,
    "vn",
    { userName: userIdentity?.name ?? "用户", history: historyMessages }
  );

  const compact = (text: string, max: number) => {
    const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return plain.length > max ? `${plain.slice(0, max)}...` : plain;
  };
  const volumeChapterIds = new Set((vnSession.volumes ?? []).flatMap((volume) => volume.chapterIds));
  const volumeRecaps = (vnSession.volumes ?? [])
    // summaryInPrompt === false：用户在漫卷里关掉了「进入提示词」，该合册摘要不注入上下文。
    .filter((volume) => volume.summary.trim() && volume.summaryInPrompt !== false)
    .map((volume) => {
      const indexes = vnSession.chapters
        .filter((chapter) => volume.chapterIds.includes(chapter.id))
        .map((chapter) => chapter.index + 1);
      const range = indexes.length > 0 ? `第${Math.min(...indexes)}-${Math.max(...indexes)}章` : "";
      return `${range ? `${range} ` : ""}合册《${volume.title}》：${compact(volume.summary, 700)}`;
    });
  const archivedRecaps = [
    ...volumeRecaps,
    ...vnSession.chapters
      .slice(0, activeChapterIndex)
      // 合册内的章节由合册摘要代表；summaryInPrompt === false 的单章摘要同样跳过。
      .filter((chapter) => !volumeChapterIds.has(chapter.id) && chapter.summaryInPrompt !== false)
      .map((chapter) => {
        const summary = chapter.summaryContent?.trim();
        return summary ? `第${chapter.index + 1}章《${chapter.title}》：${compact(summary, 500)}` : "";
      })
      .filter(Boolean),
  ];
  const roundRecaps = olderHistory
    .filter((message) => message.role === "assistant" && message.roundSummary?.trim())
    .slice(-VN_RECAP_ROUND_LIMIT)
    .map((message) => `- ${compact(message.roundSummary!.trim(), 220)}`);
  const recap = [...archivedRecaps, ...roundRecaps].join("\n");
  if (recap) {
    // 兼容两种装配模式：chronological 模式走 unifiedRecentItems，旧模式走 recentBlocks。
    unifiedRecentItems.push({
      kind: "event",
      timestamp: currentHistory[0]?.createdAt ?? new Date().toISOString(),
      sourceApp: "vn",
      sourceTag: "recent_vn_recap",
      text: recap,
    });
  }
  const blocksWithRecap = [...recentBlocks];
  if (recap) {
    // 插在「包裹当前历史」的空 block 之前，避免破坏 assembler 的历史包装。
    const insertAt = blocksWithRecap.length > 0 && !blocksWithRecap[blocksWithRecap.length - 1].content
      ? blocksWithRecap.length - 1
      : blocksWithRecap.length;
    blocksWithRecap.splice(insertAt, 0, { tag: "recent_vn_recap", content: recap });
  }

  const chatBilingualInstruction = buildVnBilingualInstruction(
    loadVnConfig("bilingualTranslationEnabled") !== "0",
    loadVnConfig("bilingualTranslationPrompt"),
  );
  const [memories, coreMemories] = await Promise.all([
    retrieveMemoriesForPrompt(characterId, wbActivationContext, memConfig).catch(() => null),
    retrieveCoreMemoriesForPrompt(characterId, memConfig).catch(() => null),
  ]);

  const promptMessages = assemblePromptPayload({
    character,
    history: truncatedHistory,
    preset,
    worldBooks,
    regexes,
    userIdentity,
    appId: "vn",
    scheduleSummary: buildCalendarScheduleMarker("character", characterId, getWeekStartIso(new Date())),
    coreMemories: coreMemories ? formatCoreMemories(coreMemories) : "",
    longTermMemories: memories ? formatLongTermMemories(memories) : "",
    worldBookActivationContext: wbActivationContext,
    recentBlocks: blocksWithRecap,
    unifiedRecentItems,
    chatBilingualInstruction,
    vnScenes: getVnSceneNames(characterId),
    vnSprites: getVnSpriteNames(characterId),
    ...(() => {
      const sess = vnSession;
      const ch = sess.chapters[activeChapterIndex];
      if (!ch) return {};
      const { beatsList, currentBeat } = formatBeatsForPrompt(ch);
      return { vnBeats: beatsList, vnCurrentBeat: currentBeat };
    })(),
  });
  const meetingContext = vnSession.worldContext || vnSession.meetingContext;
  if (meetingContext) {
    const { buildWorldMeetingInstruction } = await import("./world-engine");
    promptMessages.push({role:"system",content:await buildWorldMeetingInstruction(meetingContext)});
  }
  const statusConfig = getVnStatusConfig(characterId);
  if (isVnStatusActive(statusConfig)) {
    promptMessages.push({ role: "system", content: buildVnStatusInstruction(statusConfig) });
  }
  const preferences = buildVnGenerationInstruction(characterId, vnSession.worldContext ? vnSession.id : undefined);
  if (preferences) promptMessages.push({ role: "system", content: `漫卷生成偏好（保留预设要求的输出结构）：\n${preferences}` });
  return promptMessages;
}

export type VnPreviewResult = {
  messages: LLMMessage[];
  characterName: string;
  model: string;
  presetName: string;
};

export async function previewVnPromptPayload(
  characterId: string,
  history: VnMessage[],
  options?: { chapterIndex?: number }
): Promise<VnPreviewResult> {
  const character = loadCharacters().find((c) => c.id === characterId);
  if (!character) {
    throw new ChatEngineError(`Character not found: ${characterId}`);
  }
  const { apiConfig, preset, regexes, worldBooks } = resolveVnConfigs(characterId);
  const llmMessages = await measureAsync("prompt.vn.total", () => buildVnPromptMessages(characterId, history, preset, regexes, worldBooks, options?.chapterIndex));
  return {
    messages: previewMessagesForApi(apiConfig, preset, llmMessages),
    characterName: character.name,
    model: apiConfig.defaultModel,
    presetName: preset?.name || "默认预设",
  };
}

function normalizeVnChapterSummary(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^(?:漫卷|章节归档|章节总结|剧情总结)\s*[:：]?\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function summarizeVnChapter(
  characterId: string,
  messages: VnMessage[],
  options?: { previousSummary?: string }
): Promise<string> {
  const apiConfig = resolveAuxiliaryApiConfig("memorySummaryApiConfigId");
  if (!apiConfig) {
    throw new ChatEngineError("未配置记忆总结 API（请在绑定配置 → 辅助API绑定中设置）");
  }

  const character = loadCharacters().find((c) => c.id === characterId);
  const charName = character?.name ?? "角色";
  const userIdentity = resolveUserIdentity(characterId, "vn");
  const userName = userIdentity?.name ?? "用户";
  const memConfig = loadMemoryConfig();
  const customPrompt = memConfig.vnSummaryPrompt?.trim() || DEFAULT_VN_SUMMARY_PROMPT;
  let resolvedPrompt = customPrompt
    .replace(/\{\{char(?:Name)?\}\}/g, charName)
    .replace(/\{\{user(?:Name)?\}\}/g, userName);
  const previousSummary = options?.previousSummary?.trim();
  if (previousSummary) {
    resolvedPrompt = `此前的章节总结：\n${previousSummary}\n\n${resolvedPrompt}`;
  }

  // Build conversation text
  const lines = messages.map((m) => {
    const role = m.role === "user" ? userName : m.role === "assistant" ? charName : "system";
    return `${role}: ${m.rawContent}`;
  });

  const prompt = [
    resolvedPrompt,
    "",
    lines.join("\n\n"),
  ].join("\n");

  const callSummary = (maxTokens: number) => simpleLLMCall(apiConfig, [{ role: "user", content: prompt }], {
    temperature: 0.3,
    max_tokens: maxTokens,
    label: `章节总结·${charName}`,
    // 关闭 reasoning 兜底：content 为空时报错重试，绝不用模型思考草稿充当章节总结
    allowReasoningFallback: false,
  });

  let result = await callSummary(4096);
  // 有些模型会把推理/长输出算进 max_tokens；第一次截断时给一次更大的输出预算。
  if (result.wasTruncated) {
    const retry = await callSummary(8192);
    if (retry.content && (!retry.wasTruncated || retry.content.length > (result.content?.length ?? 0))) {
      result = retry;
    }
  }

  if (!result.content) {
    throw new ChatEngineError(result.error || "章节总结生成失败");
  }
  // 极端情况下仍截断：如果已经拿到足够长的正文，降级保存，别让整章归档失败。
  if (result.wasTruncated && result.content.trim().length < 80) {
    throw new ChatEngineError("章节总结输出被截断，未保存，请重试或更换总结模型");
  }

  const normalized = normalizeVnChapterSummary(result.content);
  if (!normalized) throw new ChatEngineError("章节总结为空，未保存");
  return normalized;
}
