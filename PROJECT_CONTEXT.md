# PROJECT_CONTEXT · Starship Launch Simulator

> 新会话接手用上下文文档。最后更新：2026-12-14（追加助推器筷子捕获回收 + 前20秒静态开场）
> 项目目录：`/Users/weixiongli/workspace/starship-launch-simulator/`
> 单文件交付物：`/Users/weixiongli/workspace/starship-launch-simulator.html`（与工程内同名文件、`dist/index.html` 校验一致）

---

## 0. 项目一句话概述

基于 **Three.js r160 (WebGL 2)** 的非官方 3D 星舰（Starship + Super Heavy）发射模拟器，面向 SpaceX Starbase 发射场景。包含 3D 发射场、33+6 台猛禽发动机、可交互发射时间轴、电影运镜、任务控制中心 UI、可复用 GLB 箭体模型与 NASA 地球贴图。所有遥测与任务时序均为**模拟演示数据（SIM）**，非真实飞行遥测。

- 提案来源：`/Users/weixiongli/Downloads/SpaceX_Starship_ThreeJS_发射模拟器开发提案.docx`
- 可复用资产库：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/`（未复制 `.blend`，只复用 GLB、地球贴图、滩涂 PBR 贴图）
- 相关旧项目（不相关但同工作区）：`/Users/weixiongli/workspace/pelican-bike-3d.html`、`pelican-bike.html`（鹈鹕骑自行车动画，先前任务）

---

## 1. 已完成的功能

### 1.1 核心 3D 与箭体
- **高精度 GLB 箭体**（替换了早期程序化箭体）：
  - `vendor/models/starship-v3-ship.glb`（约 5.9 万三角面，52.11 m）
  - `vendor/models/starship-v3-booster.glb`（约 12.7 万三角面，72.3 m）
  - 来源：`reusable-assets/starship/assets/models/`（uchusen-rockets，CC BY 4.0，见 `ASSET_ATTRIBUTION.md`）
  - 星舰模型绕 Y 旋转 180°，不锈钢/管线侧朝向主机位；GLB 按材质合并，每级 8 个网格。
  - 引擎火焰锚点（33 助推 + 6 星舰）运行时叠加在真实喷口位置；中心 3 台与星舰 SL 火焰锚点可随推力小幅摆动；热分离发光环为运行时叠加。
- **33 台猛禽 + 6 台星舰发动机**：
  - 助推器 3-10-20 环形布局（半径 0.76 / 2.42 / 4.22 m），每台独立点火时序（`src/config.js` 的 `BOOSTER_ENGINES`），点火顺序按环交错。
  - 星舰 3 SL（半径 0.82 m）+ 3 RVac（半径 2.46 m），分离前约 2 s 点火，SECO 前关机。
  - 自动时序：T−10 s 预启动蓝焰 → 中心 3、内环 10、外环 20 依次点火 → Max-Q 节流 → 热分离节流/关机 → 返航中心 3 台再点火 → SECO。
  - 手动模式：点击 3-10-20 布局中任意发动机单独点火/关闭，支持全部点火/关闭、助推器 33/星舰 6 分组；手动覆盖只影响视觉与遥测计数，不改变弹道。
- **发射场**：146 m 格构发射塔、电梯井、导轨、塔顶桅杆、泛光灯、航空障碍灯；两条独立铰接筷子机械臂（自动/手动滑杆：左臂开合、右臂开合、滑车高度 + 自动夹持释放时序）；发射台（中空开口可仰视发动机、6 支腿、压紧夹具、导流板、19 m 喷水环 + 14 股动态水幕）、储罐区、厂房、掩体、道路、照明灯杆。
- **火焰系统**（`src/three/flames.js`）：
  - 39 路独立 GPU 火焰（外层包络 + 白热内芯、预混蓝焰区、马赫环、湍流、随推力伸长），预乘 Alpha 自定义混合保证遮挡正确。
  - 热分离：发光环 + 14 股径向燃气喷流 + 150 个 GPU 火花粒子。
  - 火焰泛光 Sprite、动态火焰点光源（带相机距离曝光补偿）、Heat-Haze 后处理 Shader。
- **烟雾/水汽**（`src/three/smoke.js`）：约 900 个 GPU 解析式体积粒子（蒸汽、地面尘环、水幕水雾、LOX 排气白雾、上升烟柱、助推器翻转 RCS 冷气喷流）+ 实例化火花；全部按 `uSimT` 解析求值，支持暂停/倒放/跳转。

### 1.2 环境与地球
- **黄昏天空 Shader**：卷云、太阳、暮光渐变、随高度过渡到深空、3D 星场、大气辉光。
- **局部海面**（2026-12-14 最新重写，解决镜头移动闪烁）：
  - 使用 `vendor/ocean/ocean_normal.jpg` + `ocean_detail.jpg`（由 `tools/make_ocean_assets.mjs` 离线生成的无缝周期性方向波谱贴图，文件很小）。
  - 双尺度法线层 + 近景细波层 + 涌浪细节层，全部硬件 mipmap + 各向异性过滤；`uniform uTime` 由 `simT` 驱动缓慢滚动（两层滚动速度：`uvA`/`uvB`/`uvC`/`duv`，见 `environment.js` 的 `OCEAN_FRAG`）。
  - 远海法线压平（`Nv` 向 up 混合）+ 高光瓣随距离变宽 + `farK` 衰减；着色器内无任何程序化噪声/hash/`floor()` 闪烁项。
  - 海面平面 90 km×90 km（`PlaneGeometry(90000,90000,1,1)`），避免大坐标插值精度问题；原 700 km 已改小。
- **滩涂沙地**：复用 `reusable-assets/starbase_env/aerial_beach_01` 的漫反射/法线/粗糙度贴图（Poly Haven，CC0），压缩为 `vendor/coast/beach_diffuse.jpg`（1024）、`beach_normal.jpg`（1024）、`beach_rough.jpg`（512），用于海岸沙滩条带（UV 22 m 平铺）。
- **弧形地球球体 + 大气辉光**：
  - 贴图来自 `reusable-assets/earth_8k/` 压缩版：`vendor/earth/earth_day.jpg`（6144×3072）、`earth_clouds.jpg`（3072×1536）、`earth_night.jpg`（4096×2048）、`earth_spec.jpg`（2048×1024）。
  - 半径 115000 m，球心 `(0,-R,0)`；按 Boca Chica（25.96°N, 97.15°W）对齐，使发射场位于顶部 +Y、墨西哥湾方向朝背景。
  - 自定义 `EARTH_FRAG`：昼/夜过渡、云层漂移、城市灯光、海洋太阳耀斑、大气边缘散射、暖色晨昏线、3D value-noise 微细节（`upDir*88`、`*230`）。
  - 大气壳：`SphereGeometry(R+420)` BackSide 加色混合（曾用 R+4200 导致高空紫色罩，已修复为 R+420，相机保持在壳外）。
  - 地球采用单独的 `earthSunDir=(-0.30,0.72,-0.62)`（“午后太阳”），与地面夕阳方向不同（诚实标注在 README）。
- **局部 ↔ 地球交接**：按相机高度 `smoothstep(430, 760, camera.position.y)` 分三态（0 局部不透明、1 交叉淡出、2 隐藏局部显示地球），所有局部环境材质（海面、地形、建筑、储罐等 clone 材质）注册进 `localMats` 统一淡出；地球/大气可见性同步。

### 1.3 热分离与助推器返航 / 回收（2026-12-14 最新重写 + 回收补全）
- **前 20 秒静态开场**：`poseEstablish` 固定机位（92,28,150 → 0,79,0, fov 45），`establish` 镜头 `shake:0` 且结束于 -10 s；`Environment.update` 中 `oceanUniforms.uTime = Math.max(simT, -10)`，T−30→T−10 镜头和海面完全静止，不再推近/下沉。
- **助推器返场与筷子捕获**（`MISSION.boosterApproachDt=86` / `boosterLandingBurnDt=88` / `boosterCatchDt=102` / `boosterApproachY=160`）：
  - 视觉：返航点火结束后（tau=21 s）用 Hermite 从加速状态平滑回到发射塔上方 160 m（同时 smootherstep 24–80 s 转回竖直 rot→2π）；86–102 s 二次缓降从 160 m 落到 holdY=18；102 s 后固定 (0,18,0) 竖直。
  - 物理遥测：tau=21 s 起用 Hermite 从 bb 末状态回到 dr=0/alt=0（102 s），速度归零（演示级轨迹）。
  - 引擎：着陆点火 tau 88–102.1 s，中心 3 台 0.92 电平 + 预启动；`autoArmPose(t,tSep)` 在 tau 68–84 s 把滑车降到 72 m（夹在栅格翼下方的箭体筒段上，不再是 84 m 栅格翼高度），tau 101–103.2 s 闭合左右筷子臂至 0（HOLD）；滑车手动滑杆范围相应扩为 64–100 m。
  - 电影运镜：新增 shot 9 `catch`（start = tSep+88，硬切，`poseCatchCine` 缓慢推镜，`spaceK` 切回地面黄昏光照）；shot 8 结束于 tSep+88。
  - UI/事件：事件表新增 `landing`（tSep+88）与 `catch`（tSep+102），快捷跳转新增「助推器回收」(tSep+86)；字幕在捕获前显示「助推器返场 · 着陆点火 / BOOSTER RETURN · LANDING BURN」、捕获后「筷子捕获 · 回收成功 / CHOPSTICK CATCH」。
  - 烟雾：`smoke.js` 新增着陆尾焰水汽 80 粒 + 捕获地面尘环 60 粒（按 tSep 解析生成）。

- **连续分离**：分离点视觉世界坐标与堆叠状态严格连续，星舰从助推器顶部沿自身轴线加速脱离，无位置跳变/穿模。
- **视觉轨迹**（`src/sim/trajectory.js` 的 `visTable`，世界米、1:1 近场尺度，纯函数）：
  - 初始：以分离时刻堆叠状态的视觉位置 `P0`、速度（由 stack 表末两帧差分得到）、姿态 `gamma0` 为锚点；星舰 base 在 `P0 + L·u0`（L = 72.3 m）。
  - 星舰：沿姿态方向推力加速（`shipA0=0.22`、早段脉冲 `shipABoost=12.0`、`shipTau=3.6`、`gShip=0.28`），姿态跟踪速度方向的重力转向；速度角从约 48° 逐步转到约 33°（τ=140 s）。
  - 助推器：以**质心**（`BOOSTER_COM=35 m`）跟踪运动，姿态由质心反推 engine-plane 位置：
    - 3.4–7.4 s：`smootherstep` 绕 Z 旋转 180°（RCS 翻转），期间无主推力；RCS 冷气粒子由 `smoke.js` 按 `trajectory.visualPose(birth)` 的出生姿态生成（40 个，鼻部/尾部 ±X 切向喷出）。
    - 7.8–21.0 s：中心 3 台返航点火（`bbEnvelopePhys` 形状），推力沿箭体 +Y（翻转后指向 −u0 方向），视觉冲量 `bbAccelVis = 1.42 * |v0vis| / BB_ENV_INTEGRAL`（随分离时刻自动缩放）。
    - 翻转 / 返航结束后惯性下降，带有海平面高度安全钳制（nose tip y < 1.5 m 时抬升并清零该段速度，防止早分离配置下穿入地下）。
  - `visualPose(t)` 同时处理 t ≤ tSep 的堆叠状态（`visualBase(stack.alt, stack.dr)` + 姿态 `gamma − π/2` + 星舰偏移 L·u0）。
- **物理遥测表**：
  - stack 表保持原解析积分；ship 表从共享 sep 状态连续起步（不加 L 偏移，避免遥测跳变）。
  - booster 表：滑行 → 7.8–21.0 s 返航推力（`bbPhys = 1.015 * seed.v / BB_ENV_INTEGRAL`，随分离时刻速度缩放）→ 重力 −9.4 m/s² 下降；alt ≤ 0 时限幅归零。
- **时序/阶段同步**（`src/config.js`、`src/sim/engines.js`）：
  - 阶段：`hotstage` < tSep；`sep`（“级间分离 · 翻转”）tSep → tSep+7.6；`boostback`（“助推器返航点火”）tSep+7.6 → +21.4；其后 `ship` → `seco` → `coast`。
  - 返航再点火：中心 3 台 `bbStart = tSep+7.8+ringIndex*0.08`，ramp 0.55 s，截止 `tSep+20.3 → +21.0`，电平 0.92。
  - 热分离径向喷流窗口：`tSep−2.05` 升，`tSep+0.40 → +1.10` 降。
  - 事件标记：返航点火 `tSep+7.8`；快速跳转“二级飞行”改为 `tSep+24`。
- **摄像机**（`CameraDirector.js`）：
  - `poseStagingCine` 重写：`dist = max(340, 235 + 1.18*sepD)`，`fov 40`，随两器质心/中心间距动态后拉，保持翻转与返航全程同框。
  - 电影镜头 7 字幕在 t ≥ tSep+7.6 时动态切为“助推器返航点火 / BOOSTBACK BURN”（`ui.js`）。
- **烟雾/火花锚点更新**：`smoke.js` 全部改用 `trajectory.visualPose(t)`（上升烟柱、RCS 喷流、热分离火花按各自出生时刻姿态定位，不再用旧 `visualBase`）。

### 1.4 时间轴、运镜与 UI
- **界面语言**：`src/i18n.js` 按浏览器语言自动切换——中文浏览器显示中文；英文或其他非中文浏览器默认整页英文（`?lang=en` / `?lang=zh` 可强制）。静态 HTML 通过 `applyStaticI18n()` 字典替换 + 隐藏重复副标题，动态文案/阶段/事件/镜头/快捷键/提示均通过 `loc(zh,en)` 切换。
- 统一模拟时间 T−30 → T+240，`Simulation` 单状态源；支持播放/暂停/重置/倒放/0.25×–10×/时间轴拖动/事件标记点击/6 个章节快速跳转。
- 级间分离时刻 85–125 s 可配置（滑块），联动轨迹重建、事件标记、tSeco、分段粒子与运镜时序。
- 6 种手动视角（发射塔全景 / 底部仰视 / 机械臂视角 / 地面追踪 / 火箭跟随 / 自由观察）+ 8 镜头电影运镜 + 追踪目标（星舰/助推器）+ 自由观察 OrbitControls（双击退出、惯性和距离限制）。
- 任务控制中心 UI：左侧任务控制面板（播放控制、时间轴、倍速、分离参数、摄像机、追踪目标、截图），右侧遥测与系统面板（高度/速度/航程/推力/引擎计数、3-10-20 发动机交互图、火焰/烟雾滑杆、筷子臂手动控制），顶栏时钟、SIM 徽标、画质档位；窄屏抽屉面板。
- 保存当前 3D 视口为 PNG（后处理结果，含任务时刻文件名）。
- 启动页进度（`LOADING ASSETS x/11 · label`），字体 Chakra Petch + JetBrains Mono（OFL，内联）。
- 画质三档 HIGH / MED / LOW（像素比、Bloom、Heat-Haze、阴影、粒子显示比例）。

### 1.5 构建与交付
- 模块化开发：原生 ES Modules + import map（`index.html`），`node server.mjs 4173 .` 启动，无 npm 运行时依赖。
- 单文件构建 `tools/build.mjs`（esbuild IIFE 压缩 + CSS/字体内联 + 11 个二进制资产 base64 内联）：
  - `vendor/models/*.glb` 2 个
  - `vendor/earth/*.jpg` 4 个
  - `vendor/ocean/*.jpg` 2 个
  - `vendor/coast/*.jpg` 3 个
  - 产物 `starship-launch-simulator.html`（约 13.1 MB / 13,439,476 字节，md5/sha 校验与 `dist/index.html` 及工作区根目录副本一致；最近 SHA-1 bff1ce3efb91cebe6bc14242471149e2101c8e8f，如后续再改需重新核对）。
- 文档：`README.md`（更新到最新功能与热分离/海面说明）、`ASSET_ATTRIBUTION.md`（含 GLB、地球、沙滩 PBR、海面图生成说明）、`docs/screenshots/01…06.png`（最新画面已重拍：01 发射前、02 点火、03 升空、04 热分离、05 返航点火、06 星舰二级）。

### 1.6 已验证项（最后一次测试记录）
- 开发服务器（http://127.0.0.1:4173/）与单文件 `file://` 均正常加载，控制台零 error/warning。
- 热分离连续帧验证：`maxStep ≈ 4.7–5.1 m / 0.05s`（无跳变），分离后最小 base 间距 ≥ 72.4 m（无穿模）；tSep=85/100/125 三种配置均连续、遥测连续。
- 手动助推器追踪（104.2 / 109.2 / 116.2 / 135 s）、星舰追踪、自由观察、低/中画质、倒放、截图 API、手动发动机切换均正常。
- 海面稳定性：镜头运动下海面内部帧间差分接近天空水平；差异热点仅集中在地平线/地形/建筑边缘的相机视差。
- 单文件加载实测约 1.1 s（此前 12 MB 版本；13 MB 版本完成加载正常，未单独记录毫秒数）。
- 性能：此前测得 1440×900 DPR1 各档、DPR2 下 HIGH/MED/LOW 预热后约 60 fps；本次新增贴图量很小，未重新跑 perf。

---

## 2. 尚未完成的功能 / 明确未做项

1. **GLB 箭体关节动画**：GLB 按材质合并，襟翼、栅格翼、发动机喷管是静态网格；目前只有火焰锚点摆动与助推器整体翻转，没有襟翼展开/栅格翼展开/发动机喷管独立摆动的真实关节动画。要做需用 Blender 打开 `reusable-assets/starship/models/*.blend` 拆分节点后重新导出带节点层级的 glTF。
2. ~~助推器着陆点火/回收~~：已补全（返场 → 着陆点火 → 筷子捕获，tSep+102；见 1.3）；仍未模拟着陆腿/溅落/海上回收。
3. **真实轨道力学**：弹道/遥测是解析演示级模型（stack 段为解析积分，分离后物理表用合成返航加速度等），非轨道传播器；卫星/轨道参数不真实。
4. **专用海洋/海水素材**：`reusable-assets` 里没有专门的海水动画/法线贴图；目前局部海面用离线生成的无缝贴图，滩涂用 `aerial_beach_01`，地球海洋用 NASA 贴图。若资产库后续补入真实海水贴图（如 Poly Haven water 法线/泡沫、HDRI 天空），可替换 `vendor/ocean/*` 并同步 `tools/build.mjs` 的 `INLINE_ASSETS`。
5. **更多资产库环境物**：`starbase_env` 里的 `coast_line_01`、`coastal_cliff_01`、`coast_land_rocks_02`（`.blend`）、`blenderkit` 建筑、`polyhaven_aaa` 材质等尚未接入，发射场仍是程序化几何 + 部分 PBR 贴图。
6. **真实 UI 截图/导出选项**：截图只导出 3D 视口（不含 UI）；无视频导出。
7. **正式自动化测试套件**：仓库内没有提交 test 目录或 Playwright 脚本；此前验证均为临时脚本（`/tmp/*.mjs`）。若要回归测试，需要把脚本纳入项目（Playwright 已全局安装）。
8. **性能复测与移动端适配**：最新 13 MB 版本未重新跑性能/移动端布局实测；窄屏抽屉 CSS 已写但本轮未回归。
9. **声音**：没有音频/发动机声效设计。
10. **多语言**：界面固定中文 + 英文副标题，无语言切换。
11. **手动模式下的弹道耦合**：发动机手动模式不影响轨迹/发动机推力对弹道的影响（README 已说明为设计取舍）。

---

## 3. 当前项目架构与文件目录

```
/Users/weixiongli/workspace/
├── starship-launch-simulator.html      # ★ 自包含单文件交付物（约 13 MB，已打开验证）
├── starship-launch-simulator/          # 工程目录
│   ├── PROJECT_CONTEXT.md              # 本文件
│   ├── README.md                       # 使用说明 / 功能 / 验收 / 资产署名
│   ├── ASSET_ATTRIBUTION.md            # 第三方资产署名与许可
│   ├── starship-launch-simulator.html  # 单文件构建产物
│   ├── dist/index.html                 # 单文件副本（校验一致）
│   ├── index.html                      # 模块化入口（import map → vendor/three.module.js）
│   ├── server.mjs                      # 零依赖静态服务器（默认 4173）
│   ├── package.json                    # scripts: start/dev/build；esbuild 工具，无运行时依赖
│   ├── docs/screenshots/01…06.png      # 最新 6 张 1440×900 预览截图
│   ├── tools/
│   │   ├── build.mjs                   # esbuild 打包 + CSS/字体/11 个二进制资产内联
│   │   ├── make_ocean_assets.mjs       # 离线生成 vendor/ocean 无缝法线/细节图（先写 PNG 再 sips 转 JPG）
│   │   └── bin/esbuild                 # 随附 esbuild 二进制
│   ├── vendor/
│   │   ├── three.module.js             # Three.js r160
│   │   ├── addons/{controls,loaders,postprocessing,shaders,utils}/
│   │   ├── models/{starship-v3-ship.glb, starship-v3-booster.glb}
│   │   ├── earth/{earth_day,earth_clouds,earth_night,earth_spec}.jpg
│   │   ├── ocean/{ocean_normal.jpg,ocean_detail.jpg}
│   │   ├── coast/{beach_diffuse,beach_normal,beach_rough}.jpg
│   │   └── fonts/*.woff2
│   └── src/
│       ├── main.js                     # 启动流程、preloadAssets、主循环（window.__sim / window.__view）
│       ├── assets.js                   # ASSET_URLS + preloadAssets（GLB/地球/海面/滩涂 11 项）
│       ├── config.js                   # MISSION、SPEEDS、CAMERA_VIEWS、QUALITIES、发动机定义、阶段、事件、快速跳转
│       ├── styles.css                  # 任务控制中心 UI 样式（含窄屏抽屉）
│       ├── sim/
│       │   ├── simulation.js           # 唯一状态源：时间/播放/参数/视角/手动覆盖
│       │   ├── trajectory.js           # stack/ship/booster 物理表 + visTable（分离后视觉轨迹）+ visualPose(t) + visualBase/spaceFactor
│       │   └── engines.js              # 自动点火时序、stackThrottleEnvelope、hotStageIntensity、delugeIntensity、autoArmPose
│       ├── three/
│       │   ├── Simulator.js            # 每帧编排：轨迹 → 姿态/抖动 → 发射场 → 火焰 → 烟雾 → 灯光 → 相机 → 环境 → 热浪 → 后处理
│       │   ├── environment.js          # 天空图/海面 Shader/地球 Shader/大气壳/局部场景与淡入淡出/灯光/EnvMap
│       │   ├── rocket.js               # GLB 装配、材质收集与调优、33+6 火焰锚点、热分离光环、gimbal、材质空天响应
│       │   ├── tower.js                # 发射塔、滑车、筷子臂、发射台、水幕、灯杆等程序化几何
│       │   ├── flames.js               # 火焰 Shader、39 路火焰、热分离径向喷流、发光 Sprite
│       │   ├── smoke.js                # GPU 体积粒子（蒸汽/尘/水雾/白雾/烟柱/RCS）+ 火花（按 visualPose 定位）
│       │   ├── CameraDirector.js       # 6 手动视角 + 8 电影镜头 + OrbitControls + 过渡/抖动
│       │   ├── postfx.js               # RenderPass → HeatHaze → UnrealBloom → OutputPass
│       │   ├── materials.js            # 程序化 canvas 贴图（钢/瓦/混凝土/地形/沥青等）与材质
│       │   └── geometry.js             # V/TAU/clamp/lerp/smoothstep/easeInOut/mergeGeos/rng 等
│       └── ui/ui.js                    # 面板绑定、遥测刷新、发动机地图、时间轴、字幕、快捷键、抽屉
```

### 关键实现要点（继续开发时最常改的地方）
- **模拟时间流**：`main.js` 每帧 `simulator.update(dt)`（内部先 `sim.advance(dt)`），返回 `view` 给 `ui.update(view)`。所有视觉状态是 `(t, tSep, manual overrides)` 的纯函数；粒子出生参数在 `smoke.rebuild(trajectory, tSep, tSeco)` 中一次性生成，tSep 改变时重建。
- **弹道/姿态获取**：`Simulator.update()` 用 `tr = sim.trajectory.sample(t)` 取物理遥测（alt/dr/v），用 `vp = sim.trajectory.visualPose(t)` 取世界坐标与 rotZ（`shipPos/boostPos/shipRot/boostRot`），组装 `frame` 给 `CameraDirector`；`rocket.setPose(boostPos, boostQuat, shipPos, shipQuat)`。
- **`Trajectory` 常量**（`src/sim/trajectory.js`）：
  - `STACK_L = MISSION.stackOffset = 72.3`
  - `BOOSTER_COM = 35.0`
  - `VIS = { shipA0: 0.22, shipABoost: 12.0, shipTau: 3.6, gShip: 0.28, flip0: 3.4, flip1: 7.4, bb0: 7.8, bb1: 21.0, bbAccel: 4.8, gBoost: 0.0 }`（注意 `bbAccel` 字段已被 `bbAccelVis` 计算替代，实际缩放为 `1.42 * |v0vis| / BB_ENV_INTEGRAL`；`bbAccel` 保留作参考/未直接使用）。
  - `BB_ENV_INTEGRAL` 由 `bbEnvelopePhys` 积分得到（约 12.6 s）。
  - 阶段边界在 `config.js` 的 `getPhase`（sep 到 `tSep+7.6`，boostback 到 `tSep+21.4`），事件与快速跳转在 `getEvents` / `QUICK_JUMPS`。
- **海面 Shader**：`environment.js` 顶部 `OCEAN_FRAG`；纹理在 `_buildOcean()` 加载；每帧 `update()` 里 `oceanUniforms.uTime.value = simT`（不是 realT）。改海浪观感只调 `OCEAN_FRAG` 的层权重、`slope` 缩放或 `uDeep/uShallow/uSunColor`，不要重新引入程序化噪声/hash。
- **地球交接**：`Environment.update({simT, spaceK, camera, realT})` 的 `blend = smoothstep(430, 760, camH)`；`_applyLocalMode(mode)` 管理局部材质透明与 `uOpacity`；新增局部材质必须 `_registerLocal(mat)` 或克隆后注册，否则交叉淡出时不会同步。
- **构建**：新增二进制资产时必须：
  1. 放到 `vendor/...` 并在 `src/assets.js` 的 `ASSET_URLS` / `preloadAssets` 中引用；
  2. 在 `tools/build.mjs` 的 `INLINE_ASSETS` 数组添加 `[相对路径, mime]`（顺序与引用检查，未引用会 warn）；
  3. 运行 `node tools/build.mjs`，把 `starship-launch-simulator.html` 拷贝到 `/Users/weixiongli/workspace/starship-launch-simulator.html`；
  4. 更新 `ASSET_ATTRIBUTION.md` / `README.md` 与截图（如需）。
- **调试入口**：`window.__sim = { sim, simulator, ui, ready }`、`window.__view`。
- **本地测试环境**（临时脚本曾用）：
  - Playwright 全局位于 `/opt/homebrew/lib/node_modules/`，chromium 启动参数：`--use-gl=angle --use-angle=metal --enable-webgl --ignore-gpu-blocklist`；
  - 启动服务：`cd starship-launch-simulator && node server.mjs 4173 . &`（当前已停止）；
  - 截取静态时刻：`sim.playing=false; sim.setCinematic(true); sim.seek(t)`，等待约 0.5–1.2 s（字幕切换动画 160 ms + 过渡）再截图。

---

## 4. 已知 Bug / 待解决问题 / 需要注意的坑

### 已修复但需防止回归（历史 Bug）
1. **海面闪烁（两次修复）**：第一版去掉了 hash 闪点但仍用程序化法线/噪声导致镜头运动仍闪；现版本已改为预滤波贴图 + 硬件 mipmap/各向异性过滤。**回归检查点**：不要改回 `vnoise`/`fbm` 采样海面，也不要把 `uNormal/uDetail` 的 anisotropy 调低；`ocean_normal.jpg` 必须保持 1024 且法线标准差约 0.24（现在 `x std 0.243 / y std 0.081`，方向偏横向涌浪，符合海岸构图；如需更碎浪可改 `make_ocean_assets.mjs` 的 `addBand` 方向和强度后重新生成）。
2. **地球紫色罩 / 过曝**：大气壳曾用 R+4200 把相机包在壳内导致整屏淡紫；必须是 `R + 420`。云层阈值太松导致整体像阴天，已收紧为 `smoothstep(0.24,0.84,...)*0.86`。
3. **分离瞬间星舰瞬移/穿模**：历史 Bug 是把堆叠时 `shipPos = boostPos + L·u0` 与分离后 `visualBase(ship)` 直接拼接；现由 `visualPose` 统一保证连续。**检查点**：若修改 `Trajectory.rebuild` 或 `Simulator`，确认 tSep 前后 0.05 s 步进 `maxStep` < ~5.5 m，minGap ≥ 72 m。
4. **分离后烟柱/RCS/火花锚点错位**：`smoke.js` 必须继续使用 `visualPose(t)` 而非 `visualBase`。
5. **助推器绕底部旋转的甩动**：必须保持绕质心（`BOOSTER_COM=35`）反推 base 位置，不要直接旋转 base。
6. **分离时刻可配置的一致性**：`bbPhys` / `bbAccelVis` 依赖 `seed.v` / `|v0vis|` 动态缩放，tSep=85/100/125 已验证；若改 `VIS` 参数或 `BB_ENV_INTEGRAL` 形状，需重新跑三档校验（`/tmp` 的 check3 脚本思路：sample 0.05 s 步进检查 maxStep、minGap、终点 y>0）。
7. **构建脚本 `$&` 注入**：`tools/build.mjs` 中 CSS/JS 替换必须使用函数替换 `() => ...`，不要改回字符串模板替换，否则 JS 内的 `$&` 会破坏产物。
8. **GLB 资产加载失败**：`Simulator` 构造时若 `!assets.models` 会抛 `Vehicle assets missing`；单文件必须保留 11/11 内联（构建日志有 `inlined 11/11 binary assets`）。

### 已修复（2026-12-14 追加）
- **上升段地面/海面 z-fighting 闪烁**：相机随火箭升空后（约 T+10–40s），低处看到的浅色海面层会间歇性盖住棕色海岸/滩涂并在相邻帧来回翻转（用户描述“闪一层白色的”）。根因是 `near=0.5 / far=150000` 下 24 位深度缓冲在 1–10 km 距离精度不足（约 0.5 m 量级），与海面 y=-0.55 和沙地 y=0.05–0.15 的层间距离同量级。修复：`oceanMat` 加 `polygonOffset(4, 8)` 并把海面降到 y=-1.0；`terrainMat` 推后 `polygonOffset(1,2)`；滩涂 `(-1,-2)`、碎石环 `(-1,-2)`、道路/混凝土场坪 `(-2,-4)` 拉前，保证共面叠层深度排序确定。扫描 T+8→+52 帧间二阶差分，除镜头切换过渡（7.5–8.5s）外无 >1500 像素的闪烁尖峰。

### 仍存在的已知现象 / 限制（非阻塞）
- **分离后物理遥测与视觉轨迹是两套演示级模型**：视觉局部模型经过艺术缩放（加速约 1–12 m/s²、助推器视觉返航冲量按视觉速度缩放），物理表是合成高加速度返航（`bbPhys ≈ 176 m/s²` 量级，非真实 3 台猛禽推力）；两者在方向上一致（都减速掉头/下降）但具体数值不一一对应。README 与 `trajectory.js` 注释已标注为演示模拟。
- **早分离配置下助推器贴地钳制**：已由 1.3 的返场/捕获轨迹取代（tSep+102 落台被筷子夹住），不再有 `tipY < 1.5` 海面钳制。
- **热分离镜头后段（tSep+18~22 s）火箭在画面中很小**：相机随 sepD 拉远（`dist ≈ 235 + 1.18*sepD`，t=121 时 dist ≈ 1675 m），是“保证两者同框”的折中；若想更有冲击力，可缩短 shot 7 到 `tSep+16` 并把后半段独立成“返航追踪”镜头（会改变 8 镜头编号/UI 字幕逻辑）。
- **手动「火箭跟随」追踪助推器时镜头随助推器姿态翻转**：`poseChase` 的偏移向量乘以 `booster.quat`，翻转 180° 后视角会随姿态改变，但仍能看清（已验证 bt_109/bt_135 截图）；若需要更稳定可在返航段改用世界朝上偏移。
- **低画质档位截图会错过过渡**：切换画质/视角瞬间有约 1 s 的镜头过渡，立即截图可能拍到空天；不是渲染 Bug，测试时等待 0.5–1.2 s。UI 字幕在 seek 后约 0.3 s 内淡入淡出，拍文档图需等 0.8–1.2 s（04-hotstaging 曾因此重拍）。
- **海平线存在一条较亮的细边**：是海面雾色与天空地平线渐变的交界（相机移动时随视差移动，非闪烁）；如果介意可统一 `uFogColor` 与天空 horizon 渐变或加一层地平线雾带。
- **RCS 冷气粒子较淡小**：40 个 1.5–10 m 粒子在远景镜头里只有少量可见白点；属于写实取舍，可调大 `size0/size1/alpha` 或数量。
- **`VIS.bbAccel` 字段**：在 `trajectory.js` 的 `VIS` 对象里保留但未使用（实际用 `bbAccelVis`），建议后续清理或改名为注释，避免误导。
- **README 性能数字**：60 fps 数据是上一版（无新增贴图/同一场景复杂度）测得，最新 13.1 MB 版本未复测；`README` 也提到约 13 MB，实际 12.8 MB（13,439,476 B），描述可接受。
- **`.omc/`、`vendor/fonts/.omc` 等工具目录**：属于 Claude/OMC 运行痕迹，不是产品内容，可忽略/清理但不要误删源码。
- **`index.html` 仍引用 `./src/main.js` 与 import map**（模块版），单文件版由构建脚本替换；不要手动把单文件产物当作源码编辑。

---

## 5. 下一步开发计划（建议优先级）

### P0 — 回归与验收（接手后先做）
1. 启动 dev server 并跑一遍手动/脚本验收：分离开关 85/100/125、播放/倒放/变速、6 视角 + 电影 8 镜头、目标切换、画质三档、截图导出；确认零 console error。
2. 复测 1440×900 DPR1/DPR2 三档帧率（`/tmp` 的 perf 脚本思路：等待预热后跑 5 s，统计 rAF/PerformanceObserver）。
3. 把临时 Playwright 脚本整理成仓库内 `tools/test/`（至少：ocean frame diff、trajectory continuity、UI interaction、standalone file smoke），加 `npm test`（可选，依赖全局 Playwright）。

### P1 — 视觉/资产增强
4. 如能接受新增资产体积：把 `reusable-assets` 的 `coast_line_01`/`coastal_cliff_01`/`coast_land_rocks_02` 用 Blender 转 glTF 接入海岸地形，替换程序化地形/沙滩条带（需更新 `ASSET_URLS`、`INLINE_ASSETS`、`ASSET_ATTRIBUTION.md`）。
5. 如需更真实海面：寻找/生成带泡沫与涌浪的真实海水法线/粗糙度贴图，替换 `tools/make_ocean_assets.mjs` 产物或新增一层，同时保持 mipmap/各向异性与远海压平策略，回归帧差分。
6. 用 Blender 重新导出拆分节点的 GLB（襟翼、栅格翼、发动机喷管），在 `rocket.js` 中增加关节引用与动画（襟翼/栅格翼展开随 tSep/tSeco 驱动），并更新 README 的“GLB 静态”说明与截图。

### P2 — 物理/镜头完善
7. 优化热分离/返航镜头：拆分 shot 7 为“热分离 & 翻转”与“返航点火”两段，或缩短 shot 7 时长并让相机在小间距时更贴近；同步 `CameraDirector.getCineShots`、UI `VIEW_TO_SHOT`、字幕 `SECO/boostback` 覆盖逻辑与文档。
8. 为 tSep=85 末尾的助推器增加简单的末端着陆减速/再入姿态过渡，或调整时间轴/视觉缩放避免贴地钳制外观；同时确保物理表与视觉表在末端都平滑。
9. 若需更强物理可信度：把物理 booster 表改为与视觉一致的激励（例如按真实 3 台猛禽推力曲线 + 质量变化积分更长时间），同时重新核对遥测与 `tSeco` 时长。

### P3 — 体验与工程化
10. 移动端/窄屏回归与触控操作优化（抽屉面板、触摸 OrbitControls、按钮尺寸）。
11. 可选音效（倒计时提示/发动机低频轰鸣，需可静音且不影响确定性时间轴）。
12. 清理 `VIS.bbAccel` 未使用字段；补充 JSDoc/注释；更新 README 性能实测数据。

---

## 6. 常用命令速查

```bash
cd /Users/weixiongli/workspace/starship-launch-simulator

# 开发服务器
node server.mjs 4173 .
# 浏览器打开 http://127.0.0.1:4173/

# 重新生成海面贴图（改波谱后）
node tools/make_ocean_assets.mjs
sips -s format jpeg -s formatOptions 88 vendor/ocean/ocean_normal.png --out vendor/ocean/ocean_normal.jpg
sips -s format jpeg -s formatOptions 85 vendor/ocean/ocean_detail.png --out vendor/ocean/ocean_detail.jpg
rm vendor/ocean/*.png

# 构建单文件（会输出 inlined 11/11 binary assets）
node tools/build.mjs
cp starship-launch-simulator.html /Users/weixiongli/workspace/starship-launch-simulator.html

# 校验三份产物一致
shasum starship-launch-simulator.html /Users/weixiongli/workspace/starship-launch-simulator.html dist/index.html

# 重新在默认浏览器打开
open /Users/weixiongli/workspace/starship-launch-simulator.html
```

### 关键资产来源索引
- 箭体 GLB：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starship/assets/models/`
- 地球 8K 源图：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/earth_8k/`
- 沙滩 PBR：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starbase_env/aerial_beach_01/`
- 热分离参考视频/模型：`.../reusable-assets/starship/clips_1080p/act5_hot_staging.mp4`、`.../starship/models/starship_hot_staging.blend`、`.../starship/scripts/render_starship_5tests_clips.py`（仅参考；浏览器不能直接加载 `.blend`）
