# PROJECT_CONTEXT · Starship Launch Simulator

> 项目交接用上下文文档。最后更新：2026-12-15（本轮完成 P0–P3 大部分计划项）
> 项目目录：`/Users/weixiongli/workspace/starship-launch-simulator/`
> 单文件交付物：`/Users/weixiongli/workspace/starship-launch-simulator.html`（与工程内同名文件、`dist/index.html` 校验一致；当前 SHA-1 `a3ee5a11998ce6521c9b1562fd50aab23ffe752f`，大小 23,839,602 B）
> GitHub（public）：`https://github.com/wantlvm-lab/starship-launch-simulator`（登录账号 **wantlvm-lab**；旧的 `wantlvm` 账号已不用）

---

## 0. 项目一句话概述

基于 **Three.js r160 (WebGL 2)** 的非官方 3D 星舰（Starship + Super Heavy）发射模拟器，面向 SpaceX Starbase 发射场景。包含 3D 发射场、33+6 台猛禽发动机、可交互发射时间轴、10 镜头电影运镜、任务控制中心 UI、可复用 GLB 箭体模型（带独立关节节点：星舰 4 片襟翼 / 助推器 3 片栅格翼 + 中心 3 喷管）、NASA 地球贴图、海岸地形素材（沙丘滩线 / 岩崖 / 礁石）与泡沫海面。所有遥测与任务时序均为**模拟演示数据（SIM）**，非真实飞行遥测。

- 提案来源：`/Users/weixiongli/Downloads/SpaceX_Starship_ThreeJS_发射模拟器开发提案.docx`
- 可复用资产库：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/`（`.blend` 未复制；只复用 GLB、地球贴图、滩涂/海岸 PBR 与海岸地形，经离线脚本转换）
- 相关旧项目（不相关但同工作区）：`/Users/weixiongli/workspace/pelican-bike-3d.html`、`pelican-bike.html`（鹈鹕骑自行车动画，先前任务）

---

## 1. 已完成的功能

### 1.1 核心 3D 与箭体
- **高精度 GLB 箭体 + 关节节点**（`tools/split_vehicle_glb.py` 由 reusable-assets 原始 GLB 离线拆分重导）：
  - `vendor/models/starship-v3-ship.glb`（约 5.9 万三角面，52.11 m）+ 4 个襟翼子节点 `flap-fwd-r/l`、`flap-aft-r/l`（原点在铰链处，绕箭体轴偏转）。
  - `vendor/models/starship-v3-booster.glb`（约 12.7 万三角面，72.3 m）+ 3 个栅格翼子节点 `fin-px/nx/ny`（原点在翼根；起飞前收拢贴体 `stow≈1.02 rad`，分离后 `finDeploy` 展开至 0）+ 中心 3 台喷管子节点 `nozzle-c0/c1/c2`（原点在 gimbal 枢轴，随 `gimbal` 相位摆动）。
  - 来源：`reusable-assets/starship/assets/models/`（uchusen-rockets，CC BY 4.0，见 `ASSET_ATTRIBUTION.md`）。重导后节点/材质名保留（`rocket.js` 依赖材质名 `steel/tile/soot/dark/bell/tile-plain/engine-metal/engine-pale/fin/fin-dark`）；Blender 重导未保留 KHR_mesh_quantization，GLB 体积由 3.9 MB 增至约 8.1 MB。
  - 星舰模型绕 Y 旋转 180°，不锈钢/管线侧朝向主机位。
  - 引擎火焰锚点（33 助推 + 6 星舰）运行时叠加在真实喷口位置；中心 3 台与星舰 SL 火焰锚点可随推力小幅摆动；热分离发光环为运行时叠加。
  - `rocket.js` 的 `shipParts` / `boosterParts` 暴露节点，Simulator 传入 `finDeploy/aftDefl/fwdDefl/gimbal` 驱动关节动画。
- **33 台猛禽 + 6 台星舰发动机**：
  - 助推器 3-10-20 环形布局（半径 0.76 / 2.42 / 4.22 m），每台独立点火时序（`src/config.js` `BOOSTER_ENGINES`），点火顺序按环交错。
  - 星舰 3 SL（半径 0.82 m）+ 3 RVac（半径 2.46 m），分离前约 2 s 点火，SECO 前关机。
  - 自动时序：T−10 s 预启动蓝焰 → 中心 3、内环 10、外环 20 → Max-Q 节流 → 热分离节流/关机 → 返航中心 3 台再点火（tSep+7.8~21.0 s）→ 着陆点火中心 3 台再点火（tSep+88~102.1 s）→ SECO。
  - 手动模式：点击 3-10-20 布局任意发动机单独点火/关闭，支持全部点火/关闭、助推器 33/星舰 6 分组；手动覆盖只影响视觉与遥测计数，不改变弹道。
- **发射场**：146 m 格构发射塔、电梯井、导轨、塔顶桅杆、泛光灯、航空障碍灯；两条独立铰接筷子机械臂（自动/手动滑杆：左臂开合、右臂开合、滑车高度 64–100 m + 释放/捕获时序）；发射台（中空开口可仰视发动机、6 支腿、压紧夹具、导流板、19 m 喷水环 + 14 股动态水幕）、储罐区、厂房、掩体、道路、照明灯杆。
- **火焰系统**（`flames.js`）：39 路独立 GPU 火焰（外层包络 + 白热内芯、预混蓝焰区、马赫环、湍流、随推力伸长），预乘 Alpha 自定义混合；热分离发光环 + 14 股径向燃气喷流 + 150 GPU 火花；火焰泛光 Sprite、动态火焰点光源、Heat-Haze 后处理。
- **烟雾/水汽**（`smoke.js`）：约 1040 个 GPU 解析式体积粒子 + 实例化火花；全部按 `uSimT` 解析求值，支持暂停/倒放/跳转。
- **音效**（`src/audio.js`）：纯 WebAudio 程序化合成（无音频文件）：助推器低频噪声 + 次低频正弦、星舰带通噪声、喷水/蒸汽高通噪声、RCS 翻转带通喷气；`SimAudio.update(view)` 每帧按 `thrB/thrS/nearPadThrust/deluge/spaceK/翻转窗口` 调增益与滤波频率。默认关闭，右上角 `#btnSound` 点击创建/恢复 AudioContext，按钮状态与文案同步（`SND` / `SND ON`，中文 `音效` / `音效 开`）。

