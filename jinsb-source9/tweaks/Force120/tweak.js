// 120Hz 高刷 v1.2 —— jinsb 脚本插件（SpringBoard）
//
// 移植自 kolbicz/Cyanide 的 force120（CA_FORCE_120HZ），并加上实时帧率显示。
//
//  * App 内 120Hz：QuartzCore 的调试开关 CA_FORCE_120HZ 会让进程里每个显示链接（滚动）和每个动画都请求 120Hz，
//    没有东西在动时没有请求，屏幕仍可降频。App 从环境变量读到它。SpringBoard 在启动 App 前由
//    -[SBApplicationSceneHandle _createProcessExecutionContextFromContext:entity:] 造好进程环境，这里 hook 它，
//    在环境里补上 CA_FORCE_120HZ=1。已经开着的 App 要关掉重开才会生效。
//    （不 hook +[FBApplicationProcess _internalDebugEnvironmentVariables]：它在 FrontBoard 的后台队列里调用，
//      jinsb 的 hook 只拦得住 SpringBoard 主线程上的调用，拦后台线程会崩。）
//  * 主屏幕 120Hz：jinsb 脚本调不了 C 函数（CASetDebugOption），就在 SpringBoard 自己身上做同样的事：
//    把 CADisplayLink / CAAnimation 的 preferredFrameRateRange 一律改成 120，动画在交给渲染树之前
//    （-_setCARenderAnimation:layer:）也补上 120。没有动画、没有显示链接在跑时就没有请求，屏幕可以降频。
//  * 实时帧率：左上角悬浮一个胶囊，用 CADisplayLink 数帧，每 0.5 秒刷新一次。
//    注意：这个显示链接自己会请求最高刷新率，所以开着帧率显示时屏幕会保持 120Hz，不看时关掉更省电。
//
// 所有 hook 的方法都在 SpringBoard 主线程上被调用（jinsb 脚本的限制：hook 只对主线程调用生效）。
// 1.1：加诊断日志（设置范围后回读、CADisplay 的 heartbeatRate/refreshRate、最小帧时长），并尝试
//   CADisplay overrideMinimumFrameDuration: 8333333；帧率变化时把 CADisplay 的值一起写进日志。
// 1.2：提交时的动画（CAAnimationImmutable）是只读的，在 -_setCARenderAnimation:layer: 里改它会报
//   "CAAnimationImmutable: attempting to modify read-only animation"；改为在 -[CALayer addAnimation:forKey:]
//   时（还是可变动画）就把范围设成 120，_setCARenderAnimation:layer: 只做诊断记录、不再修改。
// 日志关键字 "[120Hz]"。

const VERSION = "1.2";
const TAG = "[120Hz]";
const RATE = 120;
const RANGE_120 = [120, 120, 120];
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

// CADisplay（QuartzCore）：当前面板的刷新率心跳、标称刷新率、硬件刷新率、最小帧时长（纳秒）
function displayInfo() {
    var out = {};
    try {
        var CADisplay = C("CADisplay");
        var d = CADisplay ? CADisplay.mainDisplay() : null;
        if (!d) { out.err = "no CADisplay"; return out; }
        try { out.heartbeatRate = d.heartbeatRate(); } catch (e) { out.heartbeatRate = "err"; }
        try { out.refreshRate = d.refreshRate(); } catch (e) { out.refreshRate = "err"; }
        try { out.hardwareRefreshRate = d.hardwareRefreshRate(); } catch (e) { out.hardwareRefreshRate = "err"; }
        try { out.minimumFrameDuration = d.minimumFrameDuration(); } catch (e) { out.minimumFrameDuration = "err"; }
    } catch (e) { out.err = String(e); }
    return out;
}

// 若最小帧时长比 120Hz（8.33 ms）长，试着覆盖成 8333333 ns（私有方法，失败就算了，只写日志）
function tryUnlockFrameDuration() {
    try {
        var CADisplay = C("CADisplay");
        var d = CADisplay ? CADisplay.mainDisplay() : null;
        if (!d) return;
        var cur = Number(d.minimumFrameDuration());
        if (!(cur > 8500000) || cur > 40000000) { say("诊断: 最小帧时长 " + cur + " ns，无需覆盖"); return; }
        d.overrideMinimumFrameDuration_(8333333);
        var after = Number(d.minimumFrameDuration());
        say("诊断: overrideMinimumFrameDuration: 8333333（原 " + cur + " ns，现在 " + after + " ns）");
    } catch (e) { say("诊断: overrideMinimumFrameDuration 不可用 " + e); }
}

