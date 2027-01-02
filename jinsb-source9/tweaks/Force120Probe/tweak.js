// 120Hz 检测（酷安）v1.5 —— jinsb 应用插件（app: com.coolapk.app）
//
// 确认「App 内 120Hz」是否生效：读进程里的环境变量 CA_FORCE_120HZ，再数 App 里真实的高频回调
// （滚动、布局、绘制、事务提交）每秒跑多少次——滑动时这些回调就是一帧一次，能不能到 100+ 就是 120 有没有生效。
// 日志关键字 "[120Hz检测]"。
//
// 版本说明：
// 1.1  jinsb 不允许注入 iOS 自带系统应用（设置里点 Inject 会提示「不支持 iOS 自带的系统应用」），
//      所以改注入第三方 App 酷安（com.coolapk.app）。
// 1.2  （已废弃）想过用 CADisplayLink.actualFramesPerSecond 读帧率：jinsb 脚本层没有能当 target 的对象，
//      链接一挂上去就失效，日志里从来没有出现过帧率行。
// 1.3  改为 hook 真实回调计数（滚动 / 布局 / 绘制），每 2 秒汇总。真机日志证明这个思路对，但有个坑：
//      静止时 `if (!(total > 0)) return;` 一行都不打，用户滑一下再切走，日志里就只剩启动那几行，
//      看不出「探针到底在不在数」。而且只挂了 UIScrollView 的一个滚动 selector，酷安的实际实现
//      可能走的是另一个 —— 通道太少，容易全 0。
// 1.4  只解决可见性和通道覆盖，判断逻辑不变：
//      - 滚动通道扩到 4 个 selector（_didScroll / didScroll / _scrollViewDidScroll / setContentOffset:），
//        另加 setBounds: 和 _setContentOffset:；能挂上几个就挂几个，全部一起数。
//      - 布局通道扩到 UIView / UIScrollView / UICollectionView / UITableView 四个类的 layoutSubviews。
//      - 新增事务通道：+[CATransaction commit]（Core Animation 每帧提交一次，最贴近「帧」的东西）。
//      - 静止也报：每 2 秒一行，滑完打「停止 · 本次峰值 N/s」，一直没滑就每 10 秒提醒一次「还没回调」。
//      - 启动时直接给结论：环境 + 屏幕上限都允许 120 时，明说「现在只差滑动时的读数」。
// 1.5  真机 log(11)：三行结论 + 「已挂计数回调 滚动 6 / 布局 4 / 绘制 1 / 事务 1」都出来了，
//      但从头到尾**没有一行「最近 N 秒: 滚动 …」**——说明 every(2.0) 的定时器在 App 进程里一次没触发
//      （jinsb 的 every 是 dispatch_source 定时器，App 进程被挂起/限频时会漏跳），所以补两路兜底：
//      1) 汇总函数挂到已经确认能触发的滚动/绘制回调上（每秒几十上百次，内部仍按 2 秒节流）；
//      2) 再挂 every(0.5) 的看门狗，0.5 秒一跳、内部同样 2 秒节流。
//      三路谁先到都能出「最近 N 秒」那行，并且第一行会写明是不是靠看门狗兜的底。
//
// 用法：jinsb → Apps → 酷安 → 打开「120Hz 检测」开关 → Inject → 打开酷安，上下快速滑动，看日志。
//   * 滑动时 约 100~120/s  -> 注入生效，App 内真的跑 120
//   * 滑动时 约 60/s       -> 这个系统版本上光靠环境变量不够，要换别的手段
//   * 一直是「还没回调」    -> 探针没挂上，把日志发我（会缺帧率行，但有「已挂计数回调」那行作对照）

function say() {
    var a = [];
    for (var i = 0; i < arguments.length; i++) a.push(String(arguments[i]));
    try { log("[120Hz检测] " + a.join(" ")); } catch (e) {}
}
function C(n) { try { return cls(n); } catch (e) { return null; } }
function hzOf(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    if (n < 1) return Math.round(1 / n);
    return Math.round(n);
}

try { say("运行在 " + C("NSBundle").mainBundle().bundleIdentifier()); } catch (e) {}

