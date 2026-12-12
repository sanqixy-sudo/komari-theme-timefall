# Timefall · 时间雨 — Komari 监控主题

<p align="center">
  <img src="docs/screenshots/hero-timefall.png" alt="Timefall Theme Hero Preview" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/sanqixy-sudo/komari-theme-timefall/releases"><img src="https://img.shields.io/github/v/release/sanqixy-sudo/komari-theme-timefall?style=flat-square&color=3a74dc" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square" alt="AGPL-3.0 License" /></a>
  <a href="https://github.com/komari-monitor/komari"><img src="https://img.shields.io/badge/Komari-Theme-0a0e14?style=flat-square" alt="Komari Theme" /></a>
  <a href="https://github.com/Dokoyamo-Lisa/Meridian"><img src="https://img.shields.io/badge/Ported%20from-Meridian%20Stranding-1b4597?style=flat-square" alt="Ported from Meridian" /></a>
</p>

**Timefall（时间雨）** 是一款为 [Komari Monitor](https://github.com/komari-monitor/komari) 打造的沉浸式监控前端主题，by **sanqixy**。

> 本主题界面设计、章节交互、点阵地图、晴雨动态场景与图表体系参考自开源项目 **[Dokoyamo-Lisa/Meridian](https://github.com/Dokoyamo-Lisa/Meridian)** 的 **Stranding** 状态页（commit `ab0adf81173b30f1f04121bb2b82879a587dcccd`）移植，并结合 Komari 的实时状态、历史指标、Ping 延迟、分组排序与托管主题配置进行了完整适配与扩展。

---

## Timefall 的其他探针版本

- [极简探针 Monitor 版](https://github.com/sanqixy-sudo/monitor-theme-timefall) 支持在 Hub 后台从 GitHub 安装，可查看三网延迟与丢包、月度流量和到期时间。[在线预览（Monitor 官方主题库）](https://timefall.monitor-themes.pages.dev/)
- [CF-Server-Monitor 版](https://github.com/sanqixy-sudo/cf-server-monitor-theme-timefall) 在外观设置中填入 `dist` 分支地址即可预览，沿用现有 Worker 和 D1，支持分享单台服务器的详情链接。

## 视觉预览

### 首页场景（时间雨 / 晴天山谷自动或手动切换）

| 时间雨场景（默认 / 节点离线自动触发） | 晴天山谷场景 |
| :---: | :---: |
| ![时间雨首页](docs/screenshots/hero-timefall.png) | ![晴天首页](docs/screenshots/hero-clear.png) |

### 第一章 · 全球点阵地图与地区缩放 & 第二章 · 实时吞吐山脊

| I · 点阵世界地图、国家聚合缩放与侧边节点摘要 | II · 全站 30 分钟聚合吞吐山脊 |
| :---: | :---: |
| ![点阵地图与节点摘要](docs/screenshots/map-cluster.png) | ![吞吐山脊](docs/screenshots/weather-ridge.png) |

### 第三章 · 服务器状态总览 & 完整历史/延迟详情抽屉

| III · 服务器总览（分组/搜索/卡片与列表/HUD 音乐控台） | 完整详情抽屉（实时流图 / 资源仪表 / 多指标历史 / Ping） |
| :---: | :---: |
| ![服务器总览与音乐控台](docs/screenshots/servers-cards.png) | ![节点完整详情抽屉](docs/screenshots/details-drawer.png) |

### 移动端自适应

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Mobile Responsive Preview" width="320" />
</p>

---

## 核心特性

- **底栏导航**可以直接跳到概览、地图、流量和服务器，随滚动高亮当前章节。手机端点「音乐」可以切歌、随机播放和调音量，点「更多」可以切换语言、天气或登录。私有站点在访客登录前会直接显示登录入口。
- **触摸读数**支持按住图表、左右滑动选择时间。松手后读数和联动准线保留 1 秒，再次点选后重新计时。上下滚动或关闭详情时立即收起。桌面端仍可悬停查看。
- **手机细点阵地图**在宽度不超过 720px 时展示全球轮廓和地区网速表。点击地区平滑放大，点击节点查看详情，点「全球」返回。系统开启减少动态效果时直接切换。
- **节点连线进场**在站名下方绘制短暂的蓝色光线。公开站点并行请求配置和节点数据，数据到达后立即展示，壁纸独立加载。
- **卡片三网监测**识别公开 Ping 任务名中的电信、联通、移动及 CT、CU、CMCC 等别名。选择该节点可用的首个同运营商任务。近 15 分钟的有效记录中，成功样本用于计算平均延迟，失败样本占比即丢包率。全部失败时显示超时和 100%，无样本时显示横线。没有匹配任务的卡片不显示这一栏。

- **原版时间雨沉浸场景**：默认从 NodeImage 加载 Meridian 原版晴天青翠山谷与雨天暗色海岸场景，失败或超时可回退本地（另附冰川/玄武岩海岸预设），支持三层风向雨丝 Canvas 动画、漂浮开罗尔微粒与节点离线焦油手印；支持后台一键更换自定义晴天 / 雨天壁纸直链。
- **交互式点阵世界地图**：基于 Natural Earth 陆地掩码与海岸线矢量绘制，支持多节点国家自动聚合、点击平滑放大展开单节点、面板至节点连线以及侧边快速摘要卡片。
- **全球离线地名库**：简繁中文界面按节点所在地区加载译名，覆盖 226 个国家和地区，另补常见机房城镇、香港街区及南极科考站。地图、卡片和详情共用译名，搜索支持原名。未收录的地名保留原文。地名翻译不调用第三方服务，IP 定位仍由 `ip_geolocation` 独立控制。
- **南极洲节点**：有南纬 58° 以南的节点或面板时，全球视图自动向南展开。节点地区可填 `AQ` 或 🇦🇶，只有地区信息时显示近似位置。指定坐标可用 `loc:-90,0` 标注南极点。手机端有南极洲节点时会显示对应筛选项。
- **多层级精准定位**：优先级为 `自定义坐标 JSON / 标签 loc:lat,lng` → `公网 IP 机房城市查询（30 天 localStorage 持久缓存，多接口自动容灾）` → `内置中英文城市与常见机房代号离线词库（DC2–DC9 / LAX / NRT / FSN / NBG / SBG 等）` → `国家近似位置`。
- **真实 30 天可用率计算**：通过 Komari `public:queryMetrics` 批量拉取全站历史指标自动计算 30 天与 24 小时可用率及每日停机时长（旧版 Komari 自动回退 `/api/records/load`，暂无历史时自动展示实时在线率）。
- **交互式吞吐山脊**在第二章「流量」展示全站近 30 分钟的收发速率。鼠标悬停或触控滑动可查看精确时间、总吞吐和收发速率。
- **Stranding 风格服务器总览**：默认在「全部」视图按 A–Z 连续平铺（后台可切回按分组分块或 Komari 权重排序），支持分组标签、关键词搜索（节点名 / 城市 / 标签 / 公开备注）、状态筛选、**前台即时排序（A–Z / CPU / 内存 / 吞吐）**以及卡片 / 列表视图切换。
- **完整历史与 Ping 详情抽屉**：点击任意节点滑出全屏详情抽屉，包含 OS 矢量徽标、实时 30 分钟吞吐流图、CPU/内存/磁盘仪表、多时间范围（`1h / 6h / 24h / 7d / 30d`）面积/折线/柱状交互图表、多任务 Ping 延迟统计、月度流量配额与点击复制 IP。
- **内置 4 首 CDN 歌单 + 本地超时自动回退**：默认通过 jsDelivr 顺序播放 4 首原声（`Don't Be So Serious (27s)` / `Bones` / `Poznań` / `Don't Be So Serious`），支持底栏曲名展示与 `‹ / ›` 切歌；若访客网络访问外链失败或超过检测时间（默认 6 秒，可开关及自定义），自动无感切换为主题包内置本地音频继续播放。后台亦支持自定义多行歌单或纯本地模式。
- **轻量化多语言与章节裁剪**：内置 `简体中文`、`繁體中文`、`English`（语言包精简至约 `11 KB`），并支持在后台按需隐藏任意章节（地图 / 吞吐山脊 / 服务器）。

---

## 安装方法

1. 前往本仓库 [Releases](https://github.com/sanqixy-sudo/komari-theme-timefall/releases) 页面，下载最新的 `Timefall-v*.zip` 主题安装包。
2. 登录你的 Komari 管理后台，进入 **主题管理** → **上传主题**，选择刚下载的 `.zip` 文件。
3. 启用 **时间雨（Timefall）** 主题。
4. 在后台 **主题设置** 中按需配置站点名称、壁纸、音乐、面板坐标等参数，保存后刷新前台即可生效。

---

## 主题设置一览（5 大分组 · 32 项）

| 分组 | 配置键 | 说明 | 默认值 |
| :--- | :--- | :--- | :--- |
| **站点名称与章节显隐** | `custom_title` | 自定义站点显示名称（留空默认显示 Komari 站名，同步作用于首页大标题、标签页标题与登录弹窗） | `""` |
| | `announcement` | 首页状态语下方的蓝光公告 / 维护提示 | `""` |
| | `footer_text` | 页脚附加文字（备案号 / 版权说明） | `""` |
| | `intro_animation` | 首页节点连线进场，选择 `off` 可关闭 | `links` |
| | `show_map_chapter` | 显示 / 隐藏第一章「地图」及对应底栏入口 | `true` |
| | `show_weather_chapter` | 显示 / 隐藏第二章「流量（吞吐山脊）」及对应底栏入口 | `true` |
| | `show_servers_chapter` | 显示 / 隐藏第三章「服务器」及对应底栏入口 | `true` |
| **场景与壁纸** | `weather` | 默认天气：`auto`（随机，掉线自动转雨）/ `clear` / `rain` | `auto` |
| | `wallpaper_preset` | 内置壁纸预设：`meridian`（原版时间雨）/ `scenic`（冰川海岸） | `meridian` |
| | `wallpaper_source` | 原版壁纸来源，`cdn` 为图床，`local` 为本地。自定义图片直链优先，冰川海岸预设默认本地 | `cdn` |
| | `wallpaper_local_fallback` | 图床或自定义直链失败、超时时使用本地预设，关闭后使用深蓝渐变 | `true` |
| | `wallpaper_fallback_timeout` | 外链壁纸超时秒数，范围 2–15 | `4` |
| | `wallpaper_clear_url` | 自定义晴天壁纸图片直链（留空跟随默认来源） | `""` |
| | `wallpaper_rain_url` | 自定义雨天壁纸图片直链（与晴天填相同链接可固定单壁纸） | `""` |
| | `rain_effect` | 开启 / 关闭雨天 Canvas 雨丝与涟漪动画 | `true` |
| | `ambient_fx` | 开启 / 关闭漂浮蓝光微粒与节点离线手印特效 | `true` |
| **背景音乐与歌单** | `bgm_enabled` | 默认启用背景音乐自动播放与淡入 | `true` |
| | `bgm_source` | 默认音源模式：`cdn`（内置 4 首 CDN 歌单）/ `local`（仅本地内置单曲，不连外网） | `cdn` |
| | `bgm_shuffle` | 多曲目歌单默认随机起播与随机连播（底栏音乐控台亦有一键随机开关） | `false` |
| | `bgm_local_fallback` | 外链/CDN 音乐加载失败或超时时自动回退本地内置音频 | `true` |
| | `bgm_fallback_timeout` | 外链缓冲超时检测时间（`2–30` 秒，默认 `6` 秒） | `6` |
| | `bgm_volume` | 首次访问默认音量（`0–100`） | `45` |
| | `bgm_custom_start` | 自定义音乐起播时间（秒，仅使用自定义 URL 时生效） | `0` |
| | `bgm_url` | 自定义音乐直链或**多行歌单**（每行 `直链` 或 `曲名 \| 直链`，留空使用上方默认音源） | `""` |
| **地图与定位** | `ip_geolocation` | 登录后按公网节点 IP 自动解析机房城市并本地缓存 30 天 | `true` |
| | `hub_location` | 面板所在坐标（`纬度,经度`），用于绘制面板与节点间连线 | `""` |
| | `custom_coordinates` | 多行 JSON 自定义节点位置，例：`{"US-01": [34.05, -118.24], "JP-01": "Tokyo"}`；也支持节点标签内写 `loc:35.68,139.76` | `""` |
| **服务器总览与阈值** | `default_server_view` | 第三章服务器默认布局：`cards`（三列卡片）/ `list`（紧凑列表） | `cards` |
| | `show_card_ping` | 服务器卡片显示三网延迟和丢包率。关闭后不再发起卡片专用查询，详情页仍可查看 Ping 曲线 | `true` |
| | `server_all_grouping` | 「全部」视图是否按分组标题分块展示（默认关闭，直接连续平铺） | `false` |
| | `server_sort` | 服务器默认排序方式：`name`（A–Z 自然排序，默认）/ `weight`（Komari 后台权重升序）；前台仍可即时按 CPU / 内存 / 吞吐排序 | `name` |
| | `warn_threshold` | CPU / 内存 / 磁盘高负载预警百分比阈值 | `80` |

---

## 本地开发与自行打包

环境要求：Node.js `>= 20`。

```bash
# 安装依赖
npm ci

# 启动本地开发预览（默认使用内置 12 节点演示数据）
npm run dev

# 构建并生成可直接上传 Komari 后台的安装包 release/Timefall-v*.zip
npm run package
```

地名数据已随源码提交，正常构建无需下载。维护译名时可修改 [机房地名补充表](scripts/hosting-cities.txt)，用 Node.js 22.6+ 执行 `node --experimental-strip-types scripts/build-city-names.mjs` 重新生成地区文件。可在命令末尾传入本地 `ne_10m_populated_places.zip` 路径，脚本会校验 5.1.2 版压缩包的 SHA-256。生成过程使用 [OpenCC.js](https://github.com/nk2028/opencc-js) 处理字形，浏览器无需加载转换引擎。

如需在本地开发时对接真实 Komari 实例，可在项目根目录新建 `.env.local`：

```env
VITE_API_TARGET=https://your-komari.example.com
```

---

## 致谢与开源协议

- **上游参考项目**：本主题的 Stranding 视觉体系、点阵地图、晴雨场景、图表引擎及多语言基础移植自 **[Dokoyamo-Lisa/Meridian](https://github.com/Dokoyamo-Lisa/Meridian)**（commit `ab0adf81173b30f1f04121bb2b82879a587dcccd`），遵循 **[GNU AGPL-3.0](LICENSE)** 开源协议，完整源码随主题安装包 `dist/source.zip` 一并分发。
- **地图与地理数据**：世界陆地掩码、海岸线和 [1:10m 城镇数据](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) 来自 Natural Earth（[公有领域](https://www.naturalearthdata.com/about/terms-of-use/)）。部分区域定位参考数据沿用 [Atlas MIT 许可](public/licenses/atlas-MIT.txt)。
- **适配平台**：[Komari Monitor](https://github.com/komari-monitor/komari)。
