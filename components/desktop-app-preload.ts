import { loadAppModule } from "@/lib/app-module-loader";

/** Only warm an intentional/previous entry, not all heavyweight apps at boot. */
export async function preloadDesktopApp(id: string): Promise<void> {
  if (typeof navigator !== "undefined") {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "")) return;
  }
  try {
    switch (id) {
      case "settings": await loadAppModule("@/components/phone-settings-app", () => import("./phone-settings-app")); break;
      case "chat": await loadAppModule("@/components/chat/phone-chat-app", () => import("./chat/phone-chat-app")); break;
      case "vn": await loadAppModule("@/components/vn/vn-app", () => import("./vn/vn-app")); break;
      case "memo": await loadAppModule("./memo-archive-app", () => import("./memo-archive-app")); break;
      case "resources": await loadAppModule("@/components/phone-resources-app", () => import("./phone-resources-app")); break;
    }
  } catch { /* The foreground launch retries and reports its own download errors. */ }
}