### 1.2 环境与地球
- **黄昏天空 Shader**：卷云、太阳、暮光渐变、随高度过渡到深空、3D 星场、大气辉光。
- **局部海面**（预滤波贴图 + 泡沫增强）：
  - `vendor/ocean/ocean_normal.jpg`、`ocean_detail.jpg`、`ocean_foam.jpg`（`tools/make_ocean_assets.mjs` 离线生成；泡沫图 RGB = 大块泡沫 / 拉长水纹 / 细泡，周期值噪声完全无缝）。
  - 双尺度法线层 + 近景细波层 + 涌浪细节层 + 泡沫采样（`uFoam`），硬件 mipmap + 各向异性过滤；`uTime = Math.max(simT, -10)`（前 20 秒海面完全静止）。
  - 白浪：`crest`（detail 图）+ 泡沫图混合阈值，`farK` 衰减；浪峰次表面提亮；岸线碎浪用与 `_buildLand()` 相同的海岸线解析公式 `coastLine = -390 - 0.04*x + 85*sin(x*0.00055) + 38*sin(x*0.0019+1.3)`，向海侧 `dShore = coastLine - z` 衰减。
  - 地面/海面分层防 z-fighting：`oceanMat polygonOffset(4,8)`、`terrainMat (1,2)`、滩涂 `(-1,-2)`、碎石环 `(-1,-2)`、道路/场坪 `(-2,-4)`、海岸地形素材 `(-4,-8)`。
  - 海面平面 90 km×90 km，`y=-1.0`。
- **滩涂沙地与海岸地形素材**：
  - `beach_*`：`aerial_beach_01`（Poly Haven CC0）贴图用于近岸沙滩带。
  - `coast_line.glb / coastal_cliff.glb / coast_land_rocks.glb` + 各自 `_diff/_normal/_rough.jpg`：`tools/convert_coast_assets.py` 在 Blender 中取 LOD3 减面（约 3.0 万 / 2.6 万 / 1.9 万面）、导出单节点 GLB（无材质），EXR normal/rough 直存 PNG 再转 JPG（1024/512/256）。`environment.js._buildCoastalProps()` 以确定性随机布置：
    - 沙丘滩线（coast_line，缩放 ~1.72–1.78）仅在远岸两侧 `x ∈ [-1320,-980] ∪ [980,1320]`，半埋于滩涂（`y≈-1.1`）避免块状平铺/接缝与闪烁；
    - 岩崖（coastal_cliff）两侧陆地 `x ∈ [-820,-340] ∪ [340,820]`，后退 `z=coast+36`，`y=-1.0`；
    - 礁石（coast_land_rocks）36 组沿沙滩槽位散布。
    - 每个素材合并为 1 个网格（共 3 个 draw call），材质略提亮（颜色系数 [2.4,2.2,1.9] 等）以融入黄昏沙地。
- **弧形地球球体 + 大气辉光**：
  - `vendor/earth/earth_day.jpg`（6144×3072）、`earth_clouds.jpg`（3072×1536）、`earth_night.jpg`（4096×2048）、`earth_spec.jpg`（2048×1024）；半径 115000 m，球心 `(0,-R,0)`，Boca Chica（25.96°N, 97.15°W）。
  - 自定义 `EARTH_FRAG`（昼夜过渡、云层漂移、城市灯光、太阳耀斑、大气边缘散射、晨昏线、3D value-noise 微细节）；大气壳 `SphereGeometry(R+420)` BackSide 加色（必须 R+420）；地球太阳 `earthSunDir=(-0.30,0.72,-0.62)`。
- **局部 ↔ 地球交接**：`blend = smoothstep(430, 760, camera.position.y)` 三态；所有局部材质 `_registerLocal`。

