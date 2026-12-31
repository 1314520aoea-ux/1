// WeChat Lite v2.0 - anti-revoke, ported from 锤子助手 3.0.5 (WeChatTweak.dylib) to jinsb's script runtime.
//
// What 锤子助手 does (reconstructed from the dylib):
//   hook -[MessageRevokeMgr onRevokeMsg:] and -[MessageBatchRevokeMgr onRevokeMsg:]
//   1. the argument is the revoke system message (CMessageWrap); its m_nsContent carries
//      <session>, <newmsgid>, <fromusr> and <replacemsg>
//   2. original message = [[[MMContext currentContext] getService:[CMessageMgr class]]
//                          GetMsg:session n64SvrID:newmsgid]
//   3. skip if the revoker is me, or the original message was sent by me
//   4. build a notice text (time / sender / original content or [图片] [视频] ...)
//   5. insert it as a local system message: [[CMessageWrap alloc] initWithMsgType:10000]
//      + setM_nsFromUsr / setM_uiStatus:4 / setM_nsContent / setM_uiCreateTime / setM_n64MesSvrID
//      + [CMessageMgr AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:]
//   6. do not call the original onRevokeMsg: -> the revoke is swallowed
//   plus -[SystemMessageCellView onLinkClicked:withRect:] for weixin://showMsg -> returnToOriginalMsg:
//
// jinsb's bridge turns int64 into a double, so newmsgid loses its low bits on the way into JS.
// The original wrap is therefore found by scanning the session's recent messages with
// GetMsgByCreateTime:FromID:FromCreateTime:Limit:LeftCount: and comparing m_n64MesSvrID as doubles
// (both sides round the same int64 the same way), with GetMsg:n64SvrID: kept as a fallback.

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

function msgMgr() {
  try {
    var Ctx = classOrNull("MMContext");
    var Mgr = classOrNull("CMessageMgr");
    if (!Ctx || !Mgr) return null;
    var ctx = Ctx.currentContext();
    if (!ctx) return null;
    return ctx.getService_(Mgr);
  } catch (e) {
    logi("getService failed:", String(e));
    return null;
  }
}

function isMine(wrap) {
  try {
    var CW = classOrNull("CMessageWrap");
    if (CW && CW.respondsToSelector_("isSenderFromMsgWrap:")) {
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

// Find the original CMessageWrap by its server id.
// svrNum is the double form of newmsgid (or of m_n64MesSvrID); aroundTime is a unix time at or after the message.
function findOrigin(session, svrNum, aroundTime) {
  if (!session) return null;
  var mgr = msgMgr();
  if (!mgr) return null;
  var base = Math.max(0, Math.floor(Number(aroundTime) || 0));
  var now = Math.floor(Date.now() / 1000);
  var tries = [base + 1];
  if (Math.abs(now - base) > 2) tries.push(now + 1);

  // 1) recent messages of the session, newest first
  try {
    if (mgr.respondsToSelector_("GetMsgByCreateTime:FromID:FromCreateTime:Limit:LeftCount:")) {
      var outPtr = 0;
      var buf = null;
      try {
        var Data = classOrNull("NSMutableData");
        if (Data) { buf = Data.dataWithLength_(16); if (buf) outPtr = buf.mutableBytes(); }
      } catch (e) {}
      for (var t = 0; t < tries.length; t++) {
        var arr = mgr.GetMsgByCreateTime_FromID_FromCreateTime_Limit_LeftCount_(session, 0, tries[t], 120, outPtr);
        if (arr && arr.length) {
          for (var i = 0; i < arr.length; i++) {
            var w = arr[i];
            try {
              if (Number(w.m_n64MesSvrID()) === svrNum) return w;
            } catch (e) {}
          }
        }
      }
    }
  } catch (e) {
    logi("scan failed:", String(e));
  }

  // 2) direct lookup (exact only when the id fits in a double)
  try {
    if (mgr.respondsToSelector_("GetMsg:n64SvrID:")) {
      var direct = mgr.GetMsg_n64SvrID_(session, svrNum);
      if (direct) return direct;
    }
  } catch (e) {
    logi("direct lookup failed:", String(e));
  }
  return null;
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

  var revokeTime = safeNum(arg, "m_uiCreateTime");
  if (!revokeTime) revokeTime = Math.floor(Date.now() / 1000);

  var origin = findOrigin(session, svrNum, revokeTime);
  if (!origin) {
    logi("original message not found, session=" + session + " newmsgid=" + msgidStr);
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
  var text;
  if (summary) {
    text = "<_wc_custom_link_ color=\"#66789E\" href=\"weixin://showMsg\">" + timeStr +
      "\n拦截到 " + displayName + " 的撤回消息:\n" + summary + "</_wc_custom_link_>";
  } else {
    text = "\u2191\u4ee5\u4e0a\u6d88\u606f\u88ab\u5bf9\u65b9\u64a4\u56de\u2191\n" + timeStr +
      "\n拦截到 " + displayName + " 的撤回消息";
  }

  var originSvr = safeNum(origin, "m_n64MesSvrID");
  var localId = safeNum(origin, "m_uiMesLocalID");
  var key = originSession + ":" + originSvr + ":" + localId;
  if (alreadySeen(key)) {
    logi("duplicate revoke notice skipped");
    return 0; // still swallow the revoke
  }

  try {
    var CW = classOrNull("CMessageWrap");
    var mgr = msgMgr();
    if (!CW || !mgr) return orig();
    if (!mgr.respondsToSelector_("AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:")) {
      logi("CMessageMgr has no AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:");
      return orig();
    }
    var wrap = CW.alloc().initWithMsgType_(10000);
    if (!wrap) return orig();
    wrap.setM_nsFromUsr_(originSession);
    wrap.setM_uiStatus_(4);
    wrap.setM_nsContent_(text);
    wrap.setM_uiCreateTime_(originTime);
    wrap.setM_n64MesSvrID_(originSvr);
    mgr.AddLocalMsg_MsgWrap_fixTime_NewMsgArriveNotify_(originSession, wrap, 0, 0);
    logi("revoke blocked: " + displayName + " | " + (summary || "(no preview)"));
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
        var origin = findOrigin(session, svr, ct + 2);
        if (origin) {
          var del = self.delegate();
          if (del && del.respondsToSelector_("returnToOriginalMsg:")) {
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
  logi("WeChat Lite v2.0 installed, hooks=" + ok);
}

install();
