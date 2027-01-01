# 宁宴的插件源

作者：自殺劝阻接线员 · https://t.me/Cc_12578

在 jinsb → Sources 添加：

    https://raw.githubusercontent.com/1314520aoea-ux/1/main/jinsb-source9/public/repo.json

镜像（raw 打不开时用）：

    https://cdn.jsdelivr.net/gh/1314520aoea-ux/1@main/jinsb-source9/public/repo.json

## 插件

| 插件 | 版本 | 注入位置 | 功能 |
|---|---|---|---|
| WeChat Lite | 2.7 | Apps → 微信（com.tencent.xin） | 消息防撤回（拦截后插入提示，点击跳回原消息）、朋友圈广告、小程序开屏广告、消息页顶部横幅按钮 |
| 灵动岛通知（Notisland） | 1.4 | 系统（SpringBoard） | 通知显示在灵动岛：左侧图标、右侧名称，展开显示标题和正文；点击打开通知，长按弹出带微信操作的长按卡片（可直接回复）；可设显示时长 2–30 秒、字号、图标尺寸、颜色 |

两个插件跑在不同进程（微信 / SpringBoard），jinsb 一个插件只能注入一个进程，所以分成两个包，装在同一个源里。

## 使用

1. Sources 添加源 → 安装两个插件。
2. WeChat Lite：Apps → 微信 → Inject。
3. 灵动岛通知：系统插件，安装后 **Respring**（jinsb 右上角）才会加载；之后改设置即时生效。
4. 更新任何插件后都要重新 Inject（微信）或 Respring（灵动岛通知）。

## 说明

- WeChat Lite 2.7：仅精简简介，功能同 2.6（防撤回 + 三个去广告开关）。
- 灵动岛通知 1.4：显示时长真正生效（hook 系统提醒时长 alertingDurationForHost）；长按灵动岛通知 = 重新弹出通知并用原生 presentLongLookAnimated:trigger:completion: 展开成长按卡片（带微信的回复输入框）；界面、提示与日志已汉化。
- 日志关键字：`WeChatLite:`（防撤回 / `ad-block:`）、`[Notisland]`（灵动岛通知）。
