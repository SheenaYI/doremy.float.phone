"use client";

import { applyDeviceCompatibilitySettings } from "@/lib/device-compatibility";
import { installPerformanceDiagnostics } from "@/lib/performance-diagnostics";
import { useEffect, useRef, useState } from "react";
import { loadAppModule } from "@/lib/app-module-loader";
import { AppLaunchBoundary } from "./app-launch-boundary";
import { ArrowRight } from "lucide-react";

import { LivingRuntime } from "./living/living-runtime";
import { AccountGate } from "@/components/auth/account-gate";
import { PhoneAccessGate } from "./phone-access-gate";
import { MapleSplash } from "./maple-splash";
import { loadStartupSettings, readSplashAppearance, STARTUP_SETTINGS_EVENT } from "@/lib/startup-settings";
import { SplashAnimation } from "./splash-animation";
import { hydrateKvDb, isKvHydrated } from "@/lib/kv-db";
import { getThemeAssetMap, readThemeProfile } from "@/lib/theme-storage";
import { resolveActiveIconSkins, type ThemeProfile } from "@/lib/theme-types";
import { hasPendingMcpOAuthCallback } from "@/lib/mcp-oauth-callback-state";
import { shouldRequestPwaFullscreen } from "@/lib/pwa-display-mode";

function SplashScreen({ ready = false, onEnter, error, onRetry }: { ready?: boolean; onEnter?: () => void; error?: string; onRetry?: () => void }) {
  const [appearance, setAppearance] = useState<"original" | "maple">("original");
  const openedAt = useRef(0);
  useEffect(() => { const refresh = () => setAppearance(ready ? loadStartupSettings().splash : readSplashAppearance()); refresh(); window.addEventListener(STARTUP_SETTINGS_EVENT, refresh); return () => window.removeEventListener(STARTUP_SETTINGS_EVENT, refresh); }, [ready]);
  useEffect(() => {
    if (!openedAt.current) openedAt.current = performance.now();
    if (!ready || !loadStartupSettings().lockEnabled || !onEnter) return;
    // The original title/tagline arrives after 8.5s; let its full sequence finish.
    const duration = appearance === "original" ? 10000 : 5000;
    const timer = window.setTimeout(onEnter, Math.max(0, duration - (performance.now() - openedAt.current)));
    return () => window.clearTimeout(timer);
  }, [ready, onEnter, appearance]);
  return (
    <main className="app-root splash-root" data-testid="startup-splash">
      <section
        className="phone-shell-wrap splash-shell-wrap"
        aria-label="启动画面"
      >
        <div className="phone-case">
          <div className="phone-frame">
            <div className="phone-shell splash-phone-screen">
              {appearance === "maple" ? <MapleSplash /> : <SplashAnimation />}
              {!ready && <div className="splash-loading-status" role="status">
                {error ? <><span>桌面资源暂时未能加载，请检查网络后重试。</span><button type="button" className="ui-btn ui-btn-outline" onClick={onRetry}>重试</button></> : "正在准备桌面…"}
              </div>}
              <button
                type="button"
                className={ready ? "splash-enter-button splash-enter-button-show" : "splash-enter-button"}
                onClick={onEnter}
                disabled={!ready}
                aria-label="进入小手机"
              >
                <ArrowRight size={18} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

type PreparedDesktopTheme = {
  profile: ThemeProfile;
  assets: Record<string, string>;
};

function collectFirstPaintThemeAssetIds(profile: ThemeProfile): string[] {
  const ids = [
    profile.wallpaperAssetId,
    profile.fontAssetId,
    profile.dockSkinAssetId,
    ...Object.values(resolveActiveIconSkins(profile))
  ].filter((value): value is string => Boolean(value));
  return Array.from(new Set(ids));
}

function preloadImageDataUrl(url: string): Promise<void> {
  if (typeof window === "undefined" || !url.startsWith("data:image/")) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const image = new Image();
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      if (typeof image.decode === "function") {
        void image.decode().catch(() => undefined).finally(resolve);
        return;
      }
      resolve();
    };
    image.onload = finish;
    image.onerror = finish;
    image.src = url;
    if (image.complete) {
      finish();
    }
  });
}

async function prepareDesktopThemeForFirstPaint(): Promise<PreparedDesktopTheme> {
  const profile = readThemeProfile();
  const assetIds = collectFirstPaintThemeAssetIds(profile);
  const assets = assetIds.length ? await getThemeAssetMap(assetIds) : {};
  await Promise.all(Object.values(assets).map(preloadImageDataUrl));
  return { profile, assets };
}

