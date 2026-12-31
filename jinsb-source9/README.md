# jinsb 插件源 · WeChat Lite 2.0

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

## 文件

- `tweaks/WeChatLite/package.json`：插件信息与开关（消息防撤回）
- `tweaks/WeChatLite/tweak.js`：脚本
- `public/`：`tools/make_source.py` 生成的源（repo.json + packages/com.ningyan.wechatlite-2.0.json）

## 日志

jinsb 日志里过滤 `WeChatLite:` 可看到每一步：

    WeChatLite: WeChat Lite v2.0 installed, hooks=3
    WeChatLite: revoke blocked: 张三 | 明天九点开会
    WeChatLite: self revoke, pass through
    WeChatLite: original message not found, session=... newmsgid=...

注意：jinsb 的 hook 只在主线程调用时进脚本，其它线程直接走原方法（`Hook.m` 的 `turn()`）。撤回处理在微信里是主线程的 UI 逻辑，正常情况下会命中。
