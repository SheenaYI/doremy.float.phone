// lib/listen-together.ts
// 「一起听」：用户与角色共享一次听歌状态，双向邀请。
// 群聊、歌单与计时适配自 jianchu-in/momo.float.phone（AGPL-3.0）。
// 移植自 Yyk-Y2k/ai-virtual-phone-Y2Kversion（AGPL-3.0）；多用户身份检查改为单用户替身。
//
// 交互模型：不新增任何 UI 协议，全部借道聊天正文里的标记——
//   AI 想邀请用户   → 输出 [一起听邀请:歌名|歌手]
//   用户邀请角色后   → AI 回复 [一起听:<id>:接受] 或 [一起听:<id>:拒绝]
//   任一方想结束     → [一起听:<id>:退出]
// 标记由 applyListeningRoomReply() 从正文里摘掉并转成状态与系统消息，
// 因此模型永远看不到这些标记，用户也不会看到裸露的方括号。

import { addListeningTime, flushListeningTime, finishListeningHistory } from "./listening-library";
import { listeningDelta, type ListeningSample } from "./listening-clock";
import { loadCharacters } from "./character-storage";
import { assertIdentityActive, getCurrentIdentityId, canCurrentIdentityInteract, assertCharacterIdentityAccess } from "./local-identity";
import { getMusicControlBridge } from "./music-control-bridge";
import { pushChatMessage, getChatSessionSnapshot, updateMessageMediaData, loadChatMessages, CHAT_REQUEST_REPLY_EVENT } from "./chat-storage";

export type ListeningRoom = {
    id: string; identityId: string | null; sessionId: string; characterId: string;
    status: "invited" | "joined" | "declined"; startedAt: number;
    initiator?: "user" | "character";
    invitationMessageId?: string;
    isGroup?: boolean;
    userJoined?: boolean;
    members?: { characterId: string; status: "invited" | "joined" | "declined" }[];
    song?: { title?: string; artist?: string; coverUrl?: string };
};

// 一个会话只维护一个活跃房间。刻意只放在内存里：刷新/切换后不该"复活"一条过期的邀请，
// 那会让用户面对一个自己没印象的"正在一起听"状态。
let room: ListeningRoom | null = null;
const listeners = new Set<() => void>();
function emit() { listeners.forEach(listener => listener()); }