### 1.3 热分离、助推器返航 / 回收
- **前 20 秒静态开场**：`poseEstablish` 固定机位 `(92,28,150)` → target `(0,79,0)` fov 45；`establish` 结束 -10，`tower` 从 -10 开始 blend 1.8 s；`oceanUniforms.uTime = Math.max(simT, -10)`。
- **连续分离**：`visualPose` 保证 tSep 前后连续（三档 maxStep 4.49–5.07 m、minGap 72.30 m）。
- **视觉轨迹**（`trajectory.js` `visTable`，世界米 1:1 近场尺度，纯函数）：
  - 星舰沿姿态方向推力加速脱离；助推器绕质心 `BOOSTER_COM=35 m` 跟踪：3.4–7.4 s RCS 翻转 180°；7.8–21.0 s 中心 3 台返航点火（`bbEnvelopePhys`，视觉冲量 `bbAccelVis = 1.42*|v0vis|/BB_ENV_INTEGRAL`）；21→86 s `boosterReturnState()` Hermite 平滑返场到 `boosterApproachY=160 m`，24–80 s 转回竖直；86→102 s 垂直下降 `baseY = 18 + 142*(1-u)^2`（`vApp=17.75 m/s`）；≥102 s 固定 `(0,18,0)`、rot=2π、速度 0。
  - `VIS = { shipA0:0.22, shipABoost:12.0, shipTau:3.6, gShip:0.28, flip0:3.4, flip1:7.4, bb0:7.8, bb1:21.0, gBoost:0.0 }`（已清理未用字段 `bbAccel`）。
- **物理遥测表**：
  - stack / ship 解析积分。
  - **助推器物理返场改用平滑梯形速度剖面** `trapState()`（`trapState(u, p0, v0, D)`，`TRAP_RAMP=0.08`，smootherstep 加速/减速段 + 匀速段，解析积分），替代原 Hermite；返场峰值：tSep 85/100/125 ≈ **1.08 / 1.56 / 2.57 km/s**（均在 27.5 s 处），低于分离瞬间速度 1.73/2.18/2.98 km/s；240 s 时 alt=dr=v=0。
- **时序/阶段同步**（`config.js`、`engines.js`）：
  - 阶段：hotstage < tSep；sep tSep→+7.6；boostback tSep+7.6→+21.4；其后 ship → seco → coast（catch 无独立 phase，事件/字幕已有）。
  - 返航再点火中心 3 台 `bbStart=tSep+7.8+ringIndex*0.08`，ramp 0.55 s，截止 tSep+20.3→21.0，电平 0.92；着陆点火 `lbStart=tSep+88+ringIndex*0.06`，截止 tSep+101.3→102.1，电平 0.92。
  - 热分离径向喷流窗口 tSep−2.05 升，tSep+0.40→1.10 降。
  - `autoArmPose(t,tSep)`：返场滑车 `tSep+68~84` 降至 72 m（栅格翼下方筒段），保持张开；`tCatch=tSep+102` 前 1 s 到后 1.2 s 闭合至 open=0（HOLD）。
  - 事件：`landing` (tSep+88) / `catch` (tSep+102)；快捷跳转「助推器回收」(tSep+86)。
  - `MISSION` 常量：`boosterApproachDt=86`、`boosterLandingBurnDt=88`、`boosterCatchDt=102`、`boosterApproachY=160`。
- **摄像机**（`CameraDirector.js`，**共 10 镜头**）：
  1 establish (-∞→-10) 静态；2 tower (-10→-3.4) blend 1.8；3 engines (-3.4→-0.2)；4 liftoff (-0.2→7.5)；5 ascent (7.5→50) blend 1.0；6 high (50→tSep−7.5) blend 1.6；**7 staging (tSep−7.5→tSep+7.6) blend 0.45**（公式微调：dist=max(330, 235+1.18*sepD)−18*push，fov 40−1.5*push）；**8 boostback (tSep+7.6→tSep+24) blend 1.2，新增 `poseBoostbackCine`：推近 R 205→130、az 0.92→0.58、hy −24→−8、fov 45→41，前 6.5 s 目标偏向星舰 0.24 衰减后再聚焦助推器**；9 ship (tSep+24→tSep+88) blend 1.4；10 catch (tSep+88→∞) blend 0 硬切 `poseCatchCine`。
  - `Simulator.update` 中 `catchShot` 时 `focusAlt/focusK` 用助推器物理高度并取地面昏暗值；其余跟随 sim.target。
  - UI `VIEW_TO_SHOT` 新增 `boostback:'chase'`；`staging` 字幕不再额外覆盖返航标题（由 shot 8 提供）；`index.html` 初始 `CINEMATIC SHOT 01 / 10`。
- **UI/字幕**：捕获前「助推器返场 · 着陆点火 / BOOSTER RETURN · LANDING BURN」，捕获后「筷子捕获 · 回收成功 / CHOPSTICK CATCH」；字幕切换改为**同步更新文本 + Web Animations 淡入**（移除 160 ms setTimeout，修复重帧时字幕短暂滞后/残留的竞态）。
- **烟雾/火花锚点**：`smoke.js` 全部使用 `trajectory.visualPose(t)`；着陆/捕获粒子窗口同步 `tCatch`。

