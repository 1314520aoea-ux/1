// Notisland（灵动岛通知）1.5：用灵动岛自己的元素把通知显示在灵动岛上。
//
//  * -[SBNotificationBannerDestination presentableWillAppearAsBanner:] 说有横幅要来：它的请求里带应用、标题和正文。
//    横幅留着但隐藏（alpha 0、无阴影、无背景）。
//  * 像 SpringBoard 自己的提醒那样造一个元素（SBAlertProvidedContentElement + SBUISystemApertureContentProvider：
//    左侧图片、右侧名称，展开为大号时显示标题和正文），注册到灵动岛的 coordinator，再通过宿主的布局偏好展开为大号。
//  * 元素显示出来后放行隐藏的横幅：SpringBoard 的下一条横幅就能立刻进来。
//  * 点击元素执行横幅自己的动作（否则打开它的应用）。
// 每一步都写 "[Notisland]" 日志。
//
// 1.2 修复（1.1 真机日志：元素仍在 3.2 秒被降为 mode 0、随即 -1 移除，保活每 3.7 秒重注册一次，看起来像通知反复弹出）：
//   真正计时的是「提醒时长」。SBAlertProvidedContentElement 带提醒行为，SpringBoard 通过
//   -[SAUISystemApertureManager alertingDurationForHost:]（以及宿主的 -[SAUILayoutSpecifyingElementViewController _defaultAlertingDuration]）
//   取得停留时长，默认约 3 秒；到点提醒断言失效，元素先降为 mode 0 再变 -1 被移除，和布局偏好原因无关
//   （真机枚举：0=unspecified 1=client 2=alerting activity 3=user interaction 4=host 5=implicitly dismissable alerting activity）。
//   1.2 只把「本插件元素所在宿主」的提醒时长改为 显示时长 + 2 秒（其他系统提醒保持原样），布局原因沿用宿主自己的 client(1)；
//   保活重注册最多一次，避免反复弹出。
// 1.1：布局原因改选不会被自动收回的值、断言失效对象修正、提前收起时重新请求展开、界面/提示/日志汉化。
// 1.3：长按灵动岛里的通知（-[SAUIElementViewController handleElementLongPress:]）→ 收起元素，让系统重新弹出这条通知并
//   展开成长按卡片；卡片出现期间横幅原样放行。
// 1.4：1.3 用的 modal 展开（presentModalBannerAndExpandForNotificationRequest:）弹出的是不带操作按钮的卡片；
//   改为重新弹出普通横幅（_postNotificationRequest:modal:NO），等横幅出现后调
//   -[NCNotificationViewController presentLongLookAnimated:trigger:completion:] 展开，卡片里就是微信自己的操作（含「回复」输入框）。
//   modal 展开只作兜底。
// 1.5：过渡更自然——长按后重新弹出的横幅隐藏（不闪一下横幅），灵动岛元素保留到长按卡片真正出现（longLookWillPresent）才收起。
// 1.6：正在播放音乐等实时活动把灵动岛撑成大号时，原来会把通知交给系统横幅，但系统随后以 dismissOverlays 收掉（通知丢失）；
//   改为照样用元素接管；元素 0.8 秒未展开（大号位置被实时活动占着）时在显示时长内再请求几次。
// 1.7：「自己的元素刚收起」的保留横幅窗口从 1.5 秒缩到 0.4 秒（元素收起动画的时间）：音乐在放时元素结束后
//   灵动岛马上又被实时活动撑成大号，1.5 秒窗口内来的下一条通知会被误判成「刚收起」而丢掉。
// 1.8：新增开关「文字随背景明暗自适应」（adaptText，默认开）：元素背景本来就是系统的 Liquid Glass，
//   这里按灵动岛背后的画面亮度实时切换文字颜色（背景亮 -> 深色字，背景暗 -> 浅色字），不改文字内容、不动左侧图标；
//   自己在设置里指定了颜色（标题/正文/名称颜色）的项保持用户设置。亮度用 UIScreen 快照 + CIAreaAverage 算。
// 1.9：iOS 27 上 UIScreen 的快照方法取不到（真机日志「自适应: 取不到屏幕快照」），改为多路取背景明暗：
//   先试快照（若系统还有），不行就读状态栏文字颜色（状态栏时间是白字说明背景暗，黑字说明背景亮；灵动岛就在状态栏
//   区域，正好代表它背后的明暗），仍取不到就保持默认颜色。
// 1.10：新增独立开关「Liquid Glass 背景」（glassBg，默认开）：在灵动岛容器里找类名带 Background/Backdrop/Platter
//   的视图，清底色并插入 UIVisualEffectView(UIGlassEffect)；真机 1.10 日志显示这类名字的视图不存在（玻璃: 没找到背景视图）。
// 1.11：按真机 1.10 日志里的层级（SBSystemApertureContainerView → UIView 440x106 / UIView 412x96 →
//   ScalingContentView → RotatingContentView → UIView → SAUIElementView / UIImageView，另有 ContentBorderView）改为：
//   黑色来自容器链路里不透明的 backgroundColor / layer.backgroundColor 和灵动岛窗口本身的不透明底。做法：
//   1) 首次显示把灵动岛窗口与容器整棵子树（深度 9）的类名、尺寸、隐藏、alpha、底色、图层底色写进日志（玻璃诊断:）；
//   2) 清掉 Aperture 窗口子树里所有不透明的底色和图层底色（记下原值，元素收起时还原）；
//   3) 隐藏类名带 Curtain / GainMap 的视图（记下原值，收起时还原）；
//   4) Aperture 窗口 isOpaque 改为 NO（收起时还原）；
//   5) 在容器最底层插入 UIVisualEffectView(UIGlassEffect)，尺寸跟容器 bounds 走，模式变化时更新尺寸。
// 1.12：1.11 真机生效后玻璃太透（壁纸/图标直接透出来），关掉文字自适应时白字在浅色背景上看不清。加一层随背景明暗
//   变化的底色层（scrim）：文字自适应开时，背景亮 -> 浅色底 + 深色字，背景暗 -> 深色底 + 浅色字；文字自适应关时
//   固定深色底（黑 0.38）配默认白字；UIGlassEffect 若支持 setTintColor: 也同步设上。底色层插在玻璃上面（index 1）、
//   内容下面，清底色的遍历会跳过它和玻璃视图，收起时一并移除。
// 1.13（1.12 真机：微信图标消失、R 角变直角、白字压白底）：
//   1) R 角：1.11 把黑色胶囊（UIView 411x95）的底色清成 nil 换来透出壁纸，但胶囊的圆角是画在它自己 layer 上的，
//      底一清、形状也就没了；我插进去的 UIVisualEffectView / 底色层都是矩形，于是直角露出来。1.13 在清底之前把
//      「和容器差不多大的视图」的 layer.cornerRadius 记下来，玻璃视图与底色层都按这个半径 setCornerRadius +
//      setClipsToBounds，形状重新由这两层负责（容器 412x96 -> 半径 47.5，收到 idle 125x37 -> 18.5）。
//   2) 文字/底色：1.12 的底色层按「背景明暗」选，可用户在设置里固定了浅色字时，背景亮就给白底 + 白字，字直接没了。
//      1.13 改为底色层跟「文字颜色的明暗」走：字浅 -> 黑 0.45，字深 -> 白 0.62。哪一头都不会同色相撞。
//   3) 微信图标消失：群头像的角标是插件自己加的 UIImageView（nat.badge），它挂在 leading 的 providedView 上，
//      元素收起时没有摘掉；下一个元素又新建一个，旧的就留在原地（截图上那个浮在右下角的微信图标）。1.13 在
//      nativeHide 里把它 removeFromSuperview，并在 next element 之前清空；角标尺寸也做了上限保护，providedView
//      一旦被撑大就不按 bounds 摆，改用图标自己的边长。
// 1.14（1.13 真机视频：玻璃偏「毛玻璃」、收起的一瞬间又变纯黑）：
//   1) 通透：1.13 只用了 UIGlassEffectStyleRegular(0)，那是偏磨砂的一档。iOS 26 还有 clear(1)：几乎不散射、
//      只留一层薄折射，正是系统那种「看得到壁纸、但有一层玻璃」的观感。1.14 先试 style 1，取不到才退回 0。
//      同时不再给 effect 设 tintColor —— 1.12/1.13 把底色层（黑 0.45）也写进 tintColor，玻璃被染两遍，叠出来
//      就是毛玻璃。底色层只留独立的 UIView 一层，浓度改成可调（glassShade，默认 35%）。再给玻璃加 0.75pt 的
//      半透明白描边当高光边（系统的 Liquid Glass 边缘有一道亮线，没有它玻璃看着就是一块糊的）。
//   2) 收起变黑：nativeHide 里原来立刻 glassRestore()——玻璃撤掉、黑胶囊底色还原、窗口 isOpaque 改回 YES，
//      可系统的收起动画还要 0.4 秒左右（412x96 -> 125x37 -> idle）。这段动画显示的就是还原后的纯黑胶囊。
//      1.14 改成 glassCollapse()：收起动画期间玻璃与底色层留着，按胶囊的新 bounds 缩小、圆角跟着收到 min(r, h/2)，
//      0.46 秒后（动画结束）才还原；期间又来了新通知就跳过还原（gen 变了）。
//   3) 下雪花（snow，默认开）：来通知时从屏幕顶往下落雪，落到灵动岛顶上的一批停在那里（积雪），通知结束就停。
//      不用每帧改坐标（脚本的每条消息都要过一次 SpringBoard 主线程，逐帧 setPosition 会卡），改成
//      CAShapeLayer + 一次性 Core Animation 关键帧：下落用 position 的 keyframe（无限循环），自转用
//      transform.rotation.z 的 basic animation，之后全部由 render server 按 120Hz 自己插值，脚本零开销。
//      雪花是六分支的细线（不是圆点），尺寸 4.5-11pt、线宽 0.5-1.3、透明度 0.3-0.9、下落 5-10 秒，逐片随机，
//      所以看着有远近和大小；粒子一个个错开生成（不是一次堆 20 个），落下来的节奏才不齐。
// 1.15（1.14 真机视频 + 参考图：雪要像图里那样，只在灵动岛里；收起还留一点黑；要 Siri 玻璃球样式）：
//   1) 雪花整块重做：1.14 是六角星细线、从屏幕顶一路落到岛顶、铺满整屏宽度。参考图里是「灵动岛胶囊里面」的
//      白色小圆点，大小 1.1-4.6pt 混杂、带一点点柔光、密集铺满胶囊。现在改成 CAShapeLayer 圆点 + shadow 柔光；
//      宿主窗口里加一个同形状的 CAShapeLayer 当 mask（半径跟玻璃一致），雪被裁在胶囊内，绝不外溢；
//      下落终点改成胶囊底部（约 26% 的片会停在底部，看着是"积雪"），不再是屏幕底。
//   2) 密度与速度都独立可调：snowRate（6-60 片，默认 22）+ snowSpeed（16-120 pt/s，默认 46）。
//      snowSpeed 越小越"飘"，越大越"砸"；每片再乘一个 0.72-1.34 的随机系数，落下来才不会像一条传送带。
//      另外每 0.30 秒补一点新雪，胶囊里一直有雪在飘，不是铺一次就静止。
//   3) 收起残留黑：1.14 是 0.46 秒后一次性还原，可系统收起是两段动画（412x96 -> 125x37 -> idle），
//      总时长约 0.6 秒，尾巴上那段 still 是黑胶囊。改成 glassFollow()：每 0.08 秒读一次容器 bounds 跟着缩
//      （圆角同步收到 min(r, h/2)），等到胶囊回到 idle 尺寸或 0.8 秒上限才还原。
//   4) Siri 玻璃球（siriOrb，默认关，独立开关）：在灵动岛窗口「下面」放一个整窗透明窗口（level = Aperture - 1），
//      里面铺 22 层同心圆环（白 -> 青 -> 紫，每层都极淡，叠起来中心约 0.68），各层带不同相位的呼吸。
//      因为这层在胶囊底下，中心被胶囊盖住，光只从胶囊边缘往外溢 —— 就是「从灵动岛周围开始渐变」。
//      另配 orbGlow（0-100%，默认 55）控制外扩半径。全部是 CA 层，脚本不逐帧。
// 1.16（真机 1.15：改一下设置、点一下「测试」就崩，jinsb 弹「SpringBoard 崩溃了 / 崩溃发生在"灵动岛通知"
//   调用 "setFillColor:" 时」）：
//   根因是 CGColor / CGPath 这类「由别的对象拥有」的裸指针被跨消息使用。jinsb 的远端调用对非 alloc/new/copy
//   的返回值会 CFAutorelease —— `Q(ui,"CGColor")` 拿到的是 UIBezierPath/UIColor 内部指针，可那个 UIColor
//   一旦被释放，指针就悬空。1.14 里 `setFillColor:` 紧贴 `Q(snowColor(1),"CGColor")`，中间没有别的消息，
//   所以一直没事；1.15 为了柔光把颜色存成变量 core、又为了缓存把 CGPath 单独存进 snowPaths，指针要跨过
//   setBounds:/setAnchorPoint:/setPath: 好几条消息（每条都过一次 SpringBoard 主线程，pump 的 autorelease
//   pool 在那里排空），到 setFillColor: 发出去时颜色已经没了 —— SpringBoard 对着已释放内存 CFRetain，
//   崩溃就发生在这一条消息里。改设置 / 点测试都会让雪花停掉重开（snowStop -> snowStart），最容易踩上。
//   1.16 修法：新增 inkCache，凡是活过一条消息的颜色都把 UIColor 与 CGColor 一起留着；雪的 path 缓存
//   改存 {bp, cg} 整对（bp 活着 CGPath 才有效）；玻璃描边、遮罩、玻璃球的 22 层颜色一并走同一套。
//   顺手给雪点补了 shadowPath（render server 不必每帧从 alpha 通道反推形状），一百多片一起飘也不拖慢。
// 1.17（真机 1.16 三条反馈）：
//   1) 雪堆在灵动岛「半空」而不是底部（图一）：snowStart 是在元素刚注册时调的，那会儿系统还在 idle/紧凑档，
//      snowBox() 量到的盒子只有 18-37pt 高；可元素随后会长到 ~96pt。积雪落点按当时的矮盒子算，
//      就停在胶囊中间那条线上。现在 snowBox() 额外给出 fullH（这条通知完全展开时的高度，按字号与正文行数估，
//      下限是机型基准 96），积雪落点与遮罩都按 fullH 铺 —— 雪就能一直落到真底部（图二那种）。
//   2) 连续来通知时只有第一条下雪/亮球：上一条还没收起时元素是被复用的，走的是 natUpdate()，
//      那里只换文本与图标，没有再走 natPresent() 尾部那几行 after(0.08, snowStart(g)) / orbShow(g)。
//      同时 snowStop() 会给雪花窗口留一条 fillMode=forwards 的 opacity 0 动画，下一场雪即使生成出来也是全透明。
//      现在 natUpdate 里调 snowRestart(g) + orbShow(g)，snowStart 先清掉那条 fade 动画。
//   3) 1.17 曾加过一套「液态玻璃横幅」（bannerMode）顶替玻璃球，1.18 已整套撤掉：
//      真机上多行正文铺开显得很怪，且手动上滑收起后雪与光晕仍各自跑到超时才停，不如就用灵动岛本体。
//      与之相关的 bannerMode / bannerHold / offTX / offTY / offBX / offBY 六个设置项、自建横幅窗口、
//      上滑手势 hook、横幅时间标签全部删除，代码回到「只用灵动岛元素」这一条路。
//
// 1.18（真机 1.17：横幅多行很怪 + 上滑后雪/光晕不收）：
//   撤掉横幅整套；同时修「用户主动收起时雪与球不跟着走」——nativeHide() 里原本只有横幅那条分支，
//   上滑只撤了横幅卡片，雪（独立窗口 + CA 动画）与光晕（另一个独立窗口）挂在各自的到点计时器上，
//   于是继续在屏幕上跑。现在这三样由同一处收尾。
// 1.19（真机 1.18 需求：要另一种横幅，但要「原生、精致、克制」）：
//   横幅重做一遍，跟 1.17 那版不是一回事，见下面 LBX 段的注释。四条关键差别：
//   1) 无缝：展开动画的起点是「灵动岛中心 + 与岛同高」的同一个胶囊（transform.scale / position /
//      cornerRadius 三条 CASpringAnimation 一起插值）—— 视觉上是「同一块玻璃变高变宽」，不是「岛里
//      飞出来一张卡片」。值一律 NSValue 装箱：CA 的 fromValue:/toValue: 是 id，裸数组会被当成
//      NSArray，render server 那边 CGRectValue 就是 unrecognized selector（1.17 那版正是裸数组）。
//   2) 通透黑玻璃 + 顶部深底部浅 + 边缘折射：UIGlassEffect(clear) 打底，再叠三层不同透明度的黑（0.62/0.40/0.24）
//      做出由上到下的渐变，外圈 0.9pt 半白描边 + 内圈 0.6pt 暗边。不用 CAGradientLayer（setColors: 要 CGColor
//      数组，桥接层拿不到数组元素的 CFTypeRef，渲染时崩），所以渐变是三层 view 叠加 —— 底下有模糊，看不出接缝。
//   3) 可打断：动画全在 CA 上；手势只 hook touchesBegan:/touchesEnded:/touchesCancelled:（不 hook 每帧的
//      touchesMoved），上滑 >24pt 立即 lbxDismiss()，不等动画走完。
//   4) 不堆叠：LBX.queue 先进先出，一条收起动画结束才显示下一条；正文最多两行，高度按行数在 66/84 之间。
//   与系统元素的关系：系统元素照旧建（点击、长按、锁屏都靠它），但**不展开为大号**（否则那张 412x96 的
//   系统胶囊会从横幅上沿露出来一条）；横幅点了走 natDefaultAction / natOpenApp，所以「查看全文」
//   能直接落到对应聊天窗口。
const VERSION = "1.19";

const NATIVE_ID = "com.yangjiii.island.native";
const CLIENT_ID = "com.yangjiii.island";
const DISMISS_TIMER = "SBBannerRevocationReasonBannerDestinationDismissTimer";
const SEMIBOLD = 0.3;                      // UIFontWeightSemibold

// ---------------------------------------------------------------- messages
const FAIL = {};
function T(o, sel, ...a) {                 // FAIL when the object is missing or has no such method
    if (!o) return FAIL;
    try { const r = o.call(sel, ...a); return r === undefined ? null : r; } catch (e) { return FAIL; }
}
function Q(o, sel, ...a) { const r = T(o, sel, ...a); return r === FAIL ? null : r; }
function M(o, sel, ...a) {                 // as Q, the failure logged
    if (!o) return null;
    try { const r = o.call(sel, ...a); return r === undefined ? null : r; } catch (e) { say(`${sel}: ${e}`); return null; }
}
function has(o, sel) { return Q(o, "respondsToSelector:", sel) === true; }
function same(a, b) { return !!a && !!b && (a === b || Q(a, "isEqual:", b) === true); }
function str(v) { if (v == null) return null; if (typeof v === "string") return v || null; try { return String(v) || null; } catch (e) { return null; } }
function cname(o) { if (!o) return "nil"; try { return String(o.call("class")); } catch (e) { return "?"; } }
function list(a) {
    if (!a) return [];
    if (Array.isArray(a)) return a;
    const n = Q(a, "count") || 0, out = [];
    for (let i = 0; i < n; i++) out.push(Q(a, "objectAtIndex:", i));
    return out;
}
function say(...a) { log("[Notisland]", ...a); }
const now = () => Date.now() / 1000;
const f1 = x => Number(x).toFixed(1), f2 = x => Number(x).toFixed(2), f0 = x => Number(x).toFixed(0);
function cut(s, n) {                       // at most n characters, never an emoji cut in two
    if (!s) return "";
    let parts;
    try { parts = Array.from(new Intl.Segmenter().segment(s), x => x.segment); } catch (e) { parts = Array.from(s); }
    return parts.length <= n ? s : parts.slice(0, n).join("");
}

const C = {};
function K(name) { if (!(name in C)) C[name] = cls(name); return C[name]; }
function alloc(name) { const k = K(name); if (!k) say(`没有类 ${name}`); return k ? M(k, "alloc") : null; }
function white() { return Q(K("UIColor"), "whiteColor"); }
function rgb(r, g, b, a) { return Q(K("UIColor"), "colorWithRed:green:blue:alpha:", r, g, b, a); }
function grey() { return Q(white(), "colorWithAlphaComponent:", 0.5); }
function font(size, bold) { return bold ? Q(K("UIFont"), "systemFontOfSize:weight:", size, SEMIBOLD) : Q(K("UIFont"), "systemFontOfSize:", size); }
function app() { return Q(K("UIApplication"), "sharedApplication"); }

// ---------------------------------------------------------------- settings
const DEF = { nativeBig: true, hold: 4, natTitle: 14, natBody: 13, natIcon: 20, natIconBig: 30,
              natTitleColor: "", natBodyColor: "", natNameColor: "", nowText: "now", test: false, adaptText: true, glassBg: true,
              glassShade: 35, snow: true, snowRate: 22, snowSpeed: 46, siriOrb: false, orbGlow: 55,
              liquidBanner: false, bannerHold: 5 };
