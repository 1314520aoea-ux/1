// WeChat Lite v2.5 - anti-revoke + ad block for 微信 (jinsb script tweak), ported from 锤子助手 3.0.5 (WeChatTweak.dylib).
//
// v2.0 -> v2.1, from the jinsb log of the device:
//   * -[MessageRevokeMgr onRevokeMsg:] and -[MessageBatchRevokeMgr onRevokeMsg:] hook fine, but
//     [[MMContext currentContext] getService:[CMessageMgr class]] returns an MMServiceWrapper (an NSProxy-like
//     wrapper). jinsb's JS bridge cannot call methods that the wrapper forwards (it only builds signatures for
//     methods found on the class itself, and refuses forwarded ones for non-NSObject-rooted classes), so every
//     CMessageMgr call failed with "no method ...".
//   * this WeChat's CMessageMgr has no GetMsg:n64SvrID: / GetMsgByCreateTime:FromID:FromCreateTime:Limit:LeftCount:;
//     the method list printed by the device shows:
//       - GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:
//       - GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:
//       - GetMsgCount:FromID:ToID:
//       - AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify: (guarded by respondsToSelector in 锤子助手)
//
// So v2.1 gets a real CMessageMgr object instead of the wrapper:
//   a) it hooks a few CMessageMgr methods that WeChat itself calls; when one fires, `self` is the real service
//      instance (the wrapper forwards to it) and it is kept for later calls;
//   b) it also asks the wrapper for its wrapped service through the usual getter names;
//   c) message lookup then uses whichever of the known APIs this WeChat answers to, and the notice is inserted
//      with AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify: (or AddLocalMsg:MsgWrap:).
// A diagnostic probe runs once at start and logs the wrapper / CMessageMgr / MMContext method and ivar lists so the
// next round can be tuned from the device log alone.

var TAG = "WeChatLite";

function logi() {
  try {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
    log(TAG + ": " + parts.join(" "));
  } catch (e) {}
}

function pad2(n) { return (n < 10 ? "0" : "") + n; }

function str(v) {
  if (v === null || v === undefined) return "";
  try { return String(v); } catch (e) { return ""; }
}

function between(s, a, b) {
  if (!s) return "";
  var i = s.indexOf(a);
  if (i < 0) return "";
  i += a.length;
  var j = s.indexOf(b, i);
  if (j < 0) return "";
  return s.substring(i, j);
}

// <tag><![CDATA[x]]></tag> or <tag>x</tag>
function tagValue(content, tag) {
  var v = between(content, "<" + tag + "><![CDATA[", "]]></" + tag + ">");
  if (!v) v = between(content, "<" + tag + ">", "</" + tag + ">");
  return v;
}

// "张三" 撤回了一条消息 -> 张三   (same quote handling as 锤子助手: "..." then 「...」)
function nameFromReplacemsg(content) {
  var s = between(content, "<replacemsg><![CDATA[", "]]></replacemsg>");
  if (!s) s = between(content, "<replacemsg>", "</replacemsg>");
  if (!s) return "";
  var q = between(s, "\"", "\"");
  if (!q) q = between(s, "\u300c", "\u300d");
  return q;
}

function safeCall(obj, sel) {
  try {
    if (!obj) return "";
    var fn = obj[sel];
    if (typeof fn !== "function") return "";
    return str(fn.call(obj));
  } catch (e) { return ""; }
}

function safeNum(obj, sel) {
  try {
    if (!obj) return 0;
    var fn = obj[sel];
    if (typeof fn !== "function") return 0;
    var v = Number(fn.call(obj));
    return isFinite(v) ? v : 0;
  } catch (e) { return 0; }
}

function classOrNull(name) {
  try { return cls(name); } catch (e) { return null; }
}

function chunkLog(prefix, text, size) {
  var s = str(text);
  var n = Math.ceil(s.length / size) || 1;
  for (var i = 0; i < n; i++) logi(prefix + "[" + (i + 1) + "/" + n + "] " + s.substring(i * size, (i + 1) * size));
}

