<div align="center">

# GTA 网页版 · 索拉纳湾灯笼之夜

**GTA WEB VERSION — SOLANA BAY: LANTERN NIGHT — 一个 GTA 风格的浏览器开放世界 / A GTA-inspired open-world game in the browser**

驾驶、步行、接委托、拍照、看极光与烟火。一座完全由代码在加载时生成的海湾城市，从黄金时刻一直走到午夜灯笼节。
9 辆载具 · 4 把武器 · 9 个观景点 · 24 盏记忆灯笼 · 约 7 分钟电影巡游 · 中英双语 · 60+ 个 ES Module。

![Three.js](https://img.shields.io/badge/Three.js-r180-black)
![Vite](https://img.shields.io/badge/Vite-7-646CFF)
![WebGL2](https://img.shields.io/badge/WebGL-2.0-red)
![i18n](https://img.shields.io/badge/i18n-%E4%B8%AD%E6%96%87%20%7C%20English-brightgreen)
![License](https://img.shields.io/badge/license-MIT-green)
![Assets](https://img.shields.io/badge/assets-~160%20MB-blue)

[中文](#中文) · [English](#english)

<sub>by <a href="https://github.com/oxomkbk">@oxomkbk</a> · GTA-Web-Version</sub>

**🤝 友情链接 / Friend Links：[Ai 资源网](https://human.rlybtd.com/)**

</div>

<p align="center">
  <a href="screenshot/9.png"><img src="screenshot/9.png" alt="标题界面 / Title screen" width="100%"></a>
</p>

<p align="center"><sub><b>标题界面</b> — 黄金时刻的湾畔天际线<br>Title Screen — the bay skyline at golden hour</sub></p>

---

# 中文

> **GTA 网页版（GTA-Web-Version）** 是一个受 GTA 系列启发的浏览器开放世界，舞台是虚构的太平洋海岸城市「索拉纳湾」。没有预先烘焙的关卡：街道、建筑、招牌、车辆、行人与天空都在加载时由代码生成，配合 CC0 扫描材质与授权人物资产。你可以在四章主线里从黄金时刻玩到午夜，也可以随时停下来开车、接活、拍照，或者坐进「电影巡游」让城市自己讲述。

## ✨ 特性

- **开放世界** — 市中心摩天楼群与 330 米扭曲的索拉纳塔、装饰艺术滨海酒店、旧城砖楼与防火梯、运河街区、海滩与摩天轮、灯塔岬、天际观景台；另有一个可随时往返的「霓光天穹」雨夜巨构街区（65 MB Blender 场景）。
- **角色与视角** — 第一 / 第三人称随时切换（`V`）；慢跑、冲刺（体力）、步行、蹲下、跳跃；头部注视、眨眼、手指弯曲等程序化姿态；支持触屏摇杆与手柄。
- **九辆可驾驶载具** — 索拉纳 GT、薇丝佩拉 RS、科尔萨轿跑、子午轿车、海湾出租车、卡斯卡德 SUV、搬运厢式车、山脊皮卡、都市巴士；换挡、氮气、车损与冒烟、车灯、喇叭、手刹、多机位；IDM 交通流、红绿灯、转向灯、刹车灯与车头灯光束。
- **武器与战斗** — 隼式 P9、黄蜂冲锋枪、破门者 12、长矛步枪：瞄准、射击、换弹、后坐力、散布、枪口火光、曳光、命中标记与武器轮盘；市民会躲闪、逃散，任务敌人会走位反击。
- **剧情与委托** — 四章主线：黄金时刻 → 海湾灯笼 → 城市之上 → 灯笼之夜；五个支线：急速送达、港湾冲刺（12 检查点计时赛）、码头夜班（战斗）、镜头中的城市（摄影）、码头漂移。午夜灯笼节与烟花终章之后进入自由漫游，整点还有烟花。
- **收集与相册** — 9 个观景点（蓝色光柱）、24 盏记忆灯笼（琥珀色）；拍照模式（`P`）拍下的照片进入日志与相册，进度自动保存。
- **经济与场所** — 咖啡治愈、装备店补充武器弹药、车行购车、港湾车库取车与维修、服装店换装、湾景诊所、滨海公寓安全屋；金钱、车辆、服装与 11 项成就。
- **电影巡游** — 约 7 分钟、7 章的导演式旅程：海湾接近 → 雨中的滨海大道 → 索拉纳塔与彩虹 → 运河区的粉色黄昏 → 城市上空的极光 → 灯笼之夜 → 全景收尾；可随时按 `E` 接管角色，或按 `O` 驻足观赏。
- **天空、时间与天气** — 物理大气（Rayleigh / Mie / 臭氧单次散射）、银河与流星、体积云、极光帘幕、雨后彩虹与亚历山大暗带、金星带；黄金时刻 → 蓝调 → 午夜，太阳与月亮软阴影；晴 / 多云 / 雨 / 雷暴 / 海雾 / 雪，路面逐渐淋湿与风干，街灯与车灯的光柱、镜头雨滴与闪电。
- **控制中心** — 角色、镜头、天空与世界、特别体验、画面、音频、游戏、操作八个面板；天空预设、天气、时间流速、烟花、画质档位、渲染比例、曝光、阴影、反射、GTAO、AA、Bloom、景深、颗粒、云量、交通与人群密度全部即时生效并保存；所有按键可重绑，支持手柄；`F3` 打开诊断面板。
- **渲染** — 程序化立面（视差凹窗、窗台与窗框、逐栋木作、射线投射的室内与家具、百叶窗、窗帘与移动住户）、砖 / 混凝土 / 灰泥 / 玻璃材质与风化；地面沥青细节、补丁、裂缝、井盖、排水口、积水与雨波纹、平面反射；GTAO → Bloom → 变形宽银幕拉丝与调色 → ACES → FXAA / SMAA，镜头转场溶解。
- **双语与存档** — 简体中文 / English 全量本地化，标题、暂停、控制中心与地图内均可实时切换；剧情、金钱、武器弹药、车辆、服装、已完成委托与位置都保存在浏览器。
- **工程** — Three.js r180 + Vite 7，无 UI 框架；60+ 个 ES Module、约 2.5 万行 JavaScript；城市资源约 160 MB，首次载入请等待进度条走完。

## 📸 截图

<p align="center"><sub>以下均为实际运行画面，包含 HUD、地图与控制中心。<br>All stills are captured from the running game, including the HUD, map and Control Center.</sub></p>

<table>
  <tr>
    <td width="50%">
      <a href="screenshot/1.png"><img src="screenshot/1.png" alt="极光之夜 · 湾畔天际线" width="100%"></a>
      <br><sub><b>极光之夜 · 湾畔天际线</b><br>Aurora over the Skyline</sub>
    </td>
    <td width="50%">
      <a href="screenshot/5.png"><img src="screenshot/5.png" alt="灯塔岬 · 黄金时刻" width="100%"></a>
      <br><sub><b>灯塔岬 · 黄金时刻</b><br>Lighthouse Point at Golden Hour</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="screenshot/7.png"><img src="screenshot/7.png" alt="雪夜 · 比斯开大道" width="100%"></a>
      <br><sub><b>雪夜 · 比斯开大道</b><br>Snow on Biscay Avenue</sub>
    </td>
    <td width="50%">
      <a href="screenshot/8.png"><img src="screenshot/8.png" alt="雪后湾畔 · 俯瞰" width="100%"></a>
      <br><sub><b>雪后湾畔 · 俯瞰</b><br>Snowbound Bay from Above</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="screenshot/10.png"><img src="screenshot/10.png" alt="黄金时刻 · 湾畔上空" width="100%"></a>
      <br><sub><b>黄金时刻 · 湾畔上空</b><br>Golden Hour over the Bay</sub>
    </td>
    <td width="50%">
      <a href="screenshot/2.png"><img src="screenshot/2.png" alt="世界地图与委托" width="100%"></a>
      <br><sub><b>世界地图与委托</b><br>World Map &amp; Jobs</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="screenshot/3.png"><img src="screenshot/3.png" alt="控制中心 · 天空与世界" width="100%"></a>
      <br><sub><b>控制中心 · 天空与世界</b><br>Control Center — Sky &amp; World</sub>
    </td>
    <td width="50%">
      <a href="screenshot/4.png"><img src="screenshot/4.png" alt="控制中心 · 特别体验" width="100%"></a>
      <br><sub><b>控制中心 · 特别体验</b><br>Control Center — Experiences</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="screenshot/6.png"><img src="screenshot/6.png" alt="控制中心 · 天气预设" width="100%"></a>
      <br><sub><b>控制中心 · 天气预设</b><br>Control Center — Sky Presets</sub>
    </td>
    <td width="50%">
      <a href="screenshot/9.png"><img src="screenshot/9.png" alt="标题界面" width="100%"></a>
      <br><sub><b>标题界面</b><br>Title Screen</sub>
    </td>
  </tr>
</table>

## 🚀 快速开始

环境：支持 **WebGL 2** 的现代浏览器（Chrome / Edge / Safari / Firefox 最新版）；建议使用独立显卡。仓库自带约 160 MB 城市资源，首次载入需要一点时间。

```bash
git clone https://github.com/oxomkbk/GTA-Web-Version.git
cd GTA-Web-Version
npm install
npm run dev
```

打开终端提示的地址（默认 <http://localhost:5173/>）。

- 生产构建：`npm run build`，产物在 `dist/`；本地预览：`npm run preview`。
- 请勿直接双击 `index.html`：ES Module、`fetch` 与 GLB / 材质加载都需要 HTTP 服务。
- 只有 `three` 一个运行时依赖；Vite、Rollup、esbuild 仅用于开发与构建。
- 页面首次进入会显示建造进度（勘测规划 → 高楼 → 街道 → 交通 → 雨云 → 居民）；进入标题界面后可选择继续游戏、新游戏或电影巡游。

## 🎮 操作

| 场景 | 按键 |
| :--- | :--- |
| 徒步 | `W` `A` `S` `D` / 方向键 移动 · `Shift` 冲刺 · `Z` 步行 · `C` 蹲下 · `空格` 跳跃 · `E` 互动 / 对话 |
| 战斗 | 鼠标右键 瞄准 · 鼠标左键 射击 · `R` 换弹 · `Q` 武器轮盘（按住）· `1`–`5` 切换 · `B` 检视 · `X` 丢下 |
| 载具 | `F` 上车 / 下车 · `空格` 手刹 · `Shift` 氮气 · `H` 喇叭 · `L` 车灯 · `C` 车辆视角 |
| 界面 | `M` 世界地图 · `J` 任务 · `I` 物品栏 · `P` 拍照 · `G` 烟花 · `T` 天气 · `V` 切换视角 · `Tab` 控制中心 · `Esc` 暂停菜单 · `F3` 诊断 · `F9` 隐藏 HUD |
| 电影巡游 | `E` / `Enter` 接管角色 · `O` / `空格` 驻足观赏 · `Esc` 退出 |
| 拍照模式 | 鼠标环绕 · 滚轮调整距离 · `空格` 拍照 · `P` / `Esc` 退出 |

所有按键都可以在 **控制中心 → 操作** 中重新绑定，也支持标准布局手柄。

## 🔗 URL 参数

| 参数 | 说明 |
| :--- | :--- |
| `?start=new` | 载入完成后直接开始新游戏 |
| `?start=continue` | 载入完成后直接读取存档 |
| `?debug=1` | 打开调试辅助（天空气候预设对照表、定格截图等 QA 工具） |
| `?noart` | 关闭招牌 / 广告牌上的程序化画面（排查与性能测试用） |

示例：`http://localhost:5173/?start=new`

## 🧱 项目结构

| 路径 | 职责 |
| :--- | :--- |
| `index.html` | 标题、加载、HUD、暂停、地图 / 日志 / 控制中心等全部界面骨架 |
| `src/main.js` | 启动编排、菜单流程、HUD 接线、设置与存档、语言切换、`window.__CITY__` 调试接口 |
| `src/app.js` | 渲染器、场景、相机、主循环、画质档位与后期管线 |
| `src/game/game.js` | 四章剧情、观景点、记忆灯笼、对白、终章演出与自由漫游 |
| `src/game/player.js` | 徒步与载具物理、碰撞、氮气、漂移、上下车与追尾相机 |
| `src/game/firstperson.js` | 第一人称手部与武器视图层（独立深度，枪械不穿墙） |
| `src/game/weapons.js` | 四把武器：弹道、后坐力、散布、曳光、命中反馈与武器轮盘 |
| `src/game/missions.js` | 五个支线委托与检查点 / 计时 / 战斗 / 摄影 / 漂移逻辑 |
| `src/game/career.js` | 金钱、商店、车库、服装、诊所、安全屋与 10 项成就 |
| `src/camera/cruise.js` | 7 章电影巡游路径、镜头、时间与天气提示 |
| `src/world/` | 城市生成：路网、建筑、街道设施、植被、车辆、行人、天空、天气、地形与街区 |
| `src/world/glbDistrict.js` | 「霓光天穹」GLB 街区的加载、碰撞与切换 |
| `src/render/` | 立面 / 地面 / 海面着色器、灯光、体积云、体积光、闪电、烟花、后期与实例化剔除 |
| `src/camera/` | 输入系统、第三人称 / 驾驶 / 无人机 / 步行相机、自动摄影师 |
| `src/ui/` | 控制中心、游戏 HUD、地图与任务、车库界面 |
| `src/i18n/` | 本地化管理器与 `zh-CN` / `en-US` 全量文案 |
| `public/assets/` | 扫描材质、街道设施、人物、车辆、预览图与霓光天穹街区（约 160 MB） |
| `scripts/` | 街区导出与内容校验脚本 |
| `CREDITS.md` | 制作说明与第三方资产许可 |
| `screenshot/` | README 截图 |

## 🛠️ 构建与资源

```bash
npm run build     # 输出 dist/
npm run preview   # 本地预览构建产物
```

- `dist/` 与 `node_modules/` 已在 `.gitignore` 中忽略。
- 城市在运行时生成；`public/assets/` 中的扫描材质、人物与车辆资产按各自许可分发，详见 [CREDITS.md](CREDITS.md)。
- 画质可在控制中心切换 Ultra / High / Medium / Low，并单独调整渲染比例、自适应分辨率、阴影、反射、GTAO、AA、Bloom、景深与云量。

## 📄 许可证

代码以 **MIT License** 开源，详见 [LICENSE](LICENSE)。

城市、角色、招牌与故事均为原创；扫描材质、人物与车辆等第三方资产遵循各自许可（CC0 / CC BY 4.0 / MIT / Mixamo），完整清单见 [CREDITS.md](CREDITS.md)。本项目为受 GTA 系列启发的非商业技术演示，与 Rockstar Games 及任何现实城市、品牌无关。

---

# English

**GTA Web Version — Solana Bay: Lantern Night — a GTA-inspired open-world game that runs entirely in the browser, built with Three.js.**

Drive, walk, take jobs, shoot photos, watch the aurora and the fireworks. A whole coastal city is generated in code at load time, and the evening runs from golden hour to the midnight lantern festival.
**9 vehicles · 4 weapons · 9 viewpoints · 24 memory lanterns · a ~7-minute cinematic cruise · full Chinese/English localization · 60+ ES modules.**

## Highlights

- **Open world** — a downtown skyline with the twisting 330 m Solana Tower, art-deco waterfront hotels, brick walk-ups with fire escapes, a canal quarter, the beach and Ferris wheel, Lighthouse Point and the Skyline Deck — plus a switchable Neon Sky Dome district (a 65 MB Blender scene) for rainy neon nights.
- **Character and cameras** — first/third person on `V`; jog, sprint with stamina, walk, crouch, jump; procedural head look, blinking and finger curl; touch joystick and gamepad support.
- **Nine drivable vehicles** — Solana GT, Vespera RS, Corsa Coupé, Meridian Sedan, Bay Cab, Cascade SUV, Porter Van, Ridgeback Pickup and the Metro Liner bus, each with its own handling; gears, nitro, damage and smoke, headlights, horn, handbrake and multiple camera views; IDM traffic with signals, indicators, brake lights and headlight beams.
- **Weapons and combat** — Kestrel P9, Wasp SMG, Breaker 12 and Lancer AR: aim, fire, reload, recoil, spread, muzzle flash, tracers, hit markers and a weapon wheel; civilians duck and scatter, mission enemies move and fight back.
- **Story and jobs** — four chapters (Golden Hour → Lanterns for the Bay → Above the City → Lantern Night) and five side jobs: Hot Delivery, Harbour Sprint, Night Shift at the Pier, City Through a Lens and Sideways at the Docks. The midnight festival and fireworks finale lead into free roam, with fireworks on the hour.
- **Collectibles and album** — 9 viewpoints (blue beacons) and 24 memory lanterns (amber); photos taken in photo mode (`P`) land in the journal and album, and progress saves automatically.
- **Economy and places** — Café Lumen, Bayside Outfitters, Coastline Motors, Harbor Garage, Threadline, Bayview Clinic and the Marina Loft safe house; money, owned cars, outfits and eleven achievements.
- **Cinematic Cruise** — a ~7-minute, seven-chapter directed journey: sea approach → rain on Marina Drive → Solana Tower and a rainbow → pink twilight in the Canal Quarter → aurora over the city → Lantern Night → a final pull-back. Press `E` to take over on foot anywhere, or `O` to hover and look around.
- **Sky, time and weather** — physical atmosphere (Rayleigh / Mie / ozone single scattering), Milky Way, meteors, volumetric clouds, aurora curtains, post-rain rainbow with Alexander's band and the Belt of Venus; golden hour → blue hour → midnight with sun and moon soft shadows; clear, cloudy, rain, storm, sea fog and snow, with gradual wetting and drying, volumetrics, raindrops on the lens and lightning.
- **Control Center** — eight live panels (Character, Camera, Sky & World, Experiences, Graphics, Audio, Game, Controls): sky presets, weather, time flow, fireworks, quality presets, render scale, exposure, shadows, reflections, GTAO, AA, bloom, depth of field, grain, cloud, traffic and crowd density — all saved; every action rebindable, with gamepad mapping and an `F3` diagnostics overlay.
- **Rendering** — procedural facades with parallax-recessed windows, jambs and sills, per-building joinery, ray-cast interiors with furniture, blinds, curtains and moving occupants; brick, concrete, stucco and glass with weathering; asphalt detail, patches, cracks, manholes, drains, puddles, rain ripples and planar reflections; GTAO → bloom → anamorphic streaks and grade → ACES → FXAA / SMAA, with shot dissolves.
- **Bilingual and saved** — full Simplified Chinese / English localization, switchable live from the title screen, pause menu, Control Center and map hub; story, money, weapons and ammo, vehicles, outfit, completed jobs and position persist in the browser.
- **Engineering** — Three.js r180 + Vite 7, no UI framework; 60+ ES modules and about 25k lines of JavaScript; roughly 160 MB of city assets, streamed from `public/` with a build progress screen.

## Screenshots

[Title screen](screenshot/9.png) · [Aurora over the skyline](screenshot/1.png) · [Lighthouse Point](screenshot/5.png) · [Snow on Biscay Avenue](screenshot/7.png) · [Snowbound bay](screenshot/8.png) · [Golden hour over the bay](screenshot/10.png) · [World map](screenshot/2.png) · [Control Center — Sky & World](screenshot/3.png) · [Control Center — Experiences](screenshot/4.png) · [Control Center — Sky Presets](screenshot/6.png)

All stills are captured from the running game, including the HUD, map and Control Center.

## Quick Start

Requires a modern **WebGL 2** browser (latest Chrome / Edge / Safari / Firefox) and preferably a discrete GPU. About 160 MB of city assets ship with the repository, so the first load takes a moment.

```bash
git clone https://github.com/oxomkbk/GTA-Web-Version.git
cd GTA-Web-Version
npm install
npm run dev
```

Open the URL printed by Vite (default <http://localhost:5173/>).

- Production build: `npm run build` → `dist/`; local preview: `npm run preview`.
- Do not open `index.html` directly — ES modules, `fetch` and GLB/texture loading all need an HTTP server.
- `three` is the only runtime dependency; Vite, Rollup and esbuild are development/build tools.
- The first visit shows the city being built (survey → towers → streets → traffic → rain clouds → residents); the title screen then offers Continue, New Game or Cinematic Cruise.

## Controls

| Context | Keys |
| :--- | :--- |
| On foot | `W` `A` `S` `D` / arrows move · `Shift` sprint · `Z` walk · `C` crouch · `Space` jump · `E` interact / talk |
| Combat | RMB aim · LMB fire · `R` reload · hold `Q` weapon wheel · `1`–`5` slots · `B` inspect · `X` drop |
| Vehicle | `F` enter / exit · `Space` handbrake · `Shift` nitro · `H` horn · `L` lights · `C` camera |
| Interface | `M` map · `J` missions · `I` inventory · `P` photo mode · `G` fireworks · `T` weather · `V` camera view · `Tab` Control Center · `Esc` pause · `F3` diagnostics · `F9` hide HUD |
| Cinematic Cruise | `E` / `Enter` take over · `O` / `Space` observe · `Esc` exit |
| Photo mode | drag to orbit · wheel to dolly · `Space` shoot · `P` / `Esc` exit |

Every action can be rebound in **Control Center → Controls**, and a standard-layout gamepad is supported.

## URL Parameters

`?start=new` starts a new game after loading · `?start=continue` loads the save · `?debug=1` enables QA helpers (sky-preset contact sheets, deterministic stills) · `?noart` disables the procedural artwork on signs and billboards.

Example: `http://localhost:5173/?start=new`

## Project Layout

| Path | Responsibility |
| :--- | :--- |
| `index.html` | Title, loading, HUD, pause, map / journal / Control Center markup |
| `src/main.js` | Boot flow, menus, HUD wiring, settings and saves, language switch, `window.__CITY__` debug API |
| `src/app.js` | Renderer, scene, cameras, main loop, quality presets and post pipeline |
| `src/game/` | Story, hero and player physics, first-person viewmodel, weapons, missions, career, interactions, audio, environment |
| `src/world/` | City generation: layout, buildings, streets, props, vegetation, vehicles, people, sky, weather, landscape and the GLB district |
| `src/render/` | Facade / ground / sea shaders, lighting, clouds, volumetrics, lightning, fireworks, post and instancing culls |
| `src/camera/` | Input, third-person, driving, drone and walk cameras, auto-cinematographer and the cruise path |
| `src/ui/` | Control Center, HUD, map and missions, garage |
| `src/i18n/` | Localization manager plus full `zh-CN` and `en-US` strings |
| `public/assets/` | Scanned textures, street props, people, vehicles, previews and the Neon Sky Dome district (~160 MB) |
| `CREDITS.md` | Production notes and third-party asset licences |
| `screenshot/` | README screenshots |

## Build

```bash
npm run build     # writes dist/
npm run preview   # serves the build locally
```

`dist/` and `node_modules/` are git-ignored. The city is generated at runtime; scanned textures, people and vehicle assets in `public/assets/` are distributed under their own licences — see [CREDITS.md](CREDITS.md). Quality presets (Ultra / High / Medium / Low) and render scale, adaptive resolution, shadows, reflections, GTAO, AA, bloom, depth of field and cloud density are adjustable in the Control Center.

## License

Code is released under the **MIT License**; see [LICENSE](LICENSE).

The city, characters, signage and story are original. Third-party scanned materials, people and vehicle assets keep their own licences (CC0 / CC BY 4.0 / MIT / Mixamo) — the full list is in [CREDITS.md](CREDITS.md). This is a non-commercial technical demo inspired by the GTA series, not affiliated with Rockstar Games or any real city or brand.