// One timer only while a room is joined; no React updates on accounting ticks.
let accountingTimer: ReturnType<typeof setInterval> | undefined;
let previousSample: ListeningSample | null = null;
const heardMembers = new Set<string>();
let roomListenedMs = 0;
function joinedIds(current: ListeningRoom): string[] {
    if (current.status !== "joined" || current.userJoined === false) return [];
    return current.isGroup ? (current.members || []).filter(m => m.status === "joined").map(m => m.characterId) : [current.characterId];
}
export function settleListeningTime() {
    const current = getListeningRoom(), state = getMusicControlBridge()?.getState();
    if (!current || !state?.currentTrack || state.identityId !== current.identityId || !joinedIds(current).length) { previousSample = null; return; }
    const next: ListeningSample = { roomId: current.id, trackId: state.currentTrack.id, at: Date.now(), time: state.currentTime, playing: state.isPlaying, progressEpoch: state.progressEpoch, members: joinedIds(current) };
    const delta = listeningDelta(previousSample, next);
    if (delta && previousSample) {
        const ids = next.members.filter(id => previousSample!.members.includes(id));
        if (ids.length) roomListenedMs += delta;
        addListeningTime(ids, delta); ids.forEach(id => heardMembers.add(id));
    }
    previousSample = next;
}
function beginAccounting() {
    previousSample = null; settleListeningTime();
    if (!accountingTimer) {
        accountingTimer = setInterval(() => { reconcileListeningMembers(); settleListeningTime(); }, 5000);
        window.addEventListener("pagehide", flushOnHide);
        document.addEventListener("visibilitychange", flushWhenHidden);
        window.addEventListener("chat-sessions-updated", reconcileListeningMembers);
    }
}
function flushOnHide() { settleListeningTime(); flushListeningTime(); }
function flushWhenHidden() { if (document.hidden) flushOnHide(); }
function stopAccounting() {
    if (accountingTimer) clearInterval(accountingTimer); accountingTimer = undefined; previousSample = null;
    if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", flushOnHide); document.removeEventListener("visibilitychange", flushWhenHidden);
        window.removeEventListener("chat-sessions-updated", reconcileListeningMembers);
    }
    flushListeningTime();
}
function endRoom(current: ListeningRoom) {
    settleListeningTime();
    stopAccounting();
    finishListeningHistory(current.id, current.sessionId, [...heardMembers], roomListenedMs);
    heardMembers.clear();
    roomListenedMs = 0;
}
export function reconcileListeningMembers() {
    if (!room) return;
    const session = getChatSessionSnapshot(room!.sessionId);
    if (!session || (room.isGroup && (!session.isGroup || session.isSpectator))) { endRoom(room); room = null; emit(); return; }
    if (!room.isGroup) return;
    const ids = session.participantIds || [];
    if (ids.length === room.members?.length && room.members.every(m => ids.includes(m.characterId))) return;
    settleListeningTime();
    room = { ...room, members: ids.map(characterId => room!.members?.find(m => m.characterId === characterId) || { characterId, status: "invited" }) };
    room = { ...room, status: room.userJoined !== false && room.members!.some(m => m.status === "joined") ? "joined" : room.members!.some(m => m.status !== "declined") ? "invited" : "declined" };
    if (room.status !== "joined") stopAccounting(); else beginAccounting(); emit();
}
export function inviteGroupListeningRoom(sessionId: string, initiatorId?: string): ListeningRoom {
    assertIdentityActive();
    const session = getChatSessionSnapshot(sessionId), ids = session?.participantIds || [];
    if (!session?.isGroup || session.isSpectator || !ids.length || (initiatorId && !ids.includes(initiatorId))) throw new Error("当前群聊不能发起一起听");
    const current = getListeningRoom();
    if (current && current.status !== "declined") { if (current.sessionId === sessionId) return current; throw new Error("请先结束当前的一起听"); }
    if (current) endRoom(current);
    room = { id: createInvitationId(), identityId: getCurrentIdentityId(), sessionId, characterId: initiatorId || ids[0], isGroup: true, userJoined: !initiatorId, initiator: initiatorId ? "character" : "user", status: "invited", startedAt: Date.now(), members: ids.map(characterId => ({ characterId, status: characterId === initiatorId ? "joined" : "invited" })) };
    emit(); return room;
}
export function respondGroupListeningMember(id: string, sessionId: string, actorId: string, action: "接受" | "拒绝" | "退出") {
    reconcileListeningMembers();
    const current = getListeningRoom();
    if (!current?.isGroup || current.id !== id || current.sessionId !== sessionId) return;
    const member = current.members?.find(m => m.characterId === actorId);
    if (!member || (action === "退出" && member.status !== "joined") || (action !== "退出" && member.status !== "invited")) return;
    settleListeningTime();
    const members = current.members!.map(m => m === member ? { ...m, status: action === "接受" ? "joined" as const : "declined" as const } : m);
    room = { ...current, members, status: current.userJoined !== false && members.some(m => m.status === "joined") ? "joined" : members.some(m => m.status !== "declined") ? "invited" : "declined" };
    if (room.status === "joined") beginAccounting(); else stopAccounting();
    pushChatMessage({ sessionId, role: "system", content: (loadCharacters().find(c => c.id === actorId)?.name || "群成员") + (action === "接受" ? "加入了一起听。" : action === "退出" ? "退出了一起听。" : "暂未加入一起听。") });
    emit(); window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
}
export function groupListeningRoomPrompt(sessionId: string): string {
    const session = getChatSessionSnapshot(sessionId);
    if (!session?.isGroup || session.isSpectator) return "";
    reconcileListeningMembers();
    const current = getListeningRoom();
    if (!current?.isGroup || current.sessionId !== sessionId) return "可按人设发起群聊一起听邀请，在发言末尾附[一起听邀请:歌名|歌手]。用户与每位成员分别决定是否加入，不替其他人接受；这是可选行为，不要反复邀请。";
    const characters = loadCharacters(), name = (id: string) => characters.find(c => c.id === id)?.name || id;
    const state = getMusicControlBridge()?.getState();
    const track = state?.identityId === current.identityId ? state.currentTrack : null;
    return `一起听房间 ${current.id}。用户${current.userJoined === false ? "尚未加入，不能代替用户接受" : "已加入"}。成员：${current.members?.map(m => `${name(m.characterId)}：${m.status === "joined" ? "已加入" : m.status === "declined" ? "未加入" : "待回应"}`).join("；")}。${track ? `当前${state?.isPlaying ? "播放" : "暂停"}：${track.title} · ${track.artist}。` : "尚未播放歌曲。"}每个角色只能决定自己的参与，待回应者按人设选择，在自己的发言末尾附[一起听:${current.id}:接受]或[一起听:${current.id}:拒绝]；已加入者想退出时附[一起听:${current.id}:退出]。换歌或暂停不结束一起听。音乐是背景，不必每轮评论；具体歌词仅以用户明确分享的文字或歌词卡为准。`;
}