function filterLines(text, re) {
  var out = [];
  var lines = str(text).split("\n");
  for (var i = 0; i < lines.length; i++) if (re.test(lines[i])) out.push(lines[i]);
  return out.join("\n");
}

function responds(obj, sel) {
  try { return !!(obj && obj.respondsToSelector_(sel)); } catch (e) { return false; }
}

function instancesRespond(name, sel) {
  try {
    var C = classOrNull(name);
    if (!C) return false;
    if (!C.instancesRespondToSelector_(sel)) return false;
    return true;
  } catch (e) { return false; }
}

// ---------------- the real CMessageMgr ----------------
var realMgr = null;
var wrapperMgr = null;
var capturedVia = "";

function captureMgr(self, via) {
  try {
    if (!realMgr && self) {
      realMgr = self;
      capturedVia = via;
      logi("captured real CMessageMgr via -[" + via + "]");
    }
  } catch (e) {}
}

function wrapper() {
  if (wrapperMgr) return wrapperMgr;
  try {
    var Ctx = classOrNull("MMContext");
    var Mgr = classOrNull("CMessageMgr");
    if (!Ctx || !Mgr) return null;
    var ctx = Ctx.currentContext();
    if (!ctx) return null;
    wrapperMgr = ctx.getService_(Mgr);
  } catch (e) { logi("getService failed:", String(e)); }
  return wrapperMgr;
}

var UNWRAP_GETTERS = ["service", "target", "wrappedService", "innerService", "realService", "originalService",
  "serviceInstance", "wrapped", "wrappedObject", "wrappedTarget", "impl", "instance", "rawService",
  "underlyingService", "delegate", "forwardingTarget"];

var unwrapDone = false;
function unwrappedMgr() {
  if (realMgr) return realMgr;
  if (unwrapDone) return null;
  unwrapDone = true;
  var w = wrapper();
  if (!w) return null;
  for (var i = 0; i < UNWRAP_GETTERS.length; i++) {
    var name = UNWRAP_GETTERS[i];
    try {
      if (w.respondsToSelector_(name)) {
        var r = w.call(name);
        if (r) {
          logi("wrapper." + name + "() ->", String(r));
          realMgr = r;
          capturedVia = "wrapper." + name + "()";
          return realMgr;
        }
      }
    } catch (e) {}
  }
  return null;
}

function workingMgr() {
  return realMgr || unwrappedMgr();
}

function newOutPtr() {
  try {
    var Data = classOrNull("NSMutableData");
    if (!Data) return 0;
    var buf = Data.dataWithLength_(16);
    return buf ? buf.mutableBytes() : 0;
  } catch (e) { return 0; }
}

function scanArray(arr, svrNum, tag) {
  if (!arr) return null;
  var n = 0;
  try { n = arr.length; } catch (e) { n = 0; }
  if (!n) return null;
  logi("lookup[" + tag + "] returned " + n + " item(s)");
  for (var i = 0; i < n; i++) {
    try {
      var w = arr[i];
      if (Number(w.m_n64MesSvrID()) !== svrNum) continue;
      var mt = 0;
      try { mt = Number(w.m_uiMessageType()); } catch (e2) {}
      if (mt === 10000) continue; // a notice we inserted ourselves carries the original svrID
      var ct = safeCall(w, "m_nsContent");
      if (ct.indexOf("\u62e6\u622a\u5230 ") >= 0 && ct.indexOf("\u64a4\u56de\u6d88\u606f") >= 0) continue;
      if (ct.indexOf("weixin://showMsg") >= 0) continue;
      return w;
    } catch (e) {}
  }
  return null;
}

