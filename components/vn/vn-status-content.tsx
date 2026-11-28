"use client";

import { CustomStatusFrame } from "@/components/chat/custom-status-frame";
import { parseVnStatusRaw, type VnStatusConfig } from "@/lib/vn-status-region";

/** The drawer and settings preview deliberately share the same renderer. */
export function VnStatusContent({ config, raw }: { config: VnStatusConfig; raw: string }) {
  if (config.mode === "custom" && config.renderHtml.trim()) {
    return <CustomStatusFrame html={config.renderHtml} raw={raw} css={config.css} />;
  }
  const parsed = parseVnStatusRaw(raw);
  const bars = parsed.fields.filter(field => field.kind === "bar");
  const chips = parsed.fields.filter(field => field.kind === "text");
  return <div className="vn-status-native">
    <div className="vn-status-bars">{bars.map(field => <div className="vn-status-bar-row" key={field.key}>
      <span title={field.key}>{field.key}</span>
      <i role="meter" aria-label={field.key} aria-valuemin={0} aria-valuemax={100} aria-valuenow={field.numeric ?? 0}><b style={{ width: `${field.numeric ?? 0}%` }} /></i>
      <em>{Math.round(field.numeric ?? 0)}</em>
    </div>)}</div>
    {chips.length > 0 && <div className="vn-status-chips">{chips.map(field => <span key={field.key}>{field.key.replace("状态", "")} · {field.value}</span>)}</div>}
    {parsed.inner && <p className="vn-status-inner">“{parsed.inner}”</p>}
    {!bars.length && !chips.length && !parsed.inner && <p className="vn-status-empty">等待状态更新</p>}
  </div>;
}
