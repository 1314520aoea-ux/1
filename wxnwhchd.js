// ============================================================
// 皖小能与芜湖充换电自动签到（自动获取与刷新 CK）· Egern 版
// 移植自 ZenMoFeiShi/Qx 的 QX 脚本 wxnwhchd.js（2026/12/15 21:45 版）
// 原脚本: https://raw.githubusercontent.com/ZenmoFeiShi/Qx/refs/heads/main/wxnwhchd.js
// 原作者: TG@ZenMoFeiShi
//
// 与 QX 版的差异（仅 I/O 层，算法与流程完全一致）：
//   1. 入口改为 Egern 的 export default async function(ctx)，按 ctx.response / ctx.request / 无请求 自动分流
// 2. $prefs.valueForKey / setValueForKey → ctx.storage.getJSON / setJSON
// 3. $notify(a, b, c)                     → ctx.notify({ title, body })
// 4. $task.fetch                          → ctx.http.post
// 5. $request / $response                 → ctx.request / ctx.response（Headers 对象，body 需 await text()）
// 6. 去掉 $done：Egern 返回 undefined 即原样透传请求/响应
// 7. SM4-CBC / SM3 / 签名 / 存储键名 / 签到流程与原脚本逐行对齐
// 8. 新增多账号：存储从单条状态升级为 accounts 数组（v2），同一小程序可保存多个登录态，签到逐个账号执行
//
// 配套模块：皖小能签到.yaml（http_request 抓 CK、http_response 解析登录响应、schedule 每日签到）
// ============================================================

const WXN_HOST = "https://ahzhyy.ahcce.com";
const WXN_SM4_KEY = "1E5A3925017B5845DF475B030CC393AA";
const WXN_SM4_IV = "AEC619E4D414A505BA56488343AD0407";
const WXN_SALT = "DaG+ptpzB542IHnoqQtvbg==";
const WXN_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x1800512c) NetType/WIFI Language/zh_CN";
const WXN_DEVICE_DEFAULT = "7b5a2e04-2f4a-4c63-9c3a-8f7b6d2e1a55";

const WXN_PROFILES = {
    whchd: {
        key: "whchd",
        name: "芜湖充换电",
        appId: "wxeae7a544ba694d1f",
        appSecret: "e9995a7103307eb5263e5f87393d2c7b",
        apiBase: WXN_HOST + "/api/recharge-mini-program/mt",
        routeBase: "/recharge-mini-program/mt",
        signBase: "/shopVipLevel",
        store: "wxn_qx_state_v1",
        referer: "https://servicewechat.com/wxeae7a544ba694d1f/83/page-frame.html",
        legacy: true,
        needsAppAuth: true
    },
    wxnm: {
        key: "wxnm",
        name: "皖小能",
        appId: "wx59a2ef1d6b61ab30",
        appSecret: "",
        apiBase: WXN_HOST + "/api/recharge-mobile/app",
        routeBase: "/recharge-mobile/app",
        signBase: "/shopVip",
        store: "wxnm_qx_state_v1",
        referer: "https://servicewechat.com/wx59a2ef1d6b61ab30/155/page-frame.html",
        legacy: false,
        needsAppAuth: false
    }
};
const WXN_PROFILE_LIST = [WXN_PROFILES.wxnm, WXN_PROFILES.whchd];

const WXN_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function wxnUtf8Bytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
            const c2 = str.charCodeAt(i + 1);
            if (c2 >= 0xdc00 && c2 <= 0xdfff) {
                c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
                i++;
            }
        }
        if (c < 0x80) out.push(c);
        else if (c < 0x800) {
            out.push(0xc0 | (c >> 6));
            out.push(0x80 | (c & 63));
        } else if (c < 0x10000) {
            out.push(0xe0 | (c >> 12));
            out.push(0x80 | ((c >> 6) & 63));
            out.push(0x80 | (c & 63));
        } else {
            out.push(0xf0 | (c >> 18));
            out.push(0x80 | ((c >> 12) & 63));
            out.push(0x80 | ((c >> 6) & 63));
            out.push(0x80 | (c & 63));
        }
    }
    return out;
}

function wxnFromUtf8(arr) {
    let s = "";
    let i = 0;
    while (i < arr.length) {
        const b = arr[i++];
        if (b < 0x80) s += String.fromCharCode(b);
        else if (b >= 0xc0 && b < 0xe0 && i < arr.length) {
            s += String.fromCharCode(((b & 31) << 6) | (arr[i++] & 63));
        } else if (b >= 0xe0 && b < 0xf0 && i + 1 < arr.length) {
            s += String.fromCharCode(((b & 15) << 12) | ((arr[i++] & 63) << 6) | (arr[i++] & 63));
        } else if (b >= 0xf0 && i + 2 < arr.length) {
            let cp = ((b & 7) << 18) | ((arr[i++] & 63) << 12) | ((arr[i++] & 63) << 6) | (arr[i++] & 63);
            cp -= 0x10000;
            s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
        }
    }
    return s;
}

function wxnHexToBytes(hex) {
    const out = [];
    for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    return out;
}

function wxnBytesToHex(arr) {
    let s = "";
    for (let i = 0; i < arr.length; i++) s += (arr[i] < 16 ? "0" : "") + arr[i].toString(16);
    return s;
}

function wxnB64Encode(str) {
    const bytes = wxnUtf8Bytes(str);
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
        const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        out += WXN_B64.charAt(b0 >> 2);
        out += WXN_B64.charAt(((b0 & 3) << 4) | (b1 >> 4));
        out += i + 1 < bytes.length ? WXN_B64.charAt(((b1 & 15) << 2) | (b2 >> 6)) : "=";
        out += i + 2 < bytes.length ? WXN_B64.charAt(b2 & 63) : "=";
    }
    return out;
}