// ---------------- 环境与硬件能力 ----------------
var lowPower = false, thermal = -1, envVal = null, screenMax = null, refreshHz = null;
try {
    var pi = C("NSProcessInfo").processInfo();
    var env = pi.environment();
    var v = env && env.CA_FORCE_120HZ;
    envVal = (v !== undefined && v !== null) ? String(v) : null;
    lowPower = pi.isLowPowerModeEnabled() === true;
    thermal = pi.thermalState();
    say("环境 CA_FORCE_120HZ=" + (envVal === null ? "(没有)" : envVal) + " 低电量=" + lowPower + " 热状态=" + thermal);
} catch (e) { say("读环境失败 " + e); }
try {
    screenMax = C("UIScreen").mainScreen().maximumFramesPerSecond();
    say("UIScreen.maximumFramesPerSecond=" + screenMax);
} catch (e) {}
try {
    var d = C("CADisplay").mainDisplay();
    refreshHz = hzOf(d.refreshRate());
    say("CADisplay refreshHz=" + refreshHz + " hardwareHz=" + hzOf(d.hardwareRefreshRate()) +
        " heartbeatHz=" + hzOf(d.heartbeatRate()) + " minFrameDuration=" + d.minimumFrameDuration());
} catch (e) {}

// 启动就给结论，省得用户盯着日志猜
if (envVal === "1" && (refreshHz >= 120 || screenMax >= 120)) {
    say("结论: 注入已生效（环境变量在进程里），屏幕也允许 " + (refreshHz || screenMax) +
        "Hz —— 现在只差滑动时的读数：去酷安里上下快速滑一下");
} else if (envVal !== "1") {
    say("结论: 环境变量没进到这个进程，注入没生效（看主插件日志里有没有「已为即将启动的 com.coolapk.app 注入」）");
} else {
    say("结论: 环境变量在，但屏幕这次只报到 " + (refreshHz || screenMax) + "Hz（低电量/散热会把上限压下来）");
}

// ---------------- 真实回调计数 ----------------
// 每条通道各自计数，每 2 秒汇总一次。滑动时这些回调都是一帧一次，频率直接反映实际刷新率。
// 通道多挂几个：不同 App、不同系统版本走的实现不同，能挂上是哪个就用哪个，全挂上也不会重复算
// （汇总时取峰值，不取总和 —— 同一次刷新会同时打到好几条通道）。
var counts = { scroll: 0, layout: 0, display: 0, commit: 0 };
var hooked = { scroll: 0, layout: 0, display: 0, commit: 0 };
var hookedNames = [];

function attach(clsName, sel, key) {
    try {
        hook(clsName, sel, function (self, orig) {
            counts[key]++;
            // 1.5：顺便在回调最密的通道上驱动汇总（every 在 App 进程里可能不跑，见下面 tick 的注释）
            if (key !== "layout" || (callbackTicks & 15) === 0) onHotCallback();
            return orig();
        });
        hooked[key]++;
        hookedNames.push(clsName + "." + sel);
        return true;
    } catch (e) {
        return false;
    }
}

// 滚动：iOS 17+ 内部是 _didScroll，更早是 _scrollViewDidScroll / didScroll；UIScrollView 每帧改 contentOffset，
// 所以 setContentOffset: / _setContentOffset: / setBounds: 也都是一帧一次。能挂几个挂几个。
var scrollSels = ["_didScroll", "didScroll", "_scrollViewDidScroll", "setContentOffset:", "_setContentOffset:", "setBounds:"];
for (var i = 0; i < scrollSels.length; i++) attach("UIScrollView", scrollSels[i], "scroll");
// 布局：各家的 layoutSubviews 都挂上（子类覆盖了父类的实现时，只挂 UIView 是收不到数的）
var layoutClasses = ["UIView", "UIScrollView", "UICollectionView", "UITableView"];
for (var j = 0; j < layoutClasses.length; j++) attach(layoutClasses[j], "layoutSubviews", "layout");
// 绘制：CALayer.display 在需要重绘时调用
attach("CALayer", "display", "display");
// 事务：Core Animation 每帧提交一次 CATransaction，这是最贴近「帧」的计数
attach("+CATransaction", "commit", "commit");

say("已挂计数回调: 滚动 " + hooked.scroll + " 个, 布局 " + hooked.layout + " 个, 绘制 " + hooked.display +
    " 个, 事务 " + hooked.commit + " 个" + (hooked.scroll + hooked.layout + hooked.display + hooked.commit ? "" :
    " —— 一个都没挂上，这个 App 里 hook 被拒了"));
if (hookedNames.length) say("通道: " + hookedNames.join(" "));