function createInvitationId(): string {
    if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
    // 局域网 HTTP 下 randomUUID 不可用，但 getRandomValues 仍在；这个 ID 是关联令牌。
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function subscribeListeningRoom(listener: () => void) {
    listeners.add(listener);
    window.addEventListener("settings-bindings-updated", listener);
    return () => { listeners.delete(listener); window.removeEventListener("settings-bindings-updated", listener); };
}

export function getListeningRoom(): ListeningRoom | null {
    if (!room || room.identityId !== getCurrentIdentityId()) return null;
    if (!canCurrentIdentityInteract(room.characterId)) { room = null; return null; }
    return room;
}

/** 用户侧发起邀请（点了界面上的按钮）。此时状态是等待角色回应。 */
export function inviteListeningRoom(sessionId: string, characterId: string): ListeningRoom {
    assertIdentityActive(); assertCharacterIdentityAccess(characterId);
    const current = getListeningRoom();
    if (current && current.status !== "declined" && current.sessionId !== sessionId) throw new Error("请先结束当前的一起听");
    if (current) endRoom(current);
    room = { id: createInvitationId(), identityId: getCurrentIdentityId(), sessionId, characterId, status: "invited", startedAt: Date.now() };
    emit(); return room;
}

export function leaveListeningRoom(sessionId: string) {
    assertIdentityActive();
    if (getListeningRoom()?.sessionId !== sessionId) return;
    endRoom(room!); room = null; emit();
}

/**
 * 用户主动退出/取消一起听，并留下一条对方可见的说明。
 *
 * 与 leaveListeningRoom 的区别：那个是静默清理（失败回滚、切换会话时用），
 * 这个是用户明确表达的意图，必须留下痕迹：
 *   - 已经在一起听 → 告知对方"用户结束了一起听"，让对方知道状态已变；
 *   - 自己发出的邀请尚待回应 → 撤回邀请，同样留说明，避免对方之后莫名接受一份
 *     已经不存在的邀请。
 * 两种情况都返回 true 表示确实做了动作（调用方据此决定是否请角色回应）。
 */
export function exitListeningRoom(sessionId: string): boolean {
    assertIdentityActive();
    const current = getListeningRoom();
    if (!current || current.sessionId !== sessionId) return false;

    // 尚未被回应的用户邀请：只是撤回，不构成"结束了一起听"。
    const isPendingOwnInvite = current.status === "invited" && current.initiator !== "character";
    endRoom(current); room = null;
    pushChatMessage({
        sessionId,
        role: "system",
        content: isPendingOwnInvite ? "用户撤回了一起听邀请。" : "用户结束了一起听。",
    });
    emit();
    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    return true;
}

/**
 * 生成注入给模型的「一起听」状态说明。
 *
 * 分三种情况给不同指令，因为模型在这三种处境下该做的事完全不同：
 *   - 角色自己发出的邀请待回应：明确禁止它代替用户接受，也禁止重复邀请；
 *   - 用户发出的邀请待回应：要求它按人设与意愿选择，并附接受/拒绝标记；
 *   - 已在一起听：说明换歌/暂停不结束，只有主动退出才结束，且不得谎称听到了某句歌词。
 */
export function listeningRoomPrompt(characterId: string, sessionId?: string): string {
    const current = getListeningRoom();
    if (!current || current.isGroup || current.characterId !== characterId || current.sessionId !== sessionId || current.status === "declined") return "";
    if (current.status === "invited" && current.initiator === "character") return "你已向用户发出一起听邀请，正在等待用户接受或拒绝。不要代替用户接受，不重复邀请；正常继续对话。";
    if (current.status === "invited") return `用户邀请你一起听歌。按人设、关系与当前意愿接受或拒绝；自然回复后附[一起听:${current.id}:接受]或[一起听:${current.id}:拒绝]。`;
    const snapshot = getMusicControlBridge()?.getState();
    const track = snapshot?.identityId === current.identityId ? snapshot.currentTrack : null;
    return `你正在与用户一起听歌。${track ? `当前${snapshot!.isPlaying ? "播放" : "暂停"}：${track.title} · ${track.artist}。` : "尚未播放歌曲。"}换歌、歌曲结束或暂停不结束一起听，无需重新邀请；仅任一方主动退出才结束。具体歌词仅以用户分享的歌词卡或输入文字为准。继续当前对话；想结束时自然说明并附[一起听:${current.id}:退出]。`;
}

/**
 * 从 AI 正文里提取并执行一起听标记，返回摘掉标记后的正文。
 *
 * 这是协议的唯一出口：模型输出的方括号标记在进消息列表之前就被这里吃掉，
 * 所以聊天记录里不会出现裸标记。
 */
export function applyListeningRoomReply(text: string, sessionId: string, actorId?: string): string {
    const cleaned = text.replace(/\[一起听邀请(?::([^\]\n]*))?\]/g, (_, song: string | undefined) => {
        const session = getChatSessionSnapshot(sessionId);
        if (!session || session.isSpectator || !canCurrentIdentityInteract(session.contactId)) return "";
        if (session.isGroup && (!actorId || !session.participantIds?.includes(actorId))) return "";
        const current = getListeningRoom();
        if (current && current.status !== "declined") {
            if (current.isGroup && current.sessionId === sessionId) return "";
            if (current.sessionId !== sessionId) {
                pushChatMessage({ sessionId, role: "system", content: "一起听邀请未创建：请先结束另一个聊天的一起听。" });
                window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
                return "";
            }
            // 重复标记不能作废一条尚未回应的角色邀请。
            if (current.status === "invited" && current.initiator === "character") return "";
            // 同一个聊天里，角色可以新的邀请替换先前那条，但绝不代替用户同意。
        }
        const invitation = session.isGroup ? inviteGroupListeningRoom(sessionId, actorId) : inviteListeningRoom(sessionId, session.contactId);
        const snapshot = getMusicControlBridge()?.getState();
        const track = snapshot?.identityId === invitation.identityId ? (snapshot.currentTrack ?? snapshot.selectedTrack) : null;
        const [title, artist] = (song || "").split("|").map(value => value.trim());
        const matches = !title || (track?.title === title && (!artist || track.artist === artist));
        const metadata = {
            title: title || track?.title,
            artist: artist || (matches ? track?.artist : undefined),
            coverUrl: matches ? track?.coverUrl : undefined,
        };
        const message = pushChatMessage({
            sessionId, role: "assistant", ...(session.isGroup ? { senderCharacterId: actorId, senderName: loadCharacters().find(c => c.id === actorId)?.name } : {}),
            content: "邀请你一起听歌。" + (metadata.title ? ` 歌曲：${metadata.title}${metadata.artist ? " · " + metadata.artist : ""}` : ""),
            mediaType: "listening_invite",
            mediaData: { listeningInvite: { roomId: invitation.id, initiator: "character", ...metadata } },
        });
        room = { ...invitation, initiator: "character", invitationMessageId: message.id, song: metadata };
        // 歌名能搜到就补一张封面；搜不到也不影响邀请可用。
        if (metadata.title && !metadata.coverUrl) {
            void import("./music-share-resolution")
                .then(module => module.resolveSharedSong(metadata.title!, metadata.artist))
                .then(track => {
                    if (!track?.coverUrl || getCurrentIdentityId() !== invitation.identityId) return;
                    const saved = loadChatMessages(sessionId).find(item => item.id === message.id);
                    // 消息可能已被撤回或房间已换，落封面之前先确认它还是原来那一条。
                    if (!saved || saved.isRetracted || saved.mediaData?.listeningInvite?.roomId !== invitation.id) return;
                    updateMessageMediaData(saved.id, { ...saved.mediaData, listeningInvite: { ...saved.mediaData.listeningInvite, coverUrl: track.coverUrl } });
                    if (getListeningRoom()?.id === invitation.id) { room = { ...room!, song: { ...room!.song, coverUrl: track.coverUrl } }; emit(); }
                    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
                })
                .catch(() => { /* 元数据查询失败时邀请仍应可用 */ });
        }
        emit();
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
        return "";
    });

    return cleaned.replace(/\[一起听:([\w-]+):(接受|拒绝|退出)\]/g, (_, id: string, action: string) => {
        const current = getListeningRoom();
        if (!current || current.id !== id || current.sessionId !== sessionId) return "";
        assertIdentityActive();
        if (current.isGroup) { if (actorId) respondGroupListeningMember(id, sessionId, actorId, action as "接受" | "拒绝" | "退出"); return ""; }
        if (actorId && actorId !== current.characterId) return "";
        let notice = "";
        if (action === "退出") { endRoom(current); room = null; notice = "对方结束了一起听。"; }
        else if (current.status === "invited" && current.initiator !== "character") {
            room = { ...current, status: action === "接受" ? "joined" : "declined", startedAt: Date.now() };
            if (action === "接受") beginAccounting();
            notice = action === "接受" ? "对方加入了一起听。" : "对方拒绝了一起听邀请。";
        }
        if (notice) {
            pushChatMessage({ sessionId, role: "system", content: notice });
            window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
        }
        emit(); return "";
    }).trim();
}