function wxnB64Decode(str) {
    const clean = String(str || "").replace(/[^A-Za-z0-9+/=]/g, "");
    const out = [];
    for (let i = 0; i < clean.length; i += 4) {
        const c0 = WXN_B64.indexOf(clean.charAt(i));
        const c1 = WXN_B64.indexOf(clean.charAt(i + 1));
        const c2 = clean.charAt(i + 2) === "=" ? -1 : WXN_B64.indexOf(clean.charAt(i + 2));
        const c3 = clean.charAt(i + 3) === "=" ? -1 : WXN_B64.indexOf(clean.charAt(i + 3));
        if (c0 < 0 || c1 < 0) break;
        out.push((c0 << 2) | (c1 >> 4));
        if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
        if (c2 >= 0 && c3 >= 0) out.push(((c2 & 3) << 6) | c3);
    }
    return wxnFromUtf8(out);
}

const WXN_SBOX = [
    0xd6, 0x90, 0xe9, 0xfe, 0xcc, 0xe1, 0x3d, 0xb7, 0x16, 0xb6, 0x14, 0xc2, 0x28, 0xfb, 0x2c, 0x05,
    0x2b, 0x67, 0x9a, 0x76, 0x2a, 0xbe, 0x04, 0xc3, 0xaa, 0x44, 0x13, 0x26, 0x49, 0x86, 0x06, 0x99,
    0x9c, 0x42, 0x50, 0xf4, 0x91, 0xef, 0x98, 0x7a, 0x33, 0x54, 0x0b, 0x43, 0xed, 0xcf, 0xac, 0x62,
    0xe4, 0xb3, 0x1c, 0xa9, 0xc9, 0x08, 0xe8, 0x95, 0x80, 0xdf, 0x94, 0xfa, 0x75, 0x8f, 0x3f, 0xa6,
    0x47, 0x07, 0xa7, 0xfc, 0xf3, 0x73, 0x17, 0xba, 0x83, 0x59, 0x3c, 0x19, 0xe6, 0x85, 0x4f, 0xa8,
    0x68, 0x6b, 0x81, 0xb2, 0x71, 0x64, 0xda, 0x8b, 0xf8, 0xeb, 0x0f, 0x4b, 0x70, 0x56, 0x9d, 0x35,
    0x1e, 0x24, 0x0e, 0x5e, 0x63, 0x58, 0xd1, 0xa2, 0x25, 0x22, 0x7c, 0x3b, 0x01, 0x21, 0x78, 0x87,
    0xd4, 0x00, 0x46, 0x57, 0x9f, 0xd3, 0x27, 0x52, 0x4c, 0x36, 0x02, 0xe7, 0xa0, 0xc4, 0xc8, 0x9e,
    0xea, 0xbf, 0x8a, 0xd2, 0x40, 0xc7, 0x38, 0xb5, 0xa3, 0xf7, 0xf2, 0xce, 0xf9, 0x61, 0x15, 0xa1,
    0xe0, 0xae, 0x5d, 0xa4, 0x9b, 0x34, 0x1a, 0x55, 0xad, 0x93, 0x32, 0x30, 0xf5, 0x8c, 0xb1, 0xe3,
    0x1d, 0xf6, 0xe2, 0x2e, 0x82, 0x66, 0xca, 0x60, 0xc0, 0x29, 0x23, 0xab, 0x0d, 0x53, 0x4e, 0x6f,
    0xd5, 0xdb, 0x37, 0x45, 0xde, 0xfd, 0x8e, 0x2f, 0x03, 0xff, 0x6a, 0x72, 0x6d, 0x6c, 0x5b, 0x51,
    0x8d, 0x1b, 0xaf, 0x92, 0xbb, 0xdd, 0xbc, 0x7f, 0x11, 0xd9, 0x5c, 0x41, 0x1f, 0x10, 0x5a, 0xd8,
    0x0a, 0xc1, 0x31, 0x88, 0xa5, 0xcd, 0x7b, 0xbd, 0x2d, 0x74, 0xd0, 0x12, 0xb8, 0xe5, 0xb4, 0xb0,
    0x89, 0x69, 0x97, 0x4a, 0x0c, 0x96, 0x77, 0x7e, 0x65, 0xb9, 0xf1, 0x09, 0xc5, 0x6e, 0xc6, 0x84,
    0x18, 0xf0, 0x7d, 0xec, 0x3a, 0xdc, 0x4d, 0x20, 0x79, 0xee, 0x5f, 0x3e, 0xd7, 0xcb, 0x39, 0x48
];

