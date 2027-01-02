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
| 灵动岛通知（Notisland） | 1.17 | 系统（SpringBoard） | **液态玻璃横幅**：通知来时灵动岛向下展开成一条圆角横幅，半透明毛玻璃 + 边缘高光 + 一圈光晕（不是纯黑底），图标/标题/正文完整、长消息多行不截断，高度随消息长短自适应，多条排队不互相覆盖，点按打开 App、上滑提前收起，深浅色都跟系统走；标题/正文各带左右上下偏移（默认 0 不调整）。也可以只用灵动岛：左侧图标右侧名称、展开显示标题正文，通透 Liquid Glass（底色浓度可调）、文字随背景明暗自适应、**只在胶囊内下雪**（密度与速度可调）、**Siri 玻璃球光晕**。1.17 修「雪停在半空」「连续通知只有第一条下雪」 |
| 120Hz 高刷（实验） | 1.8 | 系统（SpringBoard） | 实验性，不推荐使用：只让新打开的 App 请求 120Hz（进程环境注入 `CA_FORCE_120HZ=1`，注入后读回确认并写日志带 App 名，同一 App 4 秒内重复注入合并成一条日志；另有 `FBApplicationProcess` 调试环境备用注入），主屏幕保持系统默认；不带帧率显示 |
| 120Hz 检测 | 1.5 | Apps → 酷安（com.coolapk.app） | 在酷安 App 里检查 `CA_FORCE_120HZ` 环境变量，并数真实滚动/布局/绘制/事务回调的频率判断 App 内是否真的跑 120；静止也报数（`停止`/`等待回调`），启动先给结论（日志关键字 `[120Hz检测]`）；jinsb 不能注入系统自带的设置，所以放在第三方 App |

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
- 要确认 App 内是否 120：用同源的「120Hz 检测」插件（1.5：Apps → 酷安 → 打开「120Hz 检测」开关 → Inject → 打开酷安**上下快速滑动**，日志关键字 `[120Hz检测]`）。
  - 启动三行先给结论：`环境 CA_FORCE_120HZ=1` / `UIScreen.maximumFramesPerSecond=120` / `CADisplay refreshHz=120 …`，随后一行 `结论: 注入已生效（环境变量在进程里），屏幕也允许 120Hz —— 现在只差滑动时的读数`。看到这三行就说明注入链路完整，剩下的只是「滑起来有没有到 120」。
  - 滑动时每 2 秒一行：`最近 2.0 秒: 滚动 120/s 布局 120/s 绘制 120/s 事务 120/s，帧率 约 120/s -> 120Hz 生效`。四条通道在同一次刷新里会同时触发，所以取**峰值**、不取总和。
  - 1.3 的两个毛病在 1.4 修掉了：静止时直接 `return`，日志里就只剩启动那几行，看不出探针在不在数（现在会打 `停止: 界面不动了。本次滑动峰值 约 N/s`，一直没滑则每 10 秒 `等待回调: 还没有任何计数（已等 N 秒）`）；只挂了一个滚动 selector（现在 6 个滚动 selector + 4 个类的 `layoutSubviews` + `CALayer display` + `+[CATransaction commit]`，能挂上几个就数几个）。
  - 1.5 修掉「一行 `最近 N 秒` 都没有」：真机 log(11) 里启动三行和「已挂计数回调 滚动 6 / 布局 4 / 绘制 1 / 事务 1」都出来了，但 `every(2.0)` 那个定时器在 App 进程里**一次都没触发**（jinsb 的 `every` 是 dispatch_source 计时器，App 被系统限频/挂起时会漏跳）。现在除了 `every(2.0)`，还挂两路兜底：把汇总挂到已经确认能触发的滚动/绘制回调上（每秒几十上百次，内部仍按 2 秒节流），再加一个 `every(0.5)` 的看门狗。三路谁先到都能出读数；如果第一行是靠看门狗兜的底，会打 `看门狗: every(2.0) 没被调度…`。
  - 1.3 及以前不再用 `CADisplayLink.actualFramesPerSecond`：jinsb 脚本层没有能当 target 的对象，链接挂上就失效，1.1 的日志里从来没出现过帧率行。
- 日志关键字：`[120Hz]`。
- 1.9 之后的结论（真机 log(9)）：`已为即将启动的 com.coolapk.app 注入 CA_FORCE_120HZ=1 并确认` 之后，探针在酷安里读到 `环境 CA_FORCE_120HZ=1`、`CADisplay refreshHz=120 hardwareHz=120 minFrameDuration=2` —— 说明**注入确实进了 App 进程，系统也确实允许 120**；缺的只是「App 内到底跑没跑到 120」的证据。1.1 的探针靠 `CADisplayLink.actualFramesPerSecond` 采样，但那条链接在 jinsb 脚本层挂不住，所以日志里一条帧率行都没有。1.3 换成数真实回调，滑动时能看到 100~120/s 就是真的 120。