// Find the original CMessageWrap by its server id (svrNum = double form of newmsgid).
function lookupOrigin(mgr, session, svrNum, aroundTime) {
  if (!mgr || !session) return null;
  var base = Math.max(0, Math.floor(Number(aroundTime) || 0));
  var now = Math.floor(Date.now() / 1000);

  // 1) direct, when the class has it
  try {
    if (mgr.respondsToSelector_("GetMsg:n64SvrID:")) {
      var w = mgr.GetMsg_n64SvrID_(session, svrNum);
      if (w) return w;
    }
  } catch (e) { logi("GetMsg:n64SvrID: failed:", String(e)); }

  // 2) DB query: GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:
  try {
    if (mgr.respondsToSelector_("GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:")) {
      var a = mgr.GetMsgByCreateTimeFromDB_FromID_FromCreateTime_ToCreateTime_Limit_LeftCount_(session, 0, Math.max(0, base - 900), base + 120, 200, newOutPtr());
      var hit = scanArray(a, svrNum, "FromDB window");
      if (hit) return hit;
      var b = mgr.GetMsgByCreateTimeFromDB_FromID_FromCreateTime_ToCreateTime_Limit_LeftCount_(session, 0, Math.max(0, base - 86400), base + 120, 300, newOutPtr());
      var hit2 = scanArray(b, svrNum, "FromDB 24h");
      if (hit2) return hit2;
      var b2 = mgr.GetMsgByCreateTimeFromDB_FromID_FromCreateTime_ToCreateTime_Limit_LeftCount_(session, 0, 0, now + 1, 300, newOutPtr());
      var hit2b = scanArray(b2, svrNum, "FromDB 0..now");
      if (hit2b) return hit2b;
    }
  } catch (e) { logi("FromDB failed:", String(e)); }

  // 3) descending query: GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:
  try {
    if (mgr.respondsToSelector_("GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:")) {
      var c = mgr.GetMsgByCreateTimeDescending_startTime_endTime_types_offset_limit_(session, base + 120, Math.max(0, base - 900), null, 0, 100);
      var hit3 = scanArray(c, svrNum, "Descending hi..lo");
      if (hit3) return hit3;
      var d = mgr.GetMsgByCreateTimeDescending_startTime_endTime_types_offset_limit_(session, Math.max(0, base - 900), base + 120, null, 0, 100);
      var hit4 = scanArray(d, svrNum, "Descending lo..hi");
      if (hit4) return hit4;
    }
  } catch (e) { logi("Descending failed:", String(e)); }

  return null;
}

function insertNotice(mgr, session, wrap) {
  try {
    if (mgr.respondsToSelector_("AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:")) {
      mgr.AddLocalMsg_MsgWrap_fixTime_NewMsgArriveNotify_(session, wrap, 0, 0);
      return "AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:";
    }
  } catch (e) { logi("AddLocalMsg4 failed:", String(e)); }
  try {
    if (mgr.respondsToSelector_("AddLocalMsg:MsgWrap:")) {
      mgr.AddLocalMsg_MsgWrap_(session, wrap);
      return "AddLocalMsg:MsgWrap:";
    }
  } catch (e) { logi("AddLocalMsg2 failed:", String(e)); }
  return "";
}

// ---------------- message helpers ----------------
function isMine(wrap) {
  try {
    var CW = classOrNull("CMessageWrap");
    if (CW && responds(CW, "isSenderFromMsgWrap:")) {
      if (CW.isSenderFromMsgWrap_(wrap)) return true;
    }
  } catch (e) {}
  try {
    var me = safeCall(classOrNull("SettingUtil"), "getCurUsrName");
    if (me) {
      if (safeCall(wrap, "m_nsFromUsr") === me) return true;
      if (safeCall(wrap, "m_nsRealChatUsr") === me) return true;
    }
  } catch (e) {}
  return false;
}

function isKindOf(obj, className) {
  try {
    var C = classOrNull(className);
    if (!C || !obj) return false;
    return !!obj.isKindOfClass_(C);
  } catch (e) { return false; }
}