function wxnRotl(x, n) {
    n = n % 32;
    return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function wxnSm4Tau(x) {
    const b0 = WXN_SBOX[(x >>> 24) & 0xff];
    const b1 = WXN_SBOX[(x >>> 16) & 0xff];
    const b2 = WXN_SBOX[(x >>> 8) & 0xff];
    const b3 = WXN_SBOX[x & 0xff];
    return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
}

function wxnSm4Rk(key) {
    const FK = [0xa3b1bac6, 0x56aa3350, 0x677d9197, 0xb27022dc];
    const K = new Array(36);
    const rk = new Array(32);
    for (let i = 0; i < 4; i++) {
        const mk = ((key[i * 4] << 24) | (key[i * 4 + 1] << 16) | (key[i * 4 + 2] << 8) | key[i * 4 + 3]) >>> 0;
        K[i] = (mk ^ FK[i]) >>> 0;
    }
    for (let i = 0; i < 32; i++) {
        const q = i * 4;
        const ck = ((((q * 7) & 0xff) << 24) | ((((q + 1) * 7) & 0xff) << 16) | ((((q + 2) * 7) & 0xff) << 8) | (((q + 3) * 7) & 0xff)) >>> 0;
        const x = (K[i + 1] ^ K[i + 2] ^ K[i + 3] ^ ck) >>> 0;
        const t = wxnSm4Tau(x);
        const tp = (t ^ wxnRotl(t, 13) ^ wxnRotl(t, 23)) >>> 0;
        K[i + 4] = (K[i] ^ tp) >>> 0;
        rk[i] = K[i + 4];
    }
    return rk;
}

function wxnSm4Block(block, rk, decrypt) {
    const X = new Array(36);
    for (let i = 0; i < 4; i++) {
        X[i] = ((block[i * 4] << 24) | (block[i * 4 + 1] << 16) | (block[i * 4 + 2] << 8) | block[i * 4 + 3]) >>> 0;
    }
    for (let i = 0; i < 32; i++) {
        const r = decrypt ? rk[31 - i] : rk[i];
        const t = (X[i + 1] ^ X[i + 2] ^ X[i + 3] ^ r) >>> 0;
        const tau = wxnSm4Tau(t);
        const l = (tau ^ wxnRotl(tau, 2) ^ wxnRotl(tau, 10) ^ wxnRotl(tau, 18) ^ wxnRotl(tau, 24)) >>> 0;
        X[i + 4] = (X[i] ^ l) >>> 0;
    }
    const out = new Array(16);
    for (let j = 0; j < 4; j++) {
        const w = X[35 - j];
        out[j * 4] = (w >>> 24) & 0xff;
        out[j * 4 + 1] = (w >>> 16) & 0xff;
        out[j * 4 + 2] = (w >>> 8) & 0xff;
        out[j * 4 + 3] = w & 0xff;
    }
    return out;
}

function wxnSm4Encrypt(str) {
    const key = wxnHexToBytes(WXN_SM4_KEY);
    let prev = wxnHexToBytes(WXN_SM4_IV);
    const rk = wxnSm4Rk(key);
    const data = wxnUtf8Bytes(str);
    const pad = 16 - (data.length % 16);
    for (let i = 0; i < pad; i++) data.push(pad);
    const out = [];
    for (let off = 0; off < data.length; off += 16) {
        const blk = new Array(16);
        for (let i = 0; i < 16; i++) blk[i] = data[off + i] ^ prev[i];
        const enc = wxnSm4Block(blk, rk, false);
        for (let i = 0; i < 16; i++) out.push(enc[i]);
        prev = enc;
    }
    return wxnBytesToHex(out);
}

function wxnSm4Decrypt(hex) {
    if (!hex || hex.length % 32 !== 0) return "";
    const key = wxnHexToBytes(WXN_SM4_KEY);
    let prev = wxnHexToBytes(WXN_SM4_IV);
    const rk = wxnSm4Rk(key);
    const raw = wxnHexToBytes(hex);
    const out = [];
    for (let off = 0; off < raw.length; off += 16) {
        const blk = raw.slice(off, off + 16);
        const dec = wxnSm4Block(blk, rk, true);
        for (let i = 0; i < 16; i++) out.push(dec[i] ^ prev[i]);
        prev = blk;
    }
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16) return "";
    return wxnFromUtf8(out.slice(0, out.length - pad));
}

function wxnSm3Hex(str) {
    const IV = [0x7380166f, 0x4914b2b9, 0x172442d7, 0xda8a0600, 0xa96f30bc, 0x163138aa, 0xe38dee4d, 0xb0fb0e4e];
    const bytes = wxnUtf8Bytes(str);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 4294967296);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
    bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
    const V = IV.slice();
    const rot = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;
    const P0 = x => (x ^ rot(x, 9) ^ rot(x, 17)) >>> 0;
    const P1 = x => (x ^ rot(x, 15) ^ rot(x, 23)) >>> 0;
    for (let off = 0; off < bytes.length; off += 64) {
        const W = new Array(68);
        for (let i = 0; i < 16; i++) {
            const j = off + i * 4;
            W[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
        }
        for (let j = 16; j < 68; j++) {
            W[j] = (P1((W[j - 16] ^ W[j - 9] ^ rot(W[j - 3], 15)) >>> 0) ^ rot(W[j - 13], 7) ^ W[j - 6]) >>> 0;
        }
        let A = V[0], B = V[1], C = V[2], D = V[3], E = V[4], F = V[5], G = V[6], H = V[7];
        for (let j = 0; j < 64; j++) {
            const T = j < 16 ? 0x79cc4519 : 0x7a879d8a;
            const A12 = rot(A, 12);
            const SS1 = rot((((A12 + E) >>> 0) + rot(T, j % 32)) >>> 0, 7);
            const SS2 = (SS1 ^ A12) >>> 0;
            const Wp = (W[j] ^ W[j + 4]) >>> 0;
            const FF = j < 16 ? (A ^ B ^ C) >>> 0 : ((A & B) | (A & C) | (B & C)) >>> 0;
            const GG = j < 16 ? (E ^ F ^ G) >>> 0 : ((E & F) | (~E & G)) >>> 0;
            const TT1 = (((FF + D) >>> 0) + SS2 + Wp) >>> 0;
            const TT2 = (((GG + H) >>> 0) + SS1 + W[j]) >>> 0;
            D = C;
            C = rot(B, 9);
            B = A;
            A = TT1;
            H = G;
            G = rot(F, 19);
            F = E;
            E = P0(TT2);
        }
        V[0] = (V[0] ^ A) >>> 0;
        V[1] = (V[1] ^ B) >>> 0;
        V[2] = (V[2] ^ C) >>> 0;
        V[3] = (V[3] ^ D) >>> 0;
        V[4] = (V[4] ^ E) >>> 0;
        V[5] = (V[5] ^ F) >>> 0;
        V[6] = (V[6] ^ G) >>> 0;
        V[7] = (V[7] ^ H) >>> 0;
    }
    let hex = "";
    for (let i = 0; i < 8; i++) hex += ("00000000" + V[i].toString(16)).slice(-8);
    return hex;
}

// ---------- 以下为 I/O 适配层（Egern ctx） ----------

// Egern 的 headers 是 Headers 对象（.get 大小写无关）；同时兼容普通对象
function wxnHeader(headers, name) {
    if (!headers) return "";
    if (typeof headers.get === "function") {
        const v = headers.get(name);
        return v === null || v === undefined ? "" : String(v);
    }
    const keys = Object.keys(headers);
    const lower = name.toLowerCase();
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === lower) return String(headers[keys[i]] || "");
    }
    return "";
}

