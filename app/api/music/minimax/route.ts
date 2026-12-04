import { proxyFetch } from "@/lib/proxy-fetch";
import { STUDIO_LYRICS_LIMIT, STUDIO_MODEL, STUDIO_PROMPT_LIMIT, studioRegions } from "@/lib/music-studio-types";

export const runtime = "nodejs";
export const maxDuration = 180;

const noStore = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => Response.json({ message }, { status, headers: noStore });

export async function POST(request: Request) {
    const authorization = request.headers.get("authorization");
    if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) {
        return error("请填写有音乐生成权限的 MiniMax API Key。", 401);
    }

    const input = await request.json().catch(() => null);
    const region: unknown = input?.region;
    const lyrics = typeof input?.lyrics === "string" ? input.lyrics.trim() : "";
    const prompt = typeof input?.prompt === "string" ? input.prompt.trim() : "";
    if ((region !== "cn" && region !== "global") || !lyrics || lyrics.length > STUDIO_LYRICS_LIMIT || prompt.length > STUDIO_PROMPT_LIMIT) {
        return error("请检查 API 地区、歌词长度和音乐描述。", 400);
    }

    try {
        const response = await proxyFetch(studioRegions[region], {
            method: "POST",
            headers: { Authorization: authorization, "Content-Type": "application/json" },
            redirect: "error",
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(165_000)]),
            body: JSON.stringify({
                model: STUDIO_MODEL,
                lyrics,
                prompt,
                is_instrumental: false,
                lyrics_optimizer: false,
                stream: false,
                output_format: "hex",
                audio_setting: { sample_rate: 44100, bitrate: 128000, format: "mp3" },
            }),
        });
        const result = await response.json().catch(() => null);
        const code = result?.base_resp?.status_code;
        if (response.status === 402 || code === 1008) {
            return error("MiniMax 账户余额不足，录音尚未生成。", 402);
        }
        if (response.status === 401 || response.status === 403 || code === 1004) {
            return error("MiniMax 拒绝授权。请检查 Key、API 地区和音乐生成权限。", 403);
        }
        if (!response.ok || code !== 0) {
            const detail = Number.isSafeInteger(code) ? String(code) : String(response.status);
            return error(`MiniMax 生成未完成（${detail}）。请检查音乐生成权限、额度和输入内容。`, 502);
        }

        const hex = result?.data?.audio;
        if (result?.data?.status !== 2 || typeof hex !== "string" || !hex || hex.length % 2 || /[^\da-f]/i.test(hex)) {
            return error("MiniMax 没有返回可用音频，请检查服务端任务状态。", 502);
        }

        const durationMs = result?.extra_info?.music_duration;
        return new Response(Uint8Array.from(Buffer.from(hex, "hex")), {
            headers: {
                ...noStore,
                "Content-Type": "audio/mpeg",
                "X-Music-Duration": Number.isFinite(durationMs) && durationMs > 0 ? String(durationMs / 1000) : "",
            },
        });
    } catch {
        return error("与 MiniMax 的连接中断或超时。重新生成前请先检查平台用量。", 502);
    }
}
