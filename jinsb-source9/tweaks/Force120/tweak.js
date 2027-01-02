// 120Hz 高刷 v1.7（实验性，不推荐使用）—— jinsb 脚本插件（SpringBoard）
//
// 移植自 kolbicz/Cyanide 的 force120（CA_FORCE_120HZ）里的 App 部分。
//
//  * App 内 120Hz：QuartzCore 的调试开关 CA_FORCE_120HZ 会让进程里每个显示链接（滚动）和每个动画都请求 120Hz，
//    没有东西在动时没有请求，屏幕仍可降频。App 从环境变量读到它。SpringBoard 在启动 App 前由
//    -[SBApplicationSceneHandle _createProcessExecutionContextFromContext:entity:] 造好进程环境，这里 hook 它，
//    在环境里补上 CA_FORCE_120HZ=1，然后立刻读回 environment 确认真的写进去了（1.7）。已经开着的 App 要关掉重开才会生效。
//    备用路径（1.7）：+[FBApplicationProcess _internalDebugEnvironmentVariables]（FrontBoard 打开 App 时问它要额外
//    的调试环境变量）。它通常在后台线程被调用，而 jinsb 的 hook 只在 SpringBoard 主线程生效，所以只作备用；
//    若在主线程被调用，就返回带 CA_FORCE_120HZ=1 的字典。
//    （不 hook +[FBApplicationProcess _internalDebugEnvironmentVariables] 为主路径：它在 FrontBoard 的后台队列里调用，
//      jinsb 的 hook 只拦得住 SpringBoard 主线程上的调用。）
//  * 主屏幕 120Hz：iOS 27 上 SpringBoard 自己请求的已经是 [80..120]，但系统把没有 CA_FORCE_120HZ 的进程限在
//    80Hz 以下；要解除得给 SpringBoard 自己开 CA_FORCE_120HZ（C 函数 CASetDebugOption），jinsb 脚本调不了
//    C 函数。1.3 试过改 CADisplayLink / CAAnimation 的帧率范围，会把主屏幕滚动、文件夹、多任务手势弄坏；
//    CAWindowServerDisplay 改面板也实测不生效——都去掉了，主屏幕保持系统默认。
//  * 1.6：去掉实时帧率胶囊（它在 SpringBoard 进程里，只反映 SpringBoard 自己的显示链接 48/60/80，看不到 App 内帧率，
//    容易误导）；每次 App 注入都写日志并带 App 的 bundle id。要确认 App 内是否 120，用同源的「120Hz 检测」插件
//    （Apps → 设置 → Inject），日志关键字 [120Hz检测]。
//  * 1.7：每次注入后读回 environment 校验：确认写入日志「已为即将启动的 X 注入 CA_FORCE_120HZ=1 并确认（环境变量 N 项）」；
//    若读回没有，日志会写「读回没有它」并把原来的环境变量项数写出来，方便判断是系统没保留还是别的原因。
//    环境为空时不再用空字典覆盖，只有读回确实为 nil 才新建一个只带 CA_FORCE_120HZ=1 的字典。
//    加备用 hook +[FBApplicationProcess _internalDebugEnvironmentVariables]（只在主线程生效）。
//  * 1.8：同一 App 4 秒内连续注入只记一条日志（真机日志里每个 App 一次启动会连着注入 2–6 次，刷屏）；
//    被合并的次数在下次记录时写进「此前 4 秒内同类注入 N 次已合并」。注入本身每次都照做。
//  * 本插件是实验性的，不推荐日常使用：只在 App 有新进程时生效，主屏幕无效，可能增加耗电。
//
// 日志关键字 "[120Hz]"。