// Placeholder text for a message that is not short plain text.
function contentSummary(w) {
  try {
    if (w.IsTextMsg()) {
      var t = safeCall(w, "m_nsContent");
      if (t.length > 0 && t.length <= 50) return t;
    }
  } catch (e) {}
  try { if (w.IsImgMsg()) return "[图片]"; } catch (e) {}
  try { if (w.IsVideoMsg()) return "[视频]"; } catch (e) {}
  try { if (w.IsVoiceMsg()) return "[语音]"; } catch (e) {}
  try { if (safeNum(w, "m_uiMessageType") === 47) return "[表情]"; } catch (e) {}
  try {
    var ext = w.m_extendInfoWithMsgType();
    if (ext) {
      if (isKindOf(ext, "CExtendInfoOfImg")) return "[图片]";
      if (isKindOf(ext, "CExtendInfoOfVideo")) return "[视频]";
      if (isKindOf(ext, "CExtendInfoOfVoiceMsg")) return "[语音]";
      if (isKindOf(ext, "CExtendInfoOfEmoticon")) return "[表情]";
      if (w.IsAppMessage()) {
        var inner = safeNum(ext, "m_uiAppMsgInnerType");
        if (inner === 5) return "[网页]";
        if (inner === 6) return "[文件]";
        if (inner === 19) return "[聊天记录]";
        if (inner === 33 || inner === 36) return "[小程序]";
        if (inner === 57) return "[引用消息]";
      }
    }
  } catch (e) {}
  return "";
}

function isDarkMode() {
  try {
    var app = classOrNull("UIApplication");
    if (app && responds(app, "sharedApplication")) {
      var sa = app.sharedApplication();
      if (sa) {
        var wins = sa.windows();
        if (wins && wins.length) {
          var tc = wins[0].traitCollection();
          if (tc && Number(tc.userInterfaceStyle()) === 2) return true;
        }
      }
    }
  } catch (e) {}
  try {
    var TC = classOrNull("UITraitCollection");
    if (TC && responds(TC, "currentTraitCollection")) {
      var tc2 = TC.currentTraitCollection();
      if (tc2 && Number(tc2.userInterfaceStyle()) === 2) return true;
    }
  } catch (e) {}
  return false;
}

function formatTime(ts) {
  var t = Number(ts) || 0;
  try {
    var DF = classOrNull("NSDateFormatter");
    var D = classOrNull("NSDate");
    if (DF && D) {
      var df = DF.alloc().init();
      df.setDateFormat_("yyyy/MM/dd HH:mm:ss");
      var d = D.dateWithTimeIntervalSince1970_(t);
      var s = str(df.stringFromDate_(d));
      if (s) return s;
    }
  } catch (e) { logi("date format failed:", String(e)); }
  var jd = new Date(t * 1000);
  return jd.getFullYear() + "/" + pad2(jd.getMonth() + 1) + "/" + pad2(jd.getDate()) + " " +
    pad2(jd.getHours()) + ":" + pad2(jd.getMinutes()) + ":" + pad2(jd.getSeconds());
}

// ---- notice de-duplication (same idea as the NSMutableSet in 锤子助手, capped at 1000) ----
var seenKeys = {};
var seenOrder = [];
function alreadySeen(key) {
  if (seenKeys[key]) return true;
  seenKeys[key] = true;
  seenOrder.push(key);
  if (seenOrder.length > 1000) {
    var old = seenOrder.shift();
    delete seenKeys[old];
  }
  return false;
}

