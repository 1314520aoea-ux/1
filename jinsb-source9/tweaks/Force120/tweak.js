// 120Hz 高刷 v1.5 —— jinsb 脚本插件（SpringBoard）
//
// 移植自 kolbicz/Cyanide 的 force120（CA_FORCE_120HZ），并加上实时帧率显示。
//
//  * App 内 120Hz：QuartzCore 的调试开关 CA_FORCE_120HZ 会让进程里每个显示链接（滚动）和每个动画都请求 120Hz，
//    没有东西在动时没有请求，屏幕仍可降频。App 从环境变量读到它。SpringBoard 在启动 App 前由
//    -[SBApplicationSceneHandle _createProcessExecutionContextFromContext:entity:] 造好进程环境，这里 hook 它，
//    在环境里补上 CA_FORCE_120HZ=1。已经开着的 App 要关掉重开才会生效。
//    （不 hook +[FBApplicationProcess _internalDebugEnvironmentVariables]：它在 FrontBoard 的后台队列里调用，
//      jinsb 的 hook 只拦得住 SpringBoard 主线程上的调用，拦后台线程会崩。）
//  * 主屏幕 120Hz：iOS 27 上 SpringBoard 自己请求的已经是 [80..120]，但系统把没有 CA_FORCE_120HZ 的进程限在
//    80Hz 以下；要解除得给 SpringBoard 自己开 CA_FORCE_120HZ（C 函数 CASetDebugOption），jinsb 脚本调不了
//    C 函数。1.3 试过改 CADisplayLink / CAAnimation 的帧率范围，实测会把主屏幕滚动、文件夹、多任务手势弄坏
//    （最小帧率被改成 120，系统给不了 120，动画/显示链接停住），1.4 已全部去掉；CAWindowServerDisplay 改面板
//    实测设了也不生效，同样去掉。
//  * 实时帧率：左上角悬浮一个胶囊，用 CADisplayLink 数帧，每 0.5 秒刷新一次。胶囊在 SpringBoard 里：主屏幕受
//    系统限制显示 60（静止）/ 80（滑动）；进 App 滚动时如果 App（已注入 CA_FORCE_120HZ）把面板拉到 120，
//    这里也会显示 120。
//
// 1.5：每次给 App 注入都写日志（带 App 的 bundle id，不再只记前 3 次）；帧率胶囊仍只反映 SpringBoard 自己
//   （主屏幕 60/80），App 内实际帧率用同源的「120Hz 检测」插件在设置里测。
// 日志关键字 "[120Hz]"。

const VERSION = "1.5";
const TAG = "[120Hz]";
const HUD_RANGE = [10, 120, 120];          // 最小 10 保证系统能满足，最大/首选 120
const FPS_POLL = 0.5;

function say() {
    try {
        var a = [];
        for (var i = 0; i < arguments.length; i++) a.push(String(arguments[i]));
        log(TAG + " " + a.join(" "));
    } catch (e) {}
}
function C(name) { try { return cls(name); } catch (e) { return null; } }
function P(k, d) {
    try { var v = pref(k); return v === undefined || v === null ? d : v; } catch (e) { return d; }
}
function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }

var said = {};
function once(key, msg) { if (said[key]) return; said[key] = true; say(msg); }
function fmt(v) { try { return JSON.stringify(v); } catch (e) { return String(v); } }
function call(obj, sel) {
    try {
        if (!obj) return null;
        var fn = obj[sel];
        if (typeof fn !== "function") return null;
        var r = fn.call(obj);
        return r === undefined ? null : r;
    } catch (e) { return null; }
}
// 从 entity / context / 进程上下文里尽力取 App 的 bundle id（取不到就空）
function appIdOf(entity, context, r) {
    var v;
    v = call(entity, "bundleIdentifier"); if (v) return String(v);
    var app = call(entity, "application");
    v = call(app, "bundleIdentifier"); if (v) return String(v);
    v = call(call(app, "info"), "bundleIdentifier"); if (v) return String(v);
    v = call(call(r, "identity"), "bundleIdentifier"); if (v) return String(v);
    v = call(context, "bundleIdentifier"); if (v) return String(v);
    return "";
}

// CADisplay（QuartzCore）：refreshRate / hardwareRefreshRate / heartbeatRate 是周期（秒），换算成 Hz；
// minimumFrameDuration 是心跳（1/240 秒）的份数：2 = 1/120 秒 = 120Hz
function hzOf(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    if (n < 1) return Math.round(1 / n);
    return Math.round(n);
}
function displayInfo() {
    var out = {};
    try {
        var CADisplay = C("CADisplay");
        var d = CADisplay ? CADisplay.mainDisplay() : null;
        if (!d) { out.err = "no CADisplay"; return out; }
        try { out.heartbeat = d.heartbeatRate(); out.heartbeatHz = hzOf(out.heartbeat); } catch (e) { out.heartbeat = "err"; }
        try { out.refresh = d.refreshRate(); out.refreshHz = hzOf(out.refresh); } catch (e) { out.refresh = "err"; }
        try { out.hardware = d.hardwareRefreshRate(); out.hardwareHz = hzOf(out.hardware); } catch (e) { out.hardware = "err"; }
        try { out.minFrameDuration = d.minimumFrameDuration(); } catch (e) { out.minFrameDuration = "err"; }
    } catch (e) { out.err = String(e); }
    return out;
}

