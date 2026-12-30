# EplayerX 资源徽章包 · 彩色官方 Logo 风（v4）

45 个徽章，9 个分组：分辨率 / 来源 / 视频技术 / 帧率 / 编码 / 音频 / 声道 / 字幕 / 其他。
v4 去掉胶囊底与内边距，图形填满画布高度，统一 height=41.14mm、width 按自然比例，视觉高度一致、垂直居中（参考成熟徽章包的尺寸数据）；杜比双 D 改镂空 D 形。v3 按官方 Logo 图形与字形逐个重绘（杜比双 D、Blu-ray swoosh、DTS 字形、IMAX、
HDR10+、4K Ultra HD 等），窄版单行、半透明胶囊底，深/浅色卡片都清晰。
全部 SVG 矢量图（文字已转曲为路径，不依赖字体），统一 96 单位画布高度、
视觉高度与基线对齐，任意缩放不糊、无锯齿。

## 怎么用

徽章包需要一个能公开访问的 `badges.json` 地址。推荐传到你自己的 GitHub 仓库：

1. 在 GitHub 新建仓库 `eplayerx-badges`（公开 Public）。
2. 把本目录里的 `badges.json` 和整个 `badges/` 文件夹上传到仓库根目录
   （网页端 Add file → Upload files 拖进去即可，`badges/` 文件夹整体拖）。
3. `badges.json` 里的图片地址已经预填为
   `https://raw.githubusercontent.com/1314520aoea-ux/eplayerx-badges/main/badges/xxx.svg`
   如果你的仓库名或分支不同，用文本编辑器把前缀
   `https://raw.githubusercontent.com/1314520aoea-ux/eplayerx-badges/main/badges/`
   整体替换成你的仓库对应地址再上传。
4. 打开 EplayerX → 设置 → 资源徽章 → 添加，粘贴：
   `https://raw.githubusercontent.com/1314520aoea-ux/eplayerx-badges/main/badges.json`
   然后在列表里点选启用这个包。

国内 raw.githubusercontent.com 有时慢，可以换 jsDelivr 加速地址，格式：
`https://cdn.jsdelivr.net/gh/1314520aoea-ux/eplayerx-badges@main/badges.json`
（图片前缀同理换成 `https://cdn.jsdelivr.net/gh/1314520aoea-ux/eplayerx-badges@main/badges/`）

## 匹配规则

按文件名/媒体信息里的关键词匹配（大小写不敏感），常见写法都覆盖了，例如：
`2160p`/`4K`、`DV`/`DoVi`/`Dolby Vision`、`Atmos`、`DTS-X`/`DTSX`、`DD+`/`DDP`、
`HEVC`/`H.265`/`x265`、`中字`/`双字`/`国配`/`粤语` 等。
想改规则直接编辑 `badges.json` 里对应条目的 `pattern`（正则），推到 GitHub 后
在 EplayerX 里重新添加一次地址即可刷新。

## 说明

徽章图形为自行绘制的品牌风格示意（配色与字形风格参考各品牌公开形象），
非官方素材，仅供个人媒体库界面使用。

## v2 变化（2026-12-30）
- 徽章改窄版单行设计（去掉副字小字），资源卡片一行放 6-7 个不挤压变形；统一画布高度 72、同一基线，矢量无锯齿。
- 新增帧率徽章 23.976/24/25/30/50/60 FPS、SDR、纯 DTS，共 45 个。
- 排序：分辨率 → 来源 → 视频技术 → 帧率 → 编码 → 音频 → 声道 → 字幕 → 其他。
