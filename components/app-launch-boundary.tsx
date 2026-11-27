"use client";

import { Component, Suspense, type ErrorInfo, type ReactNode } from "react";
import { isAppChunkLoadError } from "@/lib/app-module-loader";

export function AppLoadingState({ label = "应用", onClose }: { label?: string; onClose?: () => void }) {
  return <div className="app-opening" role="status" aria-live="polite">
    <span>正在打开{label}…</span>
    {onClose && <button type="button" className="ui-btn ui-btn-outline" onClick={onClose}>返回桌面</button>}
  </div>;
}

type Props = { label: string; onClose?: () => void; children: ReactNode };
type State = { error: Error | null; copied: boolean };

/** App failures and nested lazy imports stay inside the phone's app pane. */
export class AppLaunchBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };
  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)), copied: false };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[AppLaunch] ${this.props.label}`, error, info.componentStack);
  }
  render() {
    const error = this.state.error;
    if (error) return <div className="app-launch-error" role="alert">
      <strong>{this.props.label}暂时无法打开</strong>
      <p>{isAppChunkLoadError(error) ? "页面资源下载失败，可能与网络或刚刚更新的版本有关。可以联网后重新加载。" : "页面遇到了异常。可以先返回桌面，其他应用仍可使用。"}</p>
      <div className="app-launch-actions">
        {this.props.onClose && <button type="button" className="ui-btn ui-btn-outline" onClick={this.props.onClose}>返回桌面</button>}
        <button type="button" className="ui-btn ui-btn-outline" onClick={() => window.location.reload()}>重新加载网页</button>
        <button type="button" className="ui-btn ui-btn-ghost" onClick={() => {
          void navigator.clipboard?.writeText(`${error.name}: ${error.message}\n${error.stack ?? ""}`).then(() => this.setState({ copied: true })).catch(() => undefined);
        }}>{this.state.copied ? "已复制" : "复制错误详情"}</button>
      </div>
    </div>;
    return <Suspense fallback={<AppLoadingState label={this.props.label} onClose={this.props.onClose}/>}>{this.props.children}</Suspense>;
  }
}
