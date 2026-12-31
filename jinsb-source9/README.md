# jinsb 插件源 · WeChat Lite 2.6

作者：自殺劝阻接线员 · https://t.me/Cc_12578

在 jinsb 的 Sources 里添加：

    https://raw.githubusercontent.com/1314520aoea-ux/1/main/jinsb-source9/public/repo.json

然后到 Apps 页选微信（com.tencent.xin），点 Inject。

## 2.0 相对 1.9 的改动

1.9 及以前的 hook 参数和查原消息的接口都是猜的（`GetMsgByCreateTimeDescending:...` 在微信里并不存在，`performSelector_withObject_(null,null)` 也不会返回消息）。
2.0 按锤子助手 3.0.5（`WeChatTweak.dylib`）反编译出来的真实流程重写：

| 步骤 | 锤子助手 3.0.5 里的实现 | 本插件 |
|---|---|---|
| hook | `-[MessageRevokeMgr onRevokeMsg:]`、`-[MessageBatchRevokeMgr onRevokeMsg:]` | 同名 selector，同一个处理函数 |
| 解析撤回包 | `arg.m_nsContent` 里取 `<session>`、`<newmsgid>`、`<fromusr>`、`<replacemsg>`（CDATA 和普通两种写法都认） | 一致 |
| 找原消息 | `[[MMContext currentContext] getService:[CMessageMgr class]]` → `GetMsg:session n64SvrID:newmsgid` | 先用 `GetMsgByCreateTime:FromID:FromCreateTime:Limit:LeftCount:` 扫该会话最近 120 条，按 `m_n64MesSvrID` 匹配；再退回 `GetMsg:n64SvrID:` |
| 跳过条件 | 撤回人是我（`SettingUtil getCurUsrName` 对比 `<fromusr>`），或原消息是我发的（`isSenderFromMsgWrap:` / `m_nsFromUsr` 对比） | 一致 |
| 提示内容 | 原文 ≤ 50 字显示原文，否则 `[图片]` `[视频]` `[语音]` `[表情]` `[网页]` `[文件]` `[聊天记录]` `[小程序]` `[引用消息]`，再不行用「↑以上消息被对方撤回↑」样式 | 一致 |
| 插入提示 | `[[CMessageWrap alloc] initWithMsgType:10000]`，设 `m_nsFromUsr` / `m_uiStatus=4` / `m_nsContent` / `m_uiCreateTime` / `m_n64MesSvrID`，再 `[CMessageMgr AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:]` | 一致 |
| 吞掉撤回 | 不调用原 `onRevokeMsg:` | 一致（返回 0，不调 `orig()`） |
| 去重 | `session:svrID:localID` 的集合，上限 1000 | 一致 |
| 点击提示跳回原消息 | `-[SystemMessageCellView onLinkClicked:withRect:]` 遇到 `weixin://showMsg` 时 `[delegate returnToOriginalMsg:原消息]` | 一致 |

### 为什么要扫最近消息

jinsb 的 JS 桥把 `long long` 转成 double 再给脚本（`Script.m` 的 `to_js`），19 位的 `newmsgid` 会丢低位，直接把 `Number(newmsgid)` 传给 `GetMsg:n64SvrID:` 一定查不到。
扫描时 `m_n64MesSvrID` 也是同一个 double，两边对同一个 int64 的舍入结果相同，所以 `Number(w.m_n64MesSvrID()) === Number(newmsgid)` 能稳定命中。

## 2.1 相对 2.0 的改动（根据真机 jinsb_log.txt）

2.0 在真机上 hook 装上了、`onRevokeMsg:` 也命中了，但卡在两处：

1. `[[MMContext currentContext] getService:[CMessageMgr class]]` 在你这个微信版本里返回的是 `MMServiceWrapper`（NSProxy 风格的转发包装）。jinsb 的 JS 桥只会给「类自身定义的方法」建签名，对非 NSObject 根的转发对象直接报 `no method ...`（日志里的 `[BRIDGE] <CMessageMgr: ...> (class MMServiceWrapper, not an NSObject) has no method ...`）。
2. 你这个微信版本的 `CMessageMgr` 没有 `GetMsg:n64SvrID:` 和 `GetMsgByCreateTime:FromID:FromCreateTime:Limit:LeftCount:`；真机方法表里是：
   - `GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:`
   - `GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:`
   - `GetMsgCount:FromID:ToID:`
   - `AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:`

2.1 的做法：

- **拿到真正的 CMessageMgr**：hook 几个微信自己会调用的 CMessageMgr 方法（`AddMsg:MsgWrap:`、`AsyncOnAddMsg:MsgWrap:`、`AsyncOnAddMsgForSession:MsgWrap:NewMsgArriveNotify:`、`MainThreadNotifyToExt:`、`OnSendMessageSuccess:`、`AddEmoticonMsg:MsgWrap:`），回调里 `self` 就是包装后面的真身，存起来后续直接用；另外也会试 `wrapper.service()/target()/...` 这类 getter 解包。
- **查原消息**：依次尝试 `GetMsg:n64SvrID:` → `GetMsgByCreateTimeFromDB:FromID:FromCreateTime:ToCreateTime:Limit:LeftCount:`（15 分钟窗口 / 24 小时窗口 / 0..now）→ `GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:`（两种时间顺序都试），拿到的数组里按 `m_n64MesSvrID` 与 `newmsgid` 的 double 值比对。
- **插提示**：`AddLocalMsg:MsgWrap:fixTime:NewMsgArriveNotify:`，没有就退回 `AddLocalMsg:MsgWrap:`。
- **诊断 probe**：启动 2.5 秒后往日志写一次 `probe v2.1 ...` 段，包含 `MMServiceWrapper` 的方法表、`CMessageMgr` 的 GetMsg/AddMsg/AddLocal 方法表、`MMContext` 的 service 相关方法、`MMContext` 和 wrapper 的 ivar、候选 getter 返回值、`SettingUtil.getCurUsrName` 等，方便下一轮只凭日志继续调。

