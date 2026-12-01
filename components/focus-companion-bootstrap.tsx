"use client";
import { useEffect } from "react";
import { hydrateKvDb, isKvHydrated, kvSetAsync } from "@/lib/kv-db";
import { loadInstalledCustomApps, saveInstalledCustomAppsAsync, CUSTOM_APP_PLACE_DESKTOP_EVENT } from "@/lib/custom-app-storage";
import { applyCustomAppRegistrationsAsync } from "@/lib/custom-app-registration";
import { buildFocusCompanionApp, FOCUS_COMPANION_APP_ID, FOCUS_COMPANION_APP_VERSION } from "@/lib/builtin-apps/focus-companion-meta";

let installation: Promise<void> | null = null;
export function ensureFocusCompanion(): Promise<void> {
  if (installation) return installation;
  installation = (async () => {
    await hydrateKvDb(); if (!isKvHydrated()) return;
    const previous = loadInstalledCustomApps().find(app => app.id === FOCUS_COMPANION_APP_ID || app.manifest.id === FOCUS_COMPANION_APP_ID);
    if (previous && previous.version.split(".").reduce((n, part) => n * 1000 + (Number(part) || 0), 0) > FOCUS_COMPANION_APP_VERSION.split(".").reduce((n, part) => n * 1000 + (Number(part) || 0), 0)) return;
    if (previous?.version === FOCUS_COMPANION_APP_VERSION && previous.entryHtml.includes("float-optional-review-v1")) return;
    const { FOCUS_COMPANION_ENTRY_HTML } = await import("@/lib/builtin-apps/focus-companion-source");
    const app = { ...previous, ...buildFocusCompanionApp(FOCUS_COMPANION_ENTRY_HTML), id: previous?.id || FOCUS_COMPANION_APP_ID, installedAt: previous?.installedAt || new Date().toISOString(), iconDataUrl: previous?.iconDataUrl };
    // Re-read after the asynchronous import so another app installation is preserved.
    const installed = await saveInstalledCustomAppsAsync([app, ...loadInstalledCustomApps().filter(item => item.id !== app.id)]);
    await kvSetAsync("ai_phone_custom_apps_v1", JSON.stringify(installed));
    await applyCustomAppRegistrationsAsync(app);
    if (!previous) window.dispatchEvent(new CustomEvent(CUSTOM_APP_PLACE_DESKTOP_EVENT, { detail: { appId: app.id } }));
  })().catch(error => { installation = null; console.warn("[focus] installation failed", error); });
  return installation;
}
export function FocusCompanionBootstrap() { useEffect(() => { void ensureFocusCompanion(); }, []); return null; }
