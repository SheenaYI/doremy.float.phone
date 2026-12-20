'use client';

import { useState } from 'react';
import { formatMinutes } from '@/lib/health-store';
import type { HealthSettings } from '@/lib/health-types';
import type { MiHealthSnapshot, MiHealthState } from '@/lib/mi-health';
import { runMiHealthAction } from '@/lib/perception/bridge';
import s from './health.module.css';

const statusText: Record<string, string> = {
  DISCONNECTED: '未连接', RESTORING: '正在恢复会话', QR_LOADING: '正在获取授权',
  QR_WAITING: '等待本人确认', EXCHANGING: '正在连接健康服务',
  CONNECTED: '已连接', SYNCING: '正在同步', SYNCED: '同步完成',
  CLEARING: '正在断开连接', CANCELLED: '已取消', FAILED: '操作失败',
};
const errorText: Record<string, string> = {
  SESSION_STORAGE_FAILED: '加密保存失败。本次会话仍可使用。',
  SESSION_RESTORE_FAILED: '本地会话无法恢复，请重新授权。',
  SESSION_REJECTED: '小米服务拒绝了会话，已清除本地连接。请重新授权。',
  SESSION_CLEAR_FAILED: '本地清除未完成，请再次尝试断开连接。',
  HTTP_429: '小米服务限制了请求。请稍后手动再试。',
  NETWORK_ERROR: '网络请求失败。',
};

export function XiaomiSettings({ state, source, onSource }: {
  state: MiHealthState | null;
  source: NonNullable<HealthSettings['displayDeviceSource']>;
  onSource: (value: NonNullable<HealthSettings['displayDeviceSource']>) => void;
}) {
  const [actionError, setActionError] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const run = (action: Parameters<typeof runMiHealthAction>[0]) => setActionError(!runMiHealthAction(action));
  return <section className={s.card}>
    <h2>小米运动健康</h2>
    <p>使用非官方接口。小米服务升级或限流可能使授权或同步暂时不可用。</p>
    {!state ? <p>需要支持小米运动健康的 F 安卓壳。</p> : <>
      <label className={s.form}>本人页面设备来源
        <select value={source} onChange={event => onSource(event.target.value === 'xiaomi' ? 'xiaomi' : 'health-connect')}>
          <option value="health-connect">Health Connect</option>
          <option value="xiaomi">小米运动健康优先</option>
        </select>
      </label>
      <p role="status">{statusText[state.phase]}{state.snapshot && <> · 最近同步 {new Date(state.snapshot.syncedAt).toLocaleString('zh-CN')}</>}</p>
      {state.error && <p role="alert" className={s.error}>{errorText[state.error] ?? '小米健康操作未完成。'} ({state.error})</p>}
      {actionError && <p role="alert" className={s.error}>无法执行原生健康操作。</p>}
      <div className={s.actions}>
        {!state.connected && <button className={s.secondary} disabled={state.busy} onClick={() => run('openMiHealthAuthorization')}>授权连接</button>}
        {state.connected && <button className={s.secondary} disabled={state.busy} onClick={() => run('syncMiHealth')}>同步小米数据</button>}
        {(state.connected || state.error === 'SESSION_CLEAR_FAILED') && (
          confirmDisconnect
            ? <><button className={s.danger} disabled={state.busy} onClick={() => { setConfirmDisconnect(false); run('disconnectMiHealth'); }}>确认断开并清除</button>
              <button className={s.secondary} onClick={() => setConfirmDisconnect(false)}>取消</button></>
            : <button className={s.textButton} disabled={state.busy} onClick={() => setConfirmDisconnect(true)}>断开连接</button>
        )}
      </div>
      <small>同步摘要仅在本机健康页面使用，不改动手动记录或角色授权。</small>
    </>}
  </section>;
}

export function XiaomiWorkouts({ snapshot }: { snapshot: MiHealthSnapshot }) {
  return <section className={s.card}>
    <h2>近 7 天运动 · 小米运动健康</h2>
    {snapshot.workouts.length ? snapshot.workouts.map(record =>
      <div className={s.listRow} key={`${record.start}/${record.minutes}`}>
        <span>{record.date} {record.start.slice(11, 16)}</span><span>{formatMinutes(record.minutes)}</span>
      </div>
    ) : <p>此同步窗口内无运动记录。</p>}
    {snapshot.workoutsTruncated && <small>仅显示最近 200 条。</small>}
  </section>;
}