const cfg = {};
function P(k) { const v = pref(k); return v === undefined || v === null ? DEF[k] : v; }
function num(k, lo, hi) { const v = Number(P(k)); return Math.max(lo, Math.min(hi, isFinite(v) ? v : DEF[k])); }
// "#RRGGBB" / "#RRGGBBAA", alpha at least 0.15; null: not set or not a colour
function hexColor(s) {
    if (typeof s !== "string") return null;
    let h = s.trim();
    if (h.startsWith("#")) h = h.slice(1);
    if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) return null;
    const x = parseInt(h.slice(0, 6), 16), a = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
    return rgb(((x >> 16) & 255) / 255, ((x >> 8) & 255) / 255, (x & 255) / 255, Math.max(0.15, a));
}
function loadSettings() {
    cfg.big = !!P("nativeBig");
    cfg.hold = num("hold", 2, 30);
    cfg.titleSz = num("natTitle", 12, 20);
    cfg.bodySz = num("natBody", 11, 18);
    cfg.szS = num("natIcon", 16, 32);
    cfg.szB = num("natIconBig", 24, 56);
    cfg.titleFixed = !!hexColor(P("natTitleColor"));
    cfg.bodyFixed = !!hexColor(P("natBodyColor"));
    cfg.nameFixed = !!hexColor(P("natNameColor"));
    cfg.titleC = hexColor(P("natTitleColor")) || white();
    cfg.bodyC = hexColor(P("natBodyColor")) || Q(white(), "colorWithAlphaComponent:", 0.7);
    cfg.nameC = hexColor(P("natNameColor"));
    cfg.adapt = P("adaptText") !== false;
    cfg.glass = P("glassBg") !== false;
    cfg.shade = num("glassShade", 0, 80) / 100;         // 底色层浓度（0 = 不要底色，纯玻璃）
    cfg.snow = P("snow") !== false;
    cfg.snowN = num("snowRate", 6, 60);
    cfg.snowV = num("snowSpeed", 16, 120);              // pt/s：越小越"飘"，越大越"砸"
    cfg.orb = P("siriOrb") === true;                    // Siri 玻璃球样式（独立开关）
    cfg.orbGlow = num("orbGlow", 0, 100) / 100;
    cfg.banner = P("liquidBanner") === true;             // 1.19：液态玻璃横幅（默认关）
    cfg.bannerHold = num("bannerHold", 2, 12);           // 横幅自己的停留时长
    cfg.nowText = String(P("nowText") || "").trim() || DEF.nowText;
    say(`设置:${cfg.big ? " 展开为大号," : ""} 文字自适应 ${cfg.adapt ? "开" : "关"}, 玻璃背景 ${cfg.glass ? "开" : "关"}${cfg.glass ? `(底色 ${f0(cfg.shade * 100)}%)` : ""}, ` +
        `玻璃球 ${cfg.orb ? "开(辉光 " + f0(cfg.orbGlow * 100) + "%)" : "关"}, ` +
        (cfg.banner ? `横幅 开(${f0(cfg.bannerHold)} 秒), ` : "") +
        `雪花 ${cfg.snow ? "开 " + cfg.snowN + " 片, " + f0(cfg.snowV) + "pt/s" : "关"}, 显示 ${cfg.hold} 秒, 标题 ${cfg.titleSz}, 正文 ${cfg.bodySz}, ` +
        `图标 ${cfg.szS} / ${cfg.szB}, 名称颜色 ${cfg.nameC ? "固定" : "取图标主色"}`);
}
const scale = device.scale || 3;

// ---------------------------------------------------------------- the island (is a live activity open large?)
let islandView = null, islandBig = false, islandTold = "";
function findIsland() {
    if (islandView) {
        if (Q(islandView, "window")) return true;
        say("灵动岛视图已离开窗口，重新查找");
        islandView = null;
    }
    const t0 = now();
    for (const n of ["SBSystemApertureContainerView", "SAUIElementView"]) {
        let vs = [];
        try { vs = list(views(n)); } catch (e) {}
        for (const v of vs) {
            const w = Q(v, "window");
            if (!w || !cname(w).includes("Aperture")) continue;
            islandView = v;
            say(`在 ${cname(w)} 里找到 ${n} (${f0((now() - t0) * 1000)} ms)`);
            return true;
        }
    }
    say(`没有找到灵动岛视图 (${f0((now() - t0) * 1000)} ms)`);
    return false;
}
let islandR = [0, 0, 0, 0];
function islandRect() {
    let r = null;
    if (findIsland()) r = Q(islandView, "convertRect:toView:", Q(islandView, "bounds"), null);
    if (!Array.isArray(r)) r = [0, 0, 0, 0];
    islandR = r;
    let kind;
    if (r[2] < 60 || r[3] < 28) { kind = "empty"; islandBig = false; }
    else if (r[3] > 44) { kind = "expanded"; islandBig = true; }
    else if (r[2] > 140) { kind = "compact"; islandBig = false; }
    else { kind = "idle"; islandBig = false; }
    if (kind !== islandTold) { islandTold = kind; say(`灵动岛状态 ${kind}: ${r.map(f0).join(",")}`); }
}

// ---------------------------------------------------------------- banners (records)
// One record per banner on screen: p (presentable), dest, view (hidden), pv, look (platter), icon, shadow / bg (what
// the platter had), bid, t0, restored, released.
let recs = [];
let owner = null;                          // the presentable the element shows (null: test or none)
let iconSrc = null;                        // its NCBadgedIconView (null: the app icon)
let hasDidDisappear = false;
let releasedAt = 0;

function recFor(p) { if (!p) return null; for (const r of recs) if (same(r.p, p)) return r; return null; }
function isOwner(p) { return same(owner, p); }

function findIn(v, k, d = 0) {
    if (!v || !k || d > 8) return null;
    if (Q(v, "isKindOfClass:", k) === true) return v;
    for (const s of list(Q(v, "subviews"))) { const f = findIn(s, k, d + 1); if (f) return f; }
    return null;
}

// the name's colour in the small element: SpringBoard's own dominant colour of the icon, made readable on black
const accentCache = {};
function accentFor(bid, root) {
    if (!bid) return white();
    let c = accentCache[bid];
    if (!c && root) {
        const iv = findIn(root, K("NCBadgedIconView"));
        const d = str(Q(Q(iv, "dominantColor"), "description")) || "";
        // "UIExtendedSRGBColorSpace 0.2 0.4 0.6 1" / "UIExtendedGrayColorSpace 0.5 1"
        const nums = d.split(" ").filter(w => /^-?\d*\.?\d+(e-?\d+)?$/i.test(w)).map(Number);
        let r = 0, g = 0, b = 0, ok = true;
        if (nums.length >= 3 && d.includes("RGB")) [r, g, b] = nums;
        else if (nums.length >= 1 && d.includes("Gray")) r = g = b = nums[0];
        else ok = false;
        if (ok) {                          // not ok: the icon is not drawn yet, asked again next time
            [r, g, b] = [r, g, b].map(x => Math.max(0, Math.min(1, x)));
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx > 0 ? (mx - mn) / mx : 0;
            if (sat >= 0.15) {
                if (mx < 0.75) { const k = 0.8 / Math.max(mx, 0.05); [r, g, b] = [r, g, b].map(x => Math.min(1, x * k)); }
                c = [r, g, b];
            } else c = [];
            accentCache[bid] = c;
        }
    }
    return c && c.length === 3 ? rgb(c[0], c[1], c[2], 1) : white();
}

// ---------------------------------------------------------------- the system banner
function controllerOf(p) { return Q(p, "notificationViewController") || Q(p, "viewController") || p; }
function viewOf(vc) { const v = Q(vc, "viewIfLoaded"); return v || (has(vc, "viewIfLoaded") ? Q(vc, "view") : null); }

function stockHide(r) {                    // alpha 0, its shadow and background away (an alpha alone leaves the blur)
    Q(r.view, "setAlpha:", 0);
    if (r.pv) Q(r.pv, "setAlpha:", 0);
    if (r.look) {
        if (has(r.look, "setHasShadow:")) { if (r.shadow === undefined) r.shadow = Q(r.look, "hasShadow"); Q(r.look, "setHasShadow:", false); }
        if (has(r.look, "setBackgroundHidden:")) { if (r.bg === undefined) r.bg = Q(r.look, "isBackgroundHidden"); Q(r.look, "setBackgroundHidden:", true); }
    }
}
function stockRestore(r, why) {
    if (!r || r.restored) return;
    r.restored = true;
    Q(r.view, "setAlpha:", 1);
    if (r.pv) Q(r.pv, "setAlpha:", 1);
    if (r.look && r.shadow != null) Q(r.look, "setHasShadow:", !!r.shadow);
    if (r.look && r.bg != null) Q(r.look, "setBackgroundHidden:", !!r.bg);
    say(`横幅 ${r.bid || "-"} 恢复正常 (${why})`);
}
function dropRec(r) { recs = recs.filter(x => x !== r); }

function dismissOwnerBanner() {
    const r = recFor(owner), dest = r && r.dest;
    if (!has(dest, "_dismissPresentedBannerAnimated:reason:forceIfSticky:")) { say("无法收起横幅（没有对应方法）"); return; }
    const cur = Q(dest, "presentedPresentable");
    if (cur && !same(cur, owner)) { say("当前横幅不是我们显示的那条，不收起"); return; }
    if (T(dest, "_dismissPresentedBannerAnimated:reason:forceIfSticky:", true, DISMISS_TIMER, false) !== FAIL) say("横幅已放行");
}

// does SpringBoard give the banner its alpha back (its own transition)? Hidden again at once
const WATCH_AT = [0.05, 0.15, 0.35, 0.7, 1.2];
function stockWatch(r, n) {
    if (r.restored || !recs.includes(r)) return;
    const t = now() - r.t0;
    for (const k of ["view", "pv"]) {
        const v = r[k];
        if (!v) continue;
        const al = Q(v, "alpha");
        if (typeof al === "number" && al > 0.01) {
            Q(v, "setAlpha:", 0);
            say(`横幅 ${r.bid || "-"}: ${f2(t)} 秒时 ${k} 的透明度又变成 ${f2(al)}，再次隐藏`);
        }
    }
    if (n + 1 < WATCH_AT.length) after(WATCH_AT[n + 1] - WATCH_AT[n], () => stockWatch(r, n + 1));
}

// after the hook: the request, the platter, the colour, the island; then the element
function bannerRead(r, vc, land, hookMs) {
    const t0 = now(), p = r.p, view = r.view;
    let req = Q(p, "notificationRequest") || Q(vc, "notificationRequest");
    const content = Q(req, "content");
    const bid = str(Q(req, "sectionIdentifier"));
    const appName = str(Q(content, "header")), title = str(Q(content, "title")), sub = str(Q(content, "subtitle"));
    let msg = str(Q(content, "message"));
    if (sub) msg = msg ? `${sub} · ${msg}` : sub;
    if (bid) r.bid = bid;
    islandRect();
    // 灵动岛被实时活动（音乐等）撑成大号时，系统会把通知横幅直接 dismissOverlays 掉（通知就丢了），所以照样用自己的元素接管；
    // 只有自己的元素刚收起 0.4 秒内（收起动画还没走完）、灵动岛还没缩回去时，才保留系统横幅
    const justGone = islandBig && !nat.assert && natGoneAgo() <= 0.4;
    const liveBig = islandBig && !nat.assert && !justGone;
    if (liveBig) say(`横幅 ${bid || "-"}: 灵动岛被实时活动占用（大号），仍用元素接管`);
    if (view && !land && !justGone) {
        r.look = findIn(view, K("NCNotificationShortLookView")) || findIn(view, K("PLPlatterView"));
        r.icon = findIn(view, K("NCBadgedIconView"));
        stockHide(r);
    }
    const accent = land || justGone ? null : (cfg.nameC || accentFor(bid, view));
    say(`横幅 ${bid || "-"}: 标题 ${title ? title.length : 0} 字, 正文 ${msg ? msg.length : 0} 字, ` +
        `${land ? "横屏: 保留, " : ""}在 hook 内隐藏耗时 ${f0(hookMs)} ms, 读取耗时 ${f0((now() - t0) * 1000)} ms`);
    if (justGone) { say(`横幅 ${bid || "-"}: 上一个元素刚收起，保留系统横幅`); stockRestore(r, "刚收起"); return; }
    if (land || !view) return;
    recs.push(r);
    stockWatch(r, 0);
    let name = title || appName;
    if (!name && bid) name = str(Q(Q(Q(K("SBApplicationController"), "sharedInstance"), "applicationWithBundleIdentifier:", bid), "displayName"));
    if (releasedAt > 0) { say(`横幅 ${bid || "-"} 在上一条放行后 ${f2(now() - releasedAt)} 秒到达`); releasedAt = 0; }
    owner = p;
    iconSrc = r.icon || null;
    natNotify(p, name, bid, msg || (title ? appName : null), accent);
    after(1.2, () => natRelease(p, "1.2 秒时"));
}

// 长按后重新弹出的横幅：隐藏它的视图，并盯一会儿防止 SpringBoard 的出场动画把透明度又改回去
function hideBannerForLongLook(p, vc) {
    const view = viewOf(vc), pv = viewOf(p);
    const at = [0.05, 0.15, 0.35, 0.7, 1.2, 1.8];
    function hideAgain(n) {
        for (const v of [view, pv]) {
            if (!v) continue;
            const al = Q(v, "alpha");
            if (typeof al === "number" && al > 0.01) Q(v, "setAlpha:", 0);
        }
        if (n < at.length) after(at[n], () => hideAgain(n + 1));
    }
    hideAgain(0);
}

// in the hook (SpringBoard waits for it): only what hides the banner. Everything else after it
function bannerWillAppear(dest, p) {
    nat.dest = dest;
    if (nat.passThrough && now() < nat.passThrough) {   // 长按后重新弹出的横幅：留着但隐藏，只让长按卡片动画出现
        nat.passThrough = 0;
        say("横幅放行（长按展开系统通知）");
        if (nat.wantLongLook) {
            nat.wantLongLook = false;
            const vc = controllerOf(p);
            nat.passVC = vc;
            hideBannerForLongLook(p, vc);
            after(0.25, () => natPresentLongLook(vc));
        }
        return;
    }
    const t0 = now(), vc = controllerOf(p), view = viewOf(vc), pv = viewOf(p);
    let land = false;
    if (view) {
        const b = Q(Q(view, "window"), "bounds");
        land = Array.isArray(b) && b[2] > b[3];
        if (!land) { Q(view, "setAlpha:", 0); if (pv && !same(pv, view)) Q(pv, "setAlpha:", 0); }
    }
    const r = { p, t0, dest, view };
    if (view && pv && !land && !same(pv, view)) r.pv = pv;
    const hookMs = (now() - t0) * 1000;
    after(0.02, () => bannerRead(r, vc, land, hookMs));
}
function bannerDidAppear(p) {
    after(0.02, () => {
        const r = recFor(p);
        if (!r || r.restored) return;
        const al = Q(r.view, "alpha");
        if (typeof al === "number" && al > 0.01) { stockHide(r); say(`横幅 ${r.bid || "-"}: 出现回调时透明度 ${f2(al)}，再次隐藏`); }
        natRelease(p, "横幅出现时");
    });
}
function bannerWillDisappear(p, reason) {
    const why = str(reason) || "-";
    after(0.02, () => {
        const r = recFor(p), own = isOwner(p);
        say(`横幅 ${(r && r.bid) || "-"} 消失: ${why}${own ? "" : "（不是元素对应的横幅）"}`);
        if (own && r && r.released) owner = null;               // let go by us: the element stays
        else if (own) { natBannerGone(p, "消失"); owner = null; }
        if (!hasDidDisappear && r) after(0.8, () => { stockRestore(r, "gone"); dropRec(r); });
    });
}
function bannerDidDisappear(p) {
    after(0.02, () => { const r = recFor(p); if (!r) return; stockRestore(r, "gone"); dropRec(r); });
}
function longLookWillPresent() {                                // pulled down: the real notification, as it is
    after(0.02, () => {
        const r = recFor(owner);
        say("长按下拉: 显示系统横幅");
        nat.sawLongLook = true;
        if (nat.longPressing) {                        // 长按触发的卡片：卡片出现这一刻再收起灵动岛元素
            nat.longPressing = false;
            say("长按: 卡片已出现，收起灵动岛元素");
            nativeHide("长按展开");
            owner = null;
            return;
        }
        if (r) stockRestore(r, "long look");
        if (owner) { natBannerGone(owner, "长按下拉"); owner = null; }
    });
}

// ---------------------------------------------------------------- the element of the island
// Layout modes: 0 inactive, 1 minimal, 2 compact, 3 expanded, -1 gone.
const nat = {
    el: null, assert: null, alert: null, alertBlk: null, alertAssert: null, trail: null, trailText: null, trailC: null,
    lastMode: -1, lead: null, iconS: null, iconB: null, keep: null, gen: 0, owner: null, bid: null, openAt: 0, goneAt: 0,
    lastAt: 0, src: null, badge: null, badgeHost: null, av: null, avS: null, avB: null, avRound: 0, avView: null,
    holdUntil: 0, last: null, reason: null, reasonsLogged: false,
    host: null, registering: false, reopens: 0, reopening: false, retries: 0,
    dest: null, passThrough: 0, wantLongLook: false, sawLongLook: false, passVC: null, longPressing: false,
    secLen: 0,                                     // 1.17：正文长度，用来估展开高度（雪的积雪线按它算）
};
const fmtW = [0, 0, 0];

function natText(t, f, col, lines) {
    const p = M(alloc("SBUISystemApertureTextContentProvider"), "initWithText:style:font:textColor:", t, 0, f, col);
    if (p && lines !== 1) Q(p, "setNumberOfLines:", lines);
    return p;
}
function natImage(img) {
    const a = alloc("SBUISystemApertureImageContentProvider");
    return img ? M(a, "initWithImage:", img) : M(a, "initWithSystemImageName:", "bell.fill");
}
function natSet(o, sel, v) { if (v && T(o, sel, v) === FAIL) say(`${cname(o)} 没有 ${sel}`); }
// 插件自己加的角标视图：元素收起时必须摘掉。1.12 及以前只 setHidden，不 removeFromSuperview，
// providedView 被复用/替换后它就留在系统视图上（截图上浮在右下角的微信图标），下一个元素再叠一个新的。
function natBadgeDrop() {
    const b = nat.badge;
    nat.badge = null;
    nat.badgeHost = null;
    nat.avView = null;
    if (!b) return;
    try { Q(b, "setHidden:", true); } catch (e) {}
    try { Q(b, "removeFromSuperview"); } catch (e) {}
}
function natGoneAgo() { return nat.goneAt > 0 ? now() - nat.goneAt : 1e9; }
function natMode() { const m = Q(nat.el, "layoutMode"); return typeof m === "number" ? m : -9; }

// the provider's own swap (the system's text change, animated), else setText:
function natSwapText(p, t, c) {
    if (!p) return "none";
    if (c && T(p, "swapInText:textColor:", t, c) !== FAIL) return "swap";
    Q(p, "setText:", t);
    return "set";
}
// the trailing side: the name (its colour) when small, the time text in grey when large
function natTrailFor(m, tell) {
    if (!nat.trail || !nat.trailText) return;
    const how = natSwapText(nat.trail, m === 3 ? cfg.nowText : nat.trailText, m === 3 ? curNowC() : curNameC(nat.trailC));
    if (tell) say(`右侧${m === 3 ? "时间" : "名称"} (模式 ${m}, ${how})`);
}

function natAlertOff(why) {
    const a = nat.alertAssert;
    nat.alert = nat.alertBlk = nat.alertAssert = null;
    // 失效的是宿主返回的布局偏好断言（SAUIPreferredLayoutModeAssertion）；偏好对象本身没有 invalidateWithReason:
    if (a && a !== true && T(a, "invalidateWithReason:", why) === FAIL) Q(a, "invalidate");
}
function nativeHide(why) {
    const a = nat.assert, el = nat.el;
    snowStop(why);                         // 1.14：雪花随通知结束而停
    orbHide(why);                          // 1.15：玻璃球光晕一起收
    // 1.19：横幅模式下横幅是用户看到的那一条 —— 用户动作（点击/上滑/长按）要立刻跟着走，
    // 到点收起由横幅自己的时长决定，不用跟着元素走。
    if (cfg.banner && /^(点击|长按|上滑|全部|插件关闭)/.test(String(why || ""))) { try { lbxHideAll(why); } catch (e) {} }
    natBadgeDrop();                        // 角标是插件加的，不能留在系统的 leading 视图上
    natAlertOff(why);
    nat.assert = nat.owner = nat.bid = nat.host = null;
    nat.gen++;
    if (!a) { glassRestore(); return; }    // 本来就没有元素：不用等动画
    nat.goneAt = now();
    glassCollapse(nat.gen);                // 1.14：收起动画期间先留着玻璃，0.46 秒后才还原底色
    Q(a, "invalidateWithReason:", why);
    say(`元素已移除 (${why}, 已显示 ${f1(nat.goneAt - nat.openAt)} 秒)`);
    after(1.5, () => { if (nat.el === el && !nat.assert) { nat.el = null; nat.keep = null; } });
}
// the element goes, with its (hidden) banner: SpringBoard then shows its next banner at once
function natEnd(why) {
    const own = nat.owner;
    nativeHide(why);
    if (own && isOwner(own)) dismissOwnerBanner();
}

// ---------------------------------------------------------------- 自适应文字颜色（随背景明暗）
// 元素背景是系统的 Liquid Glass；按灵动岛后面的画面亮度实时切换文字颜色：背景亮 -> 深色字，背景暗 -> 浅色字。
// 用户在设置里指定了颜色的项保持用户设置；不改文字内容、不动左侧图标。
const adaptState = { dark: null, applied: null, L: null, tried: 0, lastAt: 0, waits: 0 };
function black(a) { const c = Q(K("UIColor"), "blackColor"); return !c ? null : (a >= 1 ? c : Q(c, "colorWithAlphaComponent:", a)); }
// adaptState.dark 的语义是「背景暗」。三态：
//   文字自适应关 -> 用户默认（白字/灰字），一个字都不改；
//   自适应开 + 背景暗 -> 浅色字（默认白）；
//   自适应开 + 背景亮 -> 深色字（黑，带透明度）。
// 1.12 及以前这里写成 `isDarkBg() ? 黑 : 白`，与语义相反，而且关掉自适应后仍会返回黑字：
// 截图里白字压在浅灰底上、关自适应字也不变白，都是这个原因。
function isDarkBg() { return cfg.adapt && adaptState.dark === true; }
function curTitleC() { return (!cfg.adapt || cfg.titleFixed || isDarkBg()) ? cfg.titleC : (black(0.92) || cfg.titleC); }
function curBodyC() { return (!cfg.adapt || cfg.bodyFixed || isDarkBg()) ? cfg.bodyC : (black(0.62) || cfg.bodyC); }
function curNameC(accent) { if (cfg.nameFixed) return cfg.nameC; return (!cfg.adapt || isDarkBg()) ? (accent || white()) : (black(0.85) || white()); }
function curNowC() { return (!cfg.adapt || isDarkBg()) ? grey() : (black(0.45) || grey()); }