## 灵动岛通知说明

- 1.7：正在播放音乐等实时活动把灵动岛撑成大号时，照样用灵动岛元素显示通知（1.5 会把通知交给系统横幅，但系统随后以 dismissOverlays 收掉，通知就丢了）；元素 0.8 秒未展开时会在显示时长内再请求展开几次；「刚收起」保留横幅的窗口从 1.5 秒缩到 0.4 秒（音乐在放时元素结束后紧接着来的下一条通知不再被误判）。
- 1.8：新增独立开关「文字随背景明暗自适应」（默认开）。元素背景本身就是系统的 Liquid Glass，这个开关按灵动岛背后的画面亮度实时切换文字颜色（背景亮 → 深色字，背景暗 → 浅色字），不改文字内容、不动左侧图标；设置里指定了标题/正文/名称颜色的项保持你的颜色。亮度先试 UIScreen 快照 + CIAreaAverage，iOS 27 上快照方法已不可用，改为读状态栏文字颜色（白字=背景暗，黑字=背景亮）判断；日志 `自适应: …（状态栏）…`。
- 1.10：新增独立开关「Liquid Glass 背景（实验）」（默认开）。
- 1.15（真机 1.14 视频 + 雪花参考图：雪要只在岛里、收起还有一点黑；另加 Siri 玻璃球）：
  1) **雪花整块重做**：1.14 是六角星细线、从屏幕顶落到岛顶、铺满整屏宽度；参考图里是**灵动岛胶囊里面**的白色小圆点。现在改成 `CAShapeLayer` 圆点 + `shadowColor/shadowRadius` 做柔光（中心亮、边缘糊，正是图里那种点），尺寸 1.1–4.6pt 混杂、透明度 0.34–0.98 逐片随机。宿主窗口里再加一个同形状的 `CAShapeLayer` 当 **mask**（胶囊圆角跟玻璃一致），雪被裁在胶囊内、绝不外溢；落点终点改成胶囊底部，约 24–26% 的片停在底部看着是积雪。
  2) **密度与速度独立可调**：`snow`（总开关，默认开）、`snowRate`（6–60 片，默认 22）、`snowSpeed`（16–120 pt/s，默认 46）。速度是按片再乘 0.72–1.34 的随机系数，落下来才不会像一条传送带；每 0.30 秒补新雪，胶囊里一直有雪在飘，不是铺一次就静止（超过 160 层自动清最老的）。
  3) **收起残留的那点黑**：1.14 是 0.46 秒后一次性还原，可系统收起是两段动画（412×96 → 125×37 → idle，约 0.6 秒），尾巴那一段仍是黑胶囊。1.15 改成 `glassFollow()`：每 0.08 秒读一次容器 bounds 跟着缩（圆角同步收到 `min(r, h/2)`），等到胶囊回到 idle 尺寸或 0.8 秒上限，再让玻璃与底色层 **0.2 秒淡出**才真正还原 —— 不再有"透明玻璃突然变黑胶囊"的硬切。日志 `玻璃: 收起动画中保持玻璃 125x37，跟着胶囊缩小` → `玻璃: 收起动画结束（跟随 240 ms…），底色已还原`。
  4) **Siri 玻璃球光晕**（`siriOrb`，默认关，独立于玻璃背景）：在灵动岛窗口**下面**放一个整窗透明窗口（`windowLevel` = Aperture − 1），里面铺 22 层同心圆环（白 → 青 → 紫，每层极淡，叠起来中心约 0.68），各层带不同相位的呼吸。因为这层在胶囊底下，中心被胶囊盖住，光只从胶囊边缘往外溢 —— 就是「从灵动岛周围开始渐变」的观感。`orbGlow`（0–100%，默认 55）控制外扩半径（18–72pt）。全部是 CA 层，脚本不逐帧。
  5) 雪与玻璃球互不影响：两个开关各自独立，也可以只开雪、只开球；玻璃球收起时 0.3 秒淡出。
