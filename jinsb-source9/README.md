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
| 120Hz 高刷 | 1.2 | 系统（SpringBoard） | 滚动和动画时请求 120Hz（App 内、主屏幕两个开关）；左上角实时帧率显示 |

## 使用

1. Sources 添加源 → 安装插件。
2. WeChat Lite：Apps → 微信 → Inject。
3. 系统插件（灵动岛通知 / 120Hz 高刷）：安装后 **Respring**（jinsb 右上角）才会加载；之后改设置即时生效。
4. 更新任何插件后都要重新 Inject（微信）或 Respring（系统插件）。

## 120Hz 高刷说明

- **App 内 120Hz**（默认开）：给之后新打开的 App 的进程环境加上 `CA_FORCE_120HZ=1`（QuartzCore 的调试开关，滚动和动画都请求 120Hz，静止时可降频）。已打开的 App 要关掉重开。
- **主屏幕 120Hz**（默认关）：SpringBoard 自身没法调 C 函数，改为把 CADisplayLink / CAAnimation 的帧率范围改成 120；只影响主屏幕与系统动画。
- **显示实时帧率**（默认开）：左上角胶囊显示当前帧率。帧率显示用的显示链接本身会请求最高刷新率，开着它时屏幕会保持 120Hz，不看时关掉更省电。
- 1.1：加诊断日志（设置范围后回读、CADisplay 的 heartbeatRate/refreshRate/最小帧时长、UIScreen 最大帧率、低电量/热状态）；启动时尝试 `CADisplay overrideMinimumFrameDuration: 8333333`；帧率变化时把 CADisplay 的值写进日志。
- 1.2：修正「CAAnimationImmutable: attempting to modify read-only animation」刷屏——提交时的动画副本是只读的，改为在 `-[CALayer addAnimation:forKey:]`（动画还是可变对象时）设成 120，`_setCARenderAnimation:layer:` 只记录诊断、不再修改。
- 日志关键字：`[120Hz]`。

## 灵动岛通知说明

- 1.7：正在播放音乐等实时活动把灵动岛撑成大号时，照样用灵动岛元素显示通知（1.5 会把通知交给系统横幅，但系统随后以 dismissOverlays 收掉，通知就丢了）；元素 0.8 秒未展开时会在显示时长内再请求展开几次；「刚收起」保留横幅的窗口从 1.5 秒缩到 0.4 秒（音乐在放时元素结束后紧接着来的下一条通知不再被误判）。
- 装完/更新后必须在 jinsb 右上角 **Respring**（或重启 jinsb）新脚本才会加载：jinsb 日志里的 `installed … (the old version runs until jinsb is closed)` 就是旧脚本还在跑。

## 其他

- 日志关键字：`WeChatLite:`（防撤回 / `ad-block:`）、`[Notisland]`（灵动岛通知）、`[120Hz]`（120Hz 高刷）。