// 灵动岛那一块的屏幕快照（UIScreen 私有方法；取不到就退回 UIScreen.snapshot）
function screenSnapshotImage(rect) {
    try {
        const s = Q(K("UIScreen"), "mainScreen");
        if (!s) return null;
        let img = null;
        try { if (has(s, "_snapshotExcludingWindows:withRect:")) img = Q(s, "_snapshotExcludingWindows:withRect:", [], rect); } catch (e) {}
        if (img && has(img, "CGImage")) return img;
        try { if (has(s, "snapshot")) img = Q(s, "snapshot"); } catch (e2) {}
        if (img && has(img, "CGImage")) return img;
    } catch (e) {}
    return null;
}
// 快照的平均亮度 0..1：CIImage -> CIAreaAverage -> CIContext 渲染到 4 字节 -> NSMutableData.description 的 "<rrggbbaa>"
function averageLuminance(img) {
    try {
        const cg = Q(img, "CGImage");
        if (!cg) return null;
        const CI = K("CIImage"), F = K("CIFilter"), CTX = K("CIContext"), V = K("CIVector"), Data = K("NSMutableData");
        if (!CI || !F || !CTX || !V || !Data) return null;
        const ci = Q(CI, "imageWithCGImage:", cg);
        if (!ci) return null;
        let ext = Q(ci, "extent");
        if (!Array.isArray(ext) || !(ext[2] >= 1) || !(ext[3] >= 1)) ext = [0, 0, 1, 1];
        const f = Q(F, "filterWithName:", "CIAreaAverage");
        if (!f) return null;
        Q(f, "setValue:forKey:", ci, "inputImage");
        Q(f, "setValue:forKey:", Q(V, "vectorWithX:Y:Z:W:", ext[0], ext[1], ext[2], ext[3]), "inputExtent");
        const out = Q(f, "outputImage"), ctx = Q(CTX, "context"), buf = Q(Data, "dataWithLength:", 4);
        if (!out || !ctx || !buf) return null;
        Q(ctx, "render:toBitmap:rowBytes:bounds:format:colorSpace:", out, Q(buf, "mutableBytes"), 4, [0, 0, 1, 1], 24, null);
        const d = str(Q(buf, "description")) || "";
        const m = d.match(/<([0-9a-fA-F]{8})>/);
        if (!m) return null;
        const r = parseInt(m[1].slice(0, 2), 16) / 255, g = parseInt(m[1].slice(2, 4), 16) / 255, b = parseInt(m[1].slice(4, 6), 16) / 255;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    } catch (e) { return null; }
}
// 颜色对象（UIColor）的亮度：解析 description 里的分量（"UIExtendedSRGBColorSpace r g b a" / "UIExtendedGrayColorSpace w a"）
function luminanceOfColor(c) {
    try {
        const d = str(Q(c, "description")) || "";
        const nums = d.split(" ").filter(w => /^-?\d*\.?\d+(e-?\d+)?$/i.test(w)).map(Number);
        let r, g, b;
        if (nums.length >= 3 && /RGB/i.test(d)) { r = nums[0]; g = nums[1]; b = nums[2]; }
        else if (nums.length >= 1 && /Gray/i.test(d)) { r = g = b = nums[0]; }
        else return null;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    } catch (e) { return null; }
}
function findTextColorView(v, d) {
    if (!v || d > 6) return null;
    try {
        if (has(v, "textColor")) { const tc = Q(v, "textColor"); if (tc) return v; }
        for (const s of list(Q(v, "subviews"))) { const f = findTextColorView(s, d + 1); if (f) return f; }
    } catch (e) {}
    return null;
}
// 状态栏文字颜色：白字 = 背景暗，黑字 = 背景亮（灵动岛在状态栏区域，正好代表它背后的明暗）
function statusBarProbe() {
    try {
        const wins = list(Q(app(), "windows"));
        for (const w of wins) {
            const cn = cname(w);
            if (!cn || cn.indexOf("StatusBar") < 0) continue;
            const v = findTextColorView(w, 0);
            if (!v) continue;
            const L = luminanceOfColor(Q(v, "textColor"));
            if (L === null || L === undefined) continue;
            return { dark: L > 0.5, L: L };
        }
    } catch (e) {}
    return null;
}
// 取背景明暗：先快照（如果系统还有），再状态栏文字颜色。dark 一律表示「背景暗」。
function probeBackdrop() {
    const img = screenSnapshotImage(islandR);
    if (img) {
        const L = averageLuminance(img);
        if (L !== null && L !== undefined) return { dark: L < 0.5, L: L, src: "快照" };   // 快照亮 -> 背景亮
    }
    const sb = statusBarProbe();
    if (sb) return { dark: sb.dark, L: sb.L, src: "状态栏" };
    return null;
}
function adaptColors(force) {
    if (!cfg.adapt || !nat.assert) return;
    const t = now();
    if (!force && t - adaptState.lastAt < 1.2) return;
    adaptState.lastAt = t;
    islandRect();
    const bd = probeBackdrop();
    if (!bd) { if (adaptState.tried++ < 2) say("自适应: 取不到屏幕快照也读不到状态栏文字颜色，保持默认颜色"); return; }
    adaptState.L = bd.L;
    const dark = bd.dark;
    if (dark !== adaptState.dark) {
        adaptState.dark = dark;
        say(`自适应: 背景${bd.src === "快照" ? "亮度" : "（按状态栏文字亮度）"} ${f2(bd.L)}（${bd.src}）-> ${dark ? "背景暗，用浅色字" : "背景亮，用深色字"}`);
        glassTintUpdate();
    }
    const m = natMode();
    if (m < 1) {
        // 元素还没显示出来（模式 0）：稍后再试，最多等 6 次
        if (force && adaptState.waits++ < 6) after(0.3, () => { if (nat.assert) adaptColors(true); });
        return;
    }
    if (adaptState.applied === dark) return;
    adaptState.applied = dark;
    adaptState.waits = 0;
    const k = nat.keep, last = nat.last || {};
    if (m === 3) {
        if (k && k.prim) natSwapText(k.prim, last.primT || "", curTitleC());
        if (k && k.sec) natSwapText(k.sec, last.secT || " ", curBodyC());
        natSwapText(nat.trail, cfg.nowText, curNowC());
    } else {
        natSwapText(nat.trail, nat.trailText, curNameC(nat.trailC));
    }
}

// ---------------------------------------------------------------- Liquid Glass 背景
// 1.11：真机 1.10 的层级（展开 412x96）里没有类名带 Background/Backdrop/Platter 的视图：
//   SBSystemApertureContainerView
//     UIView 440x106
//     UIView 412x96
//       _SBSystemApertureContainerViewScalingContentView 412x96
//         _SBSystemApertureContainerViewRotatingContentView 412x96
//           UIView 412x96
//             SAUIElementView 412x96
//             UIImageView 427x311
//       _SBSystemApertureContentBorderView 412x96
// 黑色来自容器链路里不透明的底色/图层底色（以及灵动岛窗口本身的不透明底）。所以整棵子树按底色清：
const glassState = { applied: null, scrim: null, scrimKey: "", edge: null, effect: null, style: -1, dumped: false, tried: 0, last: "",
                     bg: [], lbg: [], hid: [], op: [], restoreAt: 0 };
function shortColor(c) { try { const s = String(c); return s.length > 44 ? s.slice(0, 44) : s; } catch (e) { return "?"; } }
function isClearColor(c) {
    if (!c) return true;
    try {
        const s = String(c);
        const m = s.match(/([0-9]*\.?[0-9]+)\s*>?\s*$/);
        if (m) return !(parseFloat(m[1]) > 0.01);
        return /clear/i.test(s);
    } catch (e) { return false; }
}
function apertureWindows() {
    const out = [];
    try {
        for (const w of list(Q(app(), "windows"))) {
            if (/Aperture/i.test(cname(w) || "")) out.push(w);
        }
    } catch (e) {}
    if (!out.length && islandView) { const w = Q(islandView, "window"); if (w) out.push(w); }
    return out;
}
function treeDetail(v, d, out) {
    if (!v || d > 9 || out.length > 140) return;
    try {
        const b = Q(v, "bounds") || [0, 0, 0, 0];
        const bg = Q(v, "backgroundColor");
        const lbg = Q(Q(v, "layer"), "backgroundColor");
        const al = Q(v, "alpha");
        out.push("  ".repeat(d) + (cname(v) || "?") + " " + f0(b[2]) + "x" + f0(b[3]) +
            (Q(v, "isHidden") ? " H" : "") + (typeof al === "number" && al < 0.99 ? " a=" + f1(al) : "") +
            (bg && !isClearColor(bg) ? " bg=" + shortColor(bg) : "") +
            (lbg && !isClearColor(lbg) ? " lbg=" + shortColor(lbg) : ""));
        for (const s of list(Q(v, "subviews"))) treeDetail(s, d + 1, out);
    } catch (e) {}
}
function dumpGlassDiag() {
    try {
        const ws = [];
        for (const w of list(Q(app(), "windows"))) {
            const f = Q(w, "frame") || [0, 0, 0, 0];
            ws.push((cname(w) || "?") + " " + f0(f[0]) + "," + f0(f[1]) + " " + f0(f[2]) + "x" + f0(f[3]) +
                (Q(w, "isHidden") ? " H" : "") + (Q(w, "isOpaque") ? " 不透明" : "") +
                " bg=" + shortColor(Q(w, "backgroundColor")) +
                " lbg=" + shortColor(Q(Q(w, "layer"), "backgroundColor")));
        }
        say("玻璃诊断: 窗口 " + ws.join(" | "));
    } catch (e) { say("玻璃诊断: 窗口列表失败 " + e); }
    try {
        for (const w of apertureWindows()) {
            const lines = [];
            treeDetail(w, 0, lines);
            say("玻璃诊断: " + cname(w) + " 层级 " + lines.join(" | "));
        }
    } catch (e) { say("玻璃诊断: 层级失败 " + e); }
}
// 圆角：清底之前先把胶囊本体的圆角量出来（真机展开 412x96 的那个黑底 UIView 411x95 把形状画在自己的 layer 上，
// 底一清形状就没了）；量不到就按高度的一半（胶囊）。玻璃层与底色层都用这个半径，R 角就回来了。
function glassRadiusNear(b) {
    let r = 0;
    function walk(v, d) {
        if (!v || d > 9) return;
        try {
            if (!same(v, glassState.applied) && !same(v, glassState.scrim)) {
                const vb = Q(v, "bounds") || [0, 0, 0, 0];
                if (vb[2] >= b[2] * 0.9 && vb[3] >= b[3] * 0.9 && vb[2] <= b[2] * 1.35) {
                    const cr = Q(Q(v, "layer"), "cornerRadius");
                    if (typeof cr === "number" && cr > r) r = cr;
                }
            }
            for (const s of list(Q(v, "subviews"))) walk(s, d + 1);
        } catch (e) {}
    }
    for (const w of apertureWindows()) walk(w, 0);
    return r;
}
function glassCornerRadius(b) {
    const h = b[3] > 1 ? b[3] : 0;
    if (!(h > 0)) return 0;
    const r = glassRadiusNear(b);
    return r >= h * 0.25 ? r : h / 2;
}
function glassRound(v, radius) {
    if (!v) return;
    try {
        const l = Q(v, "layer"), r = radius > 0 ? radius : 0;
        Q(l, "setCornerRadius:", r);
        Q(l, "setMasksToBounds:", r > 0);
        Q(v, "setClipsToBounds:", r > 0);
    } catch (e) {}
}
// 玻璃视图：1.14 起先试 clear 档（style 1，几乎不散射，只留薄折射），取不到才用 regular(0)。
// 不再给 effect 设 tintColor：底色由独立的 scrim 视图负责，玻璃自己染色会变成「毛玻璃」。
function makeGlassEffect() {
    const G = K("UIGlassEffect");
    if (!G) return null;
    // style: 1 = clear（通透）, 0 = regular（磨砂）。两个都试，取到哪个记哪个
    for (const st of [1, 0]) {
        const e = T(G, "effectWithStyle:", st);
        if (e !== FAIL && e) { glassState.style = st; return e; }
    }
    const e2 = T(M(M(G, "alloc"), "init"), "self");
    if (e2 !== FAIL && e2) { glassState.style = -1; return e2; }
    const e3 = M(M(G, "alloc"), "init");
    if (e3) glassState.style = -1;
    return e3 || null;
}
function makeGlassView(frame, radius) {
    try {
        const VE = K("UIVisualEffectView");
        if (!K("UIGlassEffect") || !VE) return null;
        const eff = makeGlassEffect();
        if (!eff) return null;
        const v = M(M(VE, "alloc"), "initWithEffect:", eff);
        if (!v) return null;
        glassState.effect = eff;
        Q(v, "setFrame:", frame);
        Q(v, "setAutoresizingMask:", 1 | 2 | 8 | 16);
        Q(v, "setUserInteractionEnabled:", false);
        glassRound(v, radius);
        return v;
    } catch (e) { return null; }
}
// 玻璃边缘的一道亮线：系统的 Liquid Glass 边缘有高光，没有它整块玻璃看着就是糊的
function glassEdgeColor() {
    return Q(white(), "colorWithAlphaComponent:", 0.28);
}
function applyGlassEdge(v, radius) {
    if (!v) return;
    try {
        const l = Q(v, "layer");
        if (!l) return;
        Q(l, "setBorderWidth:", 0.75);
        // 1.16：CGColor 由 UIColor 拥有，必须让 UIColor 一起活着（裸指针会被 JSC 回收，见文件头 1.16）
        Q(l, "setBorderColor:", inkCg("glassEdge", glassEdgeColor));
        Q(l, "setCornerRadius:", radius > 0 ? radius : 0);
        Q(l, "setMasksToBounds:", radius > 0);
        Q(v, "setClipsToBounds:", radius > 0);
    } catch (e) {}
}
function hideCurtains(v, d, hit) {
    if (!v || d > 9) return;
    try {
        const cn = cname(v) || "";
        if (/Curtain|GainMap/i.test(cn) && Q(v, "isHidden") !== true) {
            glassState.hid.push({ v, h: Q(v, "isHidden") === true });
            Q(v, "setHidden:", true);
            hit(1);
        }
        for (const s of list(Q(v, "subviews"))) hideCurtains(s, d + 1, hit);
    } catch (e) {}
}
// 底色层颜色：跟「文字颜色的明暗」走，绝不同色相撞。
//   文字自适应开且背景亮 -> 深色字，所以要浅底（白 0.62）；
//   文字自适应开背景暗 / 文字自适应关（默认白字）-> 深底（黑 0.45）。
function textIsDark() {
    if (cfg.titleFixed) return luminanceOfColor(cfg.titleC) !== null && luminanceOfColor(cfg.titleC) < 0.5;
    return cfg.adapt && adaptState.dark === true;
}
function glassScrimLight() { return textIsDark(); }
// 底色层浓度由设置 glassShade 决定（默认 35%）。原来是写死的 0.45 / 0.62，颜色压得太重，玻璃看起来就是磨砂。
// 0 就是完全不要底色（只有玻璃），文字能不能看清由文字自适应负责。
function glassScrimColor() {
    const a = cfg.shade;
    if (!(a > 0.01)) return null;
    return glassScrimLight() ? Q(white(), "colorWithAlphaComponent:", a) : black(a);
}
function glassScrimSay(light) {
    say("玻璃: 底色层 " + (light ? "浅色（配深色字）" : "深色（配浅色字）"));
}
// 自适应检测到背景明暗变化时调用：更新底色层的颜色（1.14 起不再改 effect 的 tintColor）
function glassTintUpdate() {
    if (!cfg.glass || !glassState.scrim) return;
    const key = glassScrimLight() ? "light" : "dark";
    if (key === glassState.scrimKey) return;
    glassState.scrimKey = key;
    Q(glassState.scrim, "setBackgroundColor:", glassScrimColor());
    glassScrimSay(key === "light");
}
function applyGlass(g) {
    if (!cfg.glass || g !== nat.gen || !nat.assert) return;
    if (!findIsland()) { if (glassState.tried++ < 2) say("玻璃: 没找到灵动岛容器视图"); return; }
    if (!glassState.dumped) { glassState.dumped = true; dumpGlassDiag(); }
    const wins = apertureWindows();
    let cleared = 0, layerN = 0, hid = 0, opaqueN = 0;
    const notes = [];
    function clearIn(v, d) {
        if (!v || d > 9) return;
        if (same(v, glassState.applied) || same(v, glassState.scrim)) return;   // 自己的玻璃和底色层不动
        try {
            const cn = cname(v) || "";
            if (/Curtain|GainMap/i.test(cn) && Q(v, "isHidden") !== true) {
                glassState.hid.push({ v, h: Q(v, "isHidden") === true });
                Q(v, "setHidden:", true);
                hid++; if (notes.length < 10) notes.push("隐 " + cn);
            }
            const bg = Q(v, "backgroundColor");
            if (bg && !isClearColor(bg)) {
                glassState.bg.push({ v, c: bg });
                Q(v, "setBackgroundColor:", null);
                cleared++; if (notes.length < 10) notes.push("底 " + cn + " " + shortColor(bg));
            }
            const layer = Q(v, "layer");
            const lbg = layer ? Q(layer, "backgroundColor") : null;
            if (lbg && !isClearColor(lbg)) {
                glassState.lbg.push({ v, c: lbg });
                Q(layer, "setBackgroundColor:", null);
                layerN++;
            }
            for (const s of list(Q(v, "subviews"))) clearIn(s, d + 1);
        } catch (e) {}
    }
    for (const w of wins) {
        try {
            if (Q(w, "isOpaque") === true) {
                glassState.op.push({ v: w, o: true });
                Q(w, "setOpaque:", false);
                opaqueN++; notes.push("窗口不透明→透明 " + cname(w));
            }
        } catch (e) {}
        clearIn(w, 0);
    }
    // 其它窗口里只藏 Curtain / GainMap（只看顶部区域的小窗口）
    try {
        for (const w of list(Q(app(), "windows"))) {
            let isA = false;
            for (const x of wins) if (same(x, w)) { isA = true; break; }
            if (isA) continue;
            const f = Q(w, "frame") || [0, 0, 0, 0];
            if (f[1] > 120 || f[3] > 400) continue;
            hideCurtains(w, 0, (n) => { hid += n; });
        }
    } catch (e) {}
    const b = Q(islandView, "bounds") || [0, 0, 0, 0];
    const radius = glassCornerRadius(b);            // 胶囊半径：玻璃层与底色层共用，R 角由它们负责
    let gv = glassState.applied;
    try { if (gv && !Q(gv, "superview")) gv = null; } catch (e) { gv = null; }
    if (!gv) {
        gv = makeGlassView([0, 0, b[2], b[3]], radius);
        if (gv) { Q(islandView, "insertSubview:atIndex:", gv, 0); glassState.applied = gv; }
    } else {
        Q(gv, "setFrame:", [0, 0, b[2], b[3]]);
        glassRound(gv, radius);
    }
    if (gv) {
        // clear 档本身没有边缘处理就只是一块透明玻璃，补一道高光边；别的档不要边框
        try { if (glassState.style === 1) applyGlassEdge(gv, radius); else Q(Q(gv, "layer"), "setBorderWidth:", 0); } catch (e) {}
    }
    if (gv) {
        let sc = glassState.scrim;
        try { if (sc && !Q(sc, "superview")) sc = null; } catch (e) { sc = null; }
        if (!sc) {
            sc = M(alloc("UIView"), "init");
            if (sc) {
                Q(sc, "setFrame:", [0, 0, b[2], b[3]]);
                Q(sc, "setAutoresizingMask:", 1 | 2 | 8 | 16);
                Q(sc, "setUserInteractionEnabled:", false);
                glassRound(sc, radius);
                Q(islandView, "insertSubview:atIndex:", sc, 1);
                glassState.scrim = sc;
                glassState.scrimKey = "";
            }
        } else {
            Q(sc, "setFrame:", [0, 0, b[2], b[3]]);
            glassRound(sc, radius);
        }
        if (sc) {
            const key = (glassScrimLight() ? "light" : "dark") + ":" + f2(cfg.shade);
            if (glassState.scrimKey !== key) {
                glassState.scrimKey = key;
                Q(sc, "setBackgroundColor:", glassScrimColor());   // 1.14: 不再把底色写进 effect.tintColor
                glassScrimSay(key.startsWith("light"));
            }
        }
    }
    const summary = "清底 " + cleared + " 图层底 " + layerN + " 隐藏 " + hid + " 窗口 " + opaqueN +
        " 玻璃 " + (gv ? "已插入" + (glassState.style === 1 ? "(通透)" : glassState.style === 0 ? "(标准)" : "") : "无") +
        " " + f0(b[2]) + "x" + f0(b[3]) + " 圆角 " + f1(radius) + " 底色 " + f0(cfg.shade * 100) + "%";
    if (summary !== glassState.last) {
        glassState.last = summary;
        say("玻璃: " + summary + (notes.length ? " [" + notes.slice(0, 8).join("; ") + "]" : "") + (gv ? "" : "（UIGlassEffect / UIVisualEffectView 不可用）"));
    }
}
// 元素收起：把清掉的底色、隐藏的视图、窗口不透明改回去，并移除玻璃视图
function glassRestore() {
    glassState.restoreAt = 0;
    snowStop("元素收起");
    if (glassState.scrim) { try { Q(glassState.scrim, "removeFromSuperview"); } catch (e) {} glassState.scrim = null; glassState.scrimKey = ""; }
    glassState.effect = null;
    if (glassState.applied) { try { Q(glassState.applied, "removeFromSuperview"); } catch (e) {} glassState.applied = null; }
    for (const r of glassState.bg) { try { Q(r.v, "setBackgroundColor:", r.c); } catch (e) {} }
    for (const r of glassState.lbg) { try { Q(Q(r.v, "layer"), "setBackgroundColor:", r.c); } catch (e) {} }
    for (const r of glassState.hid) { try { Q(r.v, "setHidden:", !!r.h); } catch (e) {} }
    for (const r of glassState.op) { try { Q(r.v, "setOpaque:", !!r.o); } catch (e) {} }
    glassState.bg = []; glassState.lbg = []; glassState.hid = []; glassState.op = []; glassState.last = "";
}
// 1.14：元素收起时系统还要放 0.4 秒左右的收起动画（412x96 -> 125x37 -> idle）。这一段如果立刻还原底色，
// 动画里的就是那块纯黑胶囊（用户看到的「收回去的一瞬间又变黑」）。所以收起时先只把玻璃与底色层跟着缩到新
// bounds（圆角收到 min(r, h/2)），等动画结束再真正还原。期间又来新通知（gen 变了）就不还原，直接接着用。
// 1.15：0.46 秒不够 —— 真机 1.14 视频里收尾还留一点点黑（系统是两段动画：412x96 -> 125x37 -> idle，
// 整个过程约 0.6 秒）。改成每 0.08 秒跟着容器 bounds 缩一次（两段都跟得上），一直跟到胶囊回到 idle 尺寸
// 或超时才还原。
const COLLAPSE_S = 0.8;
function glassShrink(v, b) {
    if (!v) return;
    const h = b[3] > 1 ? b[3] : 0;
    const r = Math.min(h / 2, h > 0 ? h / 2 : 0);
    try {
        Q(v, "setFrame:", [0, 0, b[2], b[3]]);
        glassRound(v, r);
        if (glassState.style === 1) applyGlassEdge(v, r); else Q(Q(v, "layer"), "setBorderWidth:", 0);
    } catch (e) {}
}
function glassFollow(gen, t0, n) {
    if (gen !== nat.gen) return;                      // 期间来了新通知：玻璃留给它用
    if (!findIsland()) { glassRestore(); return; }
    const b = Q(islandView, "bounds") || [0, 0, 0, 0];
    glassShrink(glassState.applied, b);
    glassShrink(glassState.scrim, b);
    const idle = b[3] > 0 && b[3] < 44;               // 收到 idle 胶囊尺寸了
    // 用「跟了几帧」判断结束（0.08 秒一帧），不看墙钟：after 的抖动不会让它提前或永远不走
    if ((idle && n >= 2) || n >= 8) {
        glassFadeOut();                                // 先淡出再还原：避免"透明玻璃 -> 黑胶囊"的硬切
        after(0.22, () => {
            if (gen !== nat.gen) return;
            glassRestore();
            say(`玻璃: 收起动画结束（跟随 ${f0((n + 1) * 80)} ms，胶囊 ${f0(b[2])}x${f0(b[3])}），底色已还原`);
        });
        return;
    }
    after(0.08, () => glassFollow(gen, t0, n + 1));
}
// 收起末尾：玻璃与底色层 0.2 秒淡出（CA 负责），随后才真正 removeFromSuperview / 还原底色
function glassFadeOut() {
    try {
        const A = K("CABasicAnimation");
        if (!A) return;
        for (const v of [glassState.applied, glassState.scrim]) {
            if (!v) continue;
            const fade = Q(A, "animationWithKeyPath:", "opacity");
            if (!fade) continue;
            Q(fade, "setFromValue:", 1);
            Q(fade, "setToValue:", 0);
            Q(fade, "setDuration:", 0.2);
            Q(fade, "setRemovedOnCompletion:", false);
            Q(fade, "setFillMode:", "forwards");
            Q(Q(v, "layer"), "addAnimation:forKey:", fade, "collapseFade");
        }
    } catch (e) {}
}
function glassCollapse(gen) {
    if (!cfg.glass || !glassState.applied) { glassRestore(); return; }
    if (!findIsland()) { glassRestore(); return; }
    const b = Q(islandView, "bounds") || [0, 0, 0, 0];
    glassShrink(glassState.applied, b);
    glassShrink(glassState.scrim, b);
    glassState.restoreAt = now();
    say(`玻璃: 收起动画中保持玻璃 ${f0(b[2])}x${f0(b[3])}，跟着胶囊缩小（最多 ${f1(COLLAPSE_S)} 秒）`);
    glassFollow(gen, now(), 0);
}