export const CHARACTER_LISTENING_INVITE_PROTOCOL = "可因自己的兴趣或当前话题，自然用[音乐分享:准确歌名|歌手]分享歌曲，无需等待用户索要；音乐相关动作均为可选，不按轮次触发，避免重复推荐或牵强转向音乐。音乐分享只发送歌曲；一起听需要发起邀请并等待用户同意。判断用户在索要歌曲还是邀你共同聆听，再按人设与意愿决定。决定发起时，必须在本轮输出独立一行[一起听邀请:歌名|歌手]；未指定歌曲用[一起听邀请]。例如用户说‘你邀请我一起听’，若你愿意，就输出邀请标记并可附自然对白；仅说‘正式邀请你’或‘点进来’不会产生邀请。不要为同次邀请重复发音乐分享卡。用户未接受前不能宣称已共同聆听，也不能用接受标记替用户同意；已有待回应邀请不重复发。不愿意时自然拒绝，无需标记。";

const resolving = new Set<string>();

/** 用户点了邀请卡片上的接受/拒绝。接受时会把歌放起来。 */
export async function respondToListeningInvitation(id: string, sessionId: string, accept: boolean): Promise<void> {
    assertIdentityActive();
    const current = getListeningRoom();
    if (!current || current.id !== id || current.sessionId !== sessionId || current.status !== "invited" || current.initiator !== "character") {
        throw new Error("这份邀请已不在等待回应");
    }
    if (resolving.has(id)) return; // 连点两次只处理一次
    resolving.add(id);
    try {
        if (accept && current.song?.title) {
            const bridge = getMusicControlBridge();
            if (!bridge || bridge.getState().identityId !== current.identityId) throw new Error("音乐播放器尚未准备好，请重试");
            const state = bridge.getState();
            if (state.currentTrack?.title === current.song.title && (!current.song.artist || state.currentTrack.artist === current.song.artist)) {
                bridge.resume(); // 已经是这首，接着放，不要从头重播
            } else {
                const result = await bridge.playByQuery(current.song.title, current.song.artist);
                if (!result.ok) throw new Error(result.message || "歌曲暂时无法播放，请重试");
            }
        }
        // 等歌的过程中房间可能已被换掉，落状态前再确认一次。
        if (getListeningRoom()?.id !== id || current.identityId !== getCurrentIdentityId()) return;
        room = current.isGroup
            ? { ...current, userJoined: accept, status: accept && current.members?.some(m => m.status === "joined") ? "joined" : "invited" }
            : { ...current, status: accept ? "joined" : "declined", startedAt: Date.now() };
        if (accept && room.status === "joined") beginAccounting();
        if (!accept && current.isGroup) { endRoom(current); room = null; }
        const message = loadChatMessages(sessionId).find(item => item.id === current.invitationMessageId);
        if (message?.mediaData?.listeningInvite) {
            updateMessageMediaData(message.id, { ...message.mediaData, listeningInvite: { ...message.mediaData.listeningInvite, response: accept ? "accepted" : "declined" } });
        }
        pushChatMessage({ sessionId, role: "system", content: accept ? "用户已接受一起听邀请。" : "用户暂未接受一起听邀请。" });
        emit();
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
        // 让角色对这次接受/拒绝作出自然回应
        requestListeningReply(sessionId);
    } finally {
        resolving.delete(id);
    }
}

