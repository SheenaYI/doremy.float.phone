# Product
<!-- impeccable:product-schema 1 -->

## Platform
web

## Product Purpose
Float 是用户维护的虚拟手机。当前工作只将漫卷升级为“世界”：通过地图与角色进入线下剧情，保留原存档、预设、资源和聊天室。

## Operating Context
以手机浏览器、安卓 WebView 为主要使用环境；Next.js / React / IndexedDB。用户要求本地验收，未授权推送本轮改动；main 推送触发 Netlify 部署，需节省额度。

## Capabilities and Constraints
位置与动态只能由用户点击更新触发；局部刷新地标。角色页使用独立的工作、身体、心情状态卡，不套用漫卷自定义状态栏。保留见面对白、章节、回顾、导演台与资源。生图由用户主动触发，复用系统 API 与角色音色、记忆。

## Brand Commitments
世界界面采用用户指定的白色简洁 iOS 方向，以线条和排版组织层级，卡片翻转/展开衔接流畅；对白与原生状态抽屉另保留明色、暗色选择。聊天室外观不变。
