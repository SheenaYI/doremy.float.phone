"use client";

// 自定义状态栏渲染画布：用户在聊天信息页写的「输出渲染」HTML 在沙盒 iframe 里执行，
// AI 的 [状态栏] 壳内原文通过 window.STATUS_RAW（JS 取用）与 {{RAW}}（模板直插，已转义）注入。
// 高度自适应桥与剧场画布同款；allow-scripts 无 same-origin，碰不到宿主页面与数据。

import { useEffect, useId, useMemo, useRef, useState } from "react";

const FRAME_MIN_HEIGHT = 36;
const FRAME_MAX_HEIGHT = 5000;

function escapeHtmlText(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function serializeForInlineScript(value: string): string {
    return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function buildSrcDoc(html: string, raw: string, frameId: string, kind: "status" | "theater" | "meeting", css = ""): string {
    const withCss = css.trim()
        ? (/<head[\s>]/i.test(html)
            ? html.replace(/<head([^>]*)>/i, `<head$1><style>${css}</style>`)
            : `<style>${css}</style>${html}`)
        : html;
    const withRaw = withCss.split("{{RAW}}").join(escapeHtmlText(raw));
    const base = /<html[\s>]/i.test(withRaw)
        ? withRaw
        : `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body>${withRaw}</body></html>`;
    const serializedRaw = serializeForInlineScript(raw);
    const inject = `<script>window.STATUS_RAW=${serializedRaw};window.STORY_RAW=${serializedRaw};window.STORY_TAIL_KIND=${JSON.stringify(kind)};${kind === "theater" ? `window.THEATER_RAW=${serializedRaw};` : ""}</` + `script>`;
    return /<head[\s>]/i.test(base)
        ? base.replace(/<head([^>]*)>/i, `<head$1>${inject}`)
        : inject + base;
}

export function CustomStatusFrame({ html, raw, css = "", kind = "status", title = "自定义状态栏", onAction }: { html: string; raw: string; css?: string; kind?: "status" | "theater" | "meeting"; title?: string; onAction?: (action: "accept" | "decline") => void }) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    // useId stays identical across SSR and hydration; random IDs discard the first resize.
    const frameId = useId();
    const [height, setHeight] = useState(FRAME_MIN_HEIGHT);

    const srcDoc = useMemo(() => {
        const doc = buildSrcDoc(html, raw, frameId, kind, css);
        const bridge = `<script>(function(){
  var frameId=${JSON.stringify(frameId)};
  var lastHeight=0,raf=0;
  // Measure intrinsic layout without making 100vh/min-height depend on our last reply.
  // CSSOM toggles do not trigger the document MutationObserver, and the authored
  // styles are restored in the same frame before the browser paints.
  var sizingStyle=document.createElement('style');
  function stableMinimum(node){var value=getComputedStyle(node).minHeight;var size=parseFloat(value);return value.indexOf('%')!==-1||Math.abs(size-window.innerHeight)<1?'0px':value;}
  sizingStyle.textContent='html{min-height:'+stableMinimum(document.documentElement)+'!important}body{min-height:'+stableMinimum(document.body)+'!important}';
  document.head.appendChild(sizingStyle);
  var sizingSheet=sizingStyle.sheet;
  if(sizingSheet)sizingSheet.disabled=true;
  function measure(){
    var b=document.body;if(!b)return ${FRAME_MIN_HEIGHT};
    if(sizingSheet)sizingSheet.disabled=false;
    try{
      var br=b.getBoundingClientRect(),bs=getComputedStyle(b);
      var h=br.bottom+Math.max(0,parseFloat(bs.marginBottom)||0);
      function visit(node){
        var style=getComputedStyle(node);
        if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||Number(style.opacity)===0||style.position==='fixed')return;
        var rect=node.getBoundingClientRect();
        if(rect.width||rect.height)h=Math.max(h,rect.bottom);
        // A scroll box or clipped panel owns its overflow. Its hidden contents
        // must never enlarge the embedding iframe (including translated popups).
        if(style.overflowY!=='visible')return;
        for(var i=0;i<node.children.length;i++)visit(node.children[i]);
      }
      if(bs.overflowY==='visible')for(var i=0;i<b.children.length;i++)visit(b.children[i]);
      return Math.min(${FRAME_MAX_HEIGHT},Math.max(Math.ceil(h),${FRAME_MIN_HEIGHT}));
    }finally{if(sizingSheet)sizingSheet.disabled=true;}
  }
  function send(){var h=measure();if(h===lastHeight)return;lastHeight=h;parent.postMessage({source:'chat-status-frame',type:'resize',id:frameId,height:h},'*');}
  function sched(){if(raf)return;raf=requestAnimationFrame(function(){raf=0;send();requestAnimationFrame(send);});}
  window.addEventListener('load',sched);window.addEventListener('resize',sched);
  window.addEventListener('message',function(event){var data=event.data;if(event.source===parent&&data&&data.source==='chat-status-host'&&data.type==='measure'&&data.id===frameId){lastHeight=0;sched();}});
  if(window.MutationObserver)new MutationObserver(sched).observe(document.documentElement,{attributes:true,childList:true,subtree:true,characterData:true});
  if(window.ResizeObserver){var ro=new ResizeObserver(sched);ro.observe(document.documentElement);ro.observe(document.body);}
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(sched);
  document.addEventListener('load',sched,true);document.addEventListener('error',sched,true);
  document.addEventListener('transitionend',sched);document.addEventListener('animationend',sched);
  document.addEventListener('click',function(event){var target=event.target&&event.target.closest?event.target.closest('[data-meeting-action]'):null;if(!target)return;var action=target.getAttribute('data-meeting-action');if(action==='accept'||action==='decline'){event.preventDefault();parent.postMessage({source:'chat-status-frame',type:'meeting-action',id:frameId,action:action},'*')}});
  setTimeout(sched,30);setTimeout(sched,120);setTimeout(sched,500);setTimeout(sched,1500);
})();</` + `script>`;
        return /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, `${bridge}</body>`) : doc + bridge;
    }, [html, raw, frameId, kind, css]);

    useEffect(() => {
        // 切换方案/示例时先释放旧高度，避免较高的旧预览把新卡片撑出大片空白。
        setHeight(FRAME_MIN_HEIGHT);
    }, [html, raw, kind, css]);

    useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
            const data = event.data as Record<string, unknown> | null;
            if (!data || data.source !== "chat-status-frame" || data.type !== "resize" || data.id !== frameId) return;
            if (data.type === "resize") {
                const next = Number(data.height);
                if (Number.isFinite(next)) setHeight(Math.min(Math.max(next, FRAME_MIN_HEIGHT), FRAME_MAX_HEIGHT));
            }
        };
        window.addEventListener("message", handleMessage);
        // The iframe can finish before React installs this listener (SSR/hydration).
        // Ask for a fresh measurement instead of relying on the first, possibly lost message.
        iframeRef.current?.contentWindow?.postMessage({ source: "chat-status-host", type: "measure", id: frameId }, "*");
        return () => window.removeEventListener("message", handleMessage);
    }, [frameId]);

    useEffect(() => {
        const handleAction = (event: MessageEvent) => {
            if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
            const data = event.data as Record<string, unknown> | null;
            if (!data || data.source !== "chat-status-frame" || data.type !== "meeting-action" || data.id !== frameId) return;
            if (data.action === "accept" || data.action === "decline") onAction?.(data.action);
        };
        window.addEventListener("message", handleAction);
        return () => window.removeEventListener("message", handleAction);
    }, [frameId, onAction]);

    return (
        <iframe
            ref={iframeRef}
            title={title}
            sandbox="allow-scripts"
            scrolling="no"
            srcDoc={srcDoc}
            onLoad={() => iframeRef.current?.contentWindow?.postMessage({ source: "chat-status-host", type: "measure", id: frameId }, "*")}
            style={{ width: "100%", height, border: 0, display: "block", background: "transparent" }}
        />
    );
}