export function MainApp() {
  const [preparedDesktopTheme, setPreparedDesktopTheme] = useState<PreparedDesktopTheme | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [kvHydrateFailed, setKvHydrateFailed] = useState(false);
  const [initAttempt, setInitAttempt] = useState(0);
  const [Runtime, setRuntime] = useState<typeof import("./desktop-runtime").DesktopRuntime | null>(null);
  const [runtimeError, setRuntimeError] = useState("");

  useEffect(() => {
    applyDeviceCompatibilitySettings();
    const release = installPerformanceDiagnostics();
    const resize = () => applyDeviceCompatibilitySettings();
    window.addEventListener("resize", resize);
    return () => { release(); window.removeEventListener("resize", resize); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRuntimeError("");
    // Resolve the actual component before enabling Enter. A second React.lazy
    // mount after the tap previously replayed the complete balloon splash.
    void loadAppModule("./desktop-runtime", () => import("./desktop-runtime"))
      .then(runtime => { if (!cancelled) setRuntime(() => runtime.DesktopRuntime); })
      .catch(error => {
        console.error("[MainApp] desktop download failed:", error);
        if (!cancelled) setRuntimeError(error instanceof Error ? error.message : String(error));
      });
    return () => { cancelled = true; };
  }, [initAttempt]);

  useEffect(() => {
    let cancelled = false;

    // 申请持久化存储：批准后 iOS/安卓不会再因存储压力擅自回收 IndexedDB
    // （摊主钥匙、聊天记录等都存在里面）。静默尽力而为，被拒也无碍。
    void navigator.storage?.persist?.().catch(() => {});

    void (async () => {
      await hydrateKvDb();
      if (cancelled) return;
      // 水合失败绝不放行：此时所有 KV 数据（设置/绑定/线下记录等）在内存里都是
      // 空的，进入后任何一次保存都会拿空数据整包覆盖 IndexedDB 里的真实历史。
      if (!isKvHydrated()) {
        setKvHydrateFailed(true);
        return;
      }
      setKvHydrateFailed(false);

      let nextPreparedTheme: PreparedDesktopTheme | null = null;
      try {
        nextPreparedTheme = await prepareDesktopThemeForFirstPaint();
      } catch (error) {
        console.warn("[MainApp] desktop theme preload failed:", error);
      }

      if (cancelled) return;
      setPreparedDesktopTheme(nextPreparedTheme);
      setHydrated(true);
      if (hasPendingMcpOAuthCallback()) {
        setSplashDismissed(true);
      }
    })();

    // 安卓全屏兜底。是否请求全屏在每次点击时读取，设置切换后无需重载。
    const isMobile = window.matchMedia("(max-width: 500px) and (hover: none) and (pointer: coarse)").matches;
    if (!isMobile) return () => {
      cancelled = true;
    };

    function tryFullscreen() {
      if (!shouldRequestPwaFullscreen()) return;
      const doc = document.documentElement;
      if (document.fullscreenElement) return;
      doc.requestFullscreen?.().catch(() => { });
    }
    document.addEventListener("click", tryFullscreen);
    return () => {
      cancelled = true;
      document.removeEventListener("click", tryFullscreen);
    };
  }, [initAttempt]);

  if (kvHydrateFailed) {
    return (
      <main className="app-root" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100dvh", padding: "0 28px", background: "#0c0c12", color: "#e8e8ef" }}>
        <div style={{ maxWidth: 340, textAlign: "center" }}>
          <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>本机数据暂时读取失败</div>
          <div style={{ fontSize: 13, lineHeight: 1.8, opacity: 0.75, marginBottom: 20 }}>
            浏览器的本地数据库（IndexedDB）没能打开。数据本身还在，为了避免在读不到数据的状态下继续使用把历史记录覆盖掉，应用先暂停进入。
            <br />可以先重试；仍然不行的话，试试关掉本站的其他标签页、重启浏览器，或确认没有开无痕/隐私模式。
          </div>
          <button
            type="button"
            onClick={() => { setKvHydrateFailed(false); setInitAttempt((n) => n + 1); }}
            style={{ padding: "10px 32px", borderRadius: 20, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 14, cursor: "pointer" }}
          >
            重试
          </button>
        </div>
      </main>
    );
  }

  return (
    <AccountGate>
      {!splashDismissed || !Runtime ? (
        <SplashScreen ready={hydrated && Boolean(Runtime)} error={runtimeError} onRetry={() => setInitAttempt(n => n + 1)} onEnter={() => setSplashDismissed(true)} />
      ) : (
        <main className="app-root">
          <PhoneAccessGate><LivingRuntime/><AppLaunchBoundary label="桌面">
            <Runtime
              initialThemeProfile={preparedDesktopTheme?.profile}
              initialThemeAssets={preparedDesktopTheme?.assets}
            />
          </AppLaunchBoundary></PhoneAccessGate>
        </main>
      )}
    </AccountGate>
  );
}
