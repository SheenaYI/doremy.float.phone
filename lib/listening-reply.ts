// Loaded only for an invitation with no foreground chat owner. Never used by accounting ticks.
import { getChatSessionSnapshot } from "./chat-storage";
import { getListeningRoom, subscribeListeningRoom } from "./listen-together";
const pending = new Set<string>();
export async function replyToListeningInvitation(sessionId: string) {
    if (pending.has(sessionId)) return;
    const session = getChatSessionSnapshot(sessionId), invitationId = getListeningRoom()?.id;
    if (!session || session.isSpectator || !invitationId) return;
    pending.add(sessionId);
    const stillActive = () => {
        const room = getListeningRoom();
        return room?.id === invitationId && room.sessionId === sessionId && room.status !== "declined";
    };
    try {
        const service = await import("./follow-up-service");
        // An existing background reply may have assembled its prompt before this invitation.
        // Queue one reply after it finishes; cancelling the room also removes this listener.
        while (stillActive() && service.isBackgroundReplyGenerating(sessionId)) {
            await new Promise<void>(resolve => {
                let unsubscribe = () => {};
                const done = () => { window.removeEventListener("followup-fired", onFinished); unsubscribe(); resolve(); };
                const onFinished = (event: Event) => { if ((event as CustomEvent).detail?.sessionId === sessionId) done(); };
                window.addEventListener("followup-fired", onFinished);
                unsubscribe = subscribeListeningRoom(() => { if (!stillActive()) done(); });
            });
        }
        if (!stillActive()) return;
        if (session.isGroup) await service.requestBackgroundGroupListeningReply(sessionId);
        else await service.requestBackgroundChatReply(sessionId);
    } finally { pending.delete(sessionId); }
}
