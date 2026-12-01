"use client";

import { useState, useEffect, useCallback, useContext } from "react";
import { Plus, RefreshCw, Rss, AlertCircle, FileEdit, Trash2, X, Check } from "lucide-react";
import { SettingsContext } from "../phone-settings-app";
import type { ApiConfig, ModelPriceConfig } from "@/lib/settings-types";
import { loadApiConfigs, removeApiConfigReferences, saveApiConfigs } from "@/lib/settings-storage";
import { generateEmbedding, isEmbeddingModelName } from "@/lib/memory-embedding";
import { ConfirmDialog } from "@/components/ui/modal";
import { Toggle, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { determineBaseUrl, simpleLLMCall } from "@/lib/api-helpers";
import { summarizeByRoute } from "@/lib/usage-ledger";
import { hydrateKvDb } from "@/lib/kv-db";

const DEFAULT_CONFIGS: ApiConfig[] = [
    {
        id: "default-openai",
        name: "OpenAI 官方",
        provider: "OpenAI",
        apiKey: "",
        defaultModel: "gpt-4o",
        enableNativeTools: true,
        enableImageRecognition: true,
        enableImageGeneration: true,
        preventEmptyGenerateRambling: true,
    }
];

function getNativeToolProtocolLabel(config: ApiConfig): string {
    if (config.provider === "Anthropic" && !config.baseUrl) return "Anthropic";
    if (config.provider === "Google") return "Gemini";
    return "OpenAI-compatible";
}

export function ApiSettings() {
    const { setSubpageRightAction } = useContext(SettingsContext);
    const [configs, setConfigs] = useState<ApiConfig[]>([]);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [isNewConfig, setIsNewConfig] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [isLoaded, setIsLoaded] = useState(false);
    const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
    const [groupDraft, setGroupDraft] = useState("");

    // Testing and Fetching states
    const [isFetching, setIsFetching] = useState<Record<string, boolean>>({});
    const [fetchedModels, setFetchedModels] = useState<Record<string, string[]>>({});
    const [isTesting, setIsTesting] = useState<Record<string, boolean>>({});
    const [testResult, setTestResult] = useState<Record<string, { success: boolean; message: string }>>({});

    // 账本里实际调用过的模型（routeId → 模型名集合）。
    // 用它把「需要定价的模型」直接摆出来，用户不必手打模型名——定价入口最容易死在
    // 「用户不知道该填哪个模型名」上，而账本已经知道答案。
    const [usedModels, setUsedModels] = useState<Record<string, string[]>>({});
    // 计费区默认只铺「当前模型 + 已计价的历史模型」；未计价的历史模型收进二级入口，
    // 避免换一次默认模型就多出一行空价格。
    const [openPriceHistory, setOpenPriceHistory] = useState<Record<string, boolean>>({});
    const [showUnpricedModels, setShowUnpricedModels] = useState<Record<string, boolean>>({});

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            await hydrateKvDb().catch(() => { /* 水合失败就按当前缓存读 */ });
            if (cancelled) return;
            const map: Record<string, string[]> = {};
            for (const route of summarizeByRoute()) {
                map[route.routeId] = Object.keys(route.models);
            }
            setUsedModels(map);
        })();
        return () => { cancelled = true; };
    }, []);

    // Load from localStorage on mount
    useEffect(() => {
        const loaded = loadApiConfigs();
        if (loaded.length > 0) {
            setConfigs(loaded);
        } else {
            setConfigs(DEFAULT_CONFIGS);
            saveApiConfigs(DEFAULT_CONFIGS);
        }
        setIsLoaded(true);
    }, []);

    const persist = useCallback((newConfigs: ApiConfig[]) => {
        setConfigs(newConfigs);
        saveApiConfigs(newConfigs);
    }, []);

    const addConfig = useCallback(() => {
        const newConfig: ApiConfig = {
            id: `config-${Date.now()}`,
            name: "新配置",
            provider: "Custom",
            apiKey: "",
            defaultModel: "",
            enableNativeTools: true,
            enableImageRecognition: false,
            enableImageGeneration: false,
            preventEmptyGenerateRambling: true,
        };
        persist([...configs, newConfig]);
        setIsNewConfig(true);
        setEditingId(newConfig.id);
    }, [configs, persist]);

    /**
     * 写入某个模型的计费配置。
     *
     * 空字符串表示「不配这一项」，要真正删除键而不是留一个 undefined —— 否则
     * 价格表里会残留一堆空键，让 resolveUsagePrice 的前缀匹配行为变得难以预测。
     * 三项都清空时删掉整个模型条目，让「未计价」这个状态干净地回到初始。
     */
    const updateModelPrice = useCallback((
        id: string,
        model: string,
        field: "input" | "output" | "perCall" | "mode",
        raw: string,
    ) => {
        const config = configs.find(c => c.id === id);
        if (!config) return;
        const table = { ...(config.modelPrices ?? {}) };
        const entry: ModelPriceConfig = { ...(table[model] ?? {}) };
        if (field === "mode") {
            entry.mode = raw === "per_call" ? "per_call" : "per_token";
        } else if (raw.trim() === "") {
            delete entry[field];
        } else {
            const n = Number(raw);
            // 非法输入不写入，避免把 NaN 存进配置后让整个花费统计变成 NaN
            if (!Number.isFinite(n) || n < 0) return;
            entry[field] = n;
        }
        // mode 本身也是一项有效配置：刚切到「按次」、还没填价格时不能把整条删掉，
        // 否则 select 的受控值会退回默认的 per_token，看起来就是「按次选不了」。
        const isEmpty = !entry.mode && entry.input === undefined && entry.output === undefined && entry.perCall === undefined;
        if (isEmpty) {
            delete table[model];
        } else {
            table[model] = entry;
        }
        persist(configs.map(c => c.id === id ? { ...c, modelPrices: table } : c));
    }, [configs, persist]);

    /** 清除单个模型的计价（含只剩 mode 的空壳条目）。 */
    const clearModelPrice = useCallback((id: string, model: string) => {
        const config = configs.find(c => c.id === id);
        if (!config?.modelPrices?.[model]) return;
        const table = { ...config.modelPrices };
        delete table[model];
        persist(configs.map(c => c.id === id ? { ...c, modelPrices: table } : c));
    }, [configs, persist]);

    /** 单行计费编辑 UI：当前模型和历史模型共用，避免两套渲染逻辑漂移。 */
    const renderModelPriceRow = (config: ApiConfig, model: string) => {
        const price = config.modelPrices?.[model];
        const mode = price?.mode ?? "per_token";
        return (
            <div key={model} className="flex flex-wrap items-center gap-2">
                <span
                    className="ts-12 flex-1 truncate"
                    style={{ color: "var(--c-text)", minWidth: 80 }}
                    title={model}
                >
                    {model}
                </span>
                <select
                    className="ui-select shrink-0"
                    style={{ width: 78 }}
                    value={mode}
                    onChange={(e) => updateModelPrice(config.id, model, "mode", e.target.value)}
                >
                    <option value="per_token">按 token</option>
                    <option value="per_call">按次</option>
                </select>
                {mode === "per_call" ? (
                    <Input
                        type="number"
                        min="0"
                        step="0.01"
                        className="w-[86px]"
                        value={price?.perCall ?? ""}
                        onChange={(e) => updateModelPrice(config.id, model, "perCall", e.target.value)}
                        placeholder="元/次"
                    />
                ) : (
                    <>
                        <Input
                            type="number"
                            min="0"
                            step="0.01"
                            className="w-[78px]"
                            value={price?.input ?? ""}
                            onChange={(e) => updateModelPrice(config.id, model, "input", e.target.value)}
                            placeholder="输入"
                        />
                        <Input
                            type="number"
                            min="0"
                            step="0.01"
                            className="w-[78px]"
                            value={price?.output ?? ""}
                            onChange={(e) => updateModelPrice(config.id, model, "output", e.target.value)}
                            placeholder="输出"
                        />
                    </>
                )}
                {price ? (
                    <button
                        type="button"
                        className="ui-link-btn shrink-0"
                        data-variant="danger"
                        title="清除该模型计价"
                        aria-label={`清除 ${model} 的计价`}
                        onClick={() => clearModelPrice(config.id, model)}
                    >
                        <X size={14} />
                    </button>
                ) : null}
            </div>
        );
    };

    useEffect(() => {
        setSubpageRightAction("api",
            <button
                onClick={addConfig}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[20px] bg-black px-4 text-xs font-bold text-white shadow-sm transition-all hover:bg-gray-800 hover:shadow-md active:scale-95 focus:outline-none"
            >
                <Plus size={15} strokeWidth={1.8} />
                <span>新增API方案</span>
            </button>
        );
        return () => setSubpageRightAction("api", null);
    }, [addConfig, setSubpageRightAction]);

    const updateConfig = (id: string, updates: Partial<ApiConfig>) => {
        persist(configs.map(c => c.id === id ? { ...c, ...updates } : c));
    };

    const removeConfig = (id: string) => {        persist(configs.filter(c => c.id !== id));
        removeApiConfigReferences(id);
        const newFetchedModels = { ...fetchedModels };
        delete newFetchedModels[id];
        setFetchedModels(newFetchedModels);

        const newTestResults = { ...testResult };
        delete newTestResults[id];
        setTestResult(newTestResults);
    };

    // Use unified determineBaseUrl from api-helpers

    const fetchModels = async (config: ApiConfig) => {
        setIsFetching(prev => ({ ...prev, [config.id]: true }));
        setTestResult(prev => ({ ...prev, [config.id]: { success: false, message: "" } }));

        try {
            const baseUrl = determineBaseUrl(config);
            if (!baseUrl) throw new Error("缺少 Base URL");
            if (!config.apiKey) throw new Error("缺少 API Key");

            // Gemini 原生协议（/v1beta）：URL 用 ?key= 鉴权，响应是 { models: [{ name }] }
            // OpenAI 兼容（/v1）：Authorization: Bearer + 响应是 { data: [{ id }] }
            const isGoogleNative = config.provider === "Google";
            // 用户常把完整端点填进 Base URL（如 .../v1/embeddings、.../v1/chat/completions），
            // 拼 /models 前剥掉这类端点后缀；已以 /models 结尾则原样使用。
            const modelsBase = baseUrl
                .replace(/\/$/, "")
                .replace(/\/(chat\/completions|completions|embeddings|messages)$/i, "");
            const modelsUrl = /\/models$/i.test(modelsBase) ? modelsBase : `${modelsBase}/models`;
            const url = isGoogleNative
                ? `${modelsUrl}?key=${encodeURIComponent(config.apiKey)}`
                : modelsUrl;
            const headers: Record<string, string> = { "Content-Type": "application/json" };
            if (!isGoogleNative) headers["Authorization"] = `Bearer ${config.apiKey}`;

            const response = await fetch(url, { method: "GET", headers });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error?.message || `HTTP error! status: ${response.status}`);
            }

            const data = await response.json();
            let modelNames: string[] = [];
            if (isGoogleNative && Array.isArray(data?.models)) {
                // Gemini 原生：name 可能是 "models/gemini-2.5-pro" 或纯名字
                modelNames = data.models.map((m: { name: string }) => (m.name || "").replace(/^models\//, ""));
            } else if (Array.isArray(data?.data)) {
                modelNames = data.data.map((m: { id: string }) => m.id);
            } else {
                throw new Error("返回数据格式不符合预期");
            }
            setFetchedModels(prev => ({ ...prev, [config.id]: modelNames }));
            setTestResult(prev => ({ ...prev, [config.id]: { success: true, message: `成功获取 ${modelNames.length} 个模型` } }));
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            setTestResult(prev => ({ ...prev, [config.id]: { success: false, message: `拉取失败: ${msg}` } }));
            setFetchedModels(prev => ({ ...prev, [config.id]: [] }));
        } finally {
            setIsFetching(prev => ({ ...prev, [config.id]: false }));
        }
    };

    const testConnection = async (config: ApiConfig) => {
        if (!config.defaultModel) {
            setTestResult(prev => ({ ...prev, [config.id]: { success: false, message: "请先输入或选择默认模型" } }));
            return;
        }

        setIsTesting(prev => ({ ...prev, [config.id]: true }));
        setTestResult(prev => ({ ...prev, [config.id]: { success: false, message: "" } }));

        try {
            // 向量模型配置：测 /embeddings 端点。原来一律测 /chat/completions，
            // 导致 embedding 配置永远 404「测试失败」。
            if (isEmbeddingModelName(config.defaultModel)) {
                const embedding = await generateEmbedding("你好", config, { throwOnError: true });
                if (!embedding) throw new Error("接口未返回向量数据");
                setTestResult(prev => ({
                    ...prev,
                    [config.id]: { success: true, message: `测试成功! 向量模型可用，维度 ${embedding.length}` },
                }));
                return;
            }
            const result = await simpleLLMCall(
                config,
                [{ role: "user", content: "你好" }],
                // Cap (not spend): reasoning models (deepseek-reasoner / gemini-pro 等) burn
                // tokens on hidden reasoning first, so a tiny cap leaves the visible
                // content empty and the test falsely fails (finishReason=length).
                // 4096 covers heavy thinkers; a "你好" reply still stops well before it.
                { temperature: 0.2, max_tokens: 4096 },
            );
            if (result.error || !result.content) {
                throw new Error(result.error || "模型返回了空内容");
            }
            const reply = result.content.replace(/\s+/g, " ").trim();
            const preview = reply.length > 80 ? `${reply.slice(0, 80)}...` : reply;
            setTestResult(prev => ({
                ...prev,
                [config.id]: { success: true, message: `测试成功! 模型回复: ${preview}` },
            }));
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            setTestResult(prev => ({ ...prev, [config.id]: { success: false, message: `测试失败: ${msg}` } }));
        } finally {
            setIsTesting(prev => ({ ...prev, [config.id]: false }));
        }
    };

    if (!isLoaded) return null;

    const groups = Array.from(new Set(configs.map(config => config.group?.trim() || ""))).sort((a, b) => a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "zh-CN"));
    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-center">
                <h2 className="m-0 mx-2 ts-28 font-bold italic leading-none text-black">API Settings</h2>
            </div>

            {configs.length === 0 ? (
                <div className="ui-empty">
                    <div className="ui-icon-circle">
                        <AlertCircle size={24} />
                    </div>
                    <span className="menu-label font-semibold">没有 API 配置</span>
                    <span className="menu-desc max-w-[240px]">
                        配置 API 密钥和模型以连接到 AI 服务。
                    </span>
                    <button onClick={addConfig} className="ui-btn ui-btn-primary rounded-[20px] mt-2">
                        <Plus size={16} /> 添加配置
                    </button>
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                <p className="menu-desc">在配置里填写分组名称即可收纳；分组不影响角色和应用的 API 绑定。</p>
                {groups.map(group => <details key={group} open className="api-config-group">
                    <summary className="menu-label font-semibold cursor-pointer" style={{ padding: "12px 0" }}>{group || "未分组"} · {configs.filter(c => (c.group?.trim() || "") === group).length}</summary>
                    {group && <div className="flex gap-2 items-center mb-3 flex-wrap">
                        {renamingGroup === group ? <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const name = groupDraft.trim().slice(0, 60); if (name) persist(configs.map(c => c.group?.trim() === group ? { ...c, group: name } : c)); setRenamingGroup(null); }}><Input aria-label="分组新名称" value={groupDraft} maxLength={60} onChange={e => setGroupDraft(e.target.value)} /><button type="submit" className="ui-btn ui-btn-outline">保存</button><button type="button" className="ui-link-btn" onClick={() => setRenamingGroup(null)}>取消</button></form> : <button type="button" className="ui-link-btn" onClick={() => { setRenamingGroup(group); setGroupDraft(group); }}>重命名分组</button>}
                        <button type="button" className="ui-link-btn" onClick={() => persist(configs.map(c => c.group?.trim() === group ? { ...c, group: undefined } : c))}>解散分组，保留配置</button>
                    </div>}
                    <div className="grid grid-cols-2 gap-3">
                    {configs.filter(config => (config.group?.trim() || "") === group).map(config => (
                        <div
                            key={config.id}
                            className="ui-config-card min-w-0 cursor-pointer"
                            style={{ aspectRatio: "3 / 2", padding: "12px", justifyContent: "space-between" }}
                            role="button"
                            tabIndex={0}
                            aria-label={`编辑 ${config.name || config.provider}`}
                            onClick={() => setEditingId(config.id)}
                            onKeyDown={(event) => {
                                if (event.target !== event.currentTarget) return;
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    setEditingId(config.id);
                                }
                            }}
                        >
                            <div className="min-w-0 flex flex-col gap-1">
                                <span className="truncate text-[calc(14.4px*var(--app-text-scale,1))] font-bold leading-tight text-[var(--c-text-title)]">{config.name || config.provider}</span>
                                <span className="menu-desc truncate">{config.defaultModel || config.provider || "未设置模型"}</span>
                            </div>
                            <div className="flex gap-2 shrink-0 items-center justify-end">
                                <button
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        setEditingId(config.id);
                                    }}
                                    className="ui-link-btn"
                                >
                                    <FileEdit size={18} />
                                </button>
                                <button
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        setConfirmDeleteId(config.id);
                                    }}
                                    className="ui-link-btn"
                                    data-variant="danger"
                                >
                                    <Trash2 size={18} />
                                </button>
                            </div>
                        </div>
                    ))}
                    </div>
                </details>)}
                </div>
            )}

            {editingId && (
                <div className="modal-overlay modal-overlay-bottom">
                    <div className="modal-sheet" data-ui="modal-sheet">
                        <div className="modal-header" data-ui="modal-header">
                            <button onClick={() => { if (isNewConfig && editingId) removeConfig(editingId); setIsNewConfig(false); setEditingId(null); }} className="modal-header-btn modal-header-btn-muted"><X size={18} /></button>
                            <span className="modal-header-title">{isNewConfig ? "添加配置" : "编辑配置"}</span>
                            <button onClick={() => { setIsNewConfig(false); setEditingId(null); }} className="modal-header-btn modal-header-btn-action"><Check size={18} /></button>
                        </div>

                        <div className="modal-body hide-scrollbar flex flex-col gap-4 pb-10" data-ui="modal-body">
                            {(() => {
                                const config = configs.find(c => c.id === editingId);
                                if (!config) return null;
                                return (
                                    <>
                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1">配置名称 (Name)</label>
                                            <Input
                                                type="text"
                                                value={config.name || ""}
                                                onChange={(e) => updateConfig(config.id, { name: e.target.value })}
                                                placeholder="例如: 我的 OpenAI"
                                            />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1" htmlFor="api-group-name">收纳分组</label>
                                            <Input id="api-group-name" list="api-group-options" value={config.group || ""} maxLength={60} placeholder="留空为未分组，也可填写新分组" onChange={e => updateConfig(config.id, { group: e.target.value })} />
                                            <datalist id="api-group-options">{groups.filter(Boolean).map(group => <option key={group} value={group} />)}</datalist>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1">服务商 (Provider)</label>
                                            <select
                                                value={config.provider}
                                                onChange={(e) => updateConfig(config.id, { provider: e.target.value })}
                                                className="ui-select"
                                            >
                                                <option value="OpenAI">OpenAI</option>
                                                <option value="Anthropic">Anthropic</option>
                                                <option value="Google">Google Gemini</option>
                                                <option value="DeepSeek">DeepSeek</option>
                                                <option value="Groq">Groq</option>
                                                <option value="OpenRouter">OpenRouter</option>
                                                <option value="Moonshot">Kimi (Moonshot)</option>
                                                <option value="Zhipu">Zhipu (GLM)</option>
                                                <option value="SiliconFlow">SiliconFlow</option>
                                                <option value="TogetherAI">Together AI</option>
                                                <option value="Custom">自定义 (Custom)</option>
                                            </select>
                                        </div>

                                        {/* Custom 必填 Base URL；其他 provider 可选填中转站地址 */}
                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1">
                                                Base URL {config.provider === "Custom" ? "（必填）" : "（可选，留空用官方端点）"}
                                                {config.provider === "Google" && (
                                                    <span style={{ color: "#888", marginLeft: 6, fontSize: "0.85em" }}>
                                                        中转站填 https://xxx/v1beta 走原生协议
                                                    </span>
                                                )}
                                            </label>
                                            <Input
                                                type="url"
                                                value={config.baseUrl || ""}
                                                onChange={(e) => updateConfig(config.id, { baseUrl: e.target.value })}
                                                placeholder={
                                                    config.provider === "Custom"
                                                        ? "https://api.example.com/v1"
                                                        : config.provider === "Google"
                                                            ? "https://your-proxy.example.com/v1beta"
                                                            : "默认用官方端点，留空即可"
                                                }
                                            />
                                        </div>

                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1">API Key</label>
                                            <Input
                                                type="password"
                                                value={config.apiKey}
                                                onChange={(e) => updateConfig(config.id, { apiKey: e.target.value })}
                                                placeholder="sk-..."
                                            />
                                        </div>

                                        <div className="flex flex-col gap-1">
                                            <label className="menu-desc ml-1">默认模型 (Default Model)</label>
                                            <div className="flex gap-2">
                                                {fetchedModels[config.id] && fetchedModels[config.id].length > 0 ? (
                                                    <select
                                                        value={config.defaultModel}
                                                        onChange={(e) => updateConfig(config.id, { defaultModel: e.target.value })}
                                                        className="ui-select flex-1"
                                                    >
                                                        <option value="">请选择模型...</option>
                                                        {fetchedModels[config.id].map(m => (
                                                            <option key={m} value={m}>{m}</option>
                                                        ))}
                                                    </select>
                                                ) : (
                                                    <input
                                                        type="text"
                                                        value={config.defaultModel}
                                                        onChange={(e) => updateConfig(config.id, { defaultModel: e.target.value })}
                                                        placeholder="gpt-4o, claude-3-opus..."
                                                        className="ui-input flex-1"
                                                    />
                                                )}
                                            </div>
                                        </div>

                                        {/* 模型单价：只用于「用量统计」里的花费估算，不影响调用本身。
                                            刻意不做成内置价格表——各家定价会变，内置一张表迟早是错的。
                                            默认只显示当前模型 + 已计价的历史模型：换默认模型不会再多出一行
                                            空价格；未计价的旧模型收进「查看未计价的历史模型」入口。
                                            历史价格不自动迁移（同名才算同一模型），但可以随时清除。 */}
                                        {(() => {
                                            // 不做 trim：模型名是账本/计价表的精确 key，带空格的模型也要能对上；
                                            // 只有「是否为空」用 trim 判断。
                                            const currentModel = config.defaultModel ?? "";
                                            const ledgerModels = usedModels[config.id] ?? [];
                                            // 「已计价」只认真正填了数字的条目；只剩 mode 的空壳按未计价处理，
                                            // 否则它会顶着「已计价」的标题继续占一行。
                                            const hasPriceValue = (price: ModelPriceConfig | undefined): boolean => Boolean(
                                                price
                                                && (price.input !== undefined || price.output !== undefined || price.perCall !== undefined),
                                            );
                                            const historicalModels = Array.from(new Set([
                                                ...Object.keys(config.modelPrices ?? {}),
                                                ...ledgerModels,
                                            ])).filter(model => model && model !== currentModel);
                                            const historicalPriced = historicalModels
                                                .filter(model => hasPriceValue(config.modelPrices?.[model]))
                                                .sort();
                                            const unpricedModels = historicalModels
                                                .filter(model => !hasPriceValue(config.modelPrices?.[model]))
                                                .sort();
                                            const historyOpen = openPriceHistory[config.id] === true;
                                            const unpricedOpen = showUnpricedModels[config.id] === true;
                                            if (!currentModel.trim() && historicalPriced.length === 0 && unpricedModels.length === 0) return null;
                                            return (
                                                <div className="flex flex-col gap-2">
                                                    <label className="menu-desc ml-1">
                                                        模型计费（可选）
                                                        <span style={{ color: "#888", marginLeft: 6, fontSize: "0.85em" }}>
                                                            仅用于用量统计的花费估算；按次套餐的站点请选「按次」
                                                        </span>
                                                    </label>
                                                    {currentModel.trim() ? renderModelPriceRow(config, currentModel) : null}
                                                    {historicalPriced.length > 0 ? (
                                                        <div className="flex flex-col gap-2">
                                                            <button
                                                                type="button"
                                                                className="ui-link-btn"
                                                                onClick={() => setOpenPriceHistory(prev => ({ ...prev, [config.id]: !historyOpen }))}
                                                            >
                                                                {historyOpen ? "收起" : "展开"}历史模型（已计价）· {historicalPriced.length}
                                                            </button>
                                                            {historyOpen ? historicalPriced.map(model => renderModelPriceRow(config, model)) : null}
                                                        </div>
                                                    ) : null}
                                                    {unpricedModels.length > 0 ? (
                                                        <div className="flex flex-col gap-2">
                                                            <button
                                                                type="button"
                                                                className="ui-link-btn"
                                                                onClick={() => setShowUnpricedModels(prev => ({ ...prev, [config.id]: !unpricedOpen }))}
                                                            >
                                                                {unpricedOpen ? "收起" : `查看未计价的历史模型（${unpricedModels.length}）`}
                                                            </button>
                                                            {unpricedOpen ? unpricedModels.map(model => renderModelPriceRow(config, model)) : null}
                                                        </div>
                                                    ) : null}
                                                    <div className="ts-12" style={{ color: "#888" }}>
                                                        按 token 填「元 / 百万 token」；按次填「元 / 次」。
                                                        两种计费的金额在统计里分开显示，不相加。
                                                        改默认模型不会删除旧价格；未计价的旧模型默认收起。
                                                    </div>
                                                </div>
                                            );
                                        })()}

                                        <div className="flex gap-3 mt-1">
                                            <button
                                                onClick={() => fetchModels(config)}
                                                disabled={isFetching[config.id]}
                                                className="ui-btn ui-btn ui-btn-soft-action flex-1"
                                            >
                                                <RefreshCw size={16} className={isFetching[config.id] ? "animate-spin" : ""} />
                                                {isFetching[config.id] ? "拉取中..." : "拉取模型列表"}
                                            </button>

                                            <button
                                                onClick={() => testConnection(config)}
                                                disabled={isTesting[config.id]}
                                                className="ui-btn ui-btn ui-btn-success flex-1"
                                            >
                                                <Rss size={16} className={isTesting[config.id] ? "animate-spin" : ""} />
                                                {isTesting[config.id] ? "测试中..." : "测试连接"}
                                            </button>
                                        </div>

                                        {testResult[config.id] && testResult[config.id].message && (
                                            <Alert variant={testResult[config.id].success ? "success" : "danger"}>
                                                <AlertCircle size={16} className="mt-[2px] shrink-0" />
                                                <span className="break-all leading-[1.5]">{testResult[config.id].message}</span>
                                            </Alert>
                                        )}

                                        <div
                                            className="ui-toggle-row mt-2 overflow-visible"
                                            style={{ display: "block", position: "relative", height: "auto", flexShrink: 0, padding: "14px 76px 14px 16px" }}
                                        >
                                            <span className="menu-label font-medium">启用原生工具调用</span>
                                            <span className="menu-desc whitespace-normal break-words leading-[1.45]">
                                                开启后自动选择该服务商可用的原生工具格式（当前：{getNativeToolProtocolLabel(config)}）；关闭后使用文本动作协议。
                                            </span>
                                            <span style={{ position: "absolute", top: 0, bottom: 0, right: 16, display: "flex", alignItems: "center" }}>
                                                <Toggle
                                                    checked={config.enableNativeTools !== false}
                                                    onChange={(v) => updateConfig(config.id, { enableNativeTools: v })}
                                                />
                                            </span>
                                        </div>

                                        <div className="ui-toggle-row mt-2">
                                            <span className="menu-label font-medium">启用图像识别</span>
                                            <Toggle checked={config.enableImageRecognition} onChange={(v) => updateConfig(config.id, { enableImageRecognition: v })} />
                                        </div>

                                        <div className="ui-toggle-row mt-2">
                                            <span className="flex min-w-0 flex-col">
                                                <span className="menu-label font-medium">防胡言乱语</span>
                                                <span className="menu-desc">防止没有用户输入时胡言乱语</span>
                                            </span>
                                            <Toggle
                                                checked={config.preventEmptyGenerateRambling === true}
                                                onChange={(v) => updateConfig(config.id, { preventEmptyGenerateRambling: v })}
                                            />
                                        </div>

                                    </>
                                )
                            })()}
                        </div>
                    </div>
                </div>
            )}

            {confirmDeleteId && (
                <ConfirmDialog
                    title="确认删除？"
                    message="删除配置后无法恢复。是否继续？"
                    icon={AlertCircle}
                    variant="danger"
                    confirmLabel="确认删除"
                    cancelLabel="取消"
                    onConfirm={() => {
                        removeConfig(confirmDeleteId);
                        setConfirmDeleteId(null);
                    }}
                    onCancel={() => setConfirmDeleteId(null)}
                />
            )}
        </div>
    );
}