// ---------- 多账号存储层 ----------
// 每个小程序一份存储，键名与原 QX 版一致（wxnm_qx_state_v1 / wxn_qx_state_v1）：
//   { v: 2, accounts: [ { id, user, ck, ckExp, rt, device, appAuth, appAuthAt, appAuthTtl, ckNotified, updatedAt } ] }
// id 规则：优先 u:<JWT 或登录响应里的账号标识>，取不到时暂用 t:<token 指纹>，拿到身份后再回填合并
// 旧版单账号结构（顶层直接是 ck/rt/device）会在首次读取时自动迁移成 accounts[0]

function wxnJwtPayload(jwt) {
    try {
        const parts = String(jwt || "").split(".");
        if (parts.length < 2) return null;
        let p = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (p.length % 4) p += "=";
        const obj = JSON.parse(wxnB64Decode(p));
        return obj && typeof obj === "object" ? obj : null;
    } catch (e) {
        return null;
    }
}

function wxnJwtIdentity(jwt) {
    const p = wxnJwtPayload(jwt);
    if (!p) return "";
    const keys = ["user_id", "userId", "uid", "user_name", "username", "phone", "mobile", "account", "openid", "sub"];
    for (let i = 0; i < keys.length; i++) {
        const v = p[keys[i]];
        if (v === null || v === undefined || typeof v === "object") continue;
        const s = String(v).trim();
        if (!s || s.length > 64) continue;
        if (keys[i] === "sub" && /^(saber|app|client|admin|web|all)$/i.test(s)) continue;
        return s;
    }
    return "";
}

function wxnDataIdentity(data) {
    if (!data || typeof data !== "object") return "";
    const keys = ["phone", "mobile", "user_name", "username", "userName", "nick_name", "nickName", "openid"];
    for (let i = 0; i < keys.length; i++) {
        const v = data[keys[i]];
        if (v === null || v === undefined || typeof v === "object") continue;
        const s = String(v).trim();
        if (s && s.length <= 64) return s;
    }
    return "";
}

function wxnTokenFp(ck) {
    const s = String(ck || "");
    if (!s) return "";
    // 注意：不能只取尾部若干字符，同一账号多次登录签发的 JWT 尾部结构相同，会误判成同一个
    try { return s.length + "-" + wxnSm3Hex(s).slice(0, 16); }
    catch (e) { return s.length + "-" + s.slice(0, 24) + s.slice(-8); }
}

function wxnAccountId(acc) {
    const ident = wxnJwtIdentity(acc && acc.ck) || (acc && acc.ident) || "";
    if (ident) return "u:" + ident;
    if (acc && acc.user) return "u:" + acc.user;
    return "t:" + wxnTokenFp((acc && (acc.ck || acc.rt)) || "");
}

function wxnAccountLabel(acc, index) {
    if (acc && acc.user) return String(acc.user);
    if (acc && acc.id && /^u:/.test(acc.id)) return acc.id.slice(2);
    return "账号" + ((index || 0) + 1);
}

// 账号对象通过不可枚举的 __root 指回容器，这样原有 wxnSave(ctx, p, state) 写法不用改
function wxnBind(container, acc) {
    try {
        Object.defineProperty(acc, "__root", { value: container, enumerable: false, writable: true, configurable: true });
    } catch (e) {}
    return acc;
}

function wxnNewAccount(container, fields) {
    const acc = fields || {};
    if (!acc.device) acc.device = WXN_DEVICE_DEFAULT;
    if (!acc.id) acc.id = wxnAccountId(acc);
    acc.updatedAt = Date.now();
    container.accounts.push(acc);
    return wxnBind(container, acc);
}

function wxnFindAccount(container, fn) {
    for (let i = 0; i < container.accounts.length; i++) {
        if (fn(container.accounts[i], i)) return container.accounts[i];
    }
    return null;
}

// 合并两个账号：保留较新的一条，缺失字段用另一条补齐
function wxnMergeAccounts(container, a, b) {
    const primary = (Number(b.updatedAt) || 0) > (Number(a.updatedAt) || 0) ? b : a;
    const secondary = primary === a ? b : a;
    const keys = ["user", "ck", "ckExp", "rt", "device", "appAuth", "appAuthAt", "appAuthTtl", "ckNotified"];
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const pv = primary[k];
        const sv = secondary[k];
        if ((pv === undefined || pv === null || pv === "") && sv !== undefined && sv !== null && sv !== "") primary[k] = sv;
    }
    if (!primary.id || /^t:/.test(primary.id)) {
        if (secondary.id && !/^t:/.test(secondary.id)) primary.id = secondary.id;
    }
    const idx = container.accounts.indexOf(secondary);
    if (idx >= 0) container.accounts.splice(idx, 1);
    return wxnBind(container, primary);
}

// 拿到账号标识后回填 id；若已有同标识账号则合并
function wxnReindex(container, acc) {
    const ident = wxnJwtIdentity(acc.ck) || acc.ident || acc.user || "";
    if (!ident) return acc;
    const want = "u:" + ident;
    if (acc.id === want) return acc;
    const other = wxnFindAccount(container, a => a !== acc && a.id === want);
    if (other) return wxnMergeAccounts(container, other, acc);
    acc.id = want;
    return acc;
}

