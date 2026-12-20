# 小米运动健康 v1.0 集成与迁移

## 从测试分支验收

在独立分支构建。需要 JDK 17、Gradle 8.11.1、Android SDK Platform 36 和 Build Tools 35.0.0。

```sh
npm ci
node scripts/test-health.cjs
npx tsc --noEmit
cd android-shell
gradle -PmiHealthTest=true :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest
```

`-PmiHealthTest=true` 只提供 Debug 变体，包名为 `app.floatphone.shell.mihealthtest`，默认站点为 `https://127.0.0.1:3443`。允许通过 `SHELL_SITE_URL` 指向你控制的、采用有效证书的 HTTPS 测试站点。测试模式不读取正式签名配置。

## 启动独立测试站点

在仓库根目录生成临时本地 CA 和带回环地址 SAN 的服务器证书。仅将 CA 公钥证书复制到测试手机，按系统安全设置安装到用户证书区。私钥留在开发机测试目录。

```sh
LAB=$(mktemp -d)
cat > "$LAB/ca.cnf" <<'CONFIG'
[req]
distinguished_name = dn
prompt = no
x509_extensions = ca
[dn]
CN = F Xiaomi local test CA
[ca]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
CONFIG
cat > "$LAB/server.ext" <<'CONFIG'
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:127.0.0.1
CONFIG
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -config "$LAB/ca.cnf" \
  -keyout "$LAB/ca.key" -out "$LAB/ca.crt"
openssl req -newkey rsa:2048 -nodes -subj '/CN=127.0.0.1' \
  -keyout "$LAB/server.key" -out "$LAB/server.csr"
openssl x509 -req -days 2 -in "$LAB/server.csr" -CA "$LAB/ca.crt" -CAkey "$LAB/ca.key" \
  -CAcreateserial -extfile "$LAB/server.ext" -out "$LAB/server.crt"
NEXT_PUBLIC_SELF_HOSTED_MODE=1 NEXT_TELEMETRY_DISABLED=1 npx next build
NEXT_PUBLIC_SELF_HOSTED_MODE=1 NEXT_TELEMETRY_DISABLED=1 node scripts/start-mi-health-test.mjs \
  "$LAB/server.key" "$LAB/server.crt"
```

在另一个终端运行 `adb reverse tcp:3443 tcp:3443`，然后安装独立测试 APK。证书信任仅在测试 APK 的回环域使用。小米请求仍验证系统 TLS、拒绝跳转和限流重试。测试结束后移除测试手机的临时 CA，关闭本地站点及 adb reverse。不要将生产账号环境变量或正式数据备份导入测试站点。

## 真机检查

1. 确认正式 F 与测试 F 可同时安装。在测试 F 进入「运动健康 → 健康设置 → 小米运动健康」，选择本人页面设备来源为「小米运动健康优先」。
2. 点击「授权连接」，由本人在原生页面确认；点击「在浏览器打开小米授权页」，在小米页面完成授权并返回。也可用另一台设备上的米家扫码。界面确认已连接后，在健康设置手动同步。
3. 检查最近同步时间、今日步数、昨晚睡眠以及近七日运动。优先测试本人确认有独立运动记录的区间。检查无记录、零步以及缺少有效睡眠时长的显示；已有手动记录优先，手动训练与小米运动分别显示。
4. 检查角色授权页、健康角色对话及普通角色聊天。原有手动和 Health Connect 授权依旧生效，小米摘要不会自动进入角色上下文。
5. 首轮以内存会话验证，退出并重开应保持未连接。第二轮勾选加密记住会话，强制停止或重启手机后再打开，检查恢复和手动读取。断开应清空本人小米摘要、文件和 Keystore 别名。若服务端拒绝实验会话并返回 401 或 403，界面应清除本地会话并要求重新授权；429 停止当前同步。服务端撤销与本地退出是独立操作。
6. 可运行 `gradle -PmiHealthTest=true :app:connectedDebugAndroidTest`。设备测试用隔离名称和合成会话验证 Android Keystore，不能代替第 5 步的真实测试。

## 数据与权限

- 原生安全桥只导出版本化摘要。二维码、授权 URL、身份字段、Cookie 和签名材料留在原生层。同步摘要停留在本机进程及健康页内存，只保存来源显示偏好；应用进程重启后需重新同步。当前连接按安卓应用签名与沙盒隔离，换用手机持有人或账号前先断开旧连接。
- 步数只用于小米查询日，存在手动步数时保留手动值。睡眠先用当天手动记录，再用本人所选的小米来源，最后回退到 Health Connect。训练日志时长与独立小米运动列表分别呈现，避免跨来源相加。0 与缺失值分开显示。最近运动摘要最多 200 条并显示截断提示。
- 原生同步摘要 `schemaVersion=1`，网页解码只保留已知字段。后续活力、心率、血氧、压力、体重和完整运动记录应逐项扩展摘要契约和授权，独立验收后才可供角色授权使用。
- 小米健康查询是非官方中国区接口，授权页、会话、字段和限流均可能变化。运动非空样本需补真机验证。异常响应停止本次同步，既有摘要仍带原同步时间；本地进程重启不恢复历史摘要。

## 正式发布

1. 仅在独立 APK 和测试站点验收通过、用户同意后合并分支。正式网页与安卓版本需配套上线。旧壳中小米设置会提示需要升级；原有 Health Connect 和手动功能可继续用。
2. 正式构建移除 `-PmiHealthTest=true`，设置正式 HTTPS 站点，使用原 `app.floatphone.shell` 和现有发布签名。由发布流程按线上版本递增版本号；本分支未提升正式版本号。
3. 测试 APK、PoC 账号会话和其密钥不参与迁移。首次正式连接需要本人重新授权。无数据库迁移，既有手动数据和角色权限保持原结构。网页回滚或先下线新入口时，若尚能进入集成页，先断开小米连接再更换旧壳，以清理本地凭据。
