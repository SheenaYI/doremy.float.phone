# 2026-11-30：原生接口失效与主动消息排期

## 两个独立问题

### 原生接口：外部链接污染了可信页面地址

用户使用 1.0.31，多个独立探测都返回 `readError: true`。完全退出 APK 后重新打开、不点击外链，接口恢复。

`MainActivity.shouldOverrideUrlLoading` 在判定导航交给系统浏览器之前，把目标地址写入 `trustedShellUrl`。例如打开 Supabase 的 Token 页面，当前 WebView 文档未变，但原生桥会按外部地址拒绝所有后续 RPC。原生桥的 nonce 校验没有问题，不应移除或绕过。

修复：尝试导航不修改已加载文档的地址；只有实际页面生命周期回调和可信站内历史变化维护快照。保留顶层/子框架隔离、严格 origin 比较和 nonce 校验。新版准备为 1.0.32 / versionCode 31，包名、签名配置、默认站点均不改。当前阶段尚未构建/发布该 APK。

网页诊断同步修复：保留具体异常（上限 500 字符），完整报告包含总诊断异常；单项接口仅按自己的探测结果判定失败，总诊断失败不再让所有功能连带标红。只读探测不发起设备动作或权限申请。

临时恢复方法：完全退出 APK 后重新打开。打开外部链接后若再失效，可重复此恢复；此方法不能修复云端配额问题。

### 主动排期：手机个人云与网站后台连接了不同项目

2026-11-30 通过网站公开的 `/api/online/config` 检查到网站后台连接 `yacnkcpujtqlnyvabpjm.supabase.co`。用户截图中的新个人项目则是另一项目，且用户已确认新项目位于不同组织。没有读取或输出任何密钥。

APK 的 `pushJobsFetch` 先走网站 `/api/push/jobs`；该路由通过 Netlify 运行环境中的 `SUPABASE_URL` / 服务端密钥访问数据库。原生 PushService 也通过网站 `/api/online/config` 获取 Supabase 地址和 anon key，并通过 `/api/push/subscribe` 注册 `shell:local_user` 订阅。

因此，只在手机云部署界面新建项目不会迁移这条 APK 推送链路。错误 `exceed_storage_size_quota` 来自排期请求实际访问的项目，不证明新项目已经再次存满。换 Access Token 不会改变 Netlify 环境变量。直接把网页排期改走个人网关也不能解决原生接收端仍连接另一项目的问题。

当前拉取的 upstream/main 是 `27ad342c18d93c67692549e588bc417fafbb139a`，也采用 APK 优先站点请求的路由。因此这不是把上游未选择的生活系统功能或 schema 版本整体并入即可解决的问题。

## 保留现有 APK 推送方式的迁移步骤

需要在 Netlify 网站项目中完成，手机云部署界面不能代改这些环境变量。

1. 确认目标是手机中新部署的专用 Supabase 项目。绿色状态并不代替运行检查；至少确认 `push_server_config`、`push_subscriptions`、`push_jobs`、`push_outbox` 存在，`push-generate` 已部署，`ai-phone-personal-push-jobs-scan` 定时任务指向该新项目且处于运行状态。手机一键个人云部署的 `docs/personal-push-supabase.sql` 已包含这些结构，不要重复创建不同扫描任务、清空表或重新生成已有的加密配置。
2. 在 Netlify 的 Environment variables 中，把这一组值统一为该项目：
   - `SUPABASE_URL`：新项目 URL。
   - `SUPABASE_SERVICE_ROLE_KEY`：新项目的 service_role key，仅放服务端变量。
   - `SUPABASE_ANON_KEY`：新项目的 anon key，供 APK 的 Realtime 连接使用。
   - 若存在 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`，也应同步到同一项目，避免客户端功能混用项目。
   - 若只使用别名 `SUPABASE_SECRET_KEY` 等，核对代码中优先级更高的主变量是否仍留着旧值。
   - 保持 `NEXT_PUBLIC_SELF_HOSTED_MODE=true`；不要把 `sbp_...` Access Token 当成上述任一项目密钥。
3. 合并网页修复、环境变量修改后，集中进行一次生产部署。不要只重启旧部署来期待构建期公开变量改变。
4. 先验证 `https://701810myyi.netlify.app/api/online/config` 中的 `supabaseUrl` 已是新项目。该接口可能有 CDN 缓存；确认结果实际切换后再测 APK，避免误认仍连旧项目。
5. 完全退出 APK 再重新打开，让原生服务重新读取项目配置并注册新项目下的 `shell:local_user` 订阅。
6. 如故障诊断显示云请求已暂停，点击“恢复自动请求”，再刷新“主动消息排期”。成功返回空列表也是成功；没有任务不应伪造任务记录。
7. 最后预约一条短期主动消息，核对任务实际进入新项目的 `push_jobs`、被扫描执行、消息到达 APK 并落入本地聊天。没有完成这一步就不能宣称离线投递已验收。

修改网站后台项目也会切换同一站点其他云端功能的数据源；旧云端数据不会自动复制。迁移前保留旧项目及需要的云端备份，聊天、表情包、栖所和漫卷的本机数据不应为此清除。不需要更换网站域名。

该云连接迁移本身不要求重新安装 APK；1.0.32 安装包用于修复另外的外链/原生桥问题。服务端环境变量、新项目真实健康状态及手机最终投递尚未由本地代码验证代替。