function wxnLoad(ctx, profile) {
    const p = profile || WXN_PROFILES.whchd;
    let state = null;
    try { state = ctx.storage.getJSON(p.store); } catch (e) { state = null; }
    if (!state || typeof state !== "object") {
        try {
            const raw = ctx.storage.get(p.store);
            state = raw ? JSON.parse(raw) : null;
        } catch (e2) { state = null; }
    }
    if (!state || typeof state !== "object") state = {};
    let migrated = false;
    if (!Array.isArray(state.accounts)) {
        const legacy = {};
        const keys = ["user", "ck", "ckExp", "rt", "device", "appAuth", "appAuthAt", "appAuthTtl", "ckNotified"];
        for (let i = 0; i < keys.length; i++) {
            if (state[keys[i]] !== undefined && state[keys[i]] !== null && state[keys[i]] !== "") legacy[keys[i]] = state[keys[i]];
        }
        state = { v: 2, accounts: (legacy.ck || legacy.rt) ? [legacy] : [] };
        migrated = !!(legacy.ck || legacy.rt);
    }
    state.v = 2;
    for (let i = 0; i < state.accounts.length; i++) {
        const acc = state.accounts[i];
        if (!acc || typeof acc !== "object") { state.accounts.splice(i, 1); i--; continue; }
        if (!acc.device) acc.device = WXN_DEVICE_DEFAULT;
        if (!acc.id) acc.id = wxnAccountId(acc);
        wxnBind(state, acc);
    }
    if (migrated) {
        // 旧结构就地写回新结构，避免每次读取都重新迁移
        try { ctx.storage.setJSON(p.store, state); } catch (e) {}
    }
    return state;
}

function wxnSave(ctx, profile, obj) {
    const p = profile || WXN_PROFILES.whchd;
    const container = (obj && obj.__root) || obj;
    if (obj && obj !== container) obj.updatedAt = Date.now();
    container.updatedAt = Date.now();
    // 清理：无登录态的条目丢弃、同一 token 只留一条、最多保留 12 个账号
    const seen = {};
    for (let i = 0; i < container.accounts.length; i++) {
        const acc = container.accounts[i];
        if (!acc.ck && !acc.rt) { container.accounts.splice(i, 1); i--; continue; }
        const fp = acc.ck ? wxnTokenFp(acc.ck) : "rt:" + wxnTokenFp(acc.rt);
        if (seen[fp]) { container.accounts.splice(i, 1); i--; continue; }
        seen[fp] = true;
    }
    if (container.accounts.length > 12) container.accounts = container.accounts.slice(-12);
    try {
        ctx.storage.setJSON(p.store, container);
    } catch (e) {
        try { ctx.storage.set(p.store, JSON.stringify(container)); } catch (e2) {}
    }
}

function wxnProfileByUrl(url) {
    const u = String(url || "");
    if (u.indexOf("/recharge-mini-program/mt") >= 0) return WXN_PROFILES.whchd;
    if (u.indexOf("/recharge-mobile/") >= 0) return WXN_PROFILES.wxnm;
    return null;
}

function wxnProfileByReferer(headers) {
    const ref = wxnHeader(headers || {}, "Referer");
    if (ref.indexOf("wx59a2ef1d6b61ab30") >= 0) return WXN_PROFILES.wxnm;
    if (ref.indexOf("wxeae7a544ba694d1f") >= 0) return WXN_PROFILES.whchd;
    return null;
}

function wxnDetectProfile(url, headers) {
    return wxnProfileByUrl(url) || wxnProfileByReferer(headers);
}

function wxnNotify(ctx, profile, title, body, label) {
    const name = (profile && profile.name) || "皖小能";
    const head = label ? name + " · " + label + " · " + title : name + " · " + title;
    try {
        ctx.notify({ title: head, body: body || "" });
    } catch (e) {}
}

function wxnLog(profile, msg, label) {
    const name = ((profile && profile.name) || "皖小能") + (label ? " · " + label : "");
    const line = "[" + name + "] " + msg;
    try { if (typeof console !== "undefined" && console.log) console.log(line); } catch (e) {}
}

function wxnError(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function wxnRandomHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes; i++) {
        const v = Math.floor(Math.random() * 256);
        s += (v < 16 ? "0" : "") + v.toString(16);
    }
    return s;
}

function wxnZeroHash() {
    let s = "";
    for (let i = 0; i < 64; i++) s += "0";
    return s;
}

function wxnJwtExp(jwt) {
    try {
        const parts = String(jwt || "").split(".");
        if (parts.length < 2) return 0;
        let p = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (p.length % 4) p += "=";
        const json = wxnB64Decode(p);
        const obj = JSON.parse(json);
        return obj && obj.exp ? Number(obj.exp) * 1000 : 0;
    } catch (e) {
        return 0;
    }
}

function wxnApplyAuthData(state, data) {
    if (!data || typeof data !== "object") return false;
    let changed = false;
    if (typeof data.access_token === "string" && data.access_token) {
        if (state.ck !== data.access_token) changed = true;
        state.ck = data.access_token;
        state.ckExp = wxnJwtExp(data.access_token) || (Date.now() + Number(data.expires_in || 2592000) * 1000);
    }
    if (typeof data.refresh_token === "string" && data.refresh_token) {
        if (state.rt !== data.refresh_token) changed = true;
        state.rt = data.refresh_token;
    }
    const user = data.nick_name || data.user_name || data.phone;
    if (user && state.user !== String(user)) {
        state.user = String(user);
        changed = true;
    }
    const ident = wxnDataIdentity(data);
    if (ident && state.ident !== ident) {
        state.ident = ident;
        changed = true;
    }
    return changed;
}

function wxnSignedHeaders(state, profile, routePath, bodyHex, opts) {
    opts = opts || {};
    const p = profile || WXN_PROFILES.whchd;
    const hdr = {
        "x-recharge-device": state.device || WXN_DEVICE_DEFAULT,
        "x-recharge-timestamp": String(Date.now()),
        "x-recharge-version": "1.0.0",
        "x-recharge-sourcetype": "4",
        "x-recharge-systemnum": "10"
    };
    if (!opts.noAppAuth) {
        if (p.legacy) {
            if (state.appAuth) hdr["x-recharge-auth"] = state.appAuth;
        } else if (state.ck) {
            hdr["x-recharge-auth"] = state.ck;
        }
    }
    const keys = Object.keys(hdr).sort();
    let S = "";
    for (let i = 0; i < keys.length; i++) S += keys[i].toLowerCase() + ":" + hdr[keys[i]] + "\n";
    const b = wxnB64Encode(wxnSm3Hex(WXN_SALT + bodyHex));
    const v = "POST\n" + b + "\n" + S + routePath;
    hdr["x-recharge-signature"] = wxnB64Encode(wxnSm3Hex(WXN_SALT + v));
    return hdr;
}