### 1.4 时间轴、运镜与 UI
- **界面语言**（`src/i18n.js`）：
  - 优先级 `?lang=en|zh` → `localStorage['starship.lang']` → 浏览器语言（zh* 中文；其它全部英文）。
  - 右上角 `#btnLang` 按钮：中文界面显示 `EN`，英文界面显示 `中文`（目的语标签，英文模式下该按钮文本是唯一允许的 CJK）；点击 `switchLang()` 写入 localStorage 并带 `?lang=` 重载。`document.documentElement.lang` / `title` 同步。
  - 静态文本 `applyStaticI18n()`（`main.js` 顶部调用）；动态 `loc(zh,en)`（不要命名为 `t`）；`TEXT_MAP` 新增 `切换语言`、`音效开关`。
- 统一模拟时间 T−30 → T+240；播放/暂停/重置/倒放/0.25×/0.5×/1×/2×/5×/7×/10×/时间轴拖动/事件标记/6 章节跳转。
- 级间分离 85–125 s 可配置（滑块），联动轨迹、事件、tSeco、粒子与运镜。
- 6 手动视角 + 10 镜头 cinematics + 追踪目标 + OrbitControls 自由观察（双击退出）。
- 任务控制中心 UI：左面板（播放、时间轴、倍速、分离参数、摄像机、截图），右面板（遥测、发动机图、效果滑杆、筷子臂手动控制），顶栏时钟/SIM/画质/音效/语言；窄屏抽屉。
- **移动端 / 触控**（CSS + `Simulation`）：`(pointer: coarse)` 放大按钮/滑杆/发动机点/抽屉按钮触控目标；`touch-action: manipulation`；面板滚动 `overscroll-behavior: contain`；小屏触控设备（pointer coarse 且短边 <700）默认画质 `medium`；窄屏 safe-area 适配；`@media (max-width:720px)` 隐藏 key-hint、caption 自动换行。
- **音效**：见 1.1；默认关闭。
- 截图保存 3D 视口 PNG、启动页进度（24 项资产）、Chakra Petch + JetBrains Mono、画质三档 HIGH/MED/LOW。

### 1.5 构建、文档、测试与仓库
- 模块化开发：原生 ES Modules + import map，`node server.mjs 4173 .`；无 npm 运行时依赖。
- 单文件构建 `tools/build.mjs`（esbuild IIFE + CSS/字体内联 + **24 个二进制资产** base64 内联）：`starship-launch-simulator.html`（23,839,602 B；SHA-1 `a3ee5a11998ce6521c9b1562fd50aab23ffe752f`，与 `dist/index.html` 及工作区根目录副本一致）。
- **自动化测试套件** `tools/test/`（`npm test`，约 2–3 分钟）：
  - `unit.mjs` 纯 Node（6 项）：visualPose 连续性、捕获位置、物理梯形剖面无过冲、自动点火/中心 3 返航/着陆、机械臂 72 m 闭合、10 镜头分段连续（通过 `node:module` `registerHooks` 解析 `three`）。
  - `regression.mjs`（11 项）：前 20 s 静态、10 镜头字幕、85/100/125 连续性与捕获、transport（7×/10×/倒放/重置）、6 手动视角、三档画质、手动发动机/机械臂、截图 API、GLB 关节节点存在、海岸素材+泡沫已加载、移动端 390×844 抽屉与默认 MED。
  - `i18n.mjs`（4 项）：en-US 无 CJK（排除语言按钮本身）、zh-CN、`?lang=` 覆盖、语言切换持久化、音效开关。
  - `catch.mjs`（2 项）：返航/着陆点火 3 台、捕获位置/姿态/滑车 72 m/筷子闭合/字幕、85/125 与 tSeco 顺序。
  - `flicker.mjs`（2 项）：t=15.3..15.65 单帧（640×400，阈值 <5000，当前峰值 ~4.4k，基线无地形素材 ~1.8k，修复前 33,987）；T+8→T+98 扫描（320×200，60 fps，排除镜头切换过渡，阈值 <2000，当前峰值 ~1.52k）。
  - `standalone.mjs`（4 项）：三份产物 SHA-1 一致、`file://` 加载/24 资产/0 外部请求/约 2 s、交互/音效/截图、英文模式与语言切换。
  - `perf.mjs`（3 项）：见 1.6。
- 文档：`README.md`（中文）、`README.en.md`（英文）、`ASSET_ATTRIBUTION.md`；顶部语言互链；**改功能/操作/时间轴后需同步两份 README 与 ASSET_ATTRIBUTION**。截图 `docs/screenshots/01…08.png` 已重拍（1440×900，2026-12-15，含 07-catch、08-english 英文界面）。
- Git：本地 `main`，remote `origin = https://github.com/wantlvm-lab/starship-launch-simulator.git`（public）；提交历史：`0288806` 初始工程、`ec2883a` 英文 README、`a26f2af` 上一版 PROJECT_CONTEXT、`d87bbdd` 本轮 P0–P3 改造（关节 GLB / 海岸素材 / 泡沫海面 / 音效 / 语言切换 / 10 镜头 / 梯形返场 / 测试套件 / 文档截图）。不要使用 `wantlvm` GitHub 账号。