// ---------------------------------------------------------------- 设置
var cfg = { apps: true, fps: true };
function loadCfg() {
    cfg.apps = !!P("apps", true);
    cfg.fps = !!P("fps", true);
}
function cfgText() {
    return "App 内 120Hz " + (cfg.apps ? "开" : "关") + " · 帧率显示 " + (cfg.fps ? "开" : "关");
}

// ---------------------------------------------------------------- App 内 120Hz（进程环境 CA_FORCE_120HZ）
var appsState = { installed: false, count: 0 };

function hookApps() {
    if (appsState.installed) return true;
    var ok = false;
    try {
        ok = hook("SBApplicationSceneHandle", "_createProcessExecutionContextFromContext:entity:", function (self, orig, context, entity) {
            var r = orig(context, entity);
            try {
                if (cfg.apps && r) {
                    var env = r.environment();
                    if (!env || typeof env !== "object") env = {};
                    if (env.CA_FORCE_120HZ !== "1") {
                        env.CA_FORCE_120HZ = "1";
                        r.setEnvironment_(env);
                        appsState.count++;
                        var bid = appIdOf(entity, context, r);
                        say("App 内 120Hz: 已为即将启动的 " + (bid || "App") + " 注入 CA_FORCE_120HZ=1（第 " + appsState.count + " 次）");
                    }
                }
            } catch (e) { say("App 内 120Hz: 注入环境失败 " + e); }
            return r;
        });
    } catch (e) { say("App 内 120Hz: hook 异常 " + e); }
    appsState.installed = !!ok;
    if (!ok) say("App 内 120Hz: 没有找到 SBApplicationSceneHandle _createProcessExecutionContextFromContext:entity:，此功能不可用");
    return appsState.installed;
}

// ---------------------------------------------------------------- 实时帧率（左上角胶囊）
var hud = { win: null, pill: null, label: null, link: null, target: null, timer: null, running: false, last: -1, polls: 0, lastLog: 0 };

function pickScene() {
    try {
        var app = C("UIApplication");
        if (!app) return null;
        var scenes = app.sharedApplication().connectedScenes();
        if (!scenes) return null;
        var arr = scenes.allObjects();
        if (!arr || !arr.length) return null;
        for (var i = 0; i < arr.length; i++) {
            var s = arr[i];
            try { if (Number(s.activationState()) === 0) return s; } catch (e) {}
        }
        return arr[0];
    } catch (e) { return null; }
}