async function wxnApi(ctx, state, profile, routePath, params, opts) {
    opts = opts || {};
    const p = profile || WXN_PROFILES.whchd;
    let bodyData;
    if (params === null) bodyData = p.legacy ? "" : wxnSm4Encrypt("{}");
    else bodyData = wxnSm4Encrypt(JSON.stringify(params));
    const signed = wxnSignedHeaders(state, p, routePath, bodyData, opts);
    const headers = {
        "Content-Type": "application/json;charset=UTF-8",
        "User-Agent": WXN_UA,
        "Referer": p.referer
    };
    if (p.legacy || opts.basicAuth) headers["Authorization"] = "Basic c2FiZXI6c2FiZXJfc2VjcmV0";
    const skeys = Object.keys(signed);
    for (let i = 0; i < skeys.length; i++) headers[skeys[i]] = signed[skeys[i]];
    if (opts.baseAuth && state.ck) headers["Base-Auth"] = state.ck;
    if (opts.tenant) headers["Tenant-Id"] = "000000";

    let resp;
    try {
        resp = await ctx.http.post(p.apiBase + routePath.substring(p.routeBase.length), {
            headers: headers,
            body: JSON.stringify({ data: bodyData }),
            timeout: 30000
        });
    } catch (e) {
        return { status: 0, outer: null, inner: null, raw: "", error: wxnError(e) };
    }
    let raw = "";
    try { raw = await resp.text(); } catch (e) { raw = ""; }
    let outer = null;
    try { outer = JSON.parse(raw || ""); } catch (e) { outer = null; }
    let inner = null;
    if (outer && String(outer.isEncrypt) === "1" && outer.data) {
        try { inner = JSON.parse(wxnSm4Decrypt(outer.data)); } catch (e) { inner = null; }
    }
    return { status: resp.status, outer: outer, inner: inner, raw: raw };
}

function wxnApiOk(res) {
    return !!(res && res.inner && Number(res.inner.code) === 200 && res.inner.data !== undefined && res.inner.data !== null);
}

function wxnErrMsg(res) {
    if (!res) return "无响应";
    if (res.inner && res.inner.msg) return String(res.inner.msg);
    if (res.outer && res.outer.msg) return String(res.outer.msg);
    if (res.error) return String(res.error);
    if (res.status && res.status !== 200) return "HTTP " + res.status;
    return "返回异常";
}

function wxnAuthFailed(res) {
    if (!res) return false;
    const msg = ((res.outer && res.outer.msg) || "") + " " + ((res.inner && res.inner.msg) || "");
    if (res.status === 401) return true;
    return /未授权|未登录|缺失令牌|登录.{0,4}(失效|过期)|token.{0,4}(失效|过期|无效)|鉴权失败/i.test(msg);
}

async function wxnEnsureAppAuth(ctx, state, profile) {
    const p = profile || WXN_PROFILES.whchd;
    const ttl = Number(state.appAuthTtl || 2592000 * 1000);
    const age = Date.now() - Number(state.appAuthAt || 0);
    if (state.appAuth && state.appAuthAt && age < ttl - 3 * 24 * 3600 * 1000) return;
    const params = {
        appId: p.appId,
        appSecret: p.appSecret,
        timestamp: Date.now(),
        hashKey: wxnZeroHash()
    };
    const res = await wxnApi(ctx, state, p, p.routeBase + "/auth/appAuth", params, { noAppAuth: true, tenant: false, baseAuth: false });
    if (!wxnApiOk(res) || !res.inner.data || !res.inner.data.appAuth) throw new Error("appAuth失败：" + wxnErrMsg(res));
    state.appAuth = res.inner.data.appAuth;
    state.appAuthAt = Date.now();
    state.appAuthTtl = Number(res.inner.data.timeout || 2592000) * 1000;
    wxnSave(ctx, p, state);
    wxnLog(p, "appAuth 已获取");
}

async function wxnRefresh(ctx, state, profile) {
    const p = profile || WXN_PROFILES.whchd;
    if (!state.rt) throw new Error("缺少 refreshToken");
    wxnLog(p, "开始刷新 CK");
    const params = { grantType: "refresh_token", refreshToken: state.rt, tenantId: "000000", scope: "all" };
    const res = await wxnApi(ctx, state, p, p.routeBase + "/auth/token", params, { tenant: true, baseAuth: false, basicAuth: true });
    if (!wxnApiOk(res) || !res.inner.data || !res.inner.data.access_token) throw new Error(wxnErrMsg(res));
    wxnApplyAuthData(state, res.inner.data);
    state.ckNotified = true;
    if (state.__root) wxnReindex(state.__root, state);
    wxnSave(ctx, p, state);
    wxnLog(p, "CK 刷新成功（静默）");
    return true;
}

async function wxnApiAuth(ctx, state, profile, routePath, params) {
    const p = profile || WXN_PROFILES.whchd;
    let res = await wxnApi(ctx, state, p, routePath, params, { baseAuth: true });
    if (!wxnApiOk(res) && wxnAuthFailed(res) && state.rt) {
        wxnLog(p, "登录态失效，自动刷新 CK 后重试");
        await wxnRefresh(ctx, state, p);
        res = await wxnApi(ctx, state, p, routePath, params, { baseAuth: true });
    }
    return res;
}