const VERSION = "1.8";
const TAG = "[120Hz]";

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
function call(obj, sel) {
    try {
        if (!obj) return null;
        var fn = obj[sel];
        if (typeof fn !== "function") return null;
        var r = fn.call(obj);
        return r === undefined ? null : r;
    } catch (e) { return null; }
}
function countKeys(o) {
    if (!o || typeof o !== "object") return 0;
    var n = 0;
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n++;
    return n;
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

// ---------------------------------------------------------------- 设置
var cfg = { apps: true };
function loadCfg() { cfg.apps = !!P("apps", true); }
function cfgText() { return "App 内 120Hz " + (cfg.apps ? "开" : "关"); }

// ---------------------------------------------------------------- App 内 120Hz（进程环境 CA_FORCE_120HZ）
var appsState = { installed: false, backupHook: false, count: 0, ok: 0, fail: 0, skip: 0, backup: 0 };
var lastLog = {};
// 同一 App 的同类注入 4 秒内只记一条日志，被合并的次数在下次记录时带上
function logInject(key, text) {
    var t = Date.now();
    var e = lastLog[key];
    if (e && t - e.at < 4000) { e.n++; return; }
    var merged = e && e.n ? "（此前 4 秒内同类注入 " + e.n + " 次已合并）" : "";
    lastLog[key] = { at: t, n: 0 };
    say(text + merged);
}

// 给进程上下文 r 的环境加上 CA_FORCE_120HZ=1，并读回确认。
function injectContext(r, bid) {
    var env = call(r, "environment");
    var had = env && typeof env === "object";
    if (!had) env = {};
    if (env.CA_FORCE_120HZ === "1") {
        appsState.skip++;
        say("App 内 120Hz: " + (bid || "App") + " 的环境里已有 CA_FORCE_120HZ=1，无需重复注入");
        return "skip";
    }
    var before = countKeys(env);
    env.CA_FORCE_120HZ = "1";
    var setErr = null;
    try { r.setEnvironment_(env); } catch (e) { setErr = String(e); }
    var back = call(r, "environment");
    if (back && typeof back === "object" && back.CA_FORCE_120HZ === "1") {
        appsState.count++; appsState.ok++;
        logInject((bid || "App") + "|ok", "App 内 120Hz: 已为即将启动的 " + (bid || "App") + " 注入 CA_FORCE_120HZ=1 并确认（环境变量 " +
            countKeys(back) + " 项" + (had ? "" : "，原环境为 nil 已新建") + "，第 " + appsState.count + " 次）");
        return "ok";
    }
    appsState.fail++;
    logInject((bid || "App") + "|fail", "App 内 120Hz: 为 " + (bid || "App") + " 写入 CA_FORCE_120HZ=1 后读回没有它（原环境 " +
        (had ? "有 " + before + " 项" : "为 nil") + "，setEnvironment_ " + (setErr ? "异常: " + setErr : "已调用但未保留") + "）");
    return "fail";
}

function hookApps() {
    if (appsState.installed) return true;
    var ok = false;
    try {
        ok = hook("SBApplicationSceneHandle", "_createProcessExecutionContextFromContext:entity:", function (self, orig, context, entity) {
            var r = orig(context, entity);
            try {
                if (cfg.apps && r) injectContext(r, appIdOf(entity, context, r));
            } catch (e) { say("App 内 120Hz: 注入环境失败 " + e); }
            return r;
        });
    } catch (e) { say("App 内 120Hz: hook 异常 " + e); }
    appsState.installed = !!ok;
    if (!ok) say("App 内 120Hz: 没有找到 SBApplicationSceneHandle _createProcessExecutionContextFromContext:entity:，此功能不可用");
    return appsState.installed;
}

// 备用：FrontBoard 打开 App 时向 +[FBApplicationProcess _internalDebugEnvironmentVariables] 要额外的调试环境变量。
// 它一般在后台线程被调用（jinsb 的 hook 只在主线程生效），所以只作为补充，不保证被调用到。
function hookDebugEnv() {
    var ok = false;
    try {
        ok = hook("+FBApplicationProcess", "_internalDebugEnvironmentVariables", function (self, orig) {
            var d = orig();
            try {
                if (!cfg.apps) return d;
                var out = {};
                if (d && typeof d === "object") for (var k in d) out[k] = d[k];
                out.CA_FORCE_120HZ = "1";
                appsState.backup++;
                logInject("fb|ok", "App 内 120Hz: 已通过 FBApplicationProcess 调试环境注入 CA_FORCE_120HZ=1（第 " + appsState.backup + " 次）");
                return out;
            } catch (e) { say("App 内 120Hz: 调试环境注入失败 " + e); return d; }
        });
    } catch (e) { ok = false; }
    appsState.backupHook = !!ok;
    return appsState.backupHook;
}

// ---------------------------------------------------------------- 启动
loadCfg();
var okApps = cfg.apps ? hookApps() : false;
var okBackup = cfg.apps ? hookDebugEnv() : false;
say("就绪 " + VERSION + "（实验性）: App 内 120Hz hook " + (cfg.apps ? (okApps ? "已装" : "失败") : "关") +
    " · 备用调试环境 hook " + (okBackup ? "已装" : "无") + " · " + cfgText() + " · " +
    (device && device.model ? device.model : "?") + " iOS " + (device && device.system ? device.system : "?"));

onPrefs(function () {
    loadCfg();
    say("设置: " + cfgText());
    if (cfg.apps && !appsState.installed) hookApps();
});

onSwitch(function (on) {
    if (on) loadCfg();
});