// ---------------------------------------------------------------- 雪花（1.15 重做）
// 参考图（用户 1.15 给的两张）：灵动岛胶囊里面在下雪 —— 白色小圆点，大小混杂（1.2-4.6pt），带一点点柔光，
// 密集铺满整条胶囊，落在底部的就停住。没有六角星、没有分支、雪不出胶囊边界。
//
// 关键约束（来自 jinsb/Script.m 与 TweakRT.m）：脚本跑在独立串行队列 rl.tweak，每条发给 SpringBoard 的消息都要过
// 一次主线程（约 1ms）。所以这里一帧都不改坐标：每片只发几条消息（建 layer、给 path、加 CA 动画），之后全部由
// render server 按屏幕刷新率自己插值。轨迹用 CAKeyframeAnimation(position) 4 点折线，自转/闪烁用 basic animation。
//
// 1.15 结构：
//   snowHost()      一个不吃触摸的 UIWindow（level = Aperture + 1），整窗透明
//   snowMask()      同窗口里一个 CAShapeLayer 当 mask —— 胶囊形状（半径跟玻璃一致），雪被裁在灵动岛里
//   snowStart(g)    按 islandR（展开 412x96 / idle 125x37，都会重新量）铺雪，全部在胶囊内部
const snowState = { win: null, view: null, mask: null, gen: 0, layers: [], paths: null, rect: null, timer: 0, seq: null };

// 1.16（真机 1.15 崩溃：SpringBoard 在 setFillColor: 里挂掉，见文件头 1.16 段）
// CGColor / CGPath 都是「跟着某个 Objective-C 对象活」的裸指针：UIColor 一被释放，它的 CGColor 就是野指针；
// UIBezierPath 一被释放，它的 CGPath 同样是野指针。
//
// 而 jinsb 的远端调用（Bridge.m rl_call_from_local）对不属于 alloc/new/copy 家族的返回值会 CFAutorelease，
// 也就是「这条消息返回的 UIColor / UIBezierPath 是临时的」。1.14 之所以没事，是因为它把
// `setFillColor:` 紧贴着 `Q(snowColor(1),"CGColor")` 写：中间没有别的消息，指针取出来就当场用掉了。
// 1.15 为了做柔光把颜色存成变量、又为了缓存把 CGPath 单独存了起来 —— 结果指针跨过了后面几条
// setBounds:/setAnchorPoint:/setPath:（每条都要过一次 SpringBoard 主线程，pump 的 autorelease pool 会
// 在那里排空），等到 setFillColor: 真正发出去时，"core" 指向的 UIColor 早已被释放。
// SpringBoard 于是对着已释放的内存 CFRetain，崩溃就直接发生在我们发的那条 setFillColor: 里。
//
// 1.16 起：所有要活过一条消息的颜色 / 路径，都把「拥有者」一起留着（inkCache / snowPaths）。
// 本地 proxy 只要还活着，就给远端对象压着一份引用，指针就一直有效。
const inkCache = {};
// 同 key 的颜色只建一次，UIColor 与它的 CGColor 一起长期持有
function ink(key, make) {
    let e = inkCache[key];
    if (e) return e;
    let ui = null;
    try { ui = make(); } catch (e2) { ui = null; }
    if (!ui) return null;
    const cg = Q(ui, "CGColor");
    if (!cg) return null;
    e = inkCache[key] = { ui, cg };
    return e;
}
function inkCg(key, make) { const e = ink(key, make); return e ? e.cg : null; }