### 1.6 已验证项（2026-12-15 最后一次 `npm test`）
- 全量 `npm test` 通过：unit 6/6、regression 11/11、i18n 4/4、catch 2/2、flicker 2/2、standalone 4/4、perf 3/3，控制台零 error/warning。
- 单文件 `file://` 加载 + 首帧 ~1.99 s；24/24 内联资产；三份产物 SHA-1 一致。
- 帧率（无头 Chromium + ANGLE Metal，1440×900，liftoff t=2.4，1.6 s 采样）：
  - DPR1 HIGH/MED/LOW 约 60 fps；ascent t=20、boostback t=111 约 60 fps。
  - DPR2 HIGH ≈37.4–39.5 fps、MED ≈47.2–47.9 fps、LOW ≈59.9–60.3 fps（最新全量跑 39.5 / 47.2 / 60.3）。
  - 移动端 390×844 DPR3 触控（默认 MED）约 60 fps。
- 分离/返航/捕获连续性：tSep 85/100/125 采样 maxStep 4.49–5.07 m、minGap 72.30 m，tSep+102 落台 (0,18,0)、滑车 72 m、筷子闭合；物理助推器 240 s 归零。
- 闪烁：见 1.5 flicker 说明；海岸地形素材已避免块状平铺与重叠（之前重叠/平铺造成的 8k+ px 尖峰已消除）。
- i18n：en-US `body` 文本（除语言按钮）CJK=0、`lang=en`；zh-CN 正常；`?lang=` 覆盖与按钮切换持久化通过；单文件 `file://` 英文模式通过。
- 语言/音效按钮、手动发动机/筷子臂、倒放、7×/10×、截图、窄屏抽屉、移动端默认 MED 均已验证。

---

## 2. 尚未完成的功能 / 明确未做项

1. **其余喷管关节**：仅中心 3 台助推器喷管为独立可动节点；其余 30 + 6 台喷管仍为静态网格（火焰锚点摆动表现方向）。模型原始 grids fins 仅 3 片（`fin-py` 无几何，节点列表不含）。
2. **真实轨道力学**：弹道/遥测为演示级模型；分离后物理表为合成轨迹，梯形剖面已降低过冲但速度数值仍属时间压缩演示。
3. **海岸地形无缝化**：`coast_line_01` / `coastal_cliff_01` / `coast_land_rocks_02` 为扫描素材、非无缝可平铺，目前作为远岸局部地形特征（两侧）与礁石点缀，未铺满整条海岸线；如需更连续地形需自行生成/制作无缝海岸地形或混合遮罩。
4. **GLB 体积**：重导后未保留 KHR_mesh_quantization（3.9 → 8.1 MB，单文件 23 MB）；可考虑手动量化/压缩或 Draco/Meshopt（需引入解码器）。
5. **专用海洋/海水动画贴图**：依旧没有；现用离线法线/涌浪/泡沫贴图。可继续提升（涌浪 Foam 纹理、折射、泡沫消散等）。
6. **更多资产库环境物**：`blenderkit` 建筑、`polyhaven_aaa` 材质、`modular_factory` 等未接入。
7. **截图/导出**：截图只导出 3D 视口（不含 UI）；无视频导出。
8. **性能**：DPR2 HIGH 约 37–40 fps（无头 ANGLE Metal）；无头环境与真实浏览器可能不同，未做真机长时稳定性/内存测试；移动端只做了样式与默认 MED，触控手势（双指缩放等 OrbitControls 自带）未做更多定制。
9. **多语言**：中/英 + 手动切换已做；无第三语言；README 中英需手动同步。
10. **手动模式弹道耦合**：手动发动机不影响弹道（设计取舍，README 已说明）。
11. **音效**：程序化合成音效较基础（无独立引擎点火瞬态采样、无空间化/HRTF、无字幕/无障碍音频描述）；默认关闭以符合自动播放策略。
12. **文档**：README 性能数字基于无头 Chromium；截图 01–08 已更新；`PROJECT_CONTEXT` 中迭代细节需随未来功能继续维护。

---

## 3. 当前项目架构与文件目录