var WINDOW = 2.0;                     // 每 2 秒汇总
var lastSay = "", lastAt = Date.now();
var peakMax = 0, everActive = false, idleTicks = 0, stopSaid = false, ticks = 0;

function verdict(fps) {
    if (fps >= 100) return " -> 120Hz 生效";
    if (fps >= 75) return " -> 略高于 60，可能在动画收尾";
    if (fps >= 50) return " -> 仍是 60Hz 档";
    if (fps >= 20) return " -> 低于 60，界面不连贯或刚起步";
    return " -> 回调很少，还没真正滑起来";
}

function tick() {
    ticks++;
    var t = Date.now(), dt = (t - lastAt) / 1000;
    if (!(dt > 0.2) || dt > WINDOW * 3) dt = WINDOW;   // 第一轮/时钟跳变：按名义窗口算，不丢样本
    lastAt = t;
    const sr = counts.scroll / dt, lr = counts.layout / dt, dr = counts.display / dt, cr = counts.commit / dt;
    const peak = Math.max(sr, lr, dr, cr);           // 同一次刷新会同时打到几条通道，取峰值才是帧率
    const total = counts.scroll + counts.layout + counts.display + counts.commit;
    counts.scroll = counts.layout = counts.display = counts.commit = 0;

    if (!(total > 0)) {
        // 静止。1.3 在这里直接 return，日志里就永远只有启动那几行 —— 用户看不出探针在不在数。
        if (everActive && !stopSaid) {
            stopSaid = true;
            say("停止: 界面不动了。本次滑动峰值 约 " + Math.round(peakMax) + "/s" + verdict(peakMax));
        } else if (!everActive && (idleTicks % 5) === 0) {
            say("等待回调: 还没有任何计数（已等 " + (idleTicks * WINDOW) + " 秒）。请到酷安里上下快速滑动一下" +
                (hookedNames.length ? "" : " —— 注意本次一个通道都没挂上"));
        }
        idleTicks++;
        return;
    }
    idleTicks = 0;
    everActive = true;
    if (peak > peakMax) peakMax = peak;
    const line = "最近 " + dt.toFixed(1) + " 秒: 滚动 " + Math.round(sr) + "/s 布局 " + Math.round(lr) +
        "/s 绘制 " + Math.round(dr) + "/s 事务 " + Math.round(cr) + "/s，帧率 约 " + Math.round(peak) + "/s" + verdict(peak);
    if (line === lastSay) return;                    // 同样的数字不重复刷
    lastSay = line;
    stopSaid = false;
    say(line);
    if (envVal !== "1") say("提示: 环境变量没进到这个进程，注入未生效（先看主插件日志的注入确认行）");
    else if (lowPower) say("提示: 低电量模式会把上限压到 60，关掉低电量再看");
    else if (thermal >= 2) say("提示: 设备在散热降频（热状态 " + thermal + "），冷却后再看");
}
// 1.5：原来的 every(2.0) 在 App 进程里一次都没触发（真机 log(11) 从头到尾没有一行「最近 N 秒」），
// 所以在 every 之外再挂两路兜底，哪一路先到都能汇总：
//   1) 把汇总函数挂到已经确认能触发的滚动/布局回调上 —— 真机上这些回调每秒几十上百次，顺便按 2 秒节流；
//   2) 再挂一个 every(0.5) 的看门狗，0.5 秒一跳，内部仍然按 2 秒汇总（就算 every(2.0) 不跑也有别的路）。
var lastTickAt = Date.now();
function tickThrottled() {
    var t = Date.now();
    if (t < lastTickAt) lastTickAt = t;               // 时钟被回拨 / 首次进入：别让节流卡死
    if (t - lastTickAt < WINDOW * 1000 - 120) return;
    lastTickAt = t;
    try { tick(); } catch (e) { say("汇总出错: " + e); }
}
var watchdogSaid = false;
every(WINDOW, function () { lastTickAt = Date.now(); try { tick(); } catch (e) { say("汇总出错: " + e); } });
every(0.5, function () {
    if (!watchdogSaid && ticks === 0) {
        watchdogSaid = true;
        say("看门狗: every(2.0) 没被调度，改用 0.5 秒这一路汇总（App 里长周期定时器可能被系统限制）");
    }
    tickThrottled();
});
// 把汇总挂到回调最密的几个通道上（每个 hook 里已经加了 counts++，这里只补一个轻量节流汇总）
var callbackTicks = 0;
function onHotCallback() {
    callbackTicks++;
    tickThrottled();
}