- 1.16（真机 1.15：**稍微改个设置、点一下「测试」就崩**，jinsb 弹「SpringBoard 崩溃了 / 崩溃发生在"灵动岛通知"调用 `setFillColor:` 时」）：
  1) **根因**：`CGColor` / `CGPath` 是「跟着某个 Objective-C 对象活」的裸指针。jinsb 的远端调用对不属于 `alloc/new/copy` 家族的返回值会 `CFAutorelease`，所以 `Q(ui,"CGColor")` 拿到的是某个临时 `UIColor` 的内部指针。1.14 把 `setFillColor:` 紧贴着取 `CGColor` 写，中间没有别的消息，指针取出来当场就用掉了，所以一直没事；1.15 为了做柔光把颜色存成变量 `core`、又为了缓存把 `CGPath` 单独存进 `snowPaths`，指针因此跨过了 `setBounds:` / `setAnchorPoint:` / `setPath:` 好几条消息 —— 而每条消息都要过一次 SpringBoard 主线程，pump 的 autorelease pool 就在那里排空，等 `setFillColor:` 真正发出去时拥有者早已释放，SpringBoard 对着已释放内存 `CFRetain`，崩溃就发生在这一条消息里。改设置 / 点「测试」会走 `snowStop → snowStart`，雪与球都重建一遍，最容易踩上。
  2) **修法**：新增 `inkCache` / `ink()` / `inkCg()` —— 同一种颜色只建一次，`UIColor` 与它的 `CGColor` 一起长期留着（本地 proxy 活着就给远端对象压着一份引用）。雪的颜色、遮罩的白色、玻璃描边色、玻璃球 22 层颜色全部改走这条路径；`snowPaths` 只缓存 `UIBezierPath`，`CGPath` 现取现用（这正是 1.14 一直没出事的写法）。
  3) 顺手优化：雪点补了 `shadowPath`，render server 不必每帧从 alpha 通道反推形状，一百多片一起飘也不拖慢 SpringBoard。
  4) 测试新增 8 项「颜色/路径生命周期」回归（`G1`–`G4`）：断言一百片雪共用同一颗 `CGColor`、填充与柔光用同一个实例、`CGPath` 每个雪点都拿得到、22 层球色各持一份。用 1.14 的旧文件跑这组断言会失败（11 片雪拿到 11 个互不相同的临时 `CGColor`），说明它抓得住这个 bug 的形态。

- 1.17（真机 1.16 三条反馈 + 一个新需求）：
  1) **雪停在灵动岛「半空」而不是真底部**：`snowStart()` 是在元素**刚注册**时调的，那会儿系统还在 idle/紧凑档，`snowBox()` 量到的盒子只有 18–37pt 高；可元素随后会长到 ~96pt。积雪落点按当时的矮盒子算，就停在胶囊中间那条线上。现在 `snowBox()` 额外给出 `fullH`（这条通知完全展开时的高度，按字号与正文行数估，下限取机型基准 96pt），积雪落点与遮罩都按 `fullH` 铺 —— 雪一直落到真底部。
  2) **连续通知只有第一条下雪**：上一条还没收起时元素是**被复用**的，走的是 `natUpdate()`，那里只换文本与图标，没有再走 `natPresent()` 尾部那几行 `after(0.08, snowStart(g))` / `orbShow(g)`；同时 `snowStop()` 会给雪花窗口留一条 `fillMode=forwards` 的 `opacity 0` 动画，下一场雪即使生成出来也是全透明。现在 `natUpdate()` 里调 `snowRestart(g)` + `orbShow(g)`，`snowStart()` 先 `removeAnimationForKey:"fade"` 并把窗口 alpha 拉回 1。
  3) **液态玻璃横幅**（`bannerMode`，默认关，独立开关）：不复用系统元素的长高（SpringBoard 的布局规格卡在 ~96pt，塞不下多行长消息），而是自建一个 `UIWindow`（`windowLevel` = Aperture + 2，透明、不吃触摸），画在灵动岛下方 10pt。卡片由四层叠成：`UIGlassEffect(clear)`（取不到则退 `UIBlurEffect` 薄材质）→ 随深浅色变化的 scrim（深色黑 0.26 / 浅色白 0.30）→ 比卡片大 1pt 的圆角 glow 层（`shadowColor/shadowRadius` 做外发光）→ 0.8pt 边缘高光。系统元素照旧建（点击、长按、锁屏都靠它），只是被 `stockHide()` 收起来。
  4) **高度随消息自适应**：`vbnMeasure()` 用一把离屏 `UILabel` 当量尺（`textRectForBounds:limitedToNumberOfLines:`），按真实字号与可用宽度折行算出正文高度，最多 6 行；圆角跟着高度走（矮的是胶囊、高的是卡片）。这里踩到一个真 bug：**JS 字符串是原始值，没有 `.call`，直接 `Q(body, "boundingRectWithSize:…")` 在真机上必然抛异常**，高度于是永远取默认值 —— 长消息和短消息一样高。
  5) **弹性动画与手势**：桥接层不接受把 JS 函数当 block 传过去（`from_js()` 对 `@?` 直接返回 NO），所以动画一律用 `CASpringAnimation`（`transform.scale.y` 0.62→1、`transform.translation.y`、`opacity`），收起用 `CABasicAnimation` + `fillMode=forwards`；上滑收起不用 `UISwipeGestureRecognizer`，改为 hook `SAUIElementView` 的 `touchesBegan:withEvent:` / `touchesMoved:withEvent:`，向上超过 18pt 就提前收回。
  6) **排队不互相覆盖**：`vbnPush()` 有当前这条就进队列（上限 5 条，超了丢最老的），`vbnNext()` 收起时才开始下一条，中间留 0.12 秒。
  7) **标题 / 正文偏移**：`offTX` / `offTY` / `offBX` / `offBY`（-30~30 / -12~12，默认 0 = 不调整）。左右改这一块的 x 并收窄宽度（向右挪过头就变窄，不裁字）；上下直接平移，卡片高度已在 `vbnMeasure()` 里按偏移算过。正文的竖向位移 = 标题偏移 + 正文自身偏移，所以标题往下挪时正文不会撞上来。
  8) **横幅停留时长**：`bannerHold`（2–15 秒，默认 5）与灵动岛的 `hold` 分开。之前代码取的是 `cfg.hold`，这一项白设了。
  9) **jinsb 2.7.0 适配**：脚本 155 KB（2.7.0 起 192 KB 以上也能持久运行），只用 iOS 27.0–27.0.1 上都存在的公开 API（`UIGlassEffect`、`UIBlurEffect`、`CASpringAnimation`、`UILabel` 排版方法），取不到就逐级退回，不做版本探测。