```
/Users/weixiongli/workspace/
├── starship-launch-simulator.html      # ★ 自包含单文件交付物（23,839,602 B）
├── starship-launch-simulator/          # 工程目录（git repo，origin=wantlvm-lab）
│   ├── PROJECT_CONTEXT.md              # 本文件
│   ├── README.md / README.en.md        # 中/英文使用说明
│   ├── ASSET_ATTRIBUTION.md            # 第三方资产署名与许可
│   ├── starship-launch-simulator.html  # 单文件构建产物
│   ├── dist/index.html                 # 单文件副本（校验一致）
│   ├── index.html                      # 模块化入口（import map → vendor/three.module.js）
│   ├── server.mjs                      # 零依赖静态服务器（默认 4173）
│   ├── package.json                    # scripts: start/dev/build/test/test:unit/test:perf/test:flicker
│   ├── docs/screenshots/01…08.png      # 8 张 1440×900 预览截图（含 catch / 英文界面）
│   ├── tools/
│   │   ├── build.mjs                   # esbuild 打包 + 24 项二进制资产内联
│   │   ├── make_ocean_assets.mjs       # 生成 ocean_normal / ocean_detail / ocean_foam
│   │   ├── convert_coast_assets.py     # Blender：海岸 .blend → 减面 GLB + JPEG 贴图
│   │   ├── split_vehicle_glb.py        # Blender：箭体 GLB 拆分关节节点重导
│   │   ├── test/{run,lib,unit,regression,i18n,catch,flicker,standalone,perf}.mjs
│   │   └── bin/esbuild
│   ├── vendor/{three.module.js, addons/, models/{starship-v3-ship,booster}.glb, earth/, ocean/, coast/, fonts/}
│   └── src/
│       ├── main.js                     # boot、applyStaticI18n、preloadAssets、主循环
│       ├── assets.js                   # 24 项资产 URL + preloadAssets
│       ├── audio.js                    # SimAudio（WebAudio 程序化音效）
│       ├── config.js                   # MISSION/SPEEDS/CAMERA_VIEWS/QUALITIES/发动机/getPhase/getEvents/QUICK_JUMPS
│       ├── i18n.js                     # 语言检测、loc、switchLang、applyStaticI18n
│       ├── styles.css                  # UI + 响应式 + 触控
│       ├── sim/{simulation.js, trajectory.js, engines.js}
│       ├── three/{Simulator.js, environment.js, rocket.js, tower.js, flames.js, smoke.js, CameraDirector.js, postfx.js, materials.js, geometry.js}
│       └── ui/ui.js
```

### 关键实现要点
- **数据流**：`main.js` 每帧 `view = simulator.update(dt)` → `ui.update(view)`；视觉状态是 `(t, tSep, manual overrides)` 纯函数；`ui.update` 同步调用 `audio.update(view)`；粒子出生在 `smoke.rebuild(trajectory,tSep,tSeco)`，tSep 变化时重建。
- **关节节点**：`rocket.js` 构造时 `shipParts={flap-fwd-r/l, flap-aft-r/l}`、`boosterParts={fin-px/nx/ny, nozzle-c0..2}`；`update(st)` 使用 `finDeploy/aftDefl/fwdDefl/gimbal`。栅格翼展开节点旋转：`fin-px.rotation.z=stow`、`fin-nx.rotation.z=-stow`、`fin-py.rotation.x=stow`、`fin-ny.rotation.x=-stow`（stow=(1-finDeploy)*1.02）；襟翼 `flap-*-r.rotation.y=±deflection`。
- **梯形剖面**：`trajectory.js` `trapState(u,p0,v0,D)` 返回 `{pos: km, vel: m/s}`；`TRAP_RAMP=0.08`；`integralSmoothstep` 闭式积分；物理 booster 表在 `tau > VIS.bb1` 使用。
- **相机**：`CameraDirector.getCineShots(tSep)` 返回 10 shots；`poseBoostbackCine` 推近；`poseCatchCine` 硬切（blend 0），不要随意加 blend；`catchShot` 时 `spaceK` 用 booster alt；`VIEW_TO_SHOT` 与字幕同步。
- **字幕**：`ui.js` 中 `capKey` 变化立即更新 `capKicker/capTitle/capEn` 并用 `shotCaption.animate()` 做淡入；无定时器。
- **i18n**：新增静态中文需加 `TEXT_MAP/ATTR_MAP`；动态用 `loc(zh,en)`；helper 叫 `loc` 不叫 `t`；语言按钮文本 `EN/中文` 是唯一英文界面中的 CJK，测试通过 TreeWalker 排除 `#btnLang`。
- **音频**：`SimAudio` 仅在用户点击 `#btnSound` 时创建 AudioContext；`update` 中 `enabled && ctx` 才计算；按钮文案/状态 `syncSoundBtn()`；无音频文件。
- **海面**：`OCEAN_FRAG` 含 `uFoam`、白浪、岸线碎浪（coastLine 公式必须与 `environment.js` `_buildLand` / `_buildCoastalProps` 保持同步）；`oceanUniforms.uTime = Math.max(simT, -10)`。
- **海岸素材**：`environment.js._buildCoastalProps()` 中 `placements` 通过 `addMerged` 克隆几何 → `mergeGeos`；素材间不能重叠、材质 `polygonOffset(-4,-8)`、不能铺满整个海岸（会呈现明显块状/闪烁）；`line`/`cliff`/`rocks` 放置间距、色调在代码里。
- **构建**：新增二进制资产需 `vendor/...` → `src/assets.js` → `tools/build.mjs` `INLINE_ASSETS` → `node tools/build.mjs` → 拷贝工作区根目录 → 更新 README / ASSET_ATTRIBUTION / PROJECT_CONTEXT（截图如需）→ commit & push。
- **调试入口**：`window.__sim = {sim, simulator, ui, ready}`、`window.__view`。
- **测试环境**：Playwright 全局 `/opt/homebrew/lib/node_modules/`；Chromium 参数 `--use-gl=angle --use-angle=metal --enable-webgl --ignore-gpu-blocklist`；测试脚本在 `tools/test/`，`npm test` 会自动起临时端口服务器；单文件测试用 `file://`。