async function wxnTaskProfile(ctx, profile, state, label) {
    const p = profile;
    wxnLog(p, "开始每日签到", label);
    if (!state.ck && !state.rt) {
        wxnLog(p, "未找到登录态", label);
        wxnNotify(ctx, p, "未获取登录态", "请打开「" + p.name + "」小程序一次，登录后会自动保存 CK", label);
        return;
    }
    if (p.needsAppAuth) {
        try { await wxnEnsureAppAuth(ctx, state, p); }
        catch (e) { wxnLog(p, "appAuth 失败，继续尝试：" + wxnError(e), label); }
    }
    const exp = state.ck ? wxnJwtExp(state.ck) : 0;
    if (state.rt && (!state.ck || (exp && exp - Date.now() < 24 * 3600 * 1000))) {
        try { await wxnRefresh(ctx, state, p); }
        catch (e) {
            if (!state.ck) throw e;
            wxnLog(p, "预刷新登录态失败：" + wxnError(e), label);
        }
    }
    const base = p.routeBase + p.signBase;
    let res = await wxnApiAuth(ctx, state, p, base + "/isSignIn", null);
    if (!wxnApiOk(res)) {
        wxnLog(p, "签到查询失败：" + wxnErrMsg(res), label);
        wxnNotify(ctx, p, "签到查询失败", wxnErrMsg(res), label);
        return;
    }
    const info = res.inner.data || {};
    if (Number(info.status) === 1) {
        wxnLog(p, "今日已签到，连续 " + (Number(info.signInDays) || 0) + " 天", label);
        wxnNotify(ctx, p, "今日已签到", "已连续签到 " + (Number(info.signInDays) || 0) + " 天", label);
        return;
    }
    let signed = await wxnApiAuth(ctx, state, p, base + "/daySignIn", null);
    if (!wxnApiOk(signed) || signed.inner.data !== true) {
        wxnLog(p, "签到失败：" + wxnErrMsg(signed), label);
        wxnNotify(ctx, p, "签到失败", wxnErrMsg(signed), label);
        return;
    }
    wxnLog(p, "daySignIn 成功", label);
    let after = info;
    try {
        const res2 = await wxnApiAuth(ctx, state, p, base + "/isSignIn", null);
        if (wxnApiOk(res2)) after = res2.inner.data || after;
    } catch (e) {}
    const lines = ["签到成功，连续签到 " + (Number(after.signInDays) || 0) + " 天"];
    if (after.points !== undefined && after.points !== null) lines.push("本次 +" + after.points + " 积分");
    try {
        const rp = await wxnApiAuth(ctx, state, p, base + "/userPoints", null);
        if (wxnApiOk(rp) && rp.inner.data && rp.inner.data.points !== undefined) lines.push("当前积分 " + rp.inner.data.points);
    } catch (e) {}
    wxnLog(p, "签到成功，连续 " + (Number(after.signInDays) || 0) + " 天" + (after.points !== undefined && after.points !== null ? "，本次 +" + after.points + " 积分" : ""), label);
    wxnNotify(ctx, p, "签到成功", lines.join("\n"), label);
}

async function wxnTaskRun(ctx) {
    for (let i = 0; i < WXN_PROFILE_LIST.length; i++) {
        const p = WXN_PROFILE_LIST[i];
        const container = wxnLoad(ctx, p);
        const accs = container.accounts.filter(a => a.ck || a.rt);
        if (!accs.length) {
            wxnLog(p, "未找到登录态");
            wxnNotify(ctx, p, "未获取登录态", "请打开「" + p.name + "」小程序一次，登录后会自动保存 CK");
            continue;
        }
        const multi = accs.length > 1;
        for (let j = 0; j < accs.length; j++) {
            const acc = accs[j];
            const label = multi ? wxnAccountLabel(acc, j) : "";
            try { await wxnTaskProfile(ctx, p, acc, label); }
            catch (e) {
                wxnLog(p, "任务异常：" + wxnError(e), label);
                wxnNotify(ctx, p, "任务异常", wxnError(e), label);
            }
        }
    }
}

// 请求脚本：从请求头抓 Base-Auth / x-recharge-auth（JWT）与 x-recharge-device
async function wxnCaptureRequest(ctx) {
    const req = ctx.request;
    const url = String((req && req.url) || "");
    if (url.indexOf("ahzhyy.ahcce.com") < 0) return;
    const headers = (req && req.headers) || {};
    const profile = wxnDetectProfile(url, headers);
    if (!profile) return;
    const base = wxnHeader(headers, "Base-Auth");
    const auth = wxnHeader(headers, "x-recharge-auth");
    const device = wxnHeader(headers, "x-recharge-device");
    let ck = base && base.indexOf("eyJ") === 0 ? base : "";
    if (!ck && !profile.legacy && auth && auth.indexOf("eyJ") === 0) ck = auth;
    const container = wxnLoad(ctx, profile);
    let acc = null;
    let changed = false;
    let created = false;
    if (ck) {
        // 1) 同 token 的账号已存在 → 只更新设备号
        acc = wxnFindAccount(container, a => a.ck === ck);
        // 2) token 里带账号标识 → 匹配同标识账号（重新登录换了 token 的情况）
        if (!acc) {
            const ident = wxnJwtIdentity(ck);
            if (ident) acc = wxnFindAccount(container, a => a.id === "u:" + ident || a.ident === ident);
        }
        // 3) 仍是新账号 → 新建一个槽位
        if (!acc) {
            acc = wxnNewAccount(container, {
                id: wxnAccountId({ ck: ck }),
                ck: ck,
                ckExp: wxnJwtExp(ck) || 0,
                device: device || WXN_DEVICE_DEFAULT
            });
            created = true;
            // 同一 App 的 appAuth 与账号无关，新账号直接复用已有的，省一次请求
            if (profile.legacy) {
                const donor = wxnFindAccount(container, a => a !== acc && a.appAuth);
                if (donor) {
                    acc.appAuth = donor.appAuth;
                    acc.appAuthAt = donor.appAuthAt;
                    acc.appAuthTtl = donor.appAuthTtl;
                }
            }
        } else {
            if (acc.ck !== ck) { acc.ck = ck; acc.ckExp = wxnJwtExp(ck) || acc.ckExp || 0; changed = true; }
            if (device && acc.device !== device) { acc.device = device; changed = true; }
        }
        wxnReindex(container, acc);
    } else if (device) {
        // 没有 token 的请求：仅当只有一个账号时才用它更新设备号
        const only = container.accounts.length === 1 ? container.accounts[0] : null;
        if (only && only.device !== device) { only.device = device; acc = only; changed = true; }
    }
    if (!created && !changed) return;
    const first = !acc.ckNotified && acc.ck;
    if (first) acc.ckNotified = true;
    wxnSave(ctx, profile, acc);
    if (first) {
        wxnLog(profile, "首次获取 CK 成功", wxnAccountLabel(acc, container.accounts.indexOf(acc)));
        wxnNotify(ctx, profile, "CK 已获取", (acc.user ? acc.user + "\n" : "") + "登录态已自动保存，每日 08:35 自动签到",
            container.accounts.length > 1 ? wxnAccountLabel(acc, container.accounts.indexOf(acc)) : "");
    } else {
        wxnLog(profile, "CK 已更新（静默）");
    }
}

