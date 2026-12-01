import { kvGet, kvSetAsync, registerKvMigration } from "./kv-db";

const KEY = "ai_phone_startup_settings_v1";
const MIRROR = "float_startup_appearance";
export const STARTUP_SETTINGS_EVENT = "float-startup-settings-updated";
export const LOCK_PHONE_EVENT = "float-lock-phone";
registerKvMigration(KEY);

export type StartupSettings = {
  splash: "original" | "maple";
  lockEnabled: boolean;
  digits: 4 | 6;
  salt?: string;
  pinHash?: string;
  recoveryHash?: string;
  failures: number;
  retryAt: number;
};
const DEFAULTS: StartupSettings = { splash: "original", lockEnabled: false, digits: 4, failures: 0, retryAt: 0 };

export function readSplashAppearance(): StartupSettings["splash"] {
  try { return localStorage.getItem(MIRROR) === "maple" ? "maple" : "original"; } catch { return "original"; }
}
export function loadStartupSettings(): StartupSettings {
  try {
    const raw = JSON.parse(kvGet(KEY) || "{}");
    return { ...DEFAULTS, ...raw, splash: raw.splash === "maple" ? "maple" : "original", digits: raw.digits === 6 ? 6 : 4,
      lockEnabled: raw.lockEnabled === true && typeof raw.pinHash === "string" && Boolean(raw.salt),
      failures: Number.isFinite(raw.failures) ? Math.max(0, raw.failures) : 0,
      retryAt: Number.isFinite(raw.retryAt) ? Math.max(0, raw.retryAt) : 0 };
  } catch { return { ...DEFAULTS }; }
}
export async function saveStartupSettings(settings: StartupSettings): Promise<void> {
  await kvSetAsync(KEY, JSON.stringify(settings));
  try { localStorage.setItem(MIRROR, settings.splash); } catch { /* Appearance is also stored in IDB. */ }
  window.dispatchEvent(new Event(STARTUP_SETTINGS_EVENT));
}
function hex(bytes: Uint8Array): string { return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join(""); }
async function digest(value: string, salt: string): Promise<string> {
  if (!crypto.subtle) throw new Error("当前环境不能安全保存密码，请使用 HTTPS 或本机地址。");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 120000, hash: "SHA-256" }, key, 256)));
}
export async function createPhonePasscode(pin: string): Promise<{ settings: StartupSettings; recovery: string }> {
  if (!/^(?:\d{4}|\d{6})$/.test(pin)) throw new Error("请输入 4 位或 6 位数字密码。");
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const recovery = hex(crypto.getRandomValues(new Uint8Array(12))).toUpperCase();
  const [pinHash, recoveryHash] = await Promise.all([digest(pin, salt), digest(recovery, salt)]);
  return { settings: { ...loadStartupSettings(), lockEnabled: true, digits: pin.length as 4 | 6, salt, pinHash, recoveryHash, failures: 0, retryAt: 0 }, recovery };
}
export async function verifyPhonePasscode(value: string, recovery = false): Promise<boolean> {
  const settings = loadStartupSettings();
  if (!settings.lockEnabled || !settings.salt) return false;
  if (settings.retryAt > Date.now()) throw new Error(`请在 ${Math.ceil((settings.retryAt - Date.now()) / 1000)} 秒后重试。`);
  const matches = await digest(recovery ? value.replace(/[\s-]/g, "").toUpperCase() : value, settings.salt) === (recovery ? settings.recoveryHash : settings.pinHash);
  const failures = matches ? 0 : settings.failures + 1;
  await saveStartupSettings({ ...settings, failures, retryAt: failures >= 5 ? Date.now() + 30000 : 0 });
  return matches;
}