function snowColor(a) { return Q(white(), "colorWithAlphaComponent:", a); }
// 一颗雪：白色小圆点 + shadow 做柔光（参考图里就是这种"亮一点、边缘糊一点"的点）。
// iOS 的 CAGradientLayer 只有线性渐变，径向渐变在 iOS 上不可用，所以不用渐变层；
// CAShapeLayer + shadowPath/shadowRadius 一次建成，模糊由 render server 缓存，后面零开销。
const snowPaths = {};
// 只缓存 UIBezierPath 本身；CGPath 每次用之前现取。CGPath 也是 -[UIBezierPath CGPath] 的 autorelease 结果，
// 存起来跨消息用同样会悬空 —— 现取现用才是安全的（这也是 1.14 一直没出事的原因）。
function snowPath(size) {
    const key = f1(size);
    if (snowPaths[key]) return snowPaths[key];
    const P = K("UIBezierPath");
    if (!P) return null;
    const bp = Q(P, "bezierPathWithOvalInRect:", [0, 0, size, size]);
    if (!bp) return null;
    snowPaths[key] = bp;
    return bp;
}
function snowDot(size, alpha) {
    const L = K("CAShapeLayer");
    if (!L) return null;
    const l = M(M(L, "alloc"), "init");
    if (!l) return null;
    const bp = snowPath(size);
    if (!bp) return null;
    const path = Q(bp, "CGPath");                          // 紧接着就用，不跨消息
    if (!path) return null;
    const core = inkCg("snow", () => snowColor(0.94));     // 复用一颗长期持有的 CGColor
    Q(l, "setPath:", path);
    Q(l, "setFillColor:", core);
    Q(l, "setStrokeColor:", null);
    Q(l, "setBounds:", [0, 0, size, size]);
    Q(l, "setAnchorPoint:", [0.5, 0.5]);
    Q(l, "setContentsScale:", scale);
    Q(l, "setOpacity:", alpha);
    // 柔光：半径约等于自身直径，亮度跟着尺寸走（大的更亮）。给了 shadowPath，render server 不必逐帧从
    // alpha 通道反推形状，一百多片一起飘也不会拖慢 SpringBoard。
    Q(l, "setShadowColor:", core);
    Q(l, "setShadowOpacity:", Math.min(0.9, 0.42 + size * 0.10));
    Q(l, "setShadowRadius:", size * 0.75);
    Q(l, "setShadowOffset:", [0, 0]);
    Q(l, "setShadowPath:", path);
    return l;
}
// 一片雪：随机大小/亮度/横向起点。halt 为真时落到胶囊底部就停住（积雪），否则到点循环重来。
function snowOne(host, box, halt, speed) {
    const rnd = Math.random;
    const big = rnd() < 0.22;
    const size = big ? 2.9 + rnd() * 1.7 : 1.15 + rnd() * 1.85;   // 1.15-4.6pt：远处是细碎的点，近处稍大
    const alpha = (big ? 0.62 : 0.34) + rnd() * 0.34;
    const l = snowDot(size, Math.min(0.98, alpha));
    if (!l) return null;
    const x0 = box.x + rnd() * box.w;
    const y0 = box.y - size - rnd() * 10;
    const drift = (rnd() - 0.5) * Math.max(6, box.w * 0.10);
    const sway = (rnd() - 0.5) * Math.max(3, box.w * 0.05);
    // 1.17：积雪线按「展开后」的高度算，而不是此刻量到的矮盒子 —— 否则雪会堆在胶囊半空
    const bottom = box.y + Math.max(box.h, box.fullH || box.h);
    const yEnd = halt ? bottom - size * 0.5 - rnd() * Math.min(10, bottom - box.y) * 0.12
                      : bottom + 2;                            // 非积雪的落到胶囊底就够：下面的被遮罩裁掉，不画
    const dist = Math.max(10, yEnd - y0);
    const v = speed * (0.72 + rnd() * 0.62);                       // 每片速度略有差别，落下来的节奏才不齐
    const dur = Math.max(0.6, dist / v);
    const pts = [
        [x0, y0],
        [x0 + drift * 0.35 + sway, y0 + dist * 0.36],
        [x0 + drift * 0.74 + sway * 0.55, y0 + dist * 0.70],
        [x0 + drift, yEnd],
    ];
    if (!snowFall(l, pts, dur, (rnd() < 0.5 ? 1 : -1) * (10 + rnd() * 26), halt)) return null;
    Q(Q(host, "layer"), "addSublayer:", l);
    snowState.layers.push(l);
    return l;
}
// 下落：4 点折线（带横向摆动）；halt 时不重复、停在末端（积雪），否则无限循环
function snowFall(l, pts, dur, spin, halt) {
    const A = K("CABasicAnimation"), KF = K("CAKeyframeAnimation"), NSV = K("NSValue"), TF = K("CAMediaTimingFunction");
    if (!KF || !NSV) return false;
    const vals = [];
    for (const p of pts) { const v = Q(NSV, "valueWithCGPoint:", p); if (v) vals.push(v); }
    if (vals.length < 2) return false;
    const kf = Q(KF, "animationWithKeyPath:", "position");
    if (!kf) return false;
    Q(kf, "setValues:", vals);
    Q(kf, "setKeyTimes:", vals.map((_, i) => i / (vals.length - 1)));
    Q(kf, "setDuration:", dur);
    if (TF) Q(kf, "setTimingFunction:", Q(TF, "functionWithName:", "linear"));
    if (halt) { Q(kf, "setRemovedOnCompletion:", false); Q(kf, "setFillMode:", "forwards"); }
    else Q(kf, "setRepeatCount:", 1e9);
    Q(l, "addAnimation:forKey:", kf, "fall");
    // 极轻微的旋转：圆点本身看不出来，但能让那点柔光有"飘"的感觉；大片的转得多一点
    if (spin && A) {
        const rot = Q(A, "animationWithKeyPath:", "transform.rotation.z");
        if (rot) {
            Q(rot, "setFromValue:", 0);
            Q(rot, "setToValue:", spin / 57.3);
            Q(rot, "setDuration:", Math.max(1.2, dur * 0.5));
            if (TF) Q(rot, "setTimingFunction:", Q(TF, "functionWithName:", "linear"));
            if (halt) { Q(rot, "setRemovedOnCompletion:", false); Q(rot, "setFillMode:", "forwards"); }
            else Q(rot, "setRepeatCount:", 1e9);
            Q(l, "addAnimation:forKey:", rot, "spin");
        }
    }
    return true;
}
function snowScene() {
    let scene = null;
    try {
        const iw = islandView ? Q(islandView, "window") : null;
        if (iw) scene = Q(iw, "windowScene");
        if (!scene) { const m = Q(app(), "windowSceneManager"); if (m) scene = Q(m, "activeDisplayWindowScene"); }
        if (!scene) for (const w of list(Q(app(), "windows"))) { const s = Q(w, "windowScene"); if (s) { scene = s; break; } }
    } catch (e) {}
    return scene;
}
// 雪花层的宿主窗口：盖在灵动岛上面（level 取 Aperture 窗口 + 1），不吃触摸，整窗透明
function snowHost() {
    if (snowState.view) {
        try { if (Q(snowState.view, "window")) return snowState.view; } catch (e) {}
        snowState.view = null; snowState.win = null; snowState.mask = null;
    }
    const scene = snowScene();
    if (!scene) { say("雪花: 没有 windowScene，跳过"); return null; }
    const W = K("UIWindow"), VC = K("UIViewController");
    if (!W || !VC) return null;
    let lvl = null;
    try {
        for (const w of list(Q(app(), "windows"))) {
            if (!/Aperture/i.test(cname(w) || "")) continue;
            const l = Q(w, "windowLevel");
            if (typeof l === "number" && (lvl === null || l > lvl)) lvl = l;
        }
    } catch (e) {}
    const useLvl = (lvl === null ? 1000 : lvl) + 1;
    let win = null;
    try { win = M(alloc("UIWindow"), "initWithWindowScene:", scene); } catch (e) {}
    if (!win) { say("雪花: 建窗口失败"); return null; }
    Q(win, "setWindowLevel:", useLvl);
    Q(win, "setOpaque:", false);
    Q(win, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    Q(win, "setUserInteractionEnabled:", false);
    const vc = M(alloc("UIViewController"), "init");
    if (vc) Q(win, "setRootViewController:", vc);
    const v = vc ? Q(vc, "view") : null;
    if (!v) { say("雪花: 没有视图"); return null; }
    Q(v, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    const b = Q(Q(K("UIScreen"), "mainScreen"), "bounds") || [0, 0, device.width || 440, device.height || 956];
    Q(v, "setFrame:", b);
    Q(Q(v, "layer"), "setMasksToBounds:", false);
    Q(win, "setHidden:", false);
    snowState.win = win;
    snowState.view = v;
    say(`雪花: 窗口已建 ${f0(b[2])}x${f0(b[3])} 层级 ${f0(useLvl)}`);
    return v;
}
// 胶囊遮罩：把雪裁在灵动岛这一块（1.15 起雪只出现在灵动岛内，不再铺满屏幕）
// 1.17：遮罩按「展开后」的矩形铺（box.fullH），不再按此刻量到的矮盒子 —— 不然雪落到胶囊下半截就被裁掉了，
// 看上去像停在半空。遮罩矩形只比真实胶囊高、不会更矮，所以雪不会外溢。
function snowMaskUpdate(host, box) {
    const C = K("CAShapeLayer"), P = K("UIBezierPath");
    if (!C || !P) return;
    const h = Math.max(box.h, box.fullH || box.h);
    const rb = [box.x, box.y, box.w, h];
    const r = Math.max(4, h / 2);                           // 胶囊：半径就是半高（展开 48、idle 18.5）
    let m = snowState.mask;
    if (!m) {
        m = M(M(C, "alloc"), "init");
        if (!m) return;
        Q(m, "setFillColor:", inkCg("mask", () => white()));  // 白色单例的 CGColor，活到进程结束
        Q(Q(host, "layer"), "setMask:", m);
        snowState.mask = m;
    }
    const bp = Q(P, "bezierPathWithRoundedRect:cornerRadius:", rb, r);
    const cg = bp ? Q(bp, "CGPath") : null;
    if (cg) Q(m, "setPath:", cg);                            // bp 还在作用域里，CGPath 此刻一定有效
    snowState.maskPath = bp || snowState.maskPath;           // 留一份拥有者：路径被 CALayer 复制，这里只是双保险
    Q(m, "setFrame:", Q(Q(host, "layer"), "bounds") || [0, 0, rb[2], rb[3]]);
}
// 一块可以下雪的区域（就是灵动岛自己的矩形；读不到就按 iPhone 常规位置兜底）
// 1.17：除了「现在这一刻量到的」尺寸，还给出 fullH —— 这条通知**完全展开**时胶囊会有多高。
//   原因：snowStart 是在元素刚注册时调的，那会儿系统还在 idle/紧凑档（盒子只有 18-37pt 高），
//   可元素随后会长到 96pt 左右。积雪的落点如果按当时的矮盒子算，就会停在胶囊「半空」——
//   正是用户图一里雪堆在中间那条线、而不是图二那样贴着底部的原因。
//   fullH = max(量到的, 现在装的字 + 上下留白估出来的展开高度, 机型基准 96)。
const ISLAND_INNER = { top: 18, bottom: 16, avatar: 36 };
let lastFullH = 96;
function snowBox() {
    islandRect();
    const r = islandR;
    const W = device.width || 440;
    let box = null;
    if (Array.isArray(r) && r[2] > 40 && r[3] > 18) box = { x: r[0], y: r[1], w: r[2], h: r[3], idle: r[3] < 44 };
    else box = { x: W / 2 - 62, y: 11, w: 124, h: 37, idle: true };
    // 展开高度：字越大、正文越长，胶囊越高；量到的比算出来的高就用量到的
    let need = 0;
    if (nat && nat.keep && nat.keep.prim) {
        const titleH = cfg.titleSz * 1.22;
        const len = nat.secLen || 0;
        const bodyLines = Math.max(1, Math.min(4, len <= 18 ? 1 : len <= 46 ? 2 : 3));
        const bodyH = cfg.bodySz * 1.20 * bodyLines;
        need = ISLAND_INNER.top + Math.max(ISLAND_INNER.avatar, titleH + 3 + bodyH) + ISLAND_INNER.bottom;
    }
    const base = 96;                                   // 17 Pro Max / 15 Pro 这类机型的展开高度基准
    const fullH = Math.max(box.h, need, base);
    if (nat && nat.assert) lastFullH = fullH;
    box.fullH = fullH;
    box.fullW = Math.max(box.w, Math.min(412, W - 28));
    return box;
}
// 一片片错开生成：每批 5 片，批间 0.05 秒（每片约 8 条消息，展开动画期间不会卡）
function snowBatch(g, host, box, left, speed, t0) {
    if (g !== snowState.gen) return;
    const n = Math.min(5, left);
    for (let i = 0; i < n; i++) snowOne(host, box, Math.random() < 0.26, speed);
    if (left > n) after(0.05, () => snowBatch(g, host, box, left - n, speed, t0));
    else say(`雪花: ${snowState.layers.length} 片落在灵动岛内（${f1(now() - t0)} 秒建完，之后交给系统动画）`);
}
// 持续补雪：胶囊里一直有雪在飘（不是一次性铺满就没了）。每 0.30 秒补 1-2 片，
// 数量按 snowRate 算出来，老的落到底自然停住，被遮罩裁掉，不占显示。
function snowTick(g, host, box, perTick, speed) {
    if (g !== snowState.gen || !nat.assert) return;
    // 灵动岛尺寸变了（展开 <-> compact）：重新量一次遮罩与活动区域
    const b2 = snowBox();
    if (b2.x !== box.x || b2.y !== box.y || b2.w !== box.w || b2.h !== box.h) {
        box = b2;
        snowMaskUpdate(host, box);
        say(`雪花: 灵动岛变了 ${f0(box.w)}x${f0(box.h)}，雪区域跟着调整`);
    }
    const n = perTick + (Math.random() < (perTick % 1) ? 1 : 0);
    for (let i = 0; i < n; i++) snowOne(host, box, Math.random() < 0.24, speed);
    // 太老的层清掉（只留活着的），避免越积越多
    if (snowState.layers.length > 160) {
        const drop = snowState.layers.splice(0, snowState.layers.length - 160);
        for (const l of drop) { try { Q(l, "removeFromSuperlayer"); } catch (e) {} }
    }
    snowState.timer = 0;
    after(0.30, () => snowTick(g, host, box, perTick, speed));
}
// 1.17：连续通知时把雪重开一场。snowStart 里的 `snowState.gen === g && layers.length` 会挡掉「同一条通知重复调」，
// 但换了通知（新 g）必须真的重铺：旧层的动画还挂着、位置停在上一场，留着就会和新雪叠在一起。
function snowRestart(g) {
    if (!cfg.snow) return;
    if (!nat.assert) return;
    if (snowState.gen === g && snowState.layers && snowState.layers.length) return;
    const old = snowState.layers || [];
    snowState.layers = [];
    for (const l of old) { try { Q(l, "removeFromSuperlayer"); } catch (e) {} }
    snowState.gen = 0;
    snowState.maskPath = null;
    snowState.rect = null;
    after(0.08, () => { if (g === nat.gen && nat.assert) snowStart(g); });
}
function snowStart(g) {
    if (!cfg.snow) return;
    if (!nat.assert) return;
    if (snowState.gen === g && snowState.layers.length) return;   // 这一条通知已经在下雪了
    const box = snowBox();
    const host = snowHost();
    if (!host) return;
    // 1.17：上一场可能还留着 opacity=0 的淡出动画（snowStop 加的 fade 是 fillMode=forwards），
    // 不清掉的话即使窗口显示出来也是全透明 —— 这就是「第二条通知不下雪」的另一半原因。
    try { Q(Q(host, "layer"), "removeAnimationForKey:", "fade"); } catch (e) {}
    Q(host, "setAlpha:", 1);
    try { if (snowState.win) Q(snowState.win, "setHidden:", false); } catch (e) {}
    if (!snowState.win || Q(snowState.win, "isHidden") === true) { say("雪花: 窗口没能显示，跳过"); return; }
    snowMaskUpdate(host, box);
    snowState.gen = g;
    snowState.rect = box;
    const total = cfg.snowN;                                        // 初铺的片数
    const speed = cfg.snowV;                                        // pt/s
    say(`雪花: 开始 ${total} 片，落在灵动岛内 ${f0(box.w)}x${f0(box.h)}（展开高 ${f0(box.fullH)}，顶部 y=${f0(box.y)}，速度 ${f0(speed)}pt/s）`);
    snowBatch(g, host, box, total, speed, now());
    // 之后持续补：snowRate 片/秒 -> 每 0.3 秒 perTick 片
    const perTick = Math.max(0.4, total / 6);
    after(0.28, () => snowTick(g, host, box, perTick, speed));
}
function snowStop(why) {
    const st = snowState;
    if (!st || !st.view) return;
    const ls = st.layers || [];
    st.layers = [];
    st.gen = 0;
    st.paths = null;
    st.rect = null;
    if (!ls.length) {
        // 1.17：没有层也要把淡出动画清掉，否则下一场雪会被这条 forwards 动画压成全透明
        try { Q(Q(st.view, "layer"), "removeAnimationForKey:", "fade"); } catch (e) {}
        try { Q(Q(st.view, "layer"), "setMask:", null); } catch (e) {}   // 1.18：遮罩也一起摘掉
        st.mask = null; st.maskPath = null;
        try { Q(st.view, "setAlpha:", 1); } catch (e) {}
        try { if (st.win) Q(st.win, "setHidden:", true); } catch (e) {}
        return;
    }
    say(`雪花: 停止（${why}，${ls.length} 片淡出）`);
    try {
        const A = K("CABasicAnimation"), v = st.view;
        const fade = A ? Q(A, "animationWithKeyPath:", "opacity") : null;
        if (fade) {
            Q(fade, "setFromValue:", 1);
            Q(fade, "setToValue:", 0);
            Q(fade, "setDuration:", 0.35);
            Q(fade, "setRemovedOnCompletion:", false);
            Q(fade, "setFillMode:", "forwards");
            Q(Q(v, "layer"), "addAnimation:forKey:", fade, "fade");
        }
    } catch (e) {}
    after(0.45, () => {
        // 1.19：上一代雪片无论如何都要摘掉 —— 原来这里先 `return` 掉整段，新的一场雪在 0.45 秒内
        // 起来时（连续通知最常见）上一代就永远留在渲染树里，下一场把窗口 alpha 调回 1 时它们又冒出来。
        for (const l of ls) { try { Q(l, "removeFromSuperlayer"); } catch (e) {} }
        if (snowState.layers.length || snowState.gen) return;    // 期间又开了新的一场：窗口/遮罩/alpha 交给它
        // 1.18：遮罩本身也是一个 CAShapeLayer，一直挂在宿主 layer 的 mask 上。
        // 只把雪片摘掉、遮罩留着的话，它仍然会按最后一条 path 留在渲染树里 —— 收起之后那块
        // 胶囊形状的遮罩还在，视觉上就是"雪停了但还有个东西罩着"。这里连它一起摘掉，下一场重新建。
        try { Q(Q(snowState.view, "layer"), "setMask:", null); } catch (e) {}
        snowState.mask = null;
        snowState.maskPath = null;
        snowState.rect = null;
        try { Q(snowState.view, "setAlpha:", 1); } catch (e) {}
        try { Q(Q(snowState.view, "layer"), "removeAnimationForKey:", "fade"); } catch (e) {}
        try { if (snowState.win) Q(snowState.win, "setHidden:", true); } catch (e) {}
    });
}

// ---------------------------------------------------------------- 液态玻璃横幅（1.19，独立开关 liquidBanner）
// 需求（真机 1.18 反馈）：
//   * 从灵动岛**无缝融合**展开成大圆角胶囊横幅（起点就是灵动岛本身，没有缝、没有跳）
//   * 通透黑色液态玻璃：不是毛玻璃糊一层，而是能看见背后内容的暗玻璃
//   * 顶部深、底部浅的渐变
//   * 边缘真实折射（外圈极细高光 + 内圈暗边，光从上方打下来）
//   * 动画丝滑有弹性，且**随时可被手势打断**
//   * 点按直达 App / 聊天窗口，"查看全文"只是提示；上滑关闭
//   * 新通知按到达顺序排队，不堆叠
//
// 为什么自建窗口：系统元素的展开高度由 SpringBoard 布局规格卡在 ~96pt，且内容是系统给的，
// 做不出渐变与折射。所以横幅是自己的 UIWindow（层级 Aperture + 2）；而系统元素在横幅模式下
// **不再展开为大号**（natPresent 里 startBig = cfg.big && !cfg.banner），只留一个 idle 尺寸的岛，
// 藏在横幅起点下面 —— 否则系统那张 412x96 的胶囊会在横幅上沿露出来一条。
//
// 结构（每一层都只有一个作用，改哪一层都不会牵连别的层）：
//   window  只盖住"卡片 + 6pt 余量"那块区域，自己接触摸（1.17 是全屏窗口并把触摸交给元素，
//           可元素被 alpha 0 之后 UIKit 的 hitTest 直接跳过它，手势根本收不到）
//     host  = rootViewController.view，撑满窗口
//       card  唯一被动画的层（transform.scale + position + cornerRadius），投影也挂在它的 layer 上
//         glass  UIGlassEffect(clear) 通透玻璃，clipsToBounds 把内容裁在胶囊里
//         veil   三层不同透明度的黑：0-46% 0.62 / 46-78% 0.40 / 78-100% 0.24（顶部深、底部浅）
//         rimL   0.9pt 半白描边（外圈高光，光从上方来）
//         rimD   0.6pt 半黑暗描边（内圈折射）
//         图标 / 标题（单行）/ 正文（最多两行）/ "查看全文 ›"
//
// 四个要点：
//   1) 无缝：卡片的起点是「灵动岛中心 + 与岛同高的同一个胶囊」（scale = 岛高 / 卡片高），用
//      CASpringAnimation 把 transform.scale / position / cornerRadius 三条一起插值 —— 视觉上是
//      同一块玻璃在长大。用高度而不是宽度对齐：灵动岛宽 125、卡片宽 412，按宽度对齐只有 0.30 太扁，
//      按高度对齐是 0.42-0.56，横向摊开的量正好是「岛张开成胶囊」那一下。
//   2) 渐变：不用 CAGradientLayer（setColors: 要 CGColor 数组，桥接层对数组元素拿不到 CFTypeRef，
//      渲染时会对非 CGColor 对象发消息而崩），用三层 view 叠出来；底下有模糊，接缝看不出来。
//   3) 值要装箱：CA 的 fromValue:/toValue: 是 id，直接传 [x,y,w,h] 会被桥接层当成 NSArray，
//      到 render server 那边 `-[__NSArrayI CGRectValue]` 就是 unrecognized selector。CGRect/CGPoint
//      一律先 NSValue 装好（1.17 那版这里是裸数组，是个隐患）。
//   4) 打断：动画全在 CA 上，脚本一帧都不刷；手势只 hook touchesBegan / touchesEnded /
//      touchesCancelled（一次触摸各一次），不碰每帧的 touchesMoved，所以不拖累主线程。
//
// 触摸（与系统一致）：点按 → 通知自己的默认动作（能直接进对应聊天窗口），退化为打开 App；
// 按住 >0.45 秒再松手 → 系统长按卡片（可回复）；上滑 >24pt → 立刻收起。
const LBX = {
    win: null, view: null, card: null, gen: 0,
    queue: [], data: null,
    glass: null, veil: [], rimL: null, rimD: null,
    icon: null, title: null, body: null, more: null,
    size: [0, 0], shownAt: 0, live: false,
    touch: { y0: 0, x0: 0, t0: 0, down: false },
};
const LBX_PAD_X = 16, LBX_PAD_TOP = 14, LBX_PAD_BOTTOM = 14, LBX_ICON = 38, LBX_ICON_GAP = 12;
const LBX_PAD_EDGE = 6;                       // 窗口比卡片大一圈：留给外面那层很淡的投影
const LBX_RADIUS_MAX = 44;                    // 胶囊半径上限（两行高度时正好是 h/2）

// 文本高度：离屏 UILabel 当量尺（JS 字符串是原始值、没有 .call，不能直接对它发消息）
let lbxRulerCache = null;
function lbxRuler() {
    if (lbxRulerCache) return lbxRulerCache;
    const L = K("UILabel");
    if (!L) return null;
    let l = null;
    try { l = M(M(L, "alloc"), "init"); } catch (e) {}
    if (!l) return null;
    Q(l, "setNumberOfLines:", 0);
    Q(l, "setLineBreakMode:", 0);
    lbxRulerCache = l;
    return l;
}
function lbxTextH(s, f, w, maxLines) {
    if (!s) return 0;
    const l = lbxRuler();
    const n = maxLines || 0;
    if (l && f) {
        try {
            Q(l, "setFont:", f);
            Q(l, "setText:", s);
            const r = Q(l, "textRectForBounds:limitedToNumberOfLines:", [0, 0, w, 4096], n);
            if (Array.isArray(r) && r[3] > 0) return Math.ceil(r[3]);
        } catch (e) {}
    }
    // 量不出来就按字宽估：中文 1 em、ASCII 0.55 em
    let em = 0;
    try { for (const ch of String(s)) em += ch.charCodeAt(0) > 0x2e80 ? 1 : 0.55; } catch (e) { em = String(s).length; }
    const cw = (cfg.bodySz || 13) * 1.0;
    const per = Math.max(4, w / Math.max(6, cw));
    let lines = Math.max(1, Math.ceil(em / per));
    if (n > 0 && lines > n) lines = n;
    return Math.ceil(lines * Math.max(10, (cfg.bodySz || 13) * 1.34));
}
// 一条横幅：图标 / 标题 / 正文（最多两行）三者取高 + 上下留白
function lbxMeasure(w, title, body) {
    const tf = font(cfg.titleSz + 1, true);
    const bf = font(cfg.bodySz, false);
    const tx = LBX_PAD_X + LBX_ICON + LBX_ICON_GAP;
    const tw = w - tx - LBX_PAD_X;
    const ttw = Math.max(90, tw - 66);                        // 标题让出右上角"查看全文"
    let tH = lbxTextH(title, tf, ttw, 1) || Math.ceil((cfg.titleSz + 1) * 1.34);
    let bH = 0;
    if (body) bH = lbxTextH(body, bf, tw, 2) || Math.ceil(cfg.bodySz * 1.34);
    tH = Math.min(tH, Math.ceil((cfg.titleSz + 1) * 1.45));   // 标题恒一行
    bH = Math.min(bH, Math.ceil(cfg.bodySz * 1.45 * 2));      // 正文最多两行
    const text = tH + (body ? 3 + bH : 0);
    const inner = Math.max(LBX_ICON, text);
    return Math.ceil(LBX_PAD_TOP + inner + LBX_PAD_BOTTOM);
}
function lbxWidth() {
    const W = device.width || 440;
    return Math.min(W - 24, 412);
}
// 灵动岛本身那一块（横幅的起点，也是"无缝"的关键）
function lbxIsland() {
    islandRect();
    const r = islandR, W = device.width || 440;
    if (Array.isArray(r) && r[2] > 40 && r[3] > 18) return [r[0], r[1], r[2], r[3]];
    return [Math.round(W / 2 - 62), 11, 124, 37];
}
// 目标矩形：宽度与灵动岛展开一致，纵向从灵动岛顶开始往下长（起点/终点共用同一个顶边 → 无缝）
function lbxRect(w, h) {
    const W = device.width || 440;
    const isl = lbxIsland();
    return [Math.round((W - w) / 2), Math.round(isl[1]), w, Math.round(h)];
}
// 宿主窗口：只盖住"卡片 + 余量"那块区域（不是全屏），并且**自己接触摸**
function lbxHost(w, h) {
    const r = lbxRect(w, h);
    const frame = [r[0] - LBX_PAD_EDGE, r[1] - LBX_PAD_EDGE, w + LBX_PAD_EDGE * 2, h + LBX_PAD_EDGE * 2];
    if (LBX.win && LBX.view) {
        try { Q(LBX.win, "setFrame:", frame); } catch (e) {}
        try { Q(LBX.view, "setFrame:", [0, 0, frame[2], frame[3]]); } catch (e) {}
        return LBX.view;
    }
    const scene = snowScene();
    if (!scene) { say("横幅: 没有 windowScene"); return null; }
    const W = K("UIWindow"), VC = K("UIViewController");
    if (!W || !VC) return null;
    let lvl = null;
    try {
        for (const w2 of list(Q(app(), "windows"))) {
            if (!/Aperture/i.test(cname(w2) || "")) continue;
            const l = Q(w2, "windowLevel");
            if (typeof l === "number" && (lvl === null || l > lvl)) lvl = l;
        }
    } catch (e) {}
    const useLvl = (lvl === null ? 1000 : lvl) + 2;
    let win = null;
    try { win = M(alloc("UIWindow"), "initWithWindowScene:", scene); } catch (e) {}
    if (!win) { say("横幅: 建窗口失败"); return null; }
    Q(win, "setWindowLevel:", useLvl);
    Q(win, "setOpaque:", false);
    Q(win, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    Q(win, "setUserInteractionEnabled:", true);          // 1.19：自己接触摸（点击 / 上滑）
    Q(win, "setFrame:", frame);
    const vc = M(alloc("UIViewController"), "init");
    if (vc) Q(win, "setRootViewController:", vc);
    const v = vc ? Q(vc, "view") : null;
    if (!v) return null;
    Q(v, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    Q(v, "setFrame:", [0, 0, frame[2], frame[3]]);
    Q(v, "setUserInteractionEnabled:", true);
    Q(Q(v, "layer"), "setMasksToBounds:", false);
    Q(win, "setHidden:", true);
    LBX.win = win; LBX.view = v;
    say(`横幅: 窗口已建 层级 ${f0(useLvl)} ${f0(frame[2])}x${f0(frame[3])}`);
    return v;
}
// 圆角矩形的 CGPath：让 bp 活着，它的 CGPath 才一直有效（1.16 的教训）
const lbxPaths = {};
function lbxPath(w, h, r) {
    const key = f0(w) + "x" + f0(h) + "r" + f0(r);
    const had = lbxPaths[key];
    if (had) return had.cg;
    let bp = null;
    try { bp = Q(K("UIBezierPath"), "bezierPathWithRoundedRect:cornerRadius:", [0, 0, w, h], r); } catch (e) { bp = null; }
    if (!bp) return null;
    let cg = null;
    try { cg = Q(bp, "CGPath"); } catch (e) { cg = null; }
    lbxPaths[key] = { bp, cg };
    return cg;
}
// 颜色要长期持有（兜住 UIColor 才能兜住它的 CGColor）；inkCg 只给 CGColor，这里要整个 UIColor
const inkUIColor = {};
function inkColor(key, make) {
    const c = inkUIColor[key];
    if (c) return c;
    let out = null;
    try { out = make(); } catch (e) { out = null; }
    if (out) inkUIColor[key] = out;
    return out;
}
// 卡片本体：通透黑玻璃 + 三层渐变面 + 边缘折射 + 图标/标题/正文/"查看全文"
function lbxBuild(host, w, h, radius) {
    const VE = K("UIVisualEffectView"), V = K("UIView"), L = K("UILabel"), IV = K("UIImageView");
    if (!V) return null;
    let card = null;
    try { card = M(M(V, "alloc"), "init"); } catch (e) { card = null; }
    if (!card) return null;
    Q(card, "setFrame:", [LBX_PAD_EDGE, LBX_PAD_EDGE, w, h]);
    Q(card, "setUserInteractionEnabled:", false);        // 触摸留给 host，命中判定只看 host
    Q(host, "addSubview:", card);
    // 投影挂在卡片自己的 layer 上：卡片在动，影子跟着动；不用再单开一层空 view（空 view 的阴影是画不出来的）
    try {
        const cl = Q(card, "layer");
        Q(cl, "setCornerRadius:", radius);
        Q(cl, "setMasksToBounds:", false);
        Q(cl, "setShadowColor:", inkCg("lbxShadow", () => Q(Q(K("UIColor"), "blackColor"), "colorWithAlphaComponent:", 1)));
        Q(cl, "setShadowOpacity:", 0.34);
        Q(cl, "setShadowRadius:", 16);
        Q(cl, "setShadowOffset:", [0, 7]);
        const sp = lbxPath(w, h, radius);
        if (sp) Q(cl, "setShadowPath:", sp);
    } catch (e) {}
    // 1) 通透玻璃：UIGlassEffect(clear) 最能透出背后的内容；取不到退 UIBlurEffect(系统薄材质)，再取不到就一层无色 view
    let eff = null;
    try {
        const G = K("UIGlassEffect");
        if (G) { const e = T(G, "effectWithStyle:", 1); if (e !== FAIL && e) eff = e; }
        if (!eff) {
            const B = K("UIBlurEffect");
            if (B) { const e = T(B, "effectWithStyle:", 9); if (e !== FAIL && e) eff = e; }
        }
    } catch (e) {}
    let glass = null;
    try { if (VE && eff) glass = M(M(VE, "alloc"), "initWithEffect:", eff); } catch (e) { glass = null; }
    if (!glass) { try { glass = M(M(V, "alloc"), "init"); } catch (e) { glass = null; } }
    if (glass) {
        Q(glass, "setFrame:", [0, 0, w, h]);
        Q(glass, "setUserInteractionEnabled:", false);
        Q(glass, "setClipsToBounds:", true);              // 内容裁在胶囊里：展开过程中的文字是被"揭开"的
        try {
            const gl = Q(glass, "layer");
            Q(gl, "setCornerRadius:", radius);
            Q(gl, "setMasksToBounds:", true);
        } catch (e) {}
        Q(card, "addSubview:", glass);
    }
    // 2) 渐变：顶部深、底部浅，三段叠（0-46% / 46-78% / 78-100%），底下有模糊，接缝看不出来
    const veils = [];
    const stops = [
        { top: 0.00, bot: 0.46, a: 0.62 },
        { top: 0.46, bot: 0.78, a: 0.40 },
        { top: 0.78, bot: 1.00, a: 0.24 },
    ];
    for (const s of stops) {
        let row = null;
        try { row = M(M(V, "alloc"), "init"); } catch (e) { row = null; }
        if (!row) continue;
        const y0 = Math.round(h * s.top), y1 = Math.round(h * s.bot);
        Q(row, "setFrame:", [0, y0, w, Math.max(1, y1 - y0)]);
        Q(row, "setUserInteractionEnabled:", false);
        Q(row, "setBackgroundColor:", inkColor(`lbxVeil:${f2(s.a)}`, () => Q(Q(K("UIColor"), "blackColor"), "colorWithAlphaComponent:", s.a)));
        Q(card, "addSubview:", row);
        veils.push(row);
    }
    // 3) 边缘折射：外圈一道 0.9pt 的亮线（光从上方打下来，所以上亮下暗），内圈一道极淡的暗边
    let rimL = null, rimD = null;
    try { rimL = M(M(V, "alloc"), "init"); } catch (e) { rimL = null; }
    if (rimL) {
        Q(rimL, "setFrame:", [0, 0, w, h]);
        Q(rimL, "setUserInteractionEnabled:", false);
        Q(rimL, "setBackgroundColor:", null);
        try {
            const rl = Q(rimL, "layer");
            Q(rl, "setCornerRadius:", radius);
            Q(rl, "setMasksToBounds:", true);
            Q(rl, "setBorderWidth:", 0.9);
            Q(rl, "setBorderColor:", inkCg("lbxRimL", () => Q(white(), "colorWithAlphaComponent:", 0.34)));
        } catch (e) {}
        Q(card, "addSubview:", rimL);
    }
    try { rimD = M(M(V, "alloc"), "init"); } catch (e) { rimD = null; }
    if (rimD) {
        Q(rimD, "setFrame:", [0.5, 0.5, Math.max(1, w - 1), Math.max(1, h - 1)]);
        Q(rimD, "setUserInteractionEnabled:", false);
        Q(rimD, "setBackgroundColor:", null);
        try {
            const rd = Q(rimD, "layer");
            Q(rd, "setCornerRadius:", Math.max(4, radius - 0.5));
            Q(rd, "setMasksToBounds:", true);
            Q(rd, "setBorderWidth:", 0.6);
            Q(rd, "setBorderColor:", inkCg("lbxRimD", () => Q(Q(K("UIColor"), "blackColor"), "colorWithAlphaComponent:", 0.30)));
        } catch (e) {}
        Q(card, "addSubview:", rimD);
    }
    // 4) 图标
    const tx = LBX_PAD_X + LBX_ICON + LBX_ICON_GAP;
    const tw = w - tx - LBX_PAD_X;
    let icon = null;
    try { icon = IV ? M(M(IV, "alloc"), "init") : null; } catch (e) { icon = null; }
    if (icon) {
        Q(icon, "setFrame:", [LBX_PAD_X, LBX_PAD_TOP, LBX_ICON, LBX_ICON]);
        Q(icon, "setContentMode:", 2);
        Q(icon, "setUserInteractionEnabled:", false);
        try {
            const il = Q(icon, "layer");
            Q(il, "setCornerRadius:", LBX_ICON * 0.245);
            Q(il, "setMasksToBounds:", true);
        } catch (e) {}
        Q(card, "addSubview:", icon);
    }
    // 5) 标题（单行）
    const tH = Math.ceil((cfg.titleSz + 1) * 1.34);
    let title = null;
    try { title = L ? M(M(L, "alloc"), "init") : null; } catch (e) { title = null; }
    if (title) {
        Q(title, "setFrame:", [tx, LBX_PAD_TOP - 1, Math.max(60, tw - 66), tH + 4]);
        Q(title, "setNumberOfLines:", 1);
        Q(title, "setLineBreakMode:", 4);
        Q(title, "setUserInteractionEnabled:", false);
        Q(card, "addSubview:", title);
    }
    // 6) 正文（最多两行）
    let body = null;
    try { body = L ? M(M(L, "alloc"), "init") : null; } catch (e) { body = null; }
    if (body) {
        const by = LBX_PAD_TOP + tH + 2;
        Q(body, "setFrame:", [tx, by, tw, Math.max(1, h - LBX_PAD_BOTTOM - by)]);
        Q(body, "setNumberOfLines:", 2);
        Q(body, "setLineBreakMode:", 4);
        Q(body, "setUserInteractionEnabled:", false);
        Q(card, "addSubview:", body);
    }
    // 7) 右上角"查看全文"（只是提示，整块都可点）
    let more = null;
    try { more = L ? M(M(L, "alloc"), "init") : null; } catch (e) { more = null; }
    if (more) {
        Q(more, "setFrame:", [w - LBX_PAD_X - 62, LBX_PAD_TOP - 1, 62, Math.ceil((cfg.bodySz - 1) * 1.4)]);
        Q(more, "setTextAlignment:", 2);
        Q(more, "setNumberOfLines:", 1);
        Q(more, "setFont:", font(cfg.bodySz - 1, false));
        Q(more, "setUserInteractionEnabled:", false);
        Q(card, "addSubview:", more);
    }
    LBX.card = card; LBX.glass = glass; LBX.veil = veils; LBX.rimL = rimL; LBX.rimD = rimD;
    LBX.icon = icon; LBX.title = title; LBX.body = body; LBX.more = more;
    return card;
}
// 文字配色：黑玻璃上恒为浅色（通透黑玻璃不需要跟着深浅色翻字，翻成黑字反而看不清）
function lbxPaint(data) {
    if (!data) return;
    const tCol = cfg.titleFixed ? cfg.titleC : white();
    const bCol = cfg.bodyFixed ? cfg.bodyC : Q(white(), "colorWithAlphaComponent:", 0.72);
    const mCol = cfg.nameFixed ? cfg.nameC : Q(white(), "colorWithAlphaComponent:", 0.50);
    try {
        if (LBX.title) { Q(LBX.title, "setText:", data.title || ""); Q(LBX.title, "setFont:", font(cfg.titleSz + 1, true)); Q(LBX.title, "setTextColor:", tCol); }
        if (LBX.body) { Q(LBX.body, "setText:", data.body || ""); Q(LBX.body, "setFont:", font(cfg.bodySz, false)); Q(LBX.body, "setTextColor:", bCol); }
        if (LBX.more) { Q(LBX.more, "setText:", data.body ? "查看全文 ›" : ""); Q(LBX.more, "setTextColor:", mCol); }
    } catch (e) { say("横幅: 上色失败 " + e); }
    try {
        if (LBX.icon) {
            Q(LBX.icon, "setImage:", data.icon || null);
            Q(LBX.icon, "setBackgroundColor:", data.icon ? null : Q(white(), "colorWithAlphaComponent:", 0.10));
        }
    } catch (e) {}
}
// 结构体要装箱：CA 的 fromValue:/toValue: 是 id，裸数组会被当成 NSArray，渲染时 CGRectValue 就是 unrecognized selector
function lbxRectVal(r) { try { return Q(K("NSValue"), "valueWithCGRect:", r); } catch (e) { return null; } }
function lbxPtVal(p) { try { return Q(K("NSValue"), "valueWithCGPoint:", p); } catch (e) { return null; } }
// 弹性动画：CA 的弹簧，脚本只发一次消息
function lbxSpring(layer, key, from, to, damping, stiffness) {
    if (from === null || from === undefined || to === null || to === undefined) return false;
    try {
        const S = K("CASpringAnimation");
        if (S) {
            const a = Q(S, "animationWithKeyPath:", key);
            if (a) {
                Q(a, "setFromValue:", from);
                Q(a, "setToValue:", to);
                Q(a, "setMass:", 1);
                Q(a, "setStiffness:", stiffness || 340);
                Q(a, "setDamping:", damping || 26);
                Q(a, "setInitialVelocity:", 0);
                const d = Q(a, "settlingDuration");
                Q(a, "setDuration:", typeof d === "number" && d > 0 ? d : 0.5);
                Q(a, "setRemovedOnCompletion:", true);
                Q(layer, "addAnimation:forKey:", a, key);
                return true;
            }
        }
        const A = K("CABasicAnimation");
        if (!A) return false;
        const a = Q(A, "animationWithKeyPath:", key);
        if (!a) return false;
        Q(a, "setFromValue:", from);
        Q(a, "setToValue:", to);
        Q(a, "setDuration:", 0.35);
        Q(a, "setTimingFunction:", Q(K("CAMediaTimingFunction"), "functionWithName:", "easeOut"));
        Q(a, "setRemovedOnCompletion:", true);
        Q(layer, "addAnimation:forKey:", a, key);
        return true;
    } catch (e) { return false; }
}
// 展开：卡片从「灵动岛大小、岛心位置」长到「自身大小、卡片中心」，四条动画一起走
// 坐标都是窗口内的坐标（卡片所在的 host 撑满窗口），窗口原点在屏幕上的 (ox, oy)
function lbxAnimIn(card, w, h, radius, ox, oy) {
    const isl = lbxIsland();
    const cx = isl[0] - ox + isl[2] / 2, cy = isl[1] - oy + isl[3] / 2;      // 岛心
    const ex = LBX_PAD_EDGE + w / 2, ey = LBX_PAD_EDGE + h / 2;              // 卡片中心
    const s0 = Math.max(0.2, Math.min(1, isl[3] / h));                      // 起点缩放：先与岛同高（高度对上，横向自然摊开）
    const fromR = Math.min(LBX_RADIUS_MAX, Math.round(isl[3] / 2));
    try {
        const l = Q(card, "layer");
        if (!l) return;
        Q(l, "setAnchorPoint:", [0.5, 0.5]);
        Q(l, "setBounds:", [0, 0, w, h]);
        Q(l, "setPosition:", [ex, ey]);
        Q(l, "setCornerRadius:", radius);
        lbxSpring(l, "position", lbxPtVal([cx, cy]), lbxPtVal([ex, ey]), 24, 320);
        lbxSpring(l, "transform.scale", s0, 1, 24, 320);
        lbxSpring(l, "cornerRadius", fromR, radius, 30, 420);
        lbxSpring(l, "opacity", 0.45, 1, 30, 420);
    } catch (e) { say("横幅: 展开动画失败 " + e); }
}
// 收起：缩回灵动岛
function lbxAnimOut(card, w, h, radius, ox, oy, cb) {
    const isl = lbxIsland();
    const cx = isl[0] - ox + isl[2] / 2, cy = isl[1] - oy + isl[3] / 2;
    const ex = LBX_PAD_EDGE + w / 2, ey = LBX_PAD_EDGE + h / 2;
    const s1 = Math.max(0.2, Math.min(1, isl[3] / h));
    try {
        const l = Q(card, "layer");
        if (l) {
            lbxSpring(l, "position", lbxPtVal([ex, ey]), lbxPtVal([cx, cy]), 30, 420);
            lbxSpring(l, "transform.scale", 1, s1, 30, 420);
            lbxSpring(l, "cornerRadius", radius, Math.min(LBX_RADIUS_MAX, Math.round(isl[3] / 2)), 30, 420);
            lbxSpring(l, "opacity", 1, 0, 30, 420);
        }
    } catch (e) {}
    after(0.28, cb || (() => {}));
}
function lbxClearHost() {
    try { if (LBX.card) Q(LBX.card, "removeFromSuperview"); } catch (e) {}
    LBX.card = null; LBX.glass = null; LBX.veil = []; LBX.rimL = null; LBX.rimD = null;
    LBX.icon = null; LBX.title = null; LBX.body = null; LBX.more = null;
}
// 显示一条
function lbxShow(data) {
    if (!cfg.banner) return false;
    const w = lbxWidth();
    const h = lbxMeasure(w, data.title, data.body);
    const radius = Math.min(LBX_RADIUS_MAX, Math.round(h / 2));
    const host = lbxHost(w, h);
    if (!host) { say("横幅: 没有窗口，跳过"); return false; }
    LBX.data = data;
    const r = lbxRect(w, h);
    const ox = r[0] - LBX_PAD_EDGE, oy = r[1] - LBX_PAD_EDGE;
    lbxClearHost();
    const card = lbxBuild(host, w, h, radius);
    if (!card) { say("横幅: 建卡片失败"); return false; }
    lbxPaint(data);
    try { Q(LBX.win, "setHidden:", false); } catch (e) {}
    LBX.live = true;
    LBX.shownAt = now();
    LBX.size = [w, h];
    const gen = ++LBX.gen;
    lbxAnimIn(card, w, h, radius, ox, oy);
    const hold = data.hold || cfg.hold;
    // 横幅还在排队/轮播时，系统元素不能先到点（它一收，雪和光晕就跟着停了）
    if (nat.assert) { try { nat.holdUntil = now() + hold + 2; } catch (e) {} }
    say(`横幅: 显示「${cut(data.title || "", 12)}」 ${f0(w)}x${f0(h)} 圆角 ${f0(radius)}，${f0(hold)} 秒后收回` +
        (LBX.queue.length ? `（另有 ${LBX.queue.length} 条排队）` : ""));
    after(hold, () => { if (gen === LBX.gen && LBX.live) lbxNext("到点"); });
    return true;
}
// 收起当前这条，再看队列下一条（先进先出，绝不同时铺两条）
function lbxNext(why) {
    if (!LBX.live) { try { if (LBX.win) Q(LBX.win, "setHidden:", true); } catch (e) {} return; }
    LBX.live = false;
    LBX.gen++;
    say(`横幅: 收起（${why}，已显示 ${f1(now() - LBX.shownAt)} 秒）`);
    const sz = LBX.size, w = sz[0] || 412, h = sz[1] || 70;
    const radius = Math.min(LBX_RADIUS_MAX, Math.round(h / 2));
    const r = lbxRect(w, h);
    const card = LBX.card;
    if (!card) { try { if (LBX.win) Q(LBX.win, "setHidden:", true); } catch (e) {} return; }
    lbxAnimOut(card, w, h, radius, r[0] - LBX_PAD_EDGE, r[1] - LBX_PAD_EDGE, () => {
        if (LBX.live) return;                                  // 期间又显示了一条
        lbxClearHost();
        try { if (LBX.win) Q(LBX.win, "setHidden:", true); } catch (e) {}
        const nx = LBX.queue.shift();
        if (nx) after(0.12, () => { if (!LBX.live) lbxShow(nx); });
    });
}
function lbxPush(data) {
    if (!cfg.banner) return false;
    if (LBX.live) {
        LBX.queue.push(data);
        while (LBX.queue.length > 5) LBX.queue.shift();        // 队列最多 5 条，超了丢最老的
        say(`横幅: 「${cut(data.title || "", 10)}」排队中（前面还有 ${LBX.queue.length} 条）`);
        return true;
    }
    return lbxShow(data);
}
function lbxHideAll(why) {
    LBX.queue.length = 0;
    LBX.gen++;
    LBX.live = false;
    LBX.data = null;
    LBX.touch.down = false;
    lbxClearHost();
    if (!LBX.view) return;
    try { if (LBX.win) Q(LBX.win, "setHidden:", true); } catch (e) {}
    say(`横幅: 全部收起（${why}）`);
}
// 点按 / 上滑 / 长按：只 hook touchesBegan / touchesEnded / touchesCancelled（一次触摸各一次），
// 不碰每帧的 touchesMoved，所以不会拖累主线程。
function lbxTouches(touches) {
    try {
        const l = list(Q(touches, "allObjects"));
        return l[0] || null;
    } catch (e) { return null; }
}
function lbxDown(touches) {
    if (!cfg.banner || !LBX.live) return;
    const t = lbxTouches(touches);
    if (!t) return;
    const p = Q(t, "locationInView:", null);
    if (Array.isArray(p)) {
        LBX.touch.y0 = p[1]; LBX.touch.x0 = p[0];
        LBX.touch.t0 = now(); LBX.touch.down = true;
    }
}
function lbxUp(touches, why) {
    if (!LBX.touch.down) return;
    LBX.touch.down = false;
    if (!cfg.banner || !LBX.live) return;
    const t = lbxTouches(touches);
    const p = t ? Q(t, "locationInView:", null) : null;
    const dy = Array.isArray(p) ? (LBX.touch.y0 - p[1]) : 0;
    const dx = Array.isArray(p) ? Math.abs(p[0] - LBX.touch.x0) : 0;
    const held = now() - LBX.touch.t0;
    if (dy > 24 && dy > dx) { lbxDismiss("上滑"); return; }     // 上滑关闭
    if (Math.abs(dy) < 12 && dx < 16) {
        if (held >= 0.45 && LBX.data && LBX.data.own) { lbxLong(); return; }   // 按住再松手：系统长按卡片
        lbxOpen(); return;                                      // 点按：直达 App / 聊天窗口
    }
}
function lbxCancel() { LBX.touch.down = false; }
// 点按：优先走通知自己的默认动作（能直接进对应的聊天窗口），不行再打开 App
function lbxOpen() {
    const d = LBX.data;
    const own = d && d.own, bid = d && d.bid;
    say(`横幅: 点击${own ? "（打开通知）" : bid ? `（打开 ${bid}）` : ""}`);
    lbxDismiss("点击");
    if (own && natDefaultAction(own)) return;
    if (bid) natOpenApp(bid);
}
// 按住再松手：交给 1.4 那套原生长按（重弹通知 → presentLongLook，卡片里是微信自己的回复框）
function lbxLong() {
    const d = LBX.data;
    say("横幅: 长按（展开系统通知卡片）");
    LBX.touch.down = false;
    try { lbxHideAll("长按"); } catch (e) {}
    try { natLongPressed("横幅"); } catch (e) { say("横幅: 长按失败 " + e); }
}
// 用户主动收起：横幅、排队的、雪、光晕、元素一起走
// 例外：上滑关掉这一条时，排队的下一条还要接着显示（用户关的是这一条，不是后面那几条）
function lbxDismiss(why) {
    const next = /^上滑/.test(String(why || "")) && LBX.queue.length > 0;
    if (next) { try { lbxNext(why); } catch (e) {} return; }
    try { lbxHideAll(why); } catch (e) {}
    try { snowStop(why); } catch (e) {}
    try { orbHide(why); } catch (e) {}
    if (nat.assert) { try { natEnd(why); } catch (e) {} }
}
// ---------------------------------------------------------------- Siri 玻璃球（1.15，独立开关 siriOrb）
// 需求：通知效果要「Siri AI 玻璃球样式，从灵动岛周围就开始渐变」，跟玻璃背景分开一个开关，
// 用来试「玻璃球通知」在灵动岛上是不是更合适。
//
// 做法：在灵动岛窗口「下面」放一个整窗透明的窗口（level = Aperture 的 level - 1），里面铺一组同心圆环
// （CAGradientLayer 的径向渐变在旧 SDK 上 type 枚举不一致，直接用环叠更稳）：中心白 -> 青 -> 紫，外圈衰减到
// 全透明。因为这一层在灵动岛窗口之下，胶囊本体把中心盖住，光就只能从胶囊边缘往外溢 —— 正好是「从灵动岛周围
// 开始渐变」的观感。环的透明度各自带一点不同相位的呼吸，叠出来就是球面在流动。
// 全部是一次性建好的 CA 层，脚本不发逐帧消息，零帧开销。
const orbState = { win: null, view: null, ring: null, wrap: null, gen: 0, lvl: 0, key: "", rings: [] };

// Siri 那套配色按半径插值：0 = 中心（近白），1 = 最外（紫，全透明）
function orbColorAt(t, a) {
    t = Math.max(0, Math.min(1, t));
    let r, g, b;
    if (t < 0.5) { const k = t / 0.5; r = 1 - 0.55 * k; g = 1 - 0.10 * k; b = 1.0; }        // 白 -> 青
    else { const k = (t - 0.5) / 0.5; r = 0.45 + 0.29 * k; g = 0.90 - 0.48 * k; b = 1.0 - 0.02 * k; } // 青 -> 紫
    return rgb(r, g, b, Math.max(0, a));
}
function orbBuild(host) {
    const L = K("CALayer");
    if (!L) return false;
    const wrap = M(M(L, "alloc"), "init");
    if (!wrap) return false;
    Q(wrap, "setMasksToBounds:", false);
    Q(Q(host, "layer"), "addSublayer:", wrap);
    orbState.wrap = wrap;
    const N = 22, rings = [];
    for (let i = 0; i < N; i++) {
        const t = i / (N - 1);                                  // 0 = 最内，1 = 最外
        const l = M(M(L, "alloc"), "init");
        if (!l) break;
        Q(l, "setAnchorPoint:", [0.5, 0.5]);
        Q(l, "setMasksToBounds:", true);
        Q(l, "setOpacity:", 0);
        Q(wrap, "addSublayer:", l);
        rings.push({ l, t });
    }
    orbState.rings = rings;
    say(`玻璃球: 光晕由 ${rings.length} 层同心环组成（白 -> 青 -> 紫）`);
    return rings.length > 0;
}
// 胶囊尺寸变了就重铺：环的直径覆盖「胶囊 + 外扩一圈」
function orbPlace(host) {
    if (!host || !orbState.wrap) return;
    const r = snowBox();
    const pad = 18 + cfg.orbGlow * 54;                          // 外扩半径：辉光越大铺得越开
    const w = r.w + pad * 2, h = r.h + pad * 2;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const key = f0(w) + "x" + f0(h) + "@" + f0(cfg.orbGlow * 100);
    if (orbState.key === key) return;
    orbState.key = key;
    orbState.span = w;
    Q(orbState.wrap, "setBounds:", [0, 0, w, h]);
    Q(orbState.wrap, "setPosition:", [cx, cy]);
    const N = orbState.rings.length;
    for (const it of orbState.rings) {
        const t = it.t;
        const d = w * (1 - 0.55 * t);                           // 最外 = 整宽，最内 ≈ 0.45 宽（被胶囊盖住）
        const a = 0.052 * Math.pow(1 - t, 1.6);                 // 每层都很淡，22 层叠起来中心约 0.68
        Q(it.l, "setBounds:", [0, 0, d, d]);
        Q(it.l, "setPosition:", [w / 2, h / 2]);
        Q(it.l, "setCornerRadius:", d / 2);
        Q(it.l, "setOpacity:", (0.55 + cfg.orbGlow * 0.75));
        // 颜色按 t 缓存，UIColor 与它的 CGColor 一起留着（1.16：裸 CGColor 会被 JSC 回收，见文件头）
        Q(it.l, "setBackgroundColor:", inkCg("orb:" + f2(t) + ":" + f2(a), () => orbColorAt(t, a)));
        // 每层呼吸相位错开：叠起来就是球面在缓缓流动（CA 自己跑，脚本不管）
        try {
            const A = K("CABasicAnimation"), TF = K("CAMediaTimingFunction");
            if (A && Q(it.l, "animationForKey:", "pulse") === null) {
                const p = Q(A, "animationWithKeyPath:", "opacity");
                if (p) {
                    Q(p, "setFromValue:", 0.55);
                    Q(p, "setToValue:", 1.0);
                            Q(p, "setDuration:", 2.2 + (N - Math.floor(t * N)) * 0.13);
                        Q(p, "setAutoreverses:", true);
                        Q(p, "setRepeatCount:", 1e9);
                        Q(p, "setTimeOffset:", t * 2.4);
                        if (TF) Q(p, "setTimingFunction:", Q(TF, "functionWithName:", "easeInEaseOut"));
                        Q(it.l, "addAnimation:forKey:", p, "pulse");
                    }
            }
        } catch (e) {}
    }
    say(`玻璃球: 光晕 ${f0(w)}x${f0(h)}，中心 ${f0(cx)},${f0(cy)}（胶囊 ${f0(r.w)}x${f0(r.h)}，外扩 ${f0(pad)}pt）`);
}
function orbApertureLevel() {
    let lvl = null;
    try {
        for (const w of list(Q(app(), "windows"))) {
            if (!/Aperture/i.test(cname(w) || "")) continue;
            const l = Q(w, "windowLevel");
            if (typeof l === "number" && (lvl === null || l > lvl)) lvl = l;
        }
    } catch (e) {}
    return lvl === null ? 1000 : lvl;
}
function orbHost() {
    if (orbState.view) {
        try { if (Q(orbState.view, "window")) return orbState.view; } catch (e) {}
        orbState.view = null; orbState.win = null; orbState.wrap = null; orbState.rings = []; orbState.key = "";
    }
    const scene = snowScene();
    if (!scene) { say("玻璃球: 没有 windowScene，跳过"); return null; }
    const W = K("UIWindow"), VC = K("UIViewController");
    if (!W || !VC) return null;
    const useLvl = orbApertureLevel() - 1;                      // 贴在灵动岛窗口下面：光从胶囊边缘往外溢
    let win = null;
    try { win = M(alloc("UIWindow"), "initWithWindowScene:", scene); } catch (e) {}
    if (!win) { say("玻璃球: 建窗口失败"); return null; }
    Q(win, "setWindowLevel:", useLvl);
    Q(win, "setOpaque:", false);
    Q(win, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    Q(win, "setUserInteractionEnabled:", false);
    const vc = M(alloc("UIViewController"), "init");
    if (vc) Q(win, "setRootViewController:", vc);
    const v = vc ? Q(vc, "view") : null;
    if (!v) { say("玻璃球: 没有视图"); return null; }
    Q(v, "setBackgroundColor:", Q(K("UIColor"), "clearColor"));
    const b = Q(Q(K("UIScreen"), "mainScreen"), "bounds") || [0, 0, device.width || 440, device.height || 956];
    Q(v, "setFrame:", b);
    Q(Q(v, "layer"), "setMasksToBounds:", false);
    Q(win, "setHidden:", false);
    orbState.win = win;
    orbState.view = v;
    orbState.lvl = useLvl;
    say(`玻璃球: 窗口已建 ${f0(b[2])}x${f0(b[3])} 层级 ${f0(useLvl)}（在灵动岛之下，光从胶囊边缘外溢）`);
    orbBuild(v);
    return v;
}
function orbShow(g) {
    if (!cfg.orb) return;
    if (!nat.assert) return;
    const host = orbHost();
    if (!host) return;
    try { if (orbState.win) Q(orbState.win, "setHidden:", false); } catch (e) {}
    Q(host, "setAlpha:", 1);
    orbState.gen = g;
    orbState.key = "";                                          // 强制按当前胶囊重铺
    orbPlace(host);
}
// 每 0.4 秒跟着胶囊走（展开 <-> compact 时光晕重铺）
function orbTick(g) {
    if (!cfg.orb || orbState.gen !== g) return;
    if (!orbState.view) return;
    orbPlace(orbState.view);
}
function orbHide(why) {
    const st = orbState;
    if (!st.view) return;
    const v = st.view;
    try {
        const A = K("CABasicAnimation");
        const fade = A ? Q(A, "animationWithKeyPath:", "opacity") : null;
        if (fade) {
            Q(fade, "setFromValue:", 1);
            Q(fade, "setToValue:", 0);
            Q(fade, "setDuration:", 0.3);
            Q(fade, "setRemovedOnCompletion:", false);
            Q(fade, "setFillMode:", "forwards");
            Q(Q(v, "layer"), "addAnimation:forKey:", fade, "fade");
        }
    } catch (e) {}
    st.gen = 0;
    st.key = "";
    say(`玻璃球: 收起（${why}）`);
    after(0.42, () => {
        if (orbState.gen) return;                               // 期间又开了新的
        try { if (orbState.win) Q(orbState.win, "setHidden:", true); } catch (e) {}
        try { Q(orbState.view, "setAlpha:", 1); } catch (e) {}
        try { Q(Q(orbState.view, "layer"), "removeAnimationForKey:", "fade"); } catch (e) {}
    });
}

// ---------------------------------------------------------------- the picture
function natIconGet(bid, f) { return Q(K("UIImage"), "_applicationIconImageForBundleIdentifier:format:scale:", bid, f, scale); }
function natFmtFor(bid, pt) {              // the smallest app icon format at least pt wide, else the largest
    if (fmtW[0] + fmtW[1] + fmtW[2] < 1) {
        for (let f = 0; f <= 2; f++) { const s = Q(natIconGet(bid, f), "size"); if (Array.isArray(s)) fmtW[f] = s[0]; }
        say(`图标尺寸档位: ${fmtW.map((w, f) => `${f}=${f0(w)}`).join(" ")}`);
    }
    let best = -1, big = 2;
    for (let f = 0; f <= 2; f++) {
        if (fmtW[f] > fmtW[big]) big = f;
        if (fmtW[f] >= pt && (best < 0 || fmtW[f] < fmtW[best])) best = f;
    }
    return best >= 0 ? best : big;
}
// the point size the app icon has at pt (its format's own size); the group's picture is shown at that size too
function natIconPt(pt) {
    let best = -1;
    for (let f = 0; f <= 2; f++) if (fmtW[f] >= pt && (best < 0 || fmtW[f] < fmtW[best])) best = f;
    return best >= 0 ? fmtW[best] : pt;
}
// the leading view takes the image's own size (38 pt for a group picture, 28 for an app icon) and a transform on it
// is not drawn: the picture gets the app icon's point size, the same pixels at a larger scale
function natAvSized(av, pt, tell) {
    if (!av || pt < 1) return av;
    const z = Q(av, "size"), sc = Q(av, "scale");
    if (!Array.isArray(z) || typeof sc !== "number") return av;
    const px = z[0] * sc;
    if (px < 1 || Math.abs(z[0] - pt) < 0.5) return av;
    const cg = Q(av, "CGImage");
    if (!cg) { if (tell) say(`图标: 没有位图，保持 ${f0(z[0])} pt`); return av; }
    const r = Q(K("UIImage"), "imageWithCGImage:scale:orientation:", cg, px / pt, Q(av, "imageOrientation") || 0);
    if (tell) { const rz = Q(r, "size"); say(`图标: ${f0(z[0])} pt -> ${f0(pt)} pt (回读 ${Array.isArray(rz) ? f1(rz[0]) : "-"}, 缩放 ${(px / pt).toFixed(2)})`); }
    return r || av;
}
function natAvSet(av) {
    nat.av = av;
    nat.avS = natAvSized(av, natIconPt(cfg.szS), true);
    nat.avB = natAvSized(av, natIconPt(cfg.szB), false);
}
function width(v) { const b = Q(v, "bounds"); return Array.isArray(b) ? b[2] : 0; }
// the picture and the badge of the stock icon (none when the banner has none, a plain app notification)
function natAvRead(src) {
    const out = { av: null, badge: null, round: 0, view: null };
    if (!src) return out;
    const IV = K("UIImageView"), avv = findIn(src, K("NCAvatarView")), aiv = avv ? findIn(avv, IV) : null;
    if (aiv) {
        out.av = Q(aiv, "image");
        out.view = aiv;                                        // 角标要贴着这张图摆，不能用 providedView 的 bounds
        const w = width(aiv), wv = width(avv);
        const k = w > 0 ? (Q(Q(aiv, "layer"), "cornerRadius") || 0) / w : 0, k2 = wv > 0 ? (Q(Q(avv, "layer"), "cornerRadius") || 0) / wv : 0;
        out.round = Math.max(k, k2);
    }
    for (const v of list(Q(src, "subviews"))) {
        if (same(v, avv) || Q(v, "isKindOfClass:", IV) !== true) continue;
        const b = Q(v, "image");
        if (b) { out.badge = b; break; }
    }
    return out;
}
// the leading view at the size of the settings; a group's picture gets its corner and the badge at its lower right
function natLeadLayout(m, tell) {
    // 模式 0 时元素还没展开、尺寸也没定，不摆位置；但群头像的角标要在这时候就建好挂上，
    // 否则元素一路 0 -> 3 就先露一张没有角标的头像（真机上还会因为没挂上而找不到宿主）。
    if (m < 1 && !tell && !nat.av) return;
    if (m < 1 && !nat.badge && !nat.av) return;
    const pv = Q(nat.lead, "providedView");
    if (!pv) { if (tell) say("图标: 没有 leading 视图"); return; }
    const s = m === 3 ? cfg.szB : cfg.szS;
    const cur = Q(pv, "explicitIntrinsicSize"), w0 = Array.isArray(cur) ? cur[0] : 0;
    let sized = false;
    if (Math.abs(w0 - s) > 0.5 && T(pv, "setExplicitIntrinsicSize:", [s, s]) !== FAIL) sized = true;
    for (const v of list(Q(pv, "subviews"))) {          // the picture's corner; none on an app icon
        if (nat.badge && same(v, nat.badge)) continue;
        const w = width(v), want = nat.av && w > 1 ? nat.avRound * w : 0, l = Q(v, "layer");
        if (Math.abs((Q(l, "cornerRadius") || 0) - want) > 0.25) { Q(l, "setCornerRadius:", want); Q(v, "setClipsToBounds:", want > 0); }
    }
    if (nat.av && !nat.badge) {
        nat.badge = M(alloc("UIImageView"), "initWithFrame:", [0, 0, 0, 0]);
        if (nat.badge) {
            Q(nat.badge, "setAutoresizingMask:", 1 | 2 | 8 | 16);
            Q(nat.badge, "setUserInteractionEnabled:", false);
            Q(pv, "addSubview:", nat.badge);      // 建好就挂上，不等下一次回读
            nat.badgeHost = pv;
        }
    }
    // 角标摆在下右角：用「图标自己的边长 s」而不是 providedView 的 bounds。providedView 一旦被系统撑大
    // （或有别的视图留在里面），按 bounds 算会把角标推到很远的地方——截图上浮在右下角的那颗微信图标。
    const b = Q(pv, "bounds") || [0, 0, 0, 0];
    if (nat.badge) {
        const side = b[2] > 1 && b[3] > 1 ? Math.min(b[2], b[3]) : s;
        const base = s > 1 ? Math.min(side, s) : side;          // 图标边长（不超过 providedView）
        const k = Math.max(6, base * 0.42);
        // leading 视图换了宿主（系统复用了另一个 providedView）时把角标挪过去
        if (!same(nat.badgeHost, pv)) { try { Q(pv, "addSubview:", nat.badge); nat.badgeHost = pv; } catch (e) {} }
        let want = [b[2] - k, b[3] - k, k, k];
        if (nat.avView) {                                   // 有原图视图时直接贴它的右下角（最准）
            try {
                const f = Q(pv, "convertRect:fromView:", Q(nat.avView, "bounds"), nat.avView);
                if (Array.isArray(f) && f[2] > 1) want = [f[0] + f[2] - k * 0.92, f[1] + f[3] - k * 0.92, k, k];
            } catch (e) {}
        }
        const had = Q(nat.badge, "frame") || [0, 0, 0, 0];
        if (Math.abs(had[0] - want[0]) > 0.5 || Math.abs(had[2] - want[2]) > 0.5) Q(nat.badge, "setFrame:", want);
    }
    if (tell) say(`图标: 模式 ${m}, 视图 ${f0(b[2])}x${f0(b[3])}, 尺寸 ${f0(w0)} -> ${s}${sized ? "" : " (保持)"}, ${nat.av ? "群头像带角标" : "应用图标"}`);
}
// the picture into the leading image; the stock icon may not be drawn yet: asked again for 1 s
function natAvApply(g, n) {
    if (g !== nat.gen || !nat.assert || !nat.lead) return;
    const a = natAvRead(nat.src), m = natMode();
    if (a.av) {
        if (!same(a.av, nat.av)) { natAvSet(a.av); Q(nat.lead, "setImage:", m === 3 ? nat.avB : nat.avS); }
        nat.avRound = a.round;
        nat.avView = a.view;
        natLeadLayout(m, false);
        if (nat.badge) { Q(nat.badge, "setImage:", a.badge || nat.iconS); Q(nat.badge, "setHidden:", false); }
        say(`图标: 群头像, 角标 ${a.badge ? "系统原图" : "应用图标"} (第 ${n + 1} 次)`);
        natLeadLayout(m, true);
        return;
    }
    if (n < 5 && nat.src) { after(0.2, () => natAvApply(g, n + 1)); return; }
    if (nat.av) {                          // the last one's picture, this one has none: its app icon
        natAvSet(null);
        const im = m === 3 ? nat.iconB : nat.iconS;
        if (im) Q(nat.lead, "setImage:", im);
    }
    if (nat.badge) Q(nat.badge, "setHidden:", true);
    natLeadLayout(m, true);
}

// ---------------------------------------------------------------- while it is shown
function nativeWatch(g, n) {               // every 0.4 s while it is shown
    if (g !== nat.gen || !nat.el) return;
    const m = natMode(), was = nat.lastMode, changed = m !== was;
    if (changed) say(`元素 ${f1(now() - nat.openAt)} 秒: 模式 ${m}`);
    // 系统把展开的元素收起（3 -> 0/-1）：时长未到就继续撑着，到点才结束（连同隐藏的横幅一起收掉）
    if (was === 3 && (m === 0 || m === -1)) {
        nat.lastMode = m;
        if (now() < nat.holdUntil - 0.05) natKeepAlive(g);
        else { natEnd("被系统收起"); return; }
    }
    if (changed && (m === 3 || (was === 3 && m === 2))) natTrailFor(m, true);
    if (!nat.av && changed && nat.lead && nat.iconS && nat.iconB && (m === 3 || was === 3 || was === -1))
        Q(nat.lead, "setImage:", m === 3 ? nat.iconB : nat.iconS);
    if (nat.av && changed && nat.lead && nat.avS && nat.avB && (m === 3 || was === 3 || was === -1))
        Q(nat.lead, "setImage:", m === 3 ? nat.avB : nat.avS);
    if (m >= 1) natLeadLayout(m, changed);
    if (cfg.adapt && n % 3 === 0) adaptColors(false);
    if (cfg.glass && m >= 1) applyGlass(g);   // 每 0.4 秒跟着容器 bounds 更新玻璃尺寸；清底只在有变化时发生
    if (cfg.orb) orbTick(g);                  // 1.15：玻璃球光晕跟着胶囊尺寸重铺
    nat.lastMode = m;
    if (n < 160) after(0.4, () => nativeWatch(g, n + 1));
}

function natIsIdentity(o) { return !!o && has(o, "elementIdentifier") && has(o, "clientIdentifier"); }
// initWithIdentifier: takes an object that answers elementIdentifier and clientIdentifier, not a string
function natIdentity(n) {
    const elem = `${NATIVE_ID}.${n}`;      // a new one each time
    const makers = ["identificationWithClientIdentifier:elementIdentifier:", "elementIdentificationWithClientIdentifier:elementIdentifier:",
                    "identificationWithElementIdentifier:clientIdentifier:"];
    const inits = ["initWithClientIdentifier:elementIdentifier:", "initWithElementIdentifier:clientIdentifier:"];
    for (const name of ["SBSAElementIdentification", "SAElementIdentification", "SAUIElementIdentification"]) {
        const c = K(name);
        if (!c) continue;
        for (const mk of makers) {
            if (!has(c, mk)) continue;
            const ef = mk.includes("WithElement"), o = M(c, mk, ef ? elem : CLIENT_ID, ef ? CLIENT_ID : elem);
            if (natIsIdentity(o)) return o;
            say(`标识: +[${name} ${mk}] 返回 ${cname(o)}`);
        }
        for (const it of inits) {
            if (Q(c, "instancesRespondToSelector:", it) !== true) continue;
            const ef = it.includes("WithElement"), o = M(M(c, "alloc"), it, ef ? elem : CLIENT_ID, ef ? CLIENT_ID : elem);
            if (natIsIdentity(o)) return o;
            say(`标识: -[${name} ${it}] 返回 ${cname(o)}`);
        }
    }
    say("标识: 没有可用的构造方法");
    return null;
}

// 到点：收起，连同它的横幅。若是用户手动展开的（不是我们请求的）：保持展开，最多再等 20 秒
function natHoldEnd(g, n) {
    if (g !== nat.gen || !nat.assert) return;
    const left = nat.holdUntil - now();
    if (left > 0.25) { after(left, () => natHoldEnd(g, n)); return; }   // 期间来了新通知，时长顺延了
    if (natMode() === 3 && n < 20 && !(n === 0 && (nat.alert || nat.alertAssert))) {
        if (n === 0) say("到点仍是展开状态（用户手动展开），继续保持");
        after(1, () => natHoldEnd(g, n + 1));
        return;
    }
    natEnd(n ? "展开结束后收起" : "到点");
}

// 时长未到但系统提前收起了元素：先重新请求展开；还不行就带着剩余时间重新注册一个新元素
function natKeepAlive(g) {
    if (g !== nat.gen || !nat.assert) return;
    // 1.19：横幅模式下元素天生就不展开，系统把它从大号收回是正常的，不要再请求展开
    // （它要是真被展开成大号，那张 412x96 的系统胶囊就会从横幅上沿露出来）
    if (cfg.banner) { natAlertOff("横幅模式不展开"); return; }
    const left = nat.holdUntil - now();
    if (left <= 0.05) { natEnd("到点"); return; }
    say(`元素在 ${f1(now() - nat.openAt)} 秒被系统降为模式 ${natMode()}，还剩 ${f1(left)} 秒: 重新请求展开`);
    natAlertOff("重新请求展开");
    nat.retries = 0;
    natAlertLarge(g, 0);
    after(0.45, () => {
        if (g !== nat.gen || !nat.assert) return;
        if (natMode() === 3) { say("重新展开成功"); return; }
        natReopen(g);
    });
}
function natReopen(g) {
    if (g !== nat.gen) return;
    const left = nat.holdUntil - now();
    if (left <= 0.15) { natEnd("到点"); return; }
    const L = nat.last;
    if (!L) { natEnd("被系统收起"); return; }
    if (nat.reopens >= 1) { say(`系统仍提前收起（还剩 ${f1(left)} 秒），不再重注册以免反复弹出`); natEnd("被系统收起"); return; }
    nat.reopens++;
    say(`重新注册元素（剩余 ${f1(left)} 秒）`);
    nat.reopening = true;
    try { natPresent(L.icon, L.trailT, L.trailC, L.primT, L.secT, left, L.own, L.bid, L.tag + "/reopen"); }
    finally { nat.reopening = false; }
}

// a new notification while ours is shown: its content goes into the same element, while it has most of its time left
function natUpdate(iS, iB, trailT, trailC, primT, secT, hold, own, bid) {
    const k = nat.keep;
    if (!nat.assert || !k || !primT || !k.prim || !k.sec) return false;
    const m = natMode(), age = now() - nat.openAt;
    if (m < 2 || (m === 3 && age > 1.2)) { say(`为 ${bid || "-"} 新建元素 (模式 ${m}, 上一个已展开 ${f1(age)} 秒)`); return false; }
    const how = natSwapText(k.prim, primT, curTitleC());
    natSwapText(k.sec, secT || " ", curBodyC());
    nat.trailText = trailT || "•";
    nat.trailC = cfg.nameC || trailC || white();
    nat.secLen = (secT || "").length;
    natTrailFor(m, false);
    if (iS && iB) {
        nat.iconS = iS; nat.iconB = iB;
        if (!nat.av) Q(k.lead, "setImage:", m === 3 ? iB : iS);
        if (k.mini) Q(k.mini, "setImage:", iS);
    }
    nat.owner = own;
    nat.bid = bid;
    nat.lastMode = m;
    const g = ++nat.gen, t = now();
    nat.holdUntil = t + hold;
    nat.last = { icon: null, trailT: trailT, trailC: trailC, primT: primT, secT: secT, own: own, bid: bid, tag: own ? "notification" : "test" };
    say(`${bid || "-"} 写入已展开的元素 (模式 ${m}, 文本 ${how}, 已展开 ${f1(age)} 秒, 距上一条 ${f1(t - nat.lastAt)} 秒)`);
    nat.lastAt = t;
    nativeWatch(g, 0);
    natAvApply(g, 0);
    // 1.17（真机：连续来通知时只有第一条下雪、玻璃球也只有第一条亮）：
    // 上一条还没收起时元素是被**复用**的 —— 这里只换了文本和图标，没有再走 natPresent 尾部那几行
    // `if (cfg.snow) after(0.08, …snowStart(g))`，于是雪与球都不刷新。而 nativeHide() 早已把 gen 清成 0，
    // snowStart 里的 snowState.gen !== 新 g 会让雪花停在上一场的淡出状态。
    // 现在复用元素时也把这两样按新的 g 重开一次（雪重铺、球重呼吸）。
    snowRestart(g);
    if (cfg.orb) after(0.06, () => { if (g === nat.gen && nat.assert) orbShow(g); });
    after(hold, () => natHoldEnd(g, 0));
    return true;
}

// 布局偏好的原因（reason）：-[SAUILayoutModePreference layoutModePreferenceMayBeImplicitlyInvalidated] 对
// user interaction(3) 和 implicitly dismissable alerting activity(5) 返回 YES，系统会给这类偏好自动失效计时。
// 宿主默认的 client(1) 本来就可以保持，所以沿用宿主的原因；只有它属于会被收回的那类时才换一个可保持的。
function natReasonDesc(p) {
    const d = str(Q(p, "description")) || "";
    const i = d.indexOf("_layoutModeChangeReason: ");
    if (i < 0) return "";
    return d.slice(i + 25).replace(/>$/, "").trim();
}
function natPickReason(host) {
    if (nat.reason != null) return nat.reason;
    const p0 = Q(host, "layoutModePreference");
    const r0 = p0 ? Q(p0, "layoutModeChangeReason") : null;
    const hostR = typeof r0 === "number" && r0 >= 0 ? r0 : null;
    const list = [];
    for (let r = 0; r <= 9; r++) {
        const p = Q(alloc("SAUILayoutModePreference"), "initWithPreferredLayoutMode:reason:", 3, r);
        if (!p) continue;
        const may = T(p, "layoutModePreferenceMayBeImplicitlyInvalidated");
        list.push({ r, may: may === FAIL ? null : !!may, desc: natReasonDesc(p) });
    }
    if (!nat.reasonsLogged) {
        nat.reasonsLogged = true;
        say("布局模式原因: " + list.map(x => `${x.r}=${x.desc || "?"}` +
            (x.may === null ? "" : x.may ? "(会被系统自动收回)" : "(可保持)")).join(" ") +
            `, 宿主当前用 ${hostR === null ? "?" : hostR}`);
    }
    const ok = list.filter(x => x.may === false);
    const hd = list.find(x => x.r === hostR);
    let pick = hd && hd.may === false ? hd : null;    // 宿主自己的原因只要不会被自动收回，就照用
    if (!pick) pick = ok.find(x => /user|gesture|interact|manual/i.test(x.desc)) || ok.find(x => x.r !== hostR) || ok[0];
    if (!pick) pick = list.find(x => x.r === 1) || list.find(x => x.r !== hostR) || list[0];
    nat.reason = pick ? pick.r : (hostR === null ? 1 : hostR);
    say(`布局模式原因: 宿主 ${hostR === null ? "?" : hostR}${hd && hd.desc ? "(" + hd.desc + ")" : ""} -> ${nat.reason === hostR ? "沿用" : "改用"} ${nat.reason}${pick && pick.desc ? "(" + pick.desc + ")" : ""}`);
    return nat.reason;
}

// 什么能把元素展开为大号（和 Shazam 一样）：让宿主优先布局 3，原因用不会被系统自动收回的那个
function natAlertLarge(g, n) {
    if (g !== nat.gen || !nat.assert || nat.alert || nat.alertAssert) return;
    // 1.19：横幅模式一律不展开系统元素（见 natPresent 里的 startBig）
    if (cfg.banner) return;
    const host = Q(nat.el, "alertHost");
    if (!host) {
        if (n < 12) after(0.05, () => natAlertLarge(g, n + 1));
        else say(`展开: 重试 ${n + 1} 次仍没有 alertHost`);
        return;
    }
    nat.host = host;
    const r = natPickReason(host);
    if (has(host, "_updatePreferredLayoutModeAssertionWithPreference:")) {
        const np = M(alloc("SAUILayoutModePreference"), "initWithPreferredLayoutMode:reason:", 3, r);
        nat.alertBlk = np ? M(host, "_updatePreferredLayoutModeAssertionWithPreference:", np) : null;
        nat.alert = np || null;
        nat.alertAssert = nat.alertBlk || (np ? true : null);
    } else if (has(host, "setPreferredLayoutMode:reason:")) {
        M(host, "setPreferredLayoutMode:reason:", 3, r);
        nat.alert = true;
        nat.alertAssert = true;
    } else say("展开: 宿主没有设置布局偏好的方法");
    say(`展开: 第 ${n + 1} 次 -> ${nat.alert ? "已请求" : "未请求"} (原因 ${r})`);
    after(0.8, () => {
        if (g !== nat.gen) return;
        const m = natMode();
        if (m === 3) return;
        say(`展开: 0.8 秒后模式 ${m}，未展开`);
        if (m >= 2) natTrailFor(m, true);
        // 实时活动占着大号位置时系统可能先不给展开：显示时长内再请求几次
        const left = nat.holdUntil - now();
        if (m >= 1 && left > 1.0 && nat.retries < 3) {
            nat.retries++;
            after(0.7, () => {
                if (g !== nat.gen || !nat.assert || natMode() === 3) return;
                say(`展开: 第 ${nat.retries} 次重试`);
                natAlertOff("重试展开");
                natAlertLarge(g, 0);
            });
        }
    });
}

// image leading (and minimal), the name trailing, title and message for the large layout. Registered as preferred 2;
// the host's preference 3 then opens it large
function natPresent(icon, trailT, trailC, primT, secT, hold, own, bid, tag) {
    const test = tag === "test", tapBid = test ? null : bid;
    if (!nat.reopening) nat.reopens = 0;                              // 新通知重置重开计数
    nat.last = { icon, trailT, trailC, primT, secT, own, bid, tag };   // 系统提前收起时按剩余时间重开要用
    let iS = icon, iB = icon;
    if (bid) {
        const fs = natFmtFor(bid, cfg.szS), fb = natFmtFor(bid, cfg.szB);
        const a = natIconGet(bid, fs), b = fb === fs ? a : natIconGet(bid, fb);
        if (a) iS = a;
        if (b) iB = b;
    }
    if (!own) nat.src = null;              // the test: no stock icon
    if ((own || test) && nat.assert && natUpdate(iS, iB, trailT, trailC, primT, secT, hold, own, tapBid)) return true;
    if (nat.assert) nativeHide(`下一个 ${tag}`);
    // 1.19：横幅模式下系统元素**不展开为大号** —— 它只留 idle 尺寸待在横幅起点下面。
    // 否则系统那张 412x96 的胶囊会从横幅上沿露出来一条（横幅自己画的是同一个位置、同一块玻璃）。
    const startBig = cfg.big && !cfg.banner, a = natAvRead(nat.src);
    const avS = natAvSized(a.av, natIconPt(cfg.szS), true), avB = natAvSized(a.av, natIconPt(cfg.szB), false);
    const lead = natImage(a.av ? (startBig ? avB : avS) : (startBig ? iB : iS)), mini = natImage(iS);
    const tt = trailT || "•", tc = curNameC(trailC || cfg.nameC || white());
    // opening large: the time text at once (the name, in its colour, would show while it grows)
    const trail = natText(startBig ? cfg.nowText : tt, font(cfg.bodySz, true), startBig ? curNowC() : tc, 1);
    const prim = primT ? natText(primT, font(cfg.titleSz, true), curTitleC(), 1) : null;
    const sec = primT ? natText(secT || " ", font(cfg.bodySz, false), curBodyC(), 2) : null;
    const cp = M(alloc("SBUISystemApertureContentProvider"), "init");
    if (!cp || !lead || !trail) { say("创建内容提供者失败，中止"); return false; }
    natSet(cp, "setLeadingContentViewProvider:", lead);
    natSet(cp, "setTrailingContentViewProvider:", trail);
    natSet(cp, "setMinimalContentViewProvider:", mini);
    natSet(cp, "setPrimaryContentViewProvider:", prim);
    natSet(cp, "setSecondaryContentViewProvider:", sec);
    const ident = natIdentity(nat.gen + 1);
    if (!ident) { say("创建标识失败，中止（未创建元素）"); return false; }
    const el = M(alloc("SBAlertProvidedContentElement"), "initWithIdentifier:contentProvider:", ident, cp);
    if (!el) { say("创建元素失败，中止"); return false; }
    M(el, "setMinimumSupportedLayoutMode:", 1);
    M(el, "setMaximumSupportedLayoutMode:", 3);
    M(el, "setPreferredLayoutMode:", 2);
    const coord = Q(app(), "systemApertureCoordinator");
    if (!has(coord, "registerElement:")) { say("没有 systemApertureCoordinator，中止"); return false; }
    nat.registering = true;                          // 注册过程中 manager 可能同步来问提醒时长
    let asr = null;
    try { asr = M(coord, "registerElement:", el); } finally { nat.registering = false; }
    const t = now();
    say(`${tag}: 已注册 -> ${cname(asr)} (${a.av ? "群头像" : "应用图标"}, ${secT ? secT.length : 0} 字, 距上一条 ${f1(t - nat.lastAt)} 秒)`);
    if (!asr) return false;
    Object.assign(nat, {
        el, assert: asr, owner: own, bid: tapBid, trail, lead, iconS: iS, iconB: iB, trailText: tt, trailC: tc, lastMode: -1,
        badge: null, av: a.av, avS, avB, avRound: a.round, avView: a.view, openAt: t, lastAt: t, retries: 0,
        alert: null, alertBlk: null, alertAssert: null, holdUntil: t + hold,
        keep: { cp, ident, lead, trail, mini, prim, sec },
        secLen: (secT || "").length,
    });
    adaptState.applied = adaptState.dark === true;      // 新元素的初始颜色就是按 adaptState.dark 选的
    adaptState.waits = 0;
    const g = ++nat.gen;
    nativeWatch(g, 0);
    natAvApply(g, 0);
    if (cfg.adapt) after(0.25, () => { if (g === nat.gen && nat.assert) adaptColors(true); });
    if (cfg.glass) after(0.15, () => { if (g === nat.gen && nat.assert) applyGlass(g); });
    if (cfg.snow) after(0.08, () => { if (g === nat.gen && nat.assert) snowStart(g); });   // 1.17 见 snowRestart
    if (cfg.orb) after(0.06, () => { if (g === nat.gen && nat.assert) orbShow(g); });
    if (startBig) natAlertLarge(g, 0);
    after(hold, () => natHoldEnd(g, 0));
    return true;
}

// a banner came: its picture, its name trailing, title and message when large
function natNotify(p, name, bid, msg, accent) {
    const t0 = now();
    const icon = bid ? natIconGet(bid, 2) : null;
    name = name || "Notification";
    if (msg) msg = msg.replace(/\s*\n+\s*/g, " ");
    nat.src = iconSrc;
    // 1.19 横幅模式：自己画一条液态玻璃横幅（从灵动岛长出来、可手势打断、排队不堆叠）。
    // 系统元素照旧建（点击/长按/锁屏都靠它），只是不展开、被 stockHide 收起来。
    const effHold = cfg.banner ? (cfg.bannerHold || cfg.hold) : cfg.hold;
    if (cfg.banner) {
        const bIcon = bid ? natIconGet(bid, natFmtFor(bid, LBX_ICON * 3)) : null;
        lbxPush({
            title: name, body: msg || "", icon: bIcon || icon,
            bid: bid || null, own: p || null, hold: effHold,
        });
    }
    const ok = natPresent(icon, cut(name, 10), accent, name, msg, effHold, p, bid, "notification");
    say(`通知 ${bid || "-"}: ${ok ? "已显示" : "未显示"} (${f0((now() - t0) * 1000)} ms)`);
    if (!ok) stockRestore(recFor(p), "no element");   // nothing on the island: the banner back
}
// the banner goes on its own (swiped, replaced): the element goes too, unless it is open large
function natBannerGone(p, why) {
    if (!nat.assert || !same(nat.owner, p)) return;
    if (natMode() === 3) { nat.owner = null; say(`展开期间横幅${why}: 保留元素，点击打开应用`); return; }
    nativeHide(`banner ${why}`);
}

// SpringBoard keeps a banner ~3 s before its next one comes: once the element shows it, the hidden banner is let go
function natRelease(p, when) {
    const r = recFor(p);
    if (!r || r.restored || r.released) return;
    if (!isOwner(p) || !same(nat.owner, p)) return;
    r.released = true;
    say(`横幅 ${r.bid || "-"}: ${when}放行（横幅已出现 ${f2(now() - r.t0)} 秒），内容由元素继续显示`);
    releasedAt = now();
    dismissOwnerBanner();
}

function natDefaultAction(p) {             // the banner's own tap: opens the notification (its app, its thread)
    const vc = controllerOf(p);
    if (T(vc, "_executeDefaultAction:", true) === FAIL) { say(`${cname(vc)} 没有默认点击动作`); return false; }
    say("已执行默认点击动作");
    return true;
}
function frontApp() { const fa = Q(app(), "_accessibilityFrontMostApplication"); return fa ? str(Q(fa, "bundleIdentifier")) : null; }
function natOpenApp(bid) {
    const r = T(app(), "launchApplicationWithIdentifier:suspended:", bid, false);
    if (r !== FAIL) { say(`打开 ${bid} -> ${r}`); return; }
    const ws = Q(K("LSApplicationWorkspace"), "defaultWorkspace"), r2 = T(ws, "openApplicationWithBundleID:", bid);
    say(r2 !== FAIL ? `打开 ${bid} (workspace) -> ${r2}` : `无法打开 ${bid}`);
}
function natTapped(eid) {
    const own = nat.owner, bid = nat.bid;
    say(`元素被点击 (${eid}, 模式 ${natMode()}): ${own ? "打开通知" : bid ? "打开应用" : "移除元素"}`);
    nativeHide("点击");
    if (own && natDefaultAction(own)) {
        after(0.8, () => {
            const fb = frontApp();
            say(`点击 0.8 秒后的前台应用: ${fb || "(主屏幕)"}`);
            if (bid && fb !== bid) { say(`点击动作没有打开应用，直接打开 ${bid}`); natOpenApp(bid); }
        });
        return;
    }
    if (bid) natOpenApp(bid);
}

// 长按元素：收起灵动岛元素，重新弹出普通横幅，再用通知控制器原生展开成长按卡片（带微信的操作按钮与回复输入框）
function natLongPressed(eid) {
    const own = nat.owner, dest = nat.dest;
    say(`元素被长按 (${eid}, 模式 ${natMode()}): ${own ? "展开系统通知卡片（可回复）" : "无通知，仅收起"}`);
    if (!own) { nativeHide("长按"); return; }
    const req = Q(own, "notificationRequest") || Q(controllerOf(own), "notificationRequest");
    if (!req || !dest) { say("长按: 没有通知请求，改为打开应用"); nativeHide("长按"); owner = null; natDefaultAction(own); return; }
    nat.passThrough = now() + 8;
    nat.wantLongLook = true;
    nat.sawLongLook = false;
    nat.longPressing = true;
    // 卡片 1.2 秒内没出现：收起元素并记日志
    after(1.2, () => {
        if (!nat.longPressing) return;
        nat.longPressing = false;
        if (nat.assert) { nativeHide("长按超时"); owner = null; say("长按: 卡片 1.2 秒内未出现，收起元素"); }
    });
    let how = "";
    try {
        if (has(dest, "_postNotificationRequest:modal:completion:")) {
            if (T(dest, "_postNotificationRequest:modal:completion:", req, false, null) !== FAIL) how = "_postNotificationRequest:modal:completion:(NO)";
        }
        if (!how && has(dest, "postNotificationRequest:")) {
            if (T(dest, "postNotificationRequest:", req) !== FAIL) how = "postNotificationRequest:";
        }
    } catch (e) { say(`长按: 请求失败 ${e}`); }
    if (how) { say(`长按: 重新弹出通知 (${how})`); return; }
    // 兜底：1.3 的 modal 展开（卡片不带操作按钮）
    nat.longPressing = false;
    nat.wantLongLook = false;
    nativeHide("长按");
    owner = null;
    try {
        if (has(dest, "presentModalBannerAndExpandForNotificationRequest:")) {
            if (T(dest, "presentModalBannerAndExpandForNotificationRequest:", req) !== FAIL) {
                say("长按: 已请求系统通知卡片 (presentModalBannerAndExpandForNotificationRequest:)");
                return;
            }
        }
    } catch (e) { say(`长按: modal 展开失败 ${e}`); }
    nat.passThrough = 0;
    say("长按: 没有可用的展开方法，改为打开应用");
    natDefaultAction(own);
}

// 让通知控制器自己展开长按卡片；trigger 先试 0，没展开再换 1、2、3
function natPresentLongLook(vc) {
    const dest = nat.dest;
    let target = null;
    let pb = null;
    try {
        pb = dest ? Q(dest, "presentedBanner") : null;
        if (pb && has(pb, "presentLongLookAnimated:trigger:completion:")) target = pb;
        if (!target && vc && has(vc, "presentLongLookAnimated:trigger:completion:")) target = vc;
    } catch (e) { say(`长按: 查找通知控制器出错 ${e}`); }
    if (!target) {
        say(`长按: 没有可展开的通知控制器 (presentedBanner=${cname(pb)}, vc=${cname(vc)})`);
        return;
    }
    say(`长按: 展开通知控制器 ${cname(target)}`);
    const triggers = [0, 1, 2, 3];
    function tryAt(i) {
        if (i >= triggers.length) { say("长按: presentLongLook 各 trigger 都未生效"); return; }
        const trg = triggers[i];
        nat.sawLongLook = false;
        if (T(target, "presentLongLookAnimated:trigger:completion:", true, trg, null) === FAIL) {
            say("长按: presentLongLookAnimated:trigger:completion: 调用失败");
            return;
        }
        after(0.5, () => {
            if (nat.sawLongLook) { say(`长按: 已展开系统通知卡片 (presentLongLookAnimated:trigger:completion:, trigger ${trg})`); return; }
            say(`长按: trigger ${trg} 未展开，换下一个`);
            tryAt(i + 1);
        });
    }
    tryAt(0);
}

// the "Test" switch: a sample in the element, opened large as a real one; again while it is open, the new text goes in
let testN = 0;
function runTest() {
    const msg = (testN++ % 2) ? "A slightly longer message, to see whether two lines fit and nothing is cut off." : "Notisland is running 👋";
    const bid = "com.apple.Preferences";
    say("测试");
    const effHold = cfg.banner ? (cfg.bannerHold || cfg.hold) : cfg.hold;
    if (cfg.banner) lbxPush({ title: "Notisland", body: msg, icon: natIconGet(bid, LBX_ICON * 3),
        bid: bid, own: null, hold: effHold });
    natPresent(natIconGet(bid, 2), "Notisland", white(), "Notisland", msg, effHold, null, bid, "test");
}

function offAll() {
    nativeHide("插件关闭");
    try { lbxHideAll("插件关闭"); } catch (e) {}
    owner = null;
    for (const r of recs) stockRestore(r, "off");
    recs = [];
}

// ---------------------------------------------------------------- 提醒时长（3 秒就收起的真正原因）
// SBAlertProvidedContentElement 带提醒行为：SpringBoard 通过 alertingDurationForHost: 取得停留时长（默认约 3 秒），
// 到点提醒断言失效，元素先降为 mode 0、随即 -1 被移除。这里只把「本插件元素所在的宿主」的时长改成 显示时长 + 2 秒。
const hostSaid = {};
function isOurHost(h) {
    if (!h) return false;
    if (nat.registering) return true;                  // 注册过程中 manager 同步来问，宿主还没存下来
    if (nat.host && same(h, nat.host)) return true;
    try {
        const id = str(Q(h, "elementIdentifier"));
        if (id && id.indexOf(NATIVE_ID) === 0) return true;
        const prov = Q(h, "elementViewProvider") || Q(h, "element");
        if (prov) {
            if (nat.el && same(prov, nat.el)) return true;
            const pid = str(Q(prov, "elementIdentifier"));
            if (pid && pid.indexOf(NATIVE_ID) === 0) return true;
        }
    } catch (e) {}
    return false;
}
function alertDurationHook(clsName, sel, selfIsHost) {
    try {
        const ok = hook(clsName, sel, function (self, orig, host) {
            try {
                const h = selfIsHost ? self : host;
                if (isOurHost(h)) {
                    const d = Math.max(2, cfg.hold + 2);
                    const key = clsName + ":" + sel;
                    if (!hostSaid[key]) { hostSaid[key] = true; say(`提醒时长: ${clsName} ${sel} 命中本插件宿主 ${cname(h)} -> ${f1(d)} 秒`); }
                    return d;
                }
                const other = "other:" + clsName;
                if (!hostSaid[other]) { hostSaid[other] = true; say(`提醒时长: ${clsName} ${sel} 命中其他宿主 ${cname(h)}，用系统默认`); }
            } catch (e) { say(`提醒时长 hook 出错: ${e}`); }
            return orig();
        });
        return ok ? 1 : 0;
    } catch (e) { say(`提醒时长 hook ${clsName} ${sel} 失败: ${e}`); return 0; }
}
function hookAlertDuration() {
    return alertDurationHook("SAUISystemApertureManager", "alertingDurationForHost:", false)
         + alertDurationHook("SBSystemApertureViewController", "alertingDurationForHost:", false)
         + alertDurationHook("SAUILayoutSpecifyingElementViewController", "_defaultAlertingDuration", true);
}

// ---------------------------------------------------------------- hooks
const D = "SBNotificationBannerDestination";
const hAppear = hook(D, "presentableWillAppearAsBanner:", (self, orig, p) => {
    orig();
    try { bannerWillAppear(self, p); } catch (e) { say(`出现回调: ${e}`); }
});
const hDisappear = hook(D, "presentableWillDisappearAsBanner:withReason:", (self, orig, p, reason) => {
    try { bannerWillDisappear(p, reason); } catch (e) { say(`消失回调: ${e}`); }
    orig();
});
const hDidAppear = hook(D, "presentableDidAppearAsBanner:", (self, orig, p) => {
    orig();
    try { bannerDidAppear(p); } catch (e) { say(`已出现回调: ${e}`); }
});
hasDidDisappear = hook(D, "presentableDidDisappearAsBanner:withReason:", (self, orig, p, reason) => {
    orig();
    try { bannerDidDisappear(p); } catch (e) { say(`已消失回调: ${e}`); }
});
const hLongLook = hook(D, "longLookWillPresentForNotificationViewController:", (self, orig, vc) => {
    try { longLookWillPresent(); } catch (e) { say(`长按下拉: ${e}`); }
    orig();
});
const hTap = hook("SAUIElementViewController", "handleElementTap:", (self, orig, t) => {
    const r = orig();
    if (nat.assert) after(0.02, () => {
        const eid = str(Q(Q(self, "elementViewProvider"), "elementIdentifier"));
        if (nat.assert && eid && eid.startsWith(NATIVE_ID)) natTapped(eid);
    });
    return r;
});
function longPressHook(sel) {
    return hook("SAUIElementViewController", sel, (self, orig, ...args) => {
        const r = orig();
        if (nat.assert) after(0.02, () => {
            const eid = str(Q(Q(self, "elementViewProvider"), "elementIdentifier"));
            if (nat.assert && eid && eid.startsWith(NATIVE_ID)) natLongPressed(eid);
        });
        return r;
    });
}
// 1.19：横幅的点击 / 上滑。横幅有自己的窗口且自己接触摸，所以 hook 它自己视图的触摸回调；
// 只取 touchesBegan / touchesEnded 两个（一次触摸各一次），不碰 touchesMoved，免得每帧过主线程。
let hBannerTouch = 0;
for (const sel of ["touchesBegan:withEvent:", "touchesEnded:withEvent:"]) {
    const down = sel.indexOf("Began") >= 0;
    let ok = false;
    try {
        ok = hook("UIView", sel, (self, orig, ...args) => {
            try {
                if (cfg.banner && LBX.live && same(self, LBX.view)) {
                    if (down) lbxDown(args[0]); else lbxUp(args[0]);
                }
            } catch (e) {}
            return orig(...args);
        });
    } catch (e) { ok = false; }
    if (ok) hBannerTouch++;
}
let hLongPress = longPressHook("handleElementLongPress:");
if (!hLongPress) hLongPress = longPressHook("handleLongPress:");
const hAlertDur = hookAlertDuration();
loadSettings();
let lastTest = !!P("test");
onPrefs(() => {
    const hadBanner = cfg.banner;
    loadSettings();
    if (hadBanner && !cfg.banner) { try { lbxHideAll("开关关闭"); } catch (e) {} }
    const t = !!P("test");
    if (t !== lastTest) { lastTest = t; runTest(); }
});
onSwitch(on => { if (on) loadSettings(); else offAll(); });
say(`就绪 ${VERSION}: hook 出现 ${hAppear}, 消失 ${hDisappear}, 已出现 ${hDidAppear}, 已消失 ${hasDidDisappear}, ` +
    `长按下拉 ${hLongLook}, 点击 ${hTap}, 长按 ${hLongPress}, 横幅触摸 ${hBannerTouch}, 提醒时长 hook ${hAlertDur}${hAppear && hDisappear ? "" : " - 看不到横幅，只有测试能用"}; ${device.model}, @${scale}x`);
