---
name: 世界界面
description: 沿用既有世界界面，以语义颜色支持独立明暗外观。
colors:
  world-light-bg: "#fafaf8"
  world-light-surface: "#fff"
  world-light-ink: "#242624"
  world-light-muted: "#6c716d"
  world-light-line: "#dfe3de"
  world-light-accent: "#51685b"
  world-light-soft: "#edf1ec"
  world-light-overlay: "#fffffff0"
  world-light-selection: "#d8e3d9"
  world-light-scrollbar: "#b4beb5"
  world-dark-bg: "#171c19"
  world-dark-surface: "#222a25"
  world-dark-ink: "#edf1ec"
  world-dark-muted: "#b3bfb5"
  world-dark-line: "#435047"
  world-dark-accent: "#b4cdbb"
  world-dark-soft: "#2c3830"
  world-dark-overlay: "#222a25f2"
  world-dark-selection: "#435c4a"
  world-dark-scrollbar: "#65796b"
typography:
  body:
    fontFamily: "var(--font-ui, -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif)"
    fontSize: "14px"
    lineHeight: 1.6
  title:
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  button: "12px"
  field: "10px"
  character-strip: "0px"
spacing:
  control-gap: "8px"
  page-inline: "22px"
components:
  world-button:
    rounded: "{rounded.button}"
    padding: "8px 12px"
  world-field-light:
    backgroundColor: "{colors.world-light-surface}"
    textColor: "{colors.world-light-ink}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
  world-field-dark:
    backgroundColor: "{colors.world-dark-surface}"
    textColor: "{colors.world-dark-ink}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
  character-strip:
    rounded: "{rounded.character-strip}"
    width: "72px"
    height: "55%"
  character-strip-active:
    rounded: "{rounded.character-strip}"
    width: "min(220px, 50vw)"
    height: "62%"
---

# 世界界面设计约定

## Overview

仅适用于 components/world 与世界模式的漫卷播放器；下文明确列出的设置及聊天入口调整是本次批准的局部约定，不改变其余应用的视觉系统。

沿用现有暖灰、墨色、青灰强调的克制界面，通过分组列表、横线与留白组织信息，不增加层层卡片。世界支持持久化的全局亮色／暗色外观，见面对白和原生状态抽屉保留独立的明暗选择。

## Colors

### Primary

青灰用于强调和焦点。亮暗主题分别使用 frontmatter 中 world-light-accent 与 world-dark-accent。

### Neutral

背景、表面、正文、辅助文字、分隔线、柔和底色、浮层、选区与滚动条，分别取自同一主题的 world-light-* 或 world-dark-* 语义颜色。实际映射以 components/world/world.module.css 的 --world-* 为准。

**The Independent Themes Rule.** 世界全局外观覆盖世界页面与设置，并记住选择；剧情中的见面对白与原生状态抽屉明暗设置独立，不随全局选择被覆盖。自定义状态内容样式不覆盖。

## Typography

系统无衬线正文（13–15px），标题（22–30px）；页面栏和分组标题沿用较紧凑的标题字号。首页 Welcome 展示沿用现有衬线字体。

见面左上为无底色白字时间区：返回下方放大时间，底下一行小字为日期、星期、场景；只用轻文字阴影保证背景上的可读性。

## Layout

地图独占画布，浮动工具与底部动态面板不阻挡地图定位；设置使用全页、可滚动内容。状态卡为明确的三个数据单元。见面状态抽屉与对白同宽向下，四角操作留出安全区域。

首页地图／角色为大面积可自定配图的入口，点击以卡片中心为轴整体翻转（180°），再进入内容，不做侧边铰链翻页。

## Elevation & Depth

以分组、横线、留白与主题表面色组织层次。保留既有图片遮罩和角色激活态细微光晕，图片内文字以浅色和原有暗色遮罩保证可读性。

## Shapes

世界按钮沿用柔和圆角，输入框与提示沿用较小圆角；角色选择条保持原版直角长方形，不将按钮或字段的圆角规则套用到图片条。

## Components

### 世界外观设置

世界设置中的全局主题提供亮色／暗色选择并持久化。世界页面、设置和漫卷周边使用当前世界语义颜色。剧情内的对白和原生状态抽屉另提供明色／暗色选择。

### 角色选择条

恢复历史原版 VN 选择器（5ab8c6b9）的错落直角图片条。收起态宽度与高度取 character-strip；激活态取 character-strip-active。奇数、偶数及每第三条保留原有高低错落排列。

姓名始终在图片内部，收起时竖排，激活后在图内底部横排；简介也在图内底部，收起时隐藏。保持浅色文字和图片暗色遮罩，不放到图片外侧。

保留原版宽度／高度展开动画：宽度（400ms，cubic-bezier(0.4, 0, 0.2, 1)）、高度（400ms，ease）、透明度（300ms）。图片与文字沿用原有过渡。其他导航在（220–360ms）内完成，布局与内容立即可见，转场使用 transform／opacity；不新增持续装饰动画，遵守 prefers-reduced-motion。

### 设置与聊天入口（批准的局部调整）

- 设置“关于与声明”沿用现有扁平 FeaturedCard；专注锁应用权限归入“设备操作”。
- 反查岗不再作为桌面应用入口；权限放在“设置 → 聊天工具箱”的反查岗能力下，沿用现有设置分组与控件。
- 反查岗邀请放在聊天加号菜单，与红包、转账、照片同级，发送为富消息卡片。
- 反查岗操作记录放在各角色的聊天设置内，沿用聊天设置子页，不增设全局桌面入口。

## Do's and Don'ts

### Do:

- **Do** 使用世界语义颜色适配亮暗主题，并分别保留世界全局与见面对白的持久化外观选择。
- **Do** 保留原版角色图片条尺寸、错落排列、宽高展开动画与图内浅色姓名／简介。
- **Do** 沿用现有设置与聊天控件承载批准的入口调整。

### Don't:

- **Don't** 将世界外层固定为白色，或用世界全局主题覆盖独立对白主题。
- **Don't** 将角色姓名或简介移到图片外，或将选择条改为圆角卡片。
- **Don't** 用 transform／opacity 的一般转场规则移除角色选择器原有宽高动画。

### 世界修复补充（2026-12-02）

- 世界角色动态头像使用 38px 方形和 7px 小圆角；不改变列表尺寸与排列。
- 生图结果继续采用预览后手动应用。图库可删除条目；地图节点删除时将原图保留到该世界图库。场景与立绘条目可独立移除，所有共享引用保留原图。
- 触摸编辑保留原掩码，新增眼睛／嘴巴辅助标定和视图缩放、平移。区域以原图网格坐标保存；自动结果可手绘修整，保存前不覆盖持久数据。
- 暗色对白独立管理正文、旁白、对话／旁白／场景模式、待发送内容、输入文字和占位文字的配色。
- 单人见面续接原角色漫卷章节，当前场景与状态进入下一轮提示词；旧独立世界存档保留。多人会面仍按参与组合保存。
- 反查岗操作记录入口位于隐藏思维链下方，打开独立记录页。清空线上／线下记录先选择最近7天、最近30天或全部，再确认；“最近”明确表示删除时间段以内，保留更早内容。

- 对白播放按钮复用漫卷原组件与 26px 圆形形式；立绘布局优先读取资源库每张立绘的 layout，世界设置直接编辑同一布局，不再维护独立位置。旧世界布局仅在资源未设置时回退。

- 旧章节与地图地标按名称引用场景或立绘时，资源管理须阻止移除仍在使用的条目；不能只检查图片 ID。