- 1.14（真机 1.13 视频：玻璃偏毛玻璃、收回一瞬间又变纯黑；另加下雪）：
  1) **通透**：1.13 只用了 `UIGlassEffectStyleRegular`(0)，那是偏磨砂的一档。1.14 先试 `style 1`（clear：几乎不散射、只留薄折射，就是系统那种「看得到壁纸但有一层玻璃」的观感），取不到才退回 0，日志里标 `已插入(通透)` / `已插入(标准)`。
  2) **不再染两遍**：1.12/1.13 把底色层（黑 0.45）同时写进 `effect.tintColor`，玻璃被染两遍，叠出来就是毛玻璃。1.14 里底色只由独立的 scrim 视图负责，`tintColor` 不再设置；浓度改成设置项「玻璃底色浓度」(`glassShade`，默认 35%，0 = 完全不要底色，纯玻璃)。clear 档再补一道 0.75pt 半透明白描边当高光边（系统 Liquid Glass 边缘有亮线，没有它看着就是糊的）。
  3) **收回不再闪黑**：`nativeHide()` 原来立刻 `glassRestore()` —— 玻璃撤掉、黑胶囊底色还原、窗口 `isOpaque` 改回 YES，可系统的收起动画还要 0.4 秒左右。这段动画显示的就是还原后的纯黑胶囊。1.14 改成 `glassCollapse()`：收起期间玻璃与底色层留着，跟着胶囊的新 bounds 缩小、圆角收到 `min(r, h/2)`，0.46 秒后（动画结束）才还原；期间又来新通知就跳过还原、直接接着用。日志 `玻璃: 收起动画中保持玻璃 125x37，0.5 秒后还原底色` → `收起动画结束，底色已还原`。
  4) **下雪**（`snow`，默认开；`snowRate` 默认 18 片）：来通知时从屏幕顶往下落雪，一部分落到灵动岛顶上停住（积雪），通知结束随淡出一起消失。*（1.15 已改为只在灵动岛胶囊内下雪，见上）*
     - 性能：脚本的每条消息都要过一趟 SpringBoard 主线程（约 1 ms），逐帧 `setPosition` 会把展开动画拖卡。所以一片雪只发几条消息（建 layer、给 path、加 CA 动画），下落用 `CAKeyframeAnimation` 的 4 个点（带横向摆动）+ `transform.rotation.z` 自转，全部无限循环，之后由 render server 按屏幕刷新率自己插值，**脚本一帧都不改坐标**。
     - 观感：雪花是六分支细线（`shape 1` 三条直径 / `shape 2` 六条半径），不是圆点；尺寸 4.5–11pt、线宽 0.5–1.3、透明度 0.3–0.9、下落 5–10 秒逐片随机，所以有远近大小；粒子分批生成（每批 6 片、间隔 0.06 秒），落下来的节奏才不齐。
     - 宿主：一个 `UIWindow`，`windowLevel` 取 Aperture 窗口 + 1（盖在灵动岛上面），透明、不吃触摸。
