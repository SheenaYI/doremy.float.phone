# 2026-11-27 状态栏修复与选择性上游整合

## 来源与边界

- 本仓库起点：`3ef1a113c7fc3263e67325d96a86e86d064f8c04`。
- 检查的直接上游：`doremy1203/doremy.float.phone`，`2413e7099670669ba99ca2f67cc5f7630a44d6ca`。
- 上游该提交说明同步自 `Zyxxx1203/doremy.float.phone@32ab1ba1325e866e18b08074acd1187460e7f7bd`。本轮按实际文件差异移植，没有整批合并这次同步。
- 状态栏回归对照：`xiaolongbao0709/ai-virtual-phone@d9ca6fab12112bdefe1751207aba4c4d13c63359`。
- 保留本仓库聊天排版、会话中角色 ID 的约定、记忆宫殿、日历回顾、漫卷地图和主题编辑，以及 Android 原域名、签名配置和 nonce 桥。
- 没有引入生活系统、照片墙、专注应用或其他无关上游模块；没有整体替换内置预设的正文。

## 实际纳入的修改

| 功能 | 主要位置 | 行为 |
| --- | --- | --- |
| 状态栏 | `components/chat/custom-status-frame.tsx` | 尊重隐藏/裁剪/内部滚动区域；消除根节点视口最小高度的反馈；保留固定尺寸和可见溢出；使用 SSR 稳定 ID 和重新测量握手 |
| 备忘录 | `components/memo-archive-app*`、`lib/memo-archive-storage.ts` | 新增桌面入口；用户和角色空间、档案盒、待办、回收站、明确分享、导入导出和定期维护 |
| 备忘录聊天能力 | `lib/internal-capability-storage.ts`、`lib/tool-executor.ts`、`lib/chat-engine.ts` | 私聊工具、到期维护摘要和完成登记；用户分享内容只读，角色之间隔离 |
| 预设补全 | `lib/preset-sync.ts`、`components/settings/preset-manager.tsx` | 全部补全或补全当前预设；只追加当前仓库内置预设中缺失的 identifier，保留已有正文、开关和顺序 |
| 云调用优化 | `lib/cloud-circuit-breaker.ts`、`lib/personal-push-cloud.ts` | 推送通道连续失败 5 次后暂停自动请求；故障诊断可恢复；暂停期间仍允许取消旧任务 |
| 自动备份 | `components/cloud-backup-scheduler.tsx`、`lib/cloud-backup/engine.ts` | 尊重排除媒体设置，按最后尝试时间节流，恢复前台时检查到期任务 |
| 现实桥 | `lib/reality-bridge/*`、`components/reality-bridge-app.tsx`、`lib/push-bridge-sync.ts` | 可读信号和占位符语义、离线回复库、模拟预览、本机执行记录；缓存站点中继配置以减少重复写入 |
| 通知链路 | `lib/notification-reply.ts`、`lib/durable-chat-import.ts`、`lib/push-*` | 原生回复先提交 IndexedDB 再确认；稳定消息 ID 去重；保留拉黑状态；过期的离线回复不插到新用户消息后 |
| 原生现实桥 | `NativeRealityBridge.kt`、`CallControlService.kt`、`PushService.kt`、`MainActivity.kt` | 本机离线消息队列、云端通知回执、本机兜底、推送连接缓存与看门狗；保留可信页面校验 |
| 云端规则任务 | `supabase/functions/push-bridge/index.ts`、对应公开部署包和 SQL | 扫描与逐条规则执行分开，任务加密、冷却状态合并、统计原子累加；先持久化任务再清理收件箱 |

## 移植时补的兼容修正

- 不移植上游全局会话身份迁移；继续使用本仓库的角色 ID 会话规则，否则角色查找会失败。
- 预设缺少 `prompt_order` 时，为已有条目保留原启用状态，避免补全后只剩新条目生效。已有 `memo_behavior` 条目保留用户内容。
- 修正备忘录未保存维护间隔时被 `Number(null)` 误判成关闭的问题；默认 24 小时，显式设 0 仍表示关闭。
- 原生队列的确认等待真正的 IndexedDB 事务提交，而不是只确认内存缓存已写入。
- 推送配置只在临时网络故障时使用缓存；认证失败或退出账号时清除缓存。
- 收件箱在规则任务与冷却状态持久化后才删除；冷却写入失败会保留原信号并释放本次待执行任务，便于重试。
- 公开的 `push-generate.mjs` 原先已有通知输出正则支持，但其源文件落后。本轮把已发布实现回填源文件，避免构建部署包时丢掉这项既有行为。

## 验证

- 完整 TypeScript 检查：`node node_modules/typescript/bin/tsc --noEmit --incremental false`。
- 网页生产构建：`NEXT_PUBLIC_SELF_HOSTED_MODE=true npm run build`。
- `node scripts/test-selective-upstream.cjs`：19 项运行检查，包括预设幂等与开关、熔断和取消、信号语义、持久化失败与队列重试、既有拉黑状态。
- `node scripts/test-bridge-rule-worker.cjs`：3 项离线 worker 检查，覆盖加密独立任务、失败时保留源信号和认证拒绝。
- `node scripts/test-memo-archive-contract.mjs`：上游备忘录接线检查。
- `node scripts/test-selective-rebuild.cjs`：保留原有 144 组提示词等价性检查，以及十万条记录读取、记忆缓存、地图、版本存储、桌面组件手势等回归。
- `node scripts/check-personal-push-dist.mjs`：源文件与公开个人云部署包一致。
- SDK 一致性检查通过，仍有原先 5 项提示，未在本轮扩大范围处理。
- 真实浏览器/React 验证：原始附件首次进入、打开长内容、关闭弹窗均为 608px；动态内容 100→1800→100px；固定页面 240px、固定最小高度 300px；内部滚动区 240px；可见绝对定位内容 600px；1800px 邀请卡的接受动作可用。
- 浏览器真实 IndexedDB 的 10 项备忘录检查通过：空间隔离、越权拒绝、明确分享、并发待办、备份恢复、无效导入保护与维护登记。预设界面缺 2 条→补全后 0 条，条目数 87→89。

## 部署与验收限制

本轮仅在本地整合和验证，没有推送、触发 Netlify、操作线上数据库或部署 Edge Functions。

- 网页部署后，状态栏、备忘录和预设补全生效。
- 个人云规则拆分和通知回执需要更新云端部署包。新部署使用 `docs/personal-push-supabase.sql`；已有环境可先使用 `docs/reality-bridge-rule-workers-migration.sql`，再部署更新的 `push-bridge` 与 `ai-phone-push`。不要仅替换 worker 而漏执行所需 SQL。应用内一键重新部署会使用同步后的完整个人云部署包。
- 本轮没有对真实 Supabase 项目运行 SQL，也没有对真实模型发起请求；worker 的网络与数据库调用采用离线模拟。
- 原生队列和通知兜底需要重新构建 APK。旧 APK 通过接口检测继续使用原有功能。没有更改包名、签名或默认网址，也没有执行卸载或清理用户数据。
- 本地 Android 离线编译被工具链缺失阻止：项目要求 AGP 8.9.1/Gradle 8.11.1+ 与 SDK 36，本机仅有旧 Gradle/AGP 缓存及其他 API 平台。未下载大型工具链；不能把静态接线检查当成 APK 编译或真机通知验收。
