'use client';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Settings2 } from 'lucide-react';
import { VnStatusContent } from './vn-status-content';
import { isVnStatusActive, parseVnStatusRaw, type VnStatusConfig } from '@/lib/vn-status-region';
export function VnStatusFloat({ config, raw, onSettings }: {
  characterId: string; config: VnStatusConfig; raw: string;
  containerRef: React.RefObject<HTMLDivElement | null>; onSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const active = isVnStatusActive(config);
  const parsed = useMemo(() => parseVnStatusRaw(raw), [raw]);
  return <section className="vn-status-drawer" data-open={active && open ? "true" : undefined} onClick={e => e.stopPropagation()}>
    <div className="vn-status-drawer-heading"><button type="button" aria-expanded={active && open} onClick={() => active ? setOpen(!open) : onSettings()}>
      <span>状态{!active ? ' · 未启用' : parsed.values['天气'] ? ` · ${parsed.values['天气']}` : ''}</span>{active && open ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
    </button><button type="button" onClick={onSettings} aria-label="状态设置"><Settings2 size={14}/></button></div>
    {active && open && <div className="vn-status-drawer-body">
      <VnStatusContent config={config} raw={raw} />
    </div>}
  </section>;
}
