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
| 灵动岛通知（Notisland） | 1.7 | 系统（SpringBoard） | 通知显示在灵动岛：左侧图标、右侧名称，展开显示标题和正文；点击打开通知，长按弹出带微信操作的长按卡片（可直接回复）；可设显示时长 2–30 秒、字号、图标尺寸、颜色 |
| 120Hz 高刷 | 1.3 | 系统（SpringBoard） | 滚动和动画时请求 120Hz（App 内、主屏幕两个开关）；左上角实时帧率显示 |

## 使用

1. Sources 添加源 → 安装插件。
2. WeChat Lite：Apps → 微信 → Inject。
3. 系统插件（灵动岛通知 / 120Hz 高刷）：安装后 **Respring**（jinsb 右上角）才会加载；之后改设置即时生效。
4. 更新任何插件后都要重新 Inject（微信）或 Respring（系统插件）。

## 120Hz 高刷说明

- **App 内 120Hz**（默认开）：给之后新打开的 App 的进程环境加上 `CA_FORCE_120HZ=1`（QuartzCore 的调试开关，解除 iOS 27 的 80Hz 限制）。已打开的 App 要关掉重开。
- **主屏幕 120Hz**（默认关）：把 SpringBoard 里显示链接/动画的帧率范围改成 120。实测 iOS 27 上 SpringBoard 自己请求的已经是 120，系统仍限在 60/80Hz，这个开关基本无效（系统只有开了 `CA_FORCE_120HZ` 才给 120，而 SpringBoard 自己开它要调 C 函数，jinsb 脚本调不了）。
- **强制面板 120Hz（实验）**（默认关）：通过 CAWindowServerDisplay 把面板最小/理想刷新率设成 120，整机强制 120（耗电），关掉恢复原值；不一定被渲染服务器接受，日志里看 `强制面板 120Hz: 已设置（原 …，现在 …）`。
- **显示实时帧率**（默认开）：左上角胶囊显示 SpringBoard 显示链接的实际回调帧率。在 App 里（已注入 CA_FORCE_120HZ）滚动时若 App 把面板拉到 120，这里也会显示 120；主屏幕受系统限制会显示 60/80。
- 1.3：去掉 CAAnimation 的 setter hook（不再刷 CAAnimationImmutable 错误）；CADisplay 的刷新率按周期换算成 Hz 写进诊断；最小帧时长按心跳份数判断（2 = 120Hz）。
- 日志关键字：`[120Hz]`。

## 灵动岛通知说明

- 1.7：正在播放音乐等实时活动把灵动岛撑成大号时，照样用灵动岛元素显示通知（1.5 会把通知交给系统横幅，但系统随后以 dismissOverlays 收掉，通知就丢了）；元素 0.8 秒未展开时会在显示时长内再请求展开几次；「刚收起」保留横幅的窗口从 1.5 秒缩到 0.4 秒（音乐在放时元素结束后紧接着来的下一条通知不再被误判）。
- 装完/更新后必须在 jinsb 右上角 **Respring**（或重启 jinsb）新脚本才会加载：jinsb 日志里的 `installed … (the old version runs until jinsb is closed)` 就是旧脚本还在跑。

## 其他

- 日志关键字：`WeChatLite:`（防撤回 / `ad-block:`）、`[Notisland]`（灵动岛通知）、`[120Hz]`（120Hz 高刷）。