/**
 * 开发模式专用：伪造一条「角色发来的一起听邀请」，用于目测邀请卡片的视觉与手势。
 *
 * 存在的理由：这张卡片只在角色主动邀请时出现，而是否邀请取决于模型判断，
 * 无法稳定复现 —— 没有这个钩子，卡片的外观与滑动手势就只能靠运气触发才能检查。
 *
 * 生产构建里不会注册：用 process.env.NODE_ENV 守卫，Next 会在构建期把这段判死并
 * 剔除，因此线上既没有这个函数，也没有它的体积。
 */
if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
    (window as unknown as Record<string, unknown>).__dshFakeListeningInvite = (sessionId: string, characterId: string, title?: string, artist?: string) => {
        const invitation = inviteListeningRoom(sessionId, characterId);
        const message = pushChatMessage({
            sessionId,
            role: "assistant",
            content: `邀请你一起听歌。${title ? ` 歌曲：${title}${artist ? " · " + artist : ""}` : ""}`,
            mediaType: "listening_invite",
            mediaData: {
                listeningInvite: {
                    roomId: invitation.id,
                    initiator: "character",
                    title,
                    artist,
                },
            },
        });
        room = { ...invitation, initiator: "character", invitationMessageId: message.id, song: { title, artist } };
        emit();
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
        return { roomId: invitation.id, messageId: message.id };
    };
}