// ---------------- revoke handler ----------------
function handleRevoke(self, orig, arg) {
  if (!pref("antirevoke")) return orig();
  if (!arg) return orig();

  var content = "";
  try { content = str(arg.m_nsContent()); } catch (e) { return orig(); }

  var session = tagValue(content, "session");
  var msgidStr = tagValue(content, "newmsgid");
  if (!session || !msgidStr) {
    logi("revoke message without session/newmsgid");
    return orig();
  }

  // revoking my own message: let WeChat handle it normally
  var fromUsr = tagValue(content, "fromusr");
  try {
    var me = safeCall(classOrNull("SettingUtil"), "getCurUsrName");
    if (me && fromUsr && fromUsr === me) {
      logi("self revoke, pass through");
      return orig();
    }
  } catch (e) {}

  var svrNum = Number(msgidStr);
  if (!isFinite(svrNum) || svrNum <= 0) {
    logi("bad newmsgid:", msgidStr);
    return orig();
  }

  // WeChat calls MessageRevokeMgr and MessageBatchRevokeMgr for the same revoke: one notice per newmsgid
  var dedupeKey = session + ":" + svrNum;
  if (seenKeys[dedupeKey]) {
    logi("duplicate revoke skipped: " + dedupeKey);
    return 0; // already handled: swallow without a second notice
  }

  var revokeTime = safeNum(arg, "m_uiCreateTime");
  if (!revokeTime) revokeTime = Math.floor(Date.now() / 1000);

  var mgr = workingMgr();
  if (!mgr) {
    logi("no real CMessageMgr yet (wrapper only), pass through; session=" + session + " newmsgid=" + msgidStr);
    return orig();
  }

  var origin = lookupOrigin(mgr, session, svrNum, revokeTime);
  if (!origin) {
    logi("original message not found, session=" + session + " newmsgid=" + msgidStr + " mgr=" + capturedVia);
    return orig();
  }
  try {
    if (!isKindOf(origin, "CMessageWrap")) {
      logi("original is not a CMessageWrap");
      return orig();
    }
  } catch (e) {}

  if (isMine(origin)) {
    logi("original message is mine, pass through");
    return orig();
  }

  var originSession = safeCall(origin, "m_nsFromUsr") || session;
  var displayName = nameFromReplacemsg(content);
  if (!displayName) displayName = safeCall(origin, "m_nsRealChatUsr");
  if (!displayName) displayName = originSession;

  var summary = contentSummary(origin);
  var originTime = safeNum(origin, "m_uiCreateTime");
  var timeStr = formatTime(originTime);
  var linkColor = isDarkMode() ? "#A8C2F0" : "#66789E";
  var text;
  if (summary) {
    text = "<_wc_custom_link_ color=\"" + linkColor + "\" href=\"weixin://showMsg\">" + timeStr +
      "\n拦截到 " + displayName + " 的撤回消息:\n" + summary + "</_wc_custom_link_>";
  } else {
    text = "\u2191\u4ee5\u4e0a\u6d88\u606f\u88ab\u5bf9\u65b9\u64a4\u56de\u2191\n" + timeStr +
      "\n拦截到 " + displayName + " 的撤回消息";
  }

  var originSvr = safeNum(origin, "m_n64MesSvrID");

  var oStatus = safeNum(origin, "m_uiStatus");
  var oType = safeNum(origin, "m_uiMessageType");
  var oContent = safeCall(origin, "m_nsContent");

  try {
    var CW = classOrNull("CMessageWrap");
    if (!CW) return orig();
    alreadySeen(dedupeKey);
    var wrap = CW.alloc().initWithMsgType_(10000);
    if (!wrap) return orig();
    wrap.setM_nsFromUsr_(originSession);
    wrap.setM_uiStatus_(4);
    wrap.setM_nsContent_(text);
    // the bridge turns int64 into a double, so the notice's svrID is the rounded one (slightly below the
    // original's exact value) and WeChat would sort the notice above the message; one second later puts it below
    wrap.setM_uiCreateTime_(originTime + 1);
    wrap.setM_n64MesSvrID_(originSvr);
    var used = insertNotice(mgr, originSession, wrap);
    if (!used) {
      logi("CMessageMgr has no AddLocalMsg, pass through");
      return orig();
    }
    logi("revoke blocked via " + used + ": " + displayName + " | " + (summary || "(no preview)") +
      " (ct=" + safeNum(wrap, "m_uiCreateTime") + " lid=" + safeNum(wrap, "m_uiMesLocalID") +
      " ntype=" + safeNum(wrap, "m_uiMessageType") + ")");
    // did WeChat mark the original message as recalled while adding the notice?
    try {
      var aStatus = safeNum(origin, "m_uiStatus");
      var aType = safeNum(origin, "m_uiMessageType");
      var aContent = safeCall(origin, "m_nsContent");
      if (aStatus !== oStatus || aType !== oType || aContent !== oContent) {
        logi("origin changed after insert: status " + oStatus + "->" + aStatus + " type " + oType + "->" + aType +
          " contentLen " + oContent.length + "->" + aContent.length);
        if (aStatus !== oStatus) { try { origin.setM_uiStatus_(oStatus); } catch (e1) {} }
        if (aType !== oType) { try { origin.setM_uiMessageType_(oType); } catch (e2) {} }
        if (aContent !== oContent) { try { origin.setM_nsContent_(oContent); } catch (e3) {} }
      } else {
        logi("origin unchanged after insert (status " + oStatus + ", type " + oType + ", len " + oContent.length + ")");
      }
    } catch (e0) {}
    return 0; // swallow the original onRevokeMsg:
  } catch (e) {
    logi("insert notice failed:", String(e));
    return orig();
  }
}