- 1.13（真机 1.12 的三个问题：微信图标消失、R 角变直角、白字压白底）：
  1) **R 角**：1.11 把黑色胶囊（`UIView 411x95`）的底色清成 nil，换来壁纸透出，但胶囊的圆角是画在它自己 layer 上的，底一清形状也没了；而插入的 `UIVisualEffectView` 与底色层都是矩形，于是露出直角。1.13 在清底**之前**把「和容器差不多大的视图」的 `layer.cornerRadius` 量出来（真机展开 412x96 → 47.5，idle 125x37 → 18.5），玻璃视图与底色层都按这个半径 `setCornerRadius:` + `setClipsToBounds:`，形状重新由这两层负责。日志 `玻璃: 清底 … 圆角 47.5`。
  2) **文字颜色方向**：`adaptState.dark` 的语义一直是「背景暗」，但 1.12 及以前写成 `isDarkBg() ? 黑 : 白` —— 背景暗反而给黑字、背景亮退回白字，而且关掉文字自适应后仍会返回黑字。截图里白字压在浅灰底上、关自适应字也不变白都是这个原因。1.13 改成三态：自适应关 → 用用户默认色（白）；自适应开 + 背景暗 → 浅色字；自适应开 + 背景亮 → 深色字。同时 `probeBackdrop()` 的快照判据也修正为「快照亮 = 背景亮」（原来是反的）。
  3) **底色层跟文字明暗走**：1.12 的底色层按背景明暗选，与「用户固定了浅色字」冲突时会白底白字。1.13 改为按文字颜色的明暗选：字浅 → 黑 0.45，字深 → 白 0.62，任何组合都不会同色相撞。日志 `玻璃: 底色层 浅色（配深色字）` / `深色（配浅色字）`。
  4) **微信图标消失**：群头像的角标是插件自己加的 `UIImageView`，挂在 leading 的 `providedView` 上。1.12 及以前元素收起只 `setHidden:YES`、不 `removeFromSuperview`，系统复用/替换 leading 后角标就留在原地（截图 3 右下那颗浮着的微信图标），下一个元素再叠一个新的。1.13 在 `nativeHide()` 里 `removeFromSuperview` 并清空引用，元素收起后角标一定消失；角标位置也改为优先贴原图视图的右下角，`providedView` 被撑大时不再按它的 bounds 摆。
- 1.12：1.11 在真机生效后玻璃太透（壁纸和图标直接透出来），关掉文字自适应时白字在浅色背景上看不清。加一层随背景明暗变化的底色层（scrim，插在玻璃上面、内容下面）：文字自适应开时，背景亮 → 浅色底（白 0.55）+ 深色字，背景暗 → 深色底（黑 0.38）+ 浅色字；文字自适应关时固定深色底（黑 0.38）配默认白字；`UIGlassEffect` 若支持 `setTintColor:` 也同步设上。日志 `玻璃: 底色层 浅色（背景亮，配深色字）` / `深色（背景暗或自适应关，配浅色字）`。
- 1.11：真机 1.10 日志显示灵动岛容器里没有类名带 Background/Backdrop/Platter 的视图（`玻璃: 没找到背景视图`），层级是 `SBSystemApertureContainerView → UIView 440x106 / UIView 412x96 → _SBSystemApertureContainerViewScalingContentView → _SBSystemApertureContainerViewRotatingContentView → UIView → SAUIElementView / UIImageView`，外加 `_SBSystemApertureContentBorderView`。黑色来自这些视图不透明的底色/图层底色和灵动岛窗口本身的不透明底，所以 1.11 改为：清掉 Aperture 窗口子树里所有不透明底色与图层底色、隐藏类名带 Curtain / GainMap 的视图、把 Aperture 窗口 isOpaque 改为 NO，再在容器最底层插入 `UIVisualEffectView(UIGlassEffect)`（尺寸跟容器 bounds 走）；元素收起时全部还原。首次显示会把窗口列表与整棵层级写进日志 `玻璃诊断: …`，结果写 `玻璃: 清底 N 图层底 N 隐藏 N 窗口 N 玻璃 已插入 WxH [清掉的类名…]`。
- 装完/更新后必须在 jinsb 右上角 **Respring**（或重启 jinsb）新脚本才会加载：jinsb 日志里的 `installed … (the old version runs until jinsb is closed)` 就是旧脚本还在跑。

## 其他

- 日志关键字：`WeChatLite:`（防撤回 / `ad-block:`）、`[Notisland]`（灵动岛通知）、`[120Hz]`（120Hz 高刷）。