/** Shared music-page entry; never calls the model on accounting ticks. */
export function sendListeningInvitation(sessionId: string, song?: ListeningRoom["song"]): ListeningRoom {
    const session = getChatSessionSnapshot(sessionId);
    if (!session || session.isSpectator) throw new Error("当前聊天不能发起一起听");
    const current = getListeningRoom();
    if (current && current.status !== "declined") { if (current.sessionId === sessionId) return current; throw new Error("请先结束当前的一起听"); }
    const invitation = session.isGroup ? inviteGroupListeningRoom(sessionId) : inviteListeningRoom(sessionId, session.contactId);
    const message = pushChatMessage({ sessionId, role: "user", content: "邀请你一起听歌。", mediaType: "listening_invite", mediaData: { listeningInvite: { roomId: invitation.id, initiator: "user", ...song } } });
    room = { ...invitation, invitationMessageId: message.id, song }; emit();
    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    requestListeningReply(sessionId); return room;
}
function requestListeningReply(sessionId: string) {
    const detail = { sessionId, handled: false, busy: false };
    window.dispatchEvent(new CustomEvent(CHAT_REQUEST_REPLY_EVENT, { detail }));
    if (!detail.handled) void import("./listening-reply").then(m => m.replyToListeningInvitation(sessionId)).catch(error => {
        pushChatMessage({ sessionId, role: "system", content: `一起听回复失败：${error instanceof Error ? error.message : "请重试"}` });
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId } }));
    });
}

export function stripListeningRoomMarkers(text: string): string {
    return text.replace(/\[一起听邀请(?::[^\]\n]*)?\]/g, "").replace(/\[一起听:[\w-]+:(?:接受|拒绝|退出)\]/g, "").trim();
}