function startHUD() {
    if (hud.win) { try { hud.win.setHidden_(false); } catch (e) {} return true; }
    try {
        var UIWindow = C("UIWindow"), UIView = C("UIView"), UILabel = C("UILabel"), UIColor = C("UIColor"), UIFont = C("UIFont");
        var UIScreen = C("UIScreen"), CADisplayLink = C("CADisplayLink"), NSRunLoop = C("NSRunLoop"), NSObject = C("NSObject");
        if (!UIWindow || !UIView || !UILabel || !UIColor || !UIScreen || !CADisplayLink || !NSRunLoop || !NSObject) {
            say("帧率: SpringBoard 缺少 UIKit 类，无法显示");
            return false;
        }
        var b = UIScreen.mainScreen().bounds();
        var w = num(b && b[2], 402), h = num(b && b[3], 874);
        var scene = pickScene();
        var win = scene ? UIWindow.alloc().initWithWindowScene_(scene) : UIWindow.alloc().initWithFrame_([0, 0, w, h]);
        if (!win) { say("帧率: 无法创建窗口"); return false; }
        win.setFrame_([0, 0, w, h]);
        win.setWindowLevel_(1000000);
        win.setBackgroundColor_(UIColor.clearColor());
        win.setUserInteractionEnabled_(false);
        win.setHidden_(false);
        var top = 60;
        try {
            var ins = win.safeAreaInsets();
            if (ins && ins.length >= 4 && num(ins[0], 0) > 0) top = Math.round(num(ins[0], 0)) + 6;
        } catch (e) {}
        var pw = 78, ph = 22;
        var pill = UIView.alloc().initWithFrame_([12, top, pw, ph]);
        pill.setBackgroundColor_(UIColor.colorWithRed_green_blue_alpha_(0, 0, 0, 0.55));
        try { pill.layer().setCornerRadius_(ph / 2); pill.layer().setMasksToBounds_(true); } catch (e) {}
        var label = UILabel.alloc().initWithFrame_([0, 0, pw, ph]);
        label.setText_("-- FPS");
        label.setTextAlignment_(1);
        label.setTextColor_(UIColor.whiteColor());
        label.setBackgroundColor_(UIColor.clearColor());
        try { label.setFont_(UIFont.monospacedDigitSystemFontOfSize_weight_(11, 0.4)); }
        catch (e) { try { label.setFont_(UIFont.systemFontOfSize_weight_(11, 0.4)); } catch (e2) {} }
        pill.addSubview_(label);
        win.addSubview_(pill);
        hud.win = win; hud.pill = pill; hud.label = label;

        // 目标对象只实现 -self（无害），显示链接每帧调一次；不画任何东西
        var target = NSObject.alloc().init();
        var link = CADisplayLink.displayLinkWithTarget_selector_(target, "self");
        if (!link) { say("帧率: CADisplayLink 创建失败"); return false; }
        try { link.setPreferredFrameRateRange_(HUD_RANGE); } catch (e) { say("帧率: 设置范围失败 " + e); }
        link.addToRunLoop_forMode_(NSRunLoop.mainRunLoop(), "kCFRunLoopCommonModes");
        hud.target = target; hud.link = link; hud.last = -1; hud.lastLog = 0;
        say("帧率: 已显示（左上角，每 " + FPS_POLL + " 秒刷新一次）");
        // 诊断：回读显示链接与面板状态
        try {
            var got = null;
            try { got = link.preferredFrameRateRange(); } catch (e1) { got = "err"; }
            var cls = "?"; try { cls = String(link.call("class")); } catch (e2) {}
            var mx = null; try { mx = link.maximumRefreshRate(); } catch (e3) {}
            var pf = null; try { pf = link.preferredFramesPerSecond(); } catch (e4) {}
            say("诊断: 显示链接 " + cls + " range=" + fmt(got) + " maxRefresh=" + mx + " prefFPS=" + pf);
        } catch (e) { say("诊断: 读取显示链接状态失败 " + e); }
        try { say("诊断: UIScreen.maximumFramesPerSecond=" + C("UIScreen").mainScreen().maximumFramesPerSecond()); } catch (e) {}
        try {
            var pi = C("NSProcessInfo").processInfo();
            say("诊断: 低电量=" + pi.isLowPowerModeEnabled() + " 热状态=" + pi.thermalState());
        } catch (e) {}
        say("诊断: CADisplay " + fmt(displayInfo()));
        return true;
    } catch (e) {
        say("帧率: 创建失败 " + e);
        return false;
    }
}

function updateHUD() {
    if (!cfg.fps || !hud.link || !hud.label) return;
    var fps = 0;
    try { fps = Number(hud.link.actualFramesPerSecond()); } catch (e) { fps = 0; }
    if (!(fps > 0)) {
        try {
            var d = Number(hud.link.targetTimestamp()) - Number(hud.link.timestamp());
            if (d > 0.0005 && d < 0.2) fps = 1 / d;
        } catch (e) {}
    }
    hud.polls++;
    if (!(fps > 0)) return;
    var v = Math.round(fps);
    if (v === hud.last) return;
    hud.last = v;
    try { hud.label.setText_(v + " FPS"); } catch (e) {}
    var t = Date.now() / 1000;
    if (t - hud.lastLog >= 3) {
        hud.lastLog = t;
        try { say("帧率: " + v + " FPS（CADisplay " + fmt(displayInfo()) + "）"); } catch (e) {}
    }
}

function stopHUD() {
    if (hud.timer) { try { hud.timer(); } catch (e) {} hud.timer = null; }
    hud.running = false;
    try { if (hud.win) hud.win.setHidden_(true); } catch (e) {}
}

function showHUD() {
    if (!cfg.fps) return;
    after(0.3, function () {
        if (!cfg.fps) return;
        if (startHUD() && !hud.running) {
            hud.running = true;
            hud.timer = every(FPS_POLL, updateHUD);
        }
    });
}

// ---------------------------------------------------------------- 启动
loadCfg();
var okApps = cfg.apps ? hookApps() : false;
say("就绪 " + VERSION + ": App 内 120Hz hook " + (cfg.apps ? (okApps ? "已装" : "失败") : "关") +
    " · " + cfgText() + " · " + (device && device.model ? device.model : "?") + " iOS " + (device && device.system ? device.system : "?"));

if (cfg.fps) {
    after(2.0, function () {
        if (!cfg.fps) return;
        if (startHUD() && !hud.running) {
            hud.running = true;
            hud.timer = every(FPS_POLL, updateHUD);
        }
    });
}

onPrefs(function () {
    var prevFps = cfg.fps;
    loadCfg();
    say("设置: " + cfgText());
    if (cfg.apps && !appsState.installed) hookApps();
    if (cfg.fps && !prevFps) showHUD();
    else if (!cfg.fps && prevFps) stopHUD();
});

onSwitch(function (on) {
    if (on) {
        loadCfg();
        if (cfg.fps) showHUD();
    } else {
        stopHUD();
    }
});
