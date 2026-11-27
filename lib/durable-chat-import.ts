import { chatDb } from "./chat-db";
import { loadChatContacts, loadChatSessions, upsertImportedChatMessage, CHAT_MESSAGE_PUSHED_EVENT, type ChatMessage } from "./chat-storage";
import { emitChatPluginEvent } from "./chat-plugin-hooks";

/** Native queues may be acknowledged only after IndexedDB commits, not just cache insertion. */
export async function persistNativeChatMessage(message: ChatMessage) {
    const session = loadChatSessions().find(item => item.id === message.sessionId);
    const incoming = message.role === "assistant" && !session?.isGroup && session?.isBlacklisted
        ? { ...message, status: "rejected" as const } : message;
    const result = upsertImportedChatMessage(incoming);
    const contact = session ? loadChatContacts().find(item => item.id === session.contactId || item.characterId === session.contactId) : undefined;
    await chatDb.transaction("rw", chatDb.messages, chatDb.sessions, chatDb.contacts, async () => {
        await chatDb.messages.put(result.message);
        if (session) await chatDb.sessions.put(session);
        if (contact) await chatDb.contacts.put(contact);
    });
    if (result.inserted && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(CHAT_MESSAGE_PUSHED_EVENT, { detail: { message: result.message } }));
        window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: result.message.sessionId } }));
        emitChatPluginEvent("message.persisted", { message: result.message });
    }
    return result;
}
