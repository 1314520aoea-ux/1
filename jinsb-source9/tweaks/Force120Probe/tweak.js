// 120Hz 检测（酷安）v1.3 —— jinsb 应用插件（app: com.coolapk.app）
//
// 确认「App 内 120Hz」是否生效：读进程里的环境变量 CA_FORCE_120HZ，再数 App 里真实的高频回调
// （滚动、布局、绘制）每秒跑多少次——滑动时这些回调就是一帧一次，能不能到 100+ 就是 120 有没有生效。
// 日志关键字 "[120Hz检测]"。
//
// 版本说明：
// 1.1  jinsb 不允许注入 iOS 自带系统应用（设置里点 Inject 会提示「不支持 iOS 自带的系统应用」），
//      所以改注入第三方 App 酷安（com.coolapk.app）。
// 1.2  （已废弃）想过用 CADisplayLink.actualFramesPerSecond 读帧率：jinsb 脚本层没有能当 target 的对象，
//      链接一挂上去就失效，日志里从来没有出现过帧率行。
// 1.3  改为 hook 真实回调计数，不做任何推算：
//      - UIScrollView 的滚动回调（滚动时每帧一次）
//      - UIView 的 layoutSubviews（布局时）
//      - CALayer 的 display（绘制时）
//      每 2 秒报一次「最近 2 秒 N 次 -> 约 X/s」。滑动时 X 接近 120 = 120Hz 生效；60 左右 = 还是 60Hz。
//      静止界面不产生回调，报 0 是正常的，所以日志只在这 2 秒内有回调时才打印。
//
// 用法：jinsb → Apps → 酷安 → 打开「120Hz 检测」开关 → Inject → 打开酷安，上下快速滑动，看日志。
//   * 环境 CA_FORCE_120HZ=1 + 滑动时 约 100~120/s  -> 注入生效，App 内真的跑 120
//   * 环境 CA_FORCE_120HZ=(没有)                  -> 注入没进到 App（查主插件有没有「已为即将启动的 com.coolapk.app 注入」）
//   * 环境有 1 + 滑动时仍是 60/s                  -> 这个系统版本上光靠环境变量不够，要换别的手段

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
var lowPower = false, thermal = -1, envVal = null;
try {
    var pi = C("NSProcessInfo").processInfo();
    var env = pi.environment();
    var v = env && env.CA_FORCE_120HZ;
    envVal = (v !== undefined && v !== null) ? String(v) : null;
    lowPower = pi.isLowPowerModeEnabled() === true;
    thermal = pi.thermalState();
    say("环境 CA_FORCE_120HZ=" + (envVal === null ? "(没有)" : envVal) + " 低电量=" + lowPower + " 热状态=" + thermal);
} catch (e) { say("读环境失败 " + e); }
try { say("UIScreen.maximumFramesPerSecond=" + C("UIScreen").mainScreen().maximumFramesPerSecond()); } catch (e) {}
try {
    var d = C("CADisplay").mainDisplay();
    say("CADisplay refreshHz=" + hzOf(d.refreshRate()) + " hardwareHz=" + hzOf(d.hardwareRefreshRate()) +
        " heartbeatHz=" + hzOf(d.heartbeatRate()) + " minFrameDuration=" + d.minimumFrameDuration());
} catch (e) {}

// ---------------- 真实回调计数 ----------------
// 每条通道各自计数，每 2 秒汇总一次。这些回调在滑动时都是一帧一次，频率直接反映实际刷新率。
var counts = { scroll: 0, layout: 0, display: 0 };
var hooked = { scroll: false, layout: false, display: false };

function attach(name, clsName, sel, key) {
    try {
        hook(clsName, sel, function (self, orig) {
            counts[key]++;
            return orig();
        });
        hooked[key] = true;
        return true;
    } catch (e) {
        return false;
    }
}

// 滚动：iOS 17+ 内部是 _didScroll，老版本是 _scrollViewDidScroll / didScroll；逐个试，能挂上就算
var scrollSels = ["_didScroll", "didScroll", "_scrollViewDidScroll", "setContentOffset:"];
for (var i = 0; i < scrollSels.length && !hooked.scroll; i++) attach("scroll", "UIScrollView", scrollSels[i], "scroll");
// 布局与绘制：UIKit 每帧布局/绘制都会经过这两个
attach("layout", "UIView", "layoutSubviews", "layout");
attach("display", "CALayer", "display", "display");

say("已挂计数回调: 滚动 " + (hooked.scroll ? "是" : "否") + ", 布局 " + (hooked.layout ? "是" : "否") +
    ", 绘制 " + (hooked.display ? "是" : "否") + "（每一项都要 App 真的滑起来才会有数字）");

var WINDOW = 2.0;                     // 每 2 秒汇总
var lastSay = "", lastAt = Date.now();

function verdict(fps) {
    if (fps >= 100) return " -> 120Hz 生效";
    if (fps >= 75) return " -> 略高于 60，可能在动画收尾";
    if (fps >= 50) return " -> 仍是 60Hz 档";
    if (fps >= 20) return " -> 低于 60，界面不连贯或刚起步";
    return " -> 很少的回调，界面基本静止";
}

every(WINDOW, function () {
    var t = Date.now(), dt = (t - lastAt) / 1000;
    if (!(dt > 0.2) || dt > WINDOW * 3) dt = WINDOW;   // 第一轮/时钟跳变：按名义窗口算，不丢样本
    lastAt = t;
    const sr = counts.scroll / dt, lr = counts.layout / dt, dr = counts.display / dt;
    const peak = Math.max(sr, lr, dr);               // 三条通道同一次刷新会同时触发，取峰值才是帧率
    const total = counts.scroll + counts.layout + counts.display;
    counts.scroll = counts.layout = counts.display = 0;
    if (!(total > 0)) return;                       // 静止：不打印，免得把 0 当成结论
    const line = "最近 " + dt.toFixed(1) + " 秒: 滚动 " + Math.round(sr) + "/s 布局 " + Math.round(lr) +
        "/s 绘制 " + Math.round(dr) + "/s，帧率 约 " + Math.round(peak) + "/s" + verdict(peak);
    if (line === lastSay) return;                   // 同样的数字不重复刷
    lastSay = line;
    say(line);
    if (envVal !== "1") say("提示: 环境变量没进到这个进程，注入未生效（先看主插件日志的注入确认行）");
    else if (lowPower) say("提示: 低电量模式会把上限压到 60，关掉低电量再看");
    else if (thermal >= 2) say("提示: 设备在散热降频（热状态 " + thermal + "），冷却后再看");
});
