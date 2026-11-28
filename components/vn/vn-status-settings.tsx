"use client";

import { useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { VnStatusContent } from "./vn-status-content";
import {
  DEFAULT_VN_STATUS_CONFIG,
  type VnStatusConfig,
  type VnStatusMode,
} from "@/lib/vn-status-region";

export function VnStatusSettings({
  initial,
  onClose,
  onSave,
}: {
  initial: VnStatusConfig;
  onClose: () => void;
  onSave: (config: VnStatusConfig) => void;
}) {
  const [draft, setDraft] = useState<VnStatusConfig>({ ...initial });
  const [previewHtml, setPreviewHtml] = useState(initial.renderHtml);
  const [previewCss, setPreviewCss] = useState(initial.css);


  const update = (patch: Partial<VnStatusConfig>) => setDraft(current => ({ ...current, ...patch }));
  const setMode = (mode: VnStatusMode) => update({ mode });

  return (
    <div className="vn-status-settings-backdrop" onClick={event => { event.stopPropagation(); onClose(); }}>
      <section className="vn-status-settings" role="dialog" aria-modal="true" aria-label="状态抽屉设置" onClick={event => event.stopPropagation()}>
        <header>
          <div>
            <span>VN STATUS</span>
            <h2>状态抽屉</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭状态设置"><X size={18} /></button>
        </header>

        <div className="vn-status-settings-modes">
          {([
            ["off", "关闭"],
            ["native", "原生卡"],
            ["custom", "自定义"],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              data-active={draft.mode === mode ? "true" : undefined}
              onClick={() => setMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="vn-status-settings-scroll">
          <label className="vn-status-field">
            <span>输出契约 <em>每轮注入提示词</em></span>
            <textarea
              value={draft.contract}
              onChange={event => update({ contract: event.target.value })}
              spellCheck={false}
            />
          </label>

          <label className="vn-status-field">
            <span>预览数据 <em>只用于设置页</em></span>
            <textarea
              value={draft.previewRaw}
              onChange={event => update({ previewRaw: event.target.value })}
              spellCheck={false}
              className="is-short"
            />
          </label>

          {draft.mode === "custom" ? (
            <>
              <label className="vn-status-field">
                <span>渲染 HTML <em>沙盒 iframe</em></span>
                <textarea
                  value={draft.renderHtml}
                  onChange={event => update({ renderHtml: event.target.value })}
                  spellCheck={false}
                  className="is-code"
                />
              </label>
              <label className="vn-status-field">
                <span>渲染 CSS <em>只作用于状态浮窗</em></span>
                <textarea
                  value={draft.css}
                  onChange={event => update({ css: event.target.value })}
                  spellCheck={false}
                  className="is-code"
                />
              </label>
            </>
          ) : null}

          <div className="vn-status-preview-head">
            <span>预览</span>
            <button
              type="button"
              onClick={() => {
                setPreviewHtml(draft.renderHtml);
                setPreviewCss(draft.css);
              }}
            >
              刷新预览
            </button>
          </div>
          <div className="vn-status-preview">
            <VnStatusContent config={{ ...draft, renderHtml: previewHtml, css: previewCss }} raw={draft.previewRaw} />
          </div>
        </div>

        <footer>
          <button
            type="button"
            className="is-ghost"
            onClick={() => {
              setDraft({ ...DEFAULT_VN_STATUS_CONFIG, mode: draft.mode });
              setPreviewHtml(DEFAULT_VN_STATUS_CONFIG.renderHtml);
              setPreviewCss(DEFAULT_VN_STATUS_CONFIG.css);
            }}
          >
            <RotateCcw size={13} /> 恢复默认模板
          </button>
          <div>
            <button type="button" className="is-ghost" onClick={onClose}>取消</button>
            <button type="button" className="is-primary" onClick={() => onSave({ ...draft })}>
              保存
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