// tapping the notice (weixin://showMsg) jumps back to the original message
function handleLinkClick(self, orig, url, rect) {
  try {
    if (pref("antirevoke") && str(url) === "weixin://showMsg") {
      var vm = self.viewModel();
      var wrap = vm ? vm.messageWrap() : null;
      if (wrap) {
        var session = str(wrap.m_nsFromUsr());
        var svr = Number(wrap.m_n64MesSvrID());
        var ct = Number(wrap.m_uiCreateTime()) || Math.floor(Date.now() / 1000);
        var mgr = workingMgr();
        var origin = mgr ? lookupOrigin(mgr, session, svr, ct + 2) : null;
        if (origin) {
          var del = self.delegate();
          if (del && responds(del, "returnToOriginalMsg:")) {
            del.returnToOriginalMsg_(origin);
            return 0;
          }
        }
      }
    }
  } catch (e) {
    logi("link click failed:", String(e));
  }
  return orig();
}

// ---------------- diagnostics ----------------
function dumpClassMethods(name, max, re) {
  try {
    var C = classOrNull(name);
    if (!C) { logi("probe: no class " + name); return; }
    var d = str(C._shortMethodDescription());
    if (re) d = filterLines(d, re);
    chunkLog("probe methods " + name + " ", d.slice(0, max), 1400);
  } catch (e) { logi("probe methods " + name + " err:", String(e)); }
}

function probe() {
  try {
    logi("---- probe v2.5 start ----");
    dumpClassMethods("MMServiceWrapper", 5000, null);
    dumpClassMethods("CMessageMgr", 9000, /GetMsg|AddLocal|AddMsg|InsertMsg|Revoke|MsgWrap|MainThread/);
    dumpClassMethods("MMContext", 3500, /[Ss]ervice/);

    try {
      var ctx = cls("MMContext").currentContext();
      if (ctx) chunkLog("probe ivars MMContext ", str(ctx._ivarDescription()).slice(0, 3000), 1400);
    } catch (e) { logi("probe ctx ivars err:", String(e)); }

    var w = wrapper();
    if (w) {
      logi("probe wrapper:", String(w));
      try { chunkLog("probe ivars wrapper ", str(w._ivarDescription()).slice(0, 2500), 1400); } catch (e) { logi("probe wrapper ivars err:", String(e)); }
      var cands = ["GetMsg:n64SvrID:", "GetMsg:LocalID:", "GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:",
        "GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:", "AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:", "AddLocalMsg:MsgWrap:"];
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        logi("probe sel[" + c + "] wrapper.responds=" + responds(w, c) + " CMessageMgr.instances=" + instancesRespond("CMessageMgr", c));
      }
      for (var j = 0; j < UNWRAP_GETTERS.length; j++) {
        var g = UNWRAP_GETTERS[j];
        try {
          if (w.respondsToSelector_(g)) {
            var r = w.call(g);
            logi("probe wrapper." + g + "() = " + String(r));
          }
        } catch (e) {}
      }
      try {
        if (w.respondsToSelector_("forwardingTargetForSelector:")) {
          var ft = w.forwardingTargetForSelector_("description");
          logi("probe wrapper forwardingTargetForSelector(description) = " + String(ft));
        }
      } catch (e) { logi("probe fts err:", String(e)); }
    } else {
      logi("probe: wrapper() is null");
    }

    logi("probe SettingUtil.getCurUsrName = " + safeCall(classOrNull("SettingUtil"), "getCurUsrName"));
    logi("probe CMessageWrap.isSenderFromMsgWrap: = " + responds(classOrNull("CMessageWrap"), "isSenderFromMsgWrap:"));
    logi("---- probe v2.5 end ----");
  } catch (e) {
    logi("probe failed:", String(e));
  }
}