## 2.2 相对 2.1 的改动（真机验证后）

2.1 已经能拦住撤回，但真机出现两个问题，2.2 修掉：

1. **提示出现两条**：一条有原文、一条「无预览」。原因：微信对同一条撤回会先后调用 `-[MessageRevokeMgr onRevokeMsg:]` 和 `-[MessageBatchRevokeMgr onRevokeMsg:]`；第二次查找原消息时，刚插入的提示（类型 10000、`m_n64MesSvrID` 与原文相同）被当成原消息命中，摘要为空，去重键也不一样，于是又插了一条。
   2.2：扫描结果跳过 `m_uiMessageType == 10000` 的本地提示消息；第二次调用会命中同一条原消息，被去重拦下（日志 `duplicate revoke notice skipped`），仍然吞掉撤回。
2. **提示在原消息上面**：jinsb 的 JS 桥把 int64 转成 double，提示的 `m_n64MesSvrID` 是四舍五入后的值（略小于原文 svrID），同 `createTime` 时排序跑到原文上面。
   2.2：提示的 `m_uiCreateTime` 设为原文 `createTime + 1`，排到原消息下方；`m_n64MesSvrID` 仍保留四舍五入值，供点提示跳回原消息时比对。

## 2.3 相对 2.2 的改动

- **每条撤回只留一条提示**：去重键改为 `session:newmsgid`，在查找原消息之前就判重；微信先调 `MessageRevokeMgr onRevokeMsg:` 再调 `MessageBatchRevokeMgr onRevokeMsg:`，第二次直接吞掉不再插提示。查找候选时同时跳过类型 10000 以及内容带「拦截到 … 撤回消息」/「weixin://showMsg」的本地提示消息，避免把刚插入的提示当成原消息。
- **深色模式提示文字调亮**：`<_wc_custom_link_>` 的 `color` 在深色模式下用 `#8FA8D0`，浅色模式仍用锤子助手的 `#66789E`（通过窗口 `traitCollection.userInterfaceStyle` 判断）。
- 作者：**自殺劝阻接线员** · https://t.me/Cc_12578

## 2.4 相对 2.3 的改动

- 深色模式提示文字颜色再调亮为 `#A8C2F0`（浅色模式仍是 `#66789E`）。
- 插入提示后检查原消息的 `m_uiStatus` / `m_uiMessageType` / `m_nsContent` 是否被微信改动：改了就在日志里记下 `origin changed after insert: ...` 并恢复原值；没改则记 `origin unchanged after insert (status ..., type ..., len ...)`。
- 说明：之前「深色模式气泡变白、文字看不见」是替换深色图标导致的，换回原图标即恢复，与本插件无关。

## 2.5：加入去广告（按锤子助手 3.0.5 的 hook）

三个开关（默认开）：

| 开关 | 锤子助手设置名 | hook 与做法 |
|---|---|---|
| 朋友圈广告 | `disablePYQGG` | `-[WCAdvertiseStorage setOAdvertiseData:]` 直接吞掉（不调原方法）；`-[WCAdvertiseDataHelper init]` 返回 nil |
| 小程序开屏广告 | `disableXCXQDGG` | `-[WAAppTaskSplashADConfig splashADEnableNumber]` 返回 `@0` |
| 消息页顶部横幅按钮 | `disableXXYQTSBZXTS` | `-[MainFrameHeaderLogic addBannerBtn:withAnim:]` 当按钮是 `MFWebMMBtn` 时跳过 |

说明：jinsb 的 hook 只在主线程调用时进脚本，若这些方法在后台线程被调用则原方法照常执行（广告拦不住），日志里 `ad-block:` 行可以看到是否命中。锤子助手里还有「隐藏朋友圈来源（disablePYQShowSource）」「朋友圈折叠（disableFoldWithPYQ）」等设置，不属于去广告，未移植。

## 2.6：插件图标

- `tweaks/WeChatLite/icon.png`（256×256）作为插件图标，`icon.png` 同时作为源图标；`public/repo.json` 里 `icon` 指向 `icons/com.ningyan.wechatlite.png`，包文件里带 `iconData`。
- 脚本功能与 2.5 相同（防撤回 + 三个去广告开关），版本号升到 2.6 让 jinsb 能检测到更新。

## 文件

- `tweaks/WeChatLite/package.json`：插件信息与开关（消息防撤回 + 去广告，当前 2.6）
- `tweaks/WeChatLite/tweak.js`：脚本
- `public/`：`tools/make_source.py` 生成的源（repo.json + packages/com.ningyan.wechatlite-2.0.json）

## 日志

jinsb 日志里过滤 `WeChatLite:` 可看到每一步：

    WeChatLite: WeChat Lite v2.0 installed, hooks=3
    WeChatLite: revoke blocked: 张三 | 明天九点开会
    WeChatLite: self revoke, pass through
    WeChatLite: original message not found, session=... newmsgid=...

注意：jinsb 的 hook 只在主线程调用时进脚本，其它线程直接走原方法（`Hook.m` 的 `turn()`）。撤回处理在微信里是主线程的 UI 逻辑，正常情况下会命中。