---

## 4. 已知 Bug / 待解决问题 / 需要注意的坑

### 已修复但需防止回归（历史 + 本轮）
1. **海面纹理闪烁**：预滤波贴图 + mipmap/各向异性过滤；不要改回程序化海面；`ocean_normal.jpg` 保持 1024 / 法线 std≈0.24。本轮增加泡沫后不要加入逐像素 hash/`floor()`；泡沫与岸线碎浪已通过 `flicker.mjs`。
2. **地球紫色罩 / 过曝**：大气壳必须 `R+420`；云层阈值 `smoothstep(0.24,0.84,...)*0.86`。
3. **分离瞬间星舰瞬移/穿模**：由 `visualPose` 连续保证；回归检查 maxStep < 5.5 m、minGap ≥ 72 m。
4. **分离后烟柱/RCS/火花锚点错位**：`smoke.js` 必须继续用 `visualPose(t)`。
5. **助推器绕底部旋转甩动**：必须绕质心（`BOOSTER_COM=35`）反推 base。
6. **分离时刻可配置一致性**：`bbPhys`/`bbAccelVis` 动态缩放；改 `VIS`/`BB_ENV_INTEGRAL`/返场常量需三档回归（85/100/125）。
7. **构建脚本 `$&` 注入**：`tools/build.mjs` 替换必须用函数 `() => ...`。
8. **GLB 资产加载失败**：单文件必须全部内联（当前 24/24）；`standalone.mjs` 会检查。
9. **地面/海面 z-fighting**：保持 polygonOffset 分层顺序（海面 4,8 → 地形 1,2 → 滩涂/碎石环 -1,-2 → 道路/场坪 -2,-4 → 海岸素材 -4,-8）；海岸素材不能重叠/平铺整条海岸（扫描块状边界会闪烁）；`coast_line_01` 只在两侧远段，`cliff` 只在两侧陆地；如调整需重跑 `flicker.mjs`。
10. **开场镜头/海面静止**：`poseEstablish` 固定机位、`shake:0`、T−10 切 shot 2；前 20 s `uTime=-10`。
11. **捕获夹在栅格翼上**：滑车捕获高度 72 m（`autoArmPose` 84+8.5−20.5=72），滑杆映射 64–100 在 `simulation.js`/`Simulator.js`/`ui.js`/`index.html` 四处一致。
12. **捕获镜头光照**：`Simulator` `catchShot` 时 `spaceK` 用 booster alt；shot catch 硬切（blend 0）。
13. **i18n 变量遮蔽**：helper 叫 `loc` 不叫 `t`。
14. **字幕竞态**：不要恢复 160 ms `setTimeout` 更新字幕；同步更新文本 + Web Animations 淡入。
15. **胶片节点 / GLB 重导**：材质名必须保留；`rocket.js` 的 `shipParts/boosterParts` 节点名需与 `tools/split_vehicle_glb.py` 保持一致；重导使用 `bmesh` 独立复制网格避免 face index 偏移（Blender `mesh.separate` 后属性索引会失效）。
16. **Blender 资产转换**：EXR 纹理需先 `img.pixels[0]` 强制加载再 `img.save()`（勿使用 `save_render`，会线性化变暗）；见 `tools/convert_coast_assets.py`。
17. **测试阈值**：`flicker.mjs` 的绝对像素阈值与视口/采样分辨率相关（当前 1280×800 视口，scan 320×200@60fps 阈值 2000，单帧 640×400 阈值 5000）；地形素材本身会给移动镜头增加 ~0.6–2.5k 像素差异（非 z-fighting），调参时区分。
18. **音效 / 语言按钮**：`btnLang` 在英文界面显示「中文」，会出现在 `body.innerText`；i18n 测试用 TreeWalker 排除 `#btnLang`；`btnSound` 默认关闭，点击后才创建 AudioContext。

### 仍存在的已知现象 / 限制（非阻塞）
- **物理遥测 vs 视觉轨迹**两套演示级模型：方向一致、数值不一一对应；README 已标 SIM。物理返场梯形剖面峰值仍较高（2.57 km/s @ tSep=125，属时间压缩演示）。
- **热分离/返航镜头**：staging→boostback 交接 blend 1.2 s；`boostback` 镜头 108–121 s 推近至 R=130 m，火焰可能贴近画框边缘；如介意可微调 R/fov。
- **低画质/视角切换后约 1 s 过渡**：立即截图可能拍到空天；拍文档图等 0.9–1.2 s。
- **海平线细亮边**、**RCS 粒子淡小**等旧现象仍在。
- **shot 10 catch 覆盖 SECO**：`tSeco = min(222, tSep+112)`；tSep=85 时 tSeco=197 在捕获(187)后，tSep=125 时 222 在捕获(227)前，均落在 shot 10；字幕只看 shot 状态，phase 面板仍可能显示 ship/ascent（旧现象，可后续改 caption）。
- **单文件 23 MB**：加载约 2 s；移动端首次加载可能更慢。
- **`.omc/` 等工具目录**不在 git（`.gitignore`），不要提交；不要手动编辑单文件产物（由源码构建）。