// ---------------- ad blocking (same hooks as 锤子助手) ----------------
// disablePYQGG: -[WCAdvertiseStorage setOAdvertiseData:] is not called, -[WCAdvertiseDataHelper init] returns nil
// disableXCXQDGG: -[WAAppTaskSplashADConfig splashADEnableNumber] returns @0
// disableXXYQTSBZXTS: -[MainFrameHeaderLogic addBannerBtn:withAnim:] is skipped when the button is MFWebMMBtn
var adSaid = {};
function adSay(what) {
  if (adSaid[what]) return;
  adSaid[what] = true;
  logi("ad-block: " + what);
}

function hookAdBlock() {
  var ok = 0;
  try {
    if (hook("WCAdvertiseStorage", "setOAdvertiseData:", function (self, orig, data) {
      if (pref("noad_pyq")) { adSay("dropped WCAdvertiseStorage setOAdvertiseData:"); return 0; }
      return orig();
    })) ok++;
  } catch (e) { logi("hook WCAdvertiseStorage failed:", String(e)); }
  try {
    if (hook("WCAdvertiseDataHelper", "init", function (self, orig) {
      if (pref("noad_pyq")) { adSay("WCAdvertiseDataHelper init -> nil"); return null; }
      return orig();
    })) ok++;
  } catch (e) { logi("hook WCAdvertiseDataHelper failed:", String(e)); }
  try {
    if (hook("WAAppTaskSplashADConfig", "splashADEnableNumber", function (self, orig) {
      if (pref("noad_xcx")) { adSay("splashADEnableNumber -> 0"); return 0; }
      return orig();
    })) ok++;
  } catch (e) { logi("hook WAAppTaskSplashADConfig failed:", String(e)); }
  try {
    if (hook("MainFrameHeaderLogic", "addBannerBtn:withAnim:", function (self, orig, btn, anim) {
      if (pref("noad_banner")) {
        try {
          var C = classOrNull("MFWebMMBtn");
          if (C && btn && btn.isKindOfClass_(C)) { adSay("skipped MFWebMMBtn banner"); return 0; }
        } catch (e1) {}
      }
      return orig();
    })) ok++;
  } catch (e) { logi("hook MainFrameHeaderLogic failed:", String(e)); }
  return ok;
}

// ---------------- install ----------------
function hookCapture(clsName, sel) {
  try {
    var ok = hook(clsName, sel, function (self, orig) {
      try { captureMgr(self, clsName + " " + sel); } catch (e) {}
      return orig();
    });
    return ok;
  } catch (e) { return false; }
}

function install() {
  var ok = 0;
  try {
    if (hook("MessageRevokeMgr", "onRevokeMsg:", handleRevoke)) ok++;
  } catch (e) { logi("hook MessageRevokeMgr failed:", String(e)); }
  try {
    if (hook("MessageBatchRevokeMgr", "onRevokeMsg:", handleRevoke)) ok++;
  } catch (e) { logi("hook MessageBatchRevokeMgr failed:", String(e)); }
  try {
    if (hook("SystemMessageCellView", "onLinkClicked:withRect:", handleLinkClick)) ok++;
  } catch (e) { logi("hook SystemMessageCellView failed:", String(e)); }

  // capture the real CMessageMgr instance: WeChat calls these on it, so `self` is the service behind the wrapper
  var cap = 0;
  var captures = ["AddMsg:MsgWrap:", "AsyncOnAddMsg:MsgWrap:", "AsyncOnAddMsgForSession:MsgWrap:NewMsgArriveNotify:",
    "MainThreadNotifyToExt:", "OnSendMessageSuccess:", "AddEmoticonMsg:MsgWrap:"];
  for (var i = 0; i < captures.length; i++) if (hookCapture("CMessageMgr", captures[i])) cap++;
  var ad = hookAdBlock();
  logi("WeChat Lite v2.5 installed, hooks=" + ok + ", capture hooks=" + cap + ", ad hooks=" + ad);
  after(2.5, probe);
}

install();
