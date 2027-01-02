// 120Hz 检测（酷安）v1.1 —— jinsb 应用插件（app: com.coolapk.app）
//
// 用来确认「App 内 120Hz」是否生效：在 App 进程里读环境变量 CA_FORCE_120HZ，再用一个显示链接测 App 内
// 实际拿到的帧率。日志关键字 "[120Hz检测]"。
// 1.1：jinsb 不允许注入 iOS 自带的系统应用（设置里点 Inject 会提示「不支持 iOS 自带的系统应用」），
//   所以改注入第三方 App 酷安（com.coolapk.app）。
// 用法：jinsb → Apps → 酷安 → 打开「120Hz 检测」开关 → Inject，然后打开酷安随便上下滑动，看日志里 [120Hz检测] 开头的行。
//   * 环境 CA_FORCE_120HZ=1 且 App 内帧率 120 FPS → 注入生效、App 内 120 可用（主屏幕的 60/80 是 SpringBoard 被系统限住）
//   * 环境 CA_FORCE_120HZ=(没有) → 注入没进到 App（看主插件日志有没有「已为即将启动的 com.coolapk.app 注入」）
//   * 环境有 1 但帧率 60 → 这个系统版本上光靠环境变量不够，需要别的方法

function say() {
    try {
        var a = [];
        for (var i = 0; i < arguments.length; i++) a.push(String(arguments[i]));
        log("[120Hz检测] " + a.join(" "));
    } catch (e) {}
}
function C(n) { try { return cls(n); } catch (e) { return null; } }
function hzOf(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    if (n < 1) return Math.round(1 / n);
    return Math.round(n);
}

try { say("运行在 " + C("NSBundle").mainBundle().bundleIdentifier()); } catch (e) {}
try {
    var pi = C("NSProcessInfo").processInfo();
    var env = pi.environment();
    var v = env && env.CA_FORCE_120HZ;
    say("环境 CA_FORCE_120HZ=" + (v !== undefined && v !== null ? String(v) : "(没有)") +
        " 低电量=" + pi.isLowPowerModeEnabled() + " 热状态=" + pi.thermalState());
} catch (e) { say("读环境失败 " + e); }
try { say("UIScreen.maximumFramesPerSecond=" + C("UIScreen").mainScreen().maximumFramesPerSecond()); } catch (e) {}
try {
    var d = C("CADisplay").mainDisplay();
    say("CADisplay refreshHz=" + hzOf(d.refreshRate()) + " hardwareHz=" + hzOf(d.hardwareRefreshRate()) + " heartbeatHz=" + hzOf(d.heartbeatRate()) + " minFrameDuration=" + d.minimumFrameDuration());
} catch (e) {}

var link = null;
try {
    var NSObject = C("NSObject"), CADisplayLink = C("CADisplayLink"), NSRunLoop = C("NSRunLoop");
    if (NSObject && CADisplayLink && NSRunLoop) {
        var target = NSObject.alloc().init();
        link = CADisplayLink.displayLinkWithTarget_selector_(target, "self");
        if (link) {
            link.setPreferredFrameRateRange_([10, 120, 120]);
            link.addToRunLoop_forMode_(NSRunLoop.mainRunLoop(), "kCFRunLoopCommonModes");
            say("已创建显示链接（范围 [10,120,120]），帧率变化时每秒报一次");
        }
    }
} catch (e) { say("创建显示链接失败 " + e); }
if (!link) say("没有可用的显示链接，只能看环境变量");

var last = -1;
if (link) {
    every(1.0, function () {
        var f = 0;
        try { f = Number(link.actualFramesPerSecond()); } catch (e) { f = 0; }
        if (!(f > 0)) return;
        var n = Math.round(f);
        if (n === last) return;
        last = n;
        say("App 内帧率 " + n + " FPS");
    });
}
