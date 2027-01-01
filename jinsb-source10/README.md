# 灵动岛通知（Notisland）1.1 · 汉化修复版

把通知显示在灵动岛里：左侧应用图标、右侧名称，展开为大号时显示标题和正文；点击元素执行通知的默认动作（打开应用/会话）。
原插件：YangJiiii 的 Notisland 1.0（https://dangdi.dev/jinsb/repo.json）。本版本只做两件事：**修「显示时长」不生效**、**汉化界面/提示/日志**。

## 修了什么：为什么设 10 秒只显示约 3 秒

真机日志（Notisland 1.0）里每条通知都是同一个结局：

```
[Notisland] element 0.4 s: mode 3
[Notisland] element 3.2 s: mode 0
[Notisland] element removed (island closed by the system, 3.2 s open)
```

原脚本在展开时，沿用了宿主（`SBAlertProvidedContentElement.alertHost`）当前的布局偏好原因：

```
<SAUILayoutModePreference: ...; _preferredLayoutMode: custom; _layoutModeChangeReason: client>
```

而 SystemApertureUI 的 `-[SAUILayoutModePreference layoutModePreferenceMayBeImplicitlyInvalidated]` 对原因值 **3 和 5** 返回 YES
（`return ((reason - 3) & ~2) == 0`）。对这类偏好，SpringBoard 会给布局偏好断言一个约 **3 秒**的自动失效计时，
到点就把元素从「展开（mode 3）」降回「非激活（mode 0）」，脚本只能跟着收尾——所以 `hold` 设 4、5、6、7、10 秒，实际都是 ~3.2 秒。

1.1 的做法：

1. **换一个不会被系统自动收回的原因**：启动展开前把原因值 0..9 逐个创建 `SAUILayoutModePreference`，调用
   `layoutModePreferenceMayBeImplicitlyInvalidated` 问出哪些「可保持」，优先挑描述里带 `user/gesture/interact/manual` 的，
   缓存后复用。日志里会看到：
   ```
   [Notisland] 布局模式原因: 0=unknown(可保持) 1=user(可保持) 2=system(可保持) 3=client(会被系统自动收回) ... , 宿主当前用 3
   [Notisland] 布局模式原因: 宿主 3(client) -> 改用 1(user)
   ```
2. **断言失效对象改对**：原来把 `invalidateWithReason:` 发给了 `SAUILayoutModePreference`（它没有这个方法，日志里那几行
   `[BRIDGE] ... has no method invalidateWithReason:` 就是它）。现在保存宿主返回的布局偏好断言并在收起时失效它。
3. **兜底保活**：万一条统仍在时长未到前把元素降回 mode 0/-1，`nativeWatch` 会调用 `natKeepAlive`：
   先重新请求展开（`重新请求展开`），0.45 秒后仍未展开就带着剩余时间重新注册一个新元素（`重新注册元素`），
   直到 `hold` 到点才真正收起（`元素已移除 (到点, 已显示 N 秒)`）。同时把观察窗口从 24 秒延长到 64 秒以覆盖更长的时长。
4. **时长上限**：滑块 `hold` 从 2–10 秒放宽到 **2–30 秒**（默认仍为 4 秒）。

## 汉化内容

- 插件名：`灵动岛通知`；插件描述、作者署名汉化。
- 设置页 12 项全部汉化：
  | 键 | 标题 |
  |---|---|
  | `nativeBig` | 展开为大号 |
  | `hold` | 显示时长（秒） 2–30 |
  | `natTitle` | 标题字号 |
  | `natBody` | 正文字号 |
  | `natIcon` | 小图标尺寸 |
  | `natIconBig` | 大图标尺寸 |
  | `natTitleColor` | 标题颜色（#RRGGBB） |
  | `natBodyColor` | 正文颜色（#RRGGBB） |
  | `natNameColor` | 右侧名称颜色（#RRGGBB） |
  | （说明） | 颜色留空使用默认值：标题白色、正文半透明白色、右侧名称取应用图标主色。支持透明度：#RRGGBBAA。 |
  | `nowText` | 大号显示时右侧文字 |
  | `test` | 测试（打开开关查看示例） |
- 脚本内所有 `[Notisland]` 日志、提示文案改为中文（类名、selector、`mode` 等技术标识保持原样，便于对照日志）。

## 文件

- `tweaks/Notisland/tweak.js`：脚本（1.1）
- `tweaks/Notisland/package.json`：插件信息与设置项
- `tweaks/Notisland/icon.png`：插件图标（沿用原插件图标）
- `public/`：`tools/make_source.py` 生成的插件源（`repo.json`、`packages/com.yangjiii.island-1.1.json`、`icons/`）

## 使用

1. jinsb → Sources 添加上面的 `public/repo.json` 地址（或直接刷新已有源）。
2. 安装 **灵动岛通知 1.1**（与旧版 `com.yangjiii.island` 同 id，会覆盖升级；若同时保留原作者的源，注意同 id 只能装一个）。
3. Apps / SpringBoard 注入方式与原插件相同（插件 `section` 为 `System`，无 `app` 字段，由 jinsb 注入 SpringBoard）。
4. 日志里确认：`就绪 1.1: ...`、`布局模式原因: 宿主 3(client) -> 改用 1(user)`、`元素已移除 (到点, 已显示 10.0 秒)`。

## 验证

`tests/notisland_v11_mock_test.js` 用 Node 模拟 jinsb 运行时与 SpringBoard SystemAperture（含 `layoutModePreferenceMayBeImplicitlyInvalidated`
对 3/5 返回 YES、3 秒自动失效、以及「系统强制收起」和「元素失效后重注册」两种兜底路径），19 项全部通过：

- 时长 10 秒：0.4 秒展开后持续到 10.0 秒才收起，无系统提前收起，未触发兜底；
- 时长 4 秒：约 4 秒收起，不再被 3 秒截断；
- 系统强制在 3 秒收起：重新请求展开并撑到 ~10 秒；
- 元素被系统弄失效：重注册新元素并撑到 ~10 秒，且不会无限重注册；
- 时长上限 30 秒生效。

## 作者

原插件：YangJiiii · 汉化与修复：自殺劝阻接线员 · https://t.me/Cc_12578