// ---------------------------------------------------------------- 设置
var cfg = { apps: true, home: false, fps: true };
function loadCfg() {
    cfg.apps = !!P("apps", true);
    cfg.home = !!P("home", false);
    cfg.fps = !!P("fps", true);
}
function cfgText() {
    return "App 内 120Hz " + (cfg.apps ? "开" : "关") + " · 主屏幕 120Hz " + (cfg.home ? "开" : "关") +
        " · 帧率显示 " + (cfg.fps ? "开" : "关");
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
                        if (appsState.count <= 3) say("App 内 120Hz: 已为即将启动的 App 注入 CA_FORCE_120HZ=1（第 " + appsState.count + " 次）");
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

// ---------------------------------------------------------------- 主屏幕 120Hz
var homeState = { installed: false, n: 0 };

function rangeSetter(className, label) {
    var n = 0;
    if (!C(className)) return 0;
    try {
        if (hook(className, "setPreferredFrameRateRange:", function (self, orig, range) {
            if (!cfg.home) return orig(range);
            once(label + ".range", "主屏幕 120Hz: " + className + " setPreferredFrameRateRange: 改为 120（原 " + fmt(range) + "）");
            return orig(RANGE_120);
        })) n++;
    } catch (e) { say("hook " + className + " setPreferredFrameRateRange: " + e); }
    try {
        if (hook(className, "setPreferredFramesPerSecond:", function (self, orig, fps) {
            if (!cfg.home) return orig(fps);
            once(label + ".fps", "主屏幕 120Hz: " + className + " setPreferredFramesPerSecond: 改为 120（原 " + fps + "）");
            return orig(RATE);
        })) n++;
    } catch (e) { say("hook " + className + " setPreferredFramesPerSecond: " + e); }
    return n;
}

function hookHome() {
    if (homeState.installed) return homeState.n;
    var n = 0;
    n += rangeSetter("CADisplayLink", "dl");
    n += rangeSetter("_CASystemDisplayLink", "sdl");

    // 新建的显示链接默认没有帧率范围：建好后补成 120
    try {
        if (C("CADisplayLink") && hook("+CADisplayLink", "displayLinkWithTarget:selector:", function (self, orig, target, sel) {
            var link = orig(target, sel);
            if (cfg.home && link) {
                try { link.setPreferredFrameRateRange_(RANGE_120); once("dl.new", "主屏幕 120Hz: 新建 CADisplayLink 时设为 120"); } catch (e) {}
            }
            return link;
        })) n++;
    } catch (e) { say("hook +CADisplayLink displayLinkWithTarget:selector: " + e); }

    if (C("CAAnimation")) {
        try {
            if (hook("CAAnimation", "setPreferredFrameRateRange:", function (self, orig, range) {
                if (!cfg.home) return orig(range);
                once("anim.range", "主屏幕 120Hz: CAAnimation setPreferredFrameRateRange: 改为 120（原 " + fmt(range) + "）");
                return orig(RANGE_120);
            })) n++;
        } catch (e) { say("hook CAAnimation setPreferredFrameRateRange: " + e); }
        try {
            if (hook("CAAnimation", "setPreferredFramesPerSecond:", function (self, orig, fps) {
                if (!cfg.home) return orig(fps);
                once("anim.fps", "主屏幕 120Hz: CAAnimation setPreferredFramesPerSecond: 改为 120（原 " + fps + "）");
                return orig(RATE);
            })) n++;
        } catch (e) { say("hook CAAnimation setPreferredFramesPerSecond: " + e); }
        // 提交时的动画是只读的 CAAnimationImmutable，不能在这里改属性（会抛 CAAnimationImmutable 错误）；
        // 只记录前几次提交时的类名与范围，用来确认动画是不是带着 120 进来
        var renderSaid = 0;
        try {
            if (hook("CAAnimation", "_setCARenderAnimation:layer:", function (self, orig, renderAnim, layer) {
                if (cfg.home && renderSaid < 3) {
                    renderSaid++;
                    try {
                        var r = null;
                        try { r = self.preferredFrameRateRange(); } catch (e1) {}
                        say("诊断: 动画提交 " + String(self.call("class")) + " range=" + fmt(r));
                    } catch (e) {}
                }
                return orig(renderAnim, layer);
            })) n++;
        } catch (e) { say("hook CAAnimation _setCARenderAnimation:layer: " + e); }
    } else {
        say("主屏幕 120Hz: 没有 CAAnimation");
    }

    // 动画加进图层时还是可变对象：在这里把范围设成 120，之后 CA 复制出来的只读副本也会带着 120
    if (C("CALayer")) {
        var addSaid = 0;
        try {
            if (hook("CALayer", "addAnimation:forKey:", function (self, orig, anim, key) {
                if (cfg.home && anim) {
                    try {
                        var r0 = null;
                        try { r0 = anim.preferredFrameRateRange(); } catch (e1) {}
                        anim.setPreferredFrameRateRange_(RANGE_120);
                        if (addSaid < 3) {
                            addSaid++;
                            say("主屏幕 120Hz: CALayer addAnimation:forKey: " + String(anim.call("class")) + " 原 range=" + fmt(r0) + " -> 120");
                        }
                    } catch (e2) { once("layer.add.err", "主屏幕 120Hz: CALayer addAnimation:forKey: 设 120 失败 " + e2); }
                }
                return orig(anim, key);
            })) n++;
        } catch (e) { say("hook CALayer addAnimation:forKey: " + e); }
    } else {
        say("主屏幕 120Hz: 没有 CALayer");
    }

    homeState.installed = true;
    homeState.n = n;
    say("主屏幕 120Hz: hook " + n + " 个已装");
    return n;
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
        try { link.setPreferredFrameRateRange_(RANGE_120); } catch (e) { say("帧率: 设置范围失败 " + e); }
        try { link.setPreferredFramesPerSecond_(RATE); } catch (e) { say("帧率: 设置首选帧率失败 " + e); }
        link.addToRunLoop_forMode_(NSRunLoop.mainRunLoop(), "kCFRunLoopCommonModes");
        hud.target = target; hud.link = link; hud.last = -1; hud.lastLog = 0;
        say("帧率: 已显示（左上角，每 " + FPS_POLL + " 秒刷新一次）");
        // 诊断：回读显示链接与面板状态，确认范围真的设进去了、系统给到多少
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
        tryUnlockFrameDuration();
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
var nHome = cfg.home ? hookHome() : 0;
say("就绪 " + VERSION + ": App 内 120Hz hook " + (cfg.apps ? (okApps ? "已装" : "失败") : "关") + " · 主屏幕 120Hz hook " + nHome +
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
    if (cfg.home && !homeState.installed) hookHome();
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