---

## 5. 下一步开发计划（建议优先级）

### P0 — 回归与验收（本轮已完成）
- [x] 三档分离 85/100/125、10 镜头（含 catch/boostback）、6 视角、画质三档、倒放、7×/10×、中/英文、单文件回归（`npm test`）
- [x] 帧率复测（DPR1/DPR2/移动端）并更新 README 性能数据
- [x] 整理 `tools/test/` + `npm test`（unit/regression/i18n/catch/flicker/standalone/perf）

### P1 — 视觉/资产增强（本轮基本完成）
- [x] 接入 `coast_line_01` / `coastal_cliff_01` / `coast_land_rocks_02`（Blender 减面 GLB + 贴图 + 实例合并）
- [x] 海面泡沫 / 白浪 / 岸线碎浪 + 帧差分回归
- [x] Blender 重导带节点 GLB（星舰 4 襟翼 / 助推器 3 栅格翼 + 中心 3 喷管）与运行时关节动画
- [ ] 可选：GLB 量化/压缩降体积；其余喷管节点；海岸地形无缝拼接

### P2 — 物理/镜头完善（本轮基本完成）
- [x] 拆分 staging/boostback 镜头、推近追焦（10 镜头同步 UI/字幕/文档）
- [x] 物理 booster 返场梯形速度剖面（降低峰值）+ 遥测核对
- [x] UI 内语言切换按钮（持久化）+ `?lang=` 覆盖
- [ ] 可选：真实轨道传播器；热分离后段/再入视角细化

### P3 — 体验与工程化
- [x] 移动端/触控样式 + 小屏默认 MED
- [x] 可选程序化 WebAudio 音效（默认关闭）
- [x] 清理 `VIS.bbAccel`、补关键 JSDoc/注释
- [x] 重拍截图（01–08，含 catch / 英文 UI）、更新 README 性能数据与文档
- [ ] 可选：更长音效设计、视频导出、第三语言、UI 内更多无障碍/键盘焦点优化

---

## 6. 常用命令速查

```bash
cd /Users/weixiongli/workspace/starship-launch-simulator

# 开发服务器（当前已停止）
node server.mjs 4173 .
# 浏览器打开 http://127.0.0.1:4173/（英文可加 ?lang=en 或浏览器语言 en-US）

# 自动化测试（临时端口起服务器；不含已停的 4173 冲突）
npm test                 # 全部：unit / regression / i18n / catch / flicker / standalone / perf
npm run test:unit        # 纯 Node 单元测试
npm run test:perf        # 帧率测量
npm run test:flicker     # 闪烁帧差分（较慢 ~85s）

# 重新生成海面贴图（改波谱/泡沫后）
node tools/make_ocean_assets.mjs
sips -s format jpeg -s formatOptions 88 vendor/ocean/ocean_normal.png --out vendor/ocean/ocean_normal.jpg
sips -s format jpeg -s formatOptions 85 vendor/ocean/ocean_detail.png --out vendor/ocean/ocean_detail.jpg
sips -s format jpeg -s formatOptions 86 vendor/ocean/ocean_foam.png --out vendor/ocean/ocean_foam.jpg
rm vendor/ocean/*.png

# 重新生成海岸地形素材（Blender）
blender -b -P tools/convert_coast_assets.py -- \
  "/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starbase_env" "$PWD/vendor/coast"

# 重新拆分箭体关节 GLB（Blender；会覆盖 vendor/models/*.glb）
blender -b -P tools/split_vehicle_glb.py -- \
  "/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starship/assets/models" "$PWD/vendor/models"

# 构建单文件（输出 inlined 24/24 binary assets）
node tools/build.mjs
cp starship-launch-simulator.html /Users/weixiongli/workspace/starship-launch-simulator.html

# 校验三份产物一致
shasum starship-launch-simulator.html /Users/weixiongli/workspace/starship-launch-simulator.html dist/index.html

# 重新打开
open /Users/weixiongli/workspace/starship-launch-simulator.html

# Git（origin 指向 wantlvm-lab；确保 gh 当前账号为 wantlvm-lab）
git status
git add -A && git commit -m "..." && git push
gh auth status
```

### 关键资产来源索引
- 箭体 GLB：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starship/assets/models/`
- 地球 8K 源图：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/earth_8k/`
- 沙滩 PBR：`.../starbase_env/aerial_beach_01/`
- 海岸地形：`.../starbase_env/coast_line_01/`、`coastal_cliff_01/`、`coast_land_rocks_02/`
- 热分离参考视频/模型：`.../starship/clips_1080p/act5_hot_staging.mp4`、`.../starship/models/starship_hot_staging.blend`（仅参考）
