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
| 灵动岛通知（Notisland） | 1.12 | 系统（SpringBoard） | 通知显示在灵动岛：左侧图标、右侧名称，展开显示标题和正文；点击打开通知，长按弹出带微信操作的长按卡片（可直接回复）；可设显示时长 2–30 秒、字号、图标尺寸、颜色；文字随背景明暗自适应、Liquid Glass 背景（实验）各有独立开关 |
| 120Hz 高刷（实验） | 1.8 | 系统（SpringBoard） | 实验性，不推荐使用：只让新打开的 App 请求 120Hz（进程环境注入 `CA_FORCE_120HZ=1`，注入后读回确认并写日志带 App 名，同一 App 4 秒内重复注入合并成一条日志；另有 `FBApplicationProcess` 调试环境备用注入），主屏幕保持系统默认；不带帧率显示 |
| 120Hz 检测 | 1.1 | Apps → 酷安（com.coolapk.app） | 在酷安 App 里检查 `CA_FORCE_120HZ` 环境变量并测 App 内实际帧率（日志关键字 `[120Hz检测]`）；jinsb 不能注入系统自带的设置，所以放在第三方 App |

## 使用

1. Sources 添加源 → 安装插件。
2. WeChat Lite：Apps → 微信 → Inject。
3. 系统插件（灵动岛通知 / 120Hz 高刷）：安装后 **Respring**（jinsb 右上角）才会加载；之后改设置即时生效。
4. 更新任何插件后都要重新 Inject（微信）或 Respring（系统插件）。

## 120Hz 高刷说明（实验性，不推荐使用）

- **App 内 120Hz**（默认开）：给之后新打开的 App 的进程环境加上 `CA_FORCE_120HZ=1`（QuartzCore 的调试开关，解除 iOS 27 的 80Hz 限制）。已打开的 App 要关掉重开；日志里 `App 内 120Hz: 已为即将启动的 <bundle id> 注入 CA_FORCE_120HZ=1 并确认（环境变量 N 项，第 X 次）` 表示环境已写入并读回确认；如果出现 `读回没有它`，说明系统没有保留这次写入，把那一行日志发来。
- **主屏幕保持系统默认**：iOS 27 把没有 `CA_FORCE_120HZ` 的进程限在 80Hz 以下，SpringBoard 自己要开这个开关得调 C 函数 `CASetDebugOption`，jinsb 脚本调不了；改帧率范围/改面板实测要么弄坏手势要么无效，都已去掉。
- 1.6：去掉「显示实时帧率」胶囊（它在 SpringBoard 进程里，只反映 SpringBoard 自己的显示链接 48/60/80，看不到 App 内帧率，容易误导）；插件名和简介标注为实验性、不推荐使用。
- 1.7：注入后读回 `environment` 确认 `CA_FORCE_120HZ=1` 真的写进去了（成功日志带「并确认（环境变量 N 项）」）；环境为 nil 时不再用空字典覆盖，只有确实为 nil 才新建只带该变量的字典；另外挂一个备用 hook `+[FBApplicationProcess _internalDebugEnvironmentVariables]`（FrontBoard 打开 App 时问它要额外调试环境变量，一般在后台线程调用，jinsb 的 hook 只在主线程生效，所以只在主线程被调用到时才生效，日志关键字「调试环境注入」）。
- 1.8：同一 App 4 秒内的重复注入只记一条日志（真机日志里一次启动会连着注入 2–6 次）；被合并的次数写在下次记录末尾「（此前 4 秒内同类注入 N 次已合并）」。注入本身每次都照做。
- 要确认 App 内是否 120：用同源的「120Hz 检测」插件（1.1 起改为注入酷安：Apps → 酷安 → 打开「120Hz 检测」开关 → Inject → 打开酷安滑动，日志关键字 `[120Hz检测]`；1.0 注入的是系统设置，jinsb 会提示「不支持 iOS 自带的系统应用」）。
- 日志关键字：`[120Hz]`。

## 灵动岛通知说明

- 1.7：正在播放音乐等实时活动把灵动岛撑成大号时，照样用灵动岛元素显示通知（1.5 会把通知交给系统横幅，但系统随后以 dismissOverlays 收掉，通知就丢了）；元素 0.8 秒未展开时会在显示时长内再请求展开几次；「刚收起」保留横幅的窗口从 1.5 秒缩到 0.4 秒（音乐在放时元素结束后紧接着来的下一条通知不再被误判）。
- 1.8：新增独立开关「文字随背景明暗自适应」（默认开）。元素背景本身就是系统的 Liquid Glass，这个开关按灵动岛背后的画面亮度实时切换文字颜色（背景亮 → 深色字，背景暗 → 浅色字），不改文字内容、不动左侧图标；设置里指定了标题/正文/名称颜色的项保持你的颜色。亮度先试 UIScreen 快照 + CIAreaAverage，iOS 27 上快照方法已不可用，改为读状态栏文字颜色（白字=背景暗，黑字=背景亮）判断；日志 `自适应: …（状态栏）…`。
- 1.10：新增独立开关「Liquid Glass 背景（实验）」（默认开）。
- 1.12：1.11 在真机生效后玻璃太透（壁纸和图标直接透出来），关掉文字自适应时白字在浅色背景上看不清。加一层随背景明暗变化的底色层（scrim，插在玻璃上面、内容下面）：文字自适应开时，背景亮 → 浅色底（白 0.55）+ 深色字，背景暗 → 深色底（黑 0.38）+ 浅色字；文字自适应关时固定深色底（黑 0.38）配默认白字；`UIGlassEffect` 若支持 `setTintColor:` 也同步设上。日志 `玻璃: 底色层 浅色（背景亮，配深色字）` / `深色（背景暗或自适应关，配浅色字）`。
- 1.11：真机 1.10 日志显示灵动岛容器里没有类名带 Background/Backdrop/Platter 的视图（`玻璃: 没找到背景视图`），层级是 `SBSystemApertureContainerView → UIView 440x106 / UIView 412x96 → _SBSystemApertureContainerViewScalingContentView → _SBSystemApertureContainerViewRotatingContentView → UIView → SAUIElementView / UIImageView`，外加 `_SBSystemApertureContentBorderView`。黑色来自这些视图不透明的底色/图层底色和灵动岛窗口本身的不透明底，所以 1.11 改为：清掉 Aperture 窗口子树里所有不透明底色与图层底色、隐藏类名带 Curtain / GainMap 的视图、把 Aperture 窗口 isOpaque 改为 NO，再在容器最底层插入 `UIVisualEffectView(UIGlassEffect)`（尺寸跟容器 bounds 走）；元素收起时全部还原。首次显示会把窗口列表与整棵层级写进日志 `玻璃诊断: …`，结果写 `玻璃: 清底 N 图层底 N 隐藏 N 窗口 N 玻璃 已插入 WxH [清掉的类名…]`。
- 装完/更新后必须在 jinsb 右上角 **Respring**（或重启 jinsb）新脚本才会加载：jinsb 日志里的 `installed … (the old version runs until jinsb is closed)` 就是旧脚本还在跑。

## 其他

- 日志关键字：`WeChatLite:`（防撤回 / `ad-block:`）、`[Notisland]`（灵动岛通知）、`[120Hz]`（120Hz 高刷）。
