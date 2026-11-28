"use client";

import { sendLLMRequest } from "@/lib/chat-engine";
import { loadApiConfigs, loadBindingConfig, loadPresets, resolveBinding } from "@/lib/settings-storage";

export type InferredCharacterEconomy = {
    initialDeposit: number;
    incomeAmount: number;
    cadence: "weekly" | "monthly";
    basis: string;
};

type CharacterCardLike = {
    id: string;
    name: string;
    persona?: string;
    personality?: string;
    tags?: string[];
    briefPersona?: string;
};

function parseObject(raw: string): Record<string, unknown> | null {
    const first = raw.indexOf("{");
    const last = raw.lastIndexOf("}");
    if (first < 0 || last <= first) return null;
    try {
        const parsed = JSON.parse(raw.slice(first, last + 1)) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

/**
 * 第一次建档时让模型读完整角色卡判断经济状况。
 *
 * 使用当前角色绑定的 API 做独立分析；返回的是普通数据，
 * 由 character-income 负责落库和发初始存款。
 */
export async function inferCharacterEconomy(character: CharacterCardLike): Promise<InferredCharacterEconomy> {
    const binding = resolveBinding(loadBindingConfig(), character.id, "chat");
    const configs = loadApiConfigs();
    const api = configs.find(item => item.id === binding.apiConfigId) || configs[0];
    if (!api) throw new Error("未配置模型，使用人设关键词建档");
    const presets = loadPresets();
    const preset = presets.find(item => item.id === binding.presetId) || presets[0] || null;
    const card = {
        name: character.name,
        persona: String(character.persona || "").slice(0, 3000),
        personality: String(character.personality || "").slice(0, 1000),
        tags: (character.tags || []).slice(0, 20),
        briefPersona: String(character.briefPersona || "").slice(0, 1000),
    };
    const prompt = [
        "你是角色经济系统分析器，不是在扮演角色。",
        "请根据下面的角色卡，判断这个角色合理的初始存款、固定收入金额和发放频率。",
        "要考虑职业/学生身份、年龄感、生活方式、家庭条件和人设，不要给所有人都套同一个数。",
        "只输出 JSON 对象，不要解释、不要 markdown 代码块。",
        '格式：{"initialDeposit":数字,"incomeAmount":数字,"cadence":"weekly"或"monthly","basis":"一句判断依据"}',
        "金额单位是元；初始存款 0-10000000，固定收入 0-1000000。",
        "角色卡：",
        JSON.stringify(card, null, 2),
    ].join("\n");
    // One isolated analysis request; no chat history, memory, tools or other characters.
    const raw = await sendLLMRequest(api, preset, [{ role: "user", content: prompt }], [],
        { characterName: character.name }, { appId: "wallet", skipOutputRegex: true });
    const parsed = parseObject(raw);
    if (!parsed) throw new Error("模型没有返回有效的经济档案 JSON");
    const initialDeposit = Number(parsed.initialDeposit);
    const incomeAmount = Number(parsed.incomeAmount);
    if (!Number.isFinite(initialDeposit) || !Number.isFinite(incomeAmount)) throw new Error("模型返回的金额不合法");
    return {
        initialDeposit: Math.max(0, Math.min(10_000_000, Math.round(initialDeposit * 100) / 100)),
        incomeAmount: Math.max(0, Math.min(1_000_000, Math.round(incomeAmount * 100) / 100)),
        cadence: parsed.cadence === "weekly" ? "weekly" : "monthly",
        basis: String(parsed.basis || "").trim().slice(0, 200) || "按角色卡综合判断",
    };
}