// 响应脚本：解密 /auth/(appletLogin|token|appAuth) 的响应，保存 access_token / refresh_token / appAuth
async function wxnCaptureResponse(ctx) {
    const req = ctx.request;
    const res = ctx.response;
    const url = String((req && req.url) || "");
    if (url.indexOf("ahzhyy.ahcce.com") < 0) return;
    const path = url.split("?")[0];
    if (!/\/auth\/(appletLogin|token|appAuth)$/.test(path)) return;
    const headers = (req && req.headers) || {};
    const profile = wxnDetectProfile(url, headers);
    if (!profile) return;
    let raw = "";
    try { raw = await res.text(); } catch (e) { raw = ""; }
    if (!raw) return;
    let outer = null;
    try { outer = JSON.parse(raw); } catch (e) { return; }
    if (!outer || String(outer.isEncrypt) !== "1" || !outer.data) return;
    let inner = null;
    try { inner = JSON.parse(wxnSm4Decrypt(outer.data)); } catch (e) { return; }
    if (!inner) return;
    const container = wxnLoad(ctx, profile);
    const reqDevice = wxnHeader(headers, "x-recharge-device");
    let tokenChanged = false;
    let authChanged = false;
    let firstCk = false;
    let acc = null;
    if (/\/auth\/(appletLogin|token)$/.test(path)) {
        const data = inner.data;
        if (data && typeof data === "object" && data.access_token) {
            const token = String(data.access_token);
            // 1) 同 token 的账号
            acc = wxnFindAccount(container, a => a.ck === token);
            // 2) 同 refreshToken（刷新时旧 token 已换新，rt 通常不变）
            if (!acc && data.refresh_token) acc = wxnFindAccount(container, a => a.rt === String(data.refresh_token));
            // 3) 同账号标识
            if (!acc) {
                const ident = wxnJwtIdentity(token) || wxnDataIdentity(data);
                if (ident) acc = wxnFindAccount(container, a => a.id === "u:" + ident || a.ident === ident || a.user === ident);
            }
            // 4) 全新账号
            if (!acc) {
                acc = wxnNewAccount(container, { id: wxnAccountId({ ck: token }), ck: token, device: reqDevice || WXN_DEVICE_DEFAULT });
                if (profile.legacy) {
                    const donor = wxnFindAccount(container, a => a !== acc && a.appAuth);
                    if (donor) { acc.appAuth = donor.appAuth; acc.appAuthAt = donor.appAuthAt; acc.appAuthTtl = donor.appAuthTtl; }
                }
            }
            tokenChanged = wxnApplyAuthData(acc, data);
            acc.updatedAt = Date.now();
            acc = wxnReindex(container, acc);
            if (acc.ck && !acc.ckNotified) {
                acc.ckNotified = true;
                firstCk = true;
            }
        }
    }
    if (profile.legacy && /\/auth\/appAuth$/.test(path)) {
        const data = inner.data;
        if (data && typeof data === "object" && data.appAuth) {
            // appAuth 与 App（appId/appSecret）绑定，与账号无关：同设备号的账号都更新一遍
            const targets = container.accounts.filter(a => a.device === reqDevice);
            const list = targets.length ? targets : (container.accounts.length ? [container.accounts[0]] : []);
            for (let i = 0; i < list.length; i++) {
                const t = list[i];
                if (t.appAuth !== data.appAuth) authChanged = true;
                t.appAuth = data.appAuth;
                t.appAuthAt = Date.now();
                t.appAuthTtl = Number(data.timeout || 2592000) * 1000;
                t.updatedAt = Date.now();
                wxnBind(container, t);
            }
        }
    }
    if (tokenChanged || authChanged || firstCk) wxnSave(ctx, profile, container);
    if (firstCk) {
        const idx = container.accounts.indexOf(acc);
        const label = container.accounts.length > 1 ? wxnAccountLabel(acc, idx) : "";
        wxnLog(profile, "首次获取 CK 成功", label);
        wxnNotify(ctx, profile, "CK 已获取", (acc.user ? acc.user + "\n" : "") + "登录态已自动保存，每日 08:35 自动签到", label);
    } else if (tokenChanged) {
        wxnLog(profile, "登录态已更新（静默）");
    } else if (authChanged) {
        wxnLog(profile, "appAuth 已更新");
    }
}

// Egern 入口：同一份脚本被 http_request / http_response / schedule 三种配置复用
export default async function (ctx) {
    if (ctx.response) {
        try { await wxnCaptureResponse(ctx); } catch (e) { wxnLog(null, "响应保存失败：" + wxnError(e)); }
        return; // 不改响应，原样透传
    }
    if (ctx.request) {
        try { await wxnCaptureRequest(ctx); } catch (e) { wxnLog(null, "请求保存失败：" + wxnError(e)); }
        return; // 不改请求，原样透传
    }
    try { await wxnTaskRun(ctx); }
    catch (e) { wxnNotify(ctx, WXN_PROFILES.wxnm, "任务异常", wxnError(e)); }
}
