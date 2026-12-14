# PROJECT_CONTEXT · Starship Launch Simulator

> 新会话接手用上下文文档。最后更新：2026-12-15
> 项目目录：`/Users/weixiongli/workspace/starship-launch-simulator/`
> 单文件交付物：`/Users/weixiongli/workspace/starship-launch-simulator.html`（与工程内同名文件、`dist/index.html` 校验一致；当前 SHA-1 `c3a72bdf8d4ce27089d0f3772018713f44f41cec`，大小 13,449,681 B）
> GitHub（public）：`https://github.com/wantlvm-lab/starship-launch-simulator`（登录账号 **wantlvm-lab**；旧的 `wantlvm` 账号已不用，误推仓库已删除）

---

## 0. 项目一句话概述

基于 **Three.js r160 (WebGL 2)** 的非官方 3D 星舰（Starship + Super Heavy）发射模拟器，面向 SpaceX Starbase 发射场景。包含 3D 发射场、33+6 台猛禽发动机、可交互发射时间轴、电影运镜、任务控制中心 UI、可复用 GLB 箭体模型与 NASA 地球贴图。所有遥测与任务时序均为**模拟演示数据（SIM）**，非真实飞行遥测。

- 提案来源：`/Users/weixiongli/Downloads/SpaceX_Starship_ThreeJS_发射模拟器开发提案.docx`
- 可复用资产库：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/`（未复制 `.blend`，只复用 GLB、地球贴图、滩涂 PBR 贴图）
- 相关旧项目（不相关但同工作区）：`/Users/weixiongli/workspace/pelican-bike-3d.html`、`pelican-bike.html`（鹈鹕骑自行车动画，先前任务）

---

## 1. 已完成的功能

### 1.1 核心 3D 与箭体
- **高精度 GLB 箭体**：
  - `vendor/models/starship-v3-ship.glb`（约 5.9 万三角面，52.11 m）
  - `vendor/models/starship-v3-booster.glb`（约 12.7 万三角面，72.3 m）
  - 来源：`reusable-assets/starship/assets/models/`（uchusen-rockets，CC BY 4.0，见 `ASSET_ATTRIBUTION.md`）
  - 星舰模型绕 Y 旋转 180°，不锈钢/管线侧朝向主机位；GLB 按材质合并，每级 8 个网格。
  - 引擎火焰锚点（33 助推 + 6 星舰）运行时叠加在真实喷口位置；中心 3 台与星舰 SL 火焰锚点可随推力小幅摆动；热分离发光环为运行时叠加。
- **33 台猛禽 + 6 台星舰发动机**：
  - 助推器 3-10-20 环形布局（半径 0.76 / 2.42 / 4.22 m），每台独立点火时序（`src/config.js` 的 `BOOSTER_ENGINES`），点火顺序按环交错。
  - 星舰 3 SL（半径 0.82 m）+ 3 RVac（半径 2.46 m），分离前约 2 s 点火，SECO 前关机。
  - 自动时序：T−10 s 预启动蓝焰 → 中心 3、内环 10、外环 20 依次点火 → Max-Q 节流 → 热分离节流/关机 → 返航中心 3 台再点火（tSep+7.8~21.0 s）→ 着陆点火中心 3 台再点火（tSep+88~102.1 s）→ SECO。
  - 手动模式：点击 3-10-20 布局中任意发动机单独点火/关闭，支持全部点火/关闭、助推器 33/星舰 6 分组；手动覆盖只影响视觉与遥测计数，不改变弹道。
- **发射场**：146 m 格构发射塔、电梯井、导轨、塔顶桅杆、泛光灯、航空障碍灯；两条独立铰接筷子机械臂（自动/手动滑杆：左臂开合、右臂开合、滑车高度 64–100 m + 释放/捕获时序）；发射台（中空开口可仰视发动机、6 支腿、压紧夹具、导流板、19 m 喷水环 + 14 股动态水幕）、储罐区、厂房、掩体、道路、照明灯杆。
- **火焰系统**（`src/three/flames.js`）：39 路独立 GPU 火焰（外层包络 + 白热内芯、预混蓝焰区、马赫环、湍流、随推力伸长），预乘 Alpha 自定义混合保证遮挡正确；热分离：发光环 + 14 股径向燃气喷流 + 150 个 GPU 火花粒子；火焰泛光 Sprite、动态火焰点光源（带相机距离曝光补偿）、Heat-Haze 后处理 Shader。
- **烟雾/水汽**（`src/three/smoke.js`）：约 1040 个 GPU 解析式体积粒子（蒸汽、地面尘环、水幕水雾、LOX 排气白雾、上升烟柱、助推器翻转 RCS 冷气喷流、着陆尾焰水汽 80 粒、捕获地面尘环 60 粒）+ 实例化火花；全部按 `uSimT` 解析求值，支持暂停/倒放/跳转。

### 1.2 环境与地球
- **黄昏天空 Shader**：卷云、太阳、暮光渐变、随高度过渡到深空、3D 星场、大气辉光。
- **局部海面**（预滤波贴图版，防闪烁）：
  - `vendor/ocean/ocean_normal.jpg` + `ocean_detail.jpg`（`tools/make_ocean_assets.mjs` 离线生成的无缝周期性方向波谱贴图）。
  - 双尺度法线层 + 近景细波层 + 涌浪细节层，硬件 mipmap + 各向异性过滤；`uniform uTime` 由 `simT` 驱动缓慢滚动（**前 20 秒 T−30→T−10 锁定为 `Math.max(simT, -10)`，海面完全静止**）。
  - 远海法线压平 + 高光瓣随距离变宽 + `farK` 衰减；无程序化噪声/hash/`floor()` 闪烁项。
  - 海面平面 90 km×90 km，位置 `y = -1.0`。
  - **地面/海面分层防 z-fighting**：`oceanMat` `polygonOffset(4, 8)`；`terrainMat` `polygonOffset(1, 2)`；滩涂 `(-1,-2)`、碎石环 `(-1,-2)`、道路/场坪 `(-2,-4)`。解决升空段 1–10 km 距离浅色海面层与海岸/沙地深度翻转闪烁（用户所谓“闪一层白色的”）。
- **滩涂沙地**：复用 `reusable-assets/starbase_env/aerial_beach_01`（Poly Haven，CC0），压缩为 `vendor/coast/beach_diffuse.jpg`（1024）、`beach_normal.jpg`（1024）、`beach_rough.jpg`（512），UV 22 m 平铺。
- **弧形地球球体 + 大气辉光**：
  - `vendor/earth/earth_day.jpg`（6144×3072）、`earth_clouds.jpg`（3072×1536）、`earth_night.jpg`（4096×2048）、`earth_spec.jpg`（2048×1024）。
  - 半径 115000 m，球心 `(0,-R,0)`；按 Boca Chica（25.96°N, 97.15°W）对齐。
  - 自定义 `EARTH_FRAG`：昼/夜过渡、云层漂移、城市灯光、太阳耀斑、大气边缘散射、暖色晨昏线、3D value-noise 微细节。
  - 大气壳：`SphereGeometry(R+420)` BackSide 加色混合（必须是 R+420，不能回到 R+4200）。
  - 地球使用单独 `earthSunDir=(-0.30,0.72,-0.62)`（“午后太阳”），与地面夕阳方向不同（README 已标注）。
- **局部 ↔ 地球交接**：按相机高度 `smoothstep(430, 760, camera.position.y)` 分三态（0 局部不透明、1 交叉淡出、2 隐藏局部显示地球）；所有局部材质注册进 `localMats`；新增局部材质必须 `_registerLocal`。

### 1.3 热分离、助推器返航 / 回收（2026-12-14 完成，2026-12-15 验证）
- **前 20 秒静态开场**：`poseEstablish` 固定机位 `(92,28,150)` → target `(0,79,0)` fov 45；`establish` 镜头 `shake:0` 且结束于 T−10；shot 2 `tower` 从 T−10 开始 blend 1.8 s。`oceanUniforms.uTime = Math.max(simT, -10)`。
- **连续分离**：分离点视觉世界坐标与堆叠状态严格连续，星舰从助推器顶部沿自身轴线加速脱离，无位置跳变/穿模。
- **视觉轨迹**（`src/sim/trajectory.js` 的 `visTable`，世界米、1:1 近场尺度，纯函数）：
  - 初始锚点：分离时刻视觉位置 `P0`、速度（stack 表末两帧差分）、姿态 `gamma0`；星舰 base 在 `P0 + L·u0`（L=72.3 m）。
  - 星舰：沿姿态方向推力加速（`shipA0=0.22`、`shipABoost=12.0`、`shipTau=3.6`、`gShip=0.28`），姿态跟踪速度方向。
  - 助推器：以质心（`BOOSTER_COM=35 m`）跟踪：
    - 3.4–7.4 s：`smootherstep` 绕 Z 旋转 180°（RCS 翻转），无主推力；RCS 粒子由 `smoke.js` 按 `visualPose(birth)` 生成（40 个）。
    - 7.8–21.0 s：中心 3 台返航点火（`bbEnvelopePhys`），推力沿箭体 +Y（翻转后指向 −u0），视觉冲量 `bbAccelVis = 1.42 * |v0vis| / BB_ENV_INTEGRAL`。
    - **21 → 86 s 返场**（`boosterReturnState()`）：Hermite 从返航末状态平滑飞回发射塔上方 `boosterApproachY=160 m`；姿态 `smootherstep(24, 80, tau)` 从 `phi0+π` 转回竖直 `rot=2π`（发动机朝下）；末速度 `(0, -vApp)`。
    - **86 → 102 s 着陆下降**：竖直下降，base y `160→18`，`baseY = 18 + 142*(1-u)^2`，`vApp = 17.75 m/s`；rot=2π，x=0。
    - **≥102 s 捕获**：固定 base `(0, 18, 0)`、rot=2π、速度 0（被筷子夹住，位于发射台上方原位）。
  - `visualPose(t)` 处理 t ≤ tSep 的堆叠状态与 t > tSep 的 `visTable` 插值。
- **物理遥测表**：
  - stack 表解析积分；ship 表从共享 sep 状态连续起步。
  - booster 表：0–21 s 滑行 + 返航推力（`bbPhys = 1.015 * seed.v / BB_ENV_INTEGRAL`）→ 21–102 s 用 Hermite 从 bb 末状态回到 `dr=0 / alt=0`（102 s），速度归零；≥102 s 归零（演示级轨迹；速度峰值较大，属演示时间压缩，README 已说明为 SIM）。
- **时序/阶段同步**（`src/config.js`、`src/sim/engines.js`）：
  - 阶段：`hotstage` < tSep；`sep` tSep → +7.6；`boostback` tSep+7.6 → +21.4；其后 `ship` → `seco` → `coast`（尚未给 catch 单独加 phase；事件/字幕已有）。
  - 返航再点火：中心 3 台 `bbStart=tSep+7.8+ringIndex*0.08`，ramp 0.55 s，截止 `tSep+20.3→+21.0`，电平 0.92。
  - 着陆点火：中心 3 台 `lbStart=tSep+88+ringIndex*0.06`，ramp 0.55 s，截止 `tSep+101.3→+102.1`，电平 0.92；`out.boostback` 取 bbMax/lbMax 最大值（供 gimbal）。
  - 热分离径向喷流窗口：`tSep−2.05` 升，`tSep+0.40→+1.10` 降。
  - 机械臂自动姿态 `autoArmPose(t, tSep)`：发射释放/上升同前；返场期间 `tSep+68~84` 滑车降到 **72 m**（夹在栅格翼下方筒段，不是 84 m 栅格翼高度），保持张开；`tCatch=tSep+102` 前 1 s 到后 1.2 s 闭合（`smootherstep(tCatch-1.0, tCatch+1.2, t)`）至 open=0（HOLD）。
  - 事件标记：`landing` (`tSep+88`) / `catch` (`tSep+102`)；快捷跳转新增「助推器回收」(`tSep+86`)。
  - 关键配置常量在 `MISSION`：`boosterApproachDt=86`、`boosterLandingBurnDt=88`、`boosterCatchDt=102`、`boosterApproachY=160`。
- **摄像机**（`CameraDirector.js`）：
  - `poseStagingCine`：`dist = max(340, 235 + 1.18*sepD)`，fov 40，保持翻转与返航同框；镜头 7 字幕 t ≥ tSep+7.6 切为返航点火。
  - 新增 shot 9 `catch`：start = tSep+88，**blend 0 硬切**，`poseCatchCine`（距塔约 206→170 m 缓慢推镜，az 微漂移，捕获后继续轻推/环绕），`shake 0.16`；shot 8 `ship` 结束于 tSep+88。
  - `Simulator.update` 中 `catchShot` 时 `focusAlt` 用助推器物理高度，`spaceK` 直接取地面昏暗值（硬切，无空天过渡）；其余跟随 `sim.target`。
- **烟雾/火花锚点**：`smoke.js` 全部使用 `trajectory.visualPose(t)`；新增着陆/捕获粒子。
- **UI/字幕**：捕获前「助推器返场 · 着陆点火 / BOOSTER RETURN · LANDING BURN」，捕获后「筷子捕获 · 回收成功 / CHOPSTICK CATCH」；英文模式下用对应 `capEn`。

### 1.4 时间轴、运镜与 UI
- **界面语言**（`src/i18n.js`）：按浏览器语言自动切换——
  - 浏览器主语言以 `zh` 开头 → 中文界面（原样）；
  - 英文 **以及其他所有非中文语言** → 默认整页英文；
  - `?lang=en` / `?lang=zh` 可强制指定；`document.documentElement.lang` 与 `document.title` 同步。
  - 静态 HTML 由 `applyStaticI18n()`（`main.js` 顶部调用）用 `TEXT_MAP` / `ATTR_MAP` 替换文本与 aria/title，并隐藏翻译后重复的副标题（`.panel-titles span`/`.sec-title em`/`label em` 等）；`.phase-en`、`.cap-en` 在英文模式隐藏，主行直接显示英文。
  - 动态文案统一用 `loc(zh, en)`（import 自 `i18n.js`；不要命名为 `t`，UI 内有大量局部 `const t = sim.t` 会遮蔽）。
  - `config.js` 的 `QUALITIES` 增 `en`；发动机 `ringEn/kindEn`；`QUICK_JUMPS` 增 `en`；phase/event/CameraDirector 已有 `en`。
- 统一模拟时间 T−30 → T+240，`Simulation` 单状态源；支持播放/暂停/重置/倒放/**0.25× / 0.5× / 1× / 2× / 5× / 7× / 10×**/时间轴拖动/事件标记点击/6 个章节快速跳转。
- 级间分离时刻 85–125 s 可配置（滑块），联动轨迹重建、事件标记、tSeco、分段粒子与运镜时序。
- 6 种手动视角 + **9 镜头**电影运镜（establish / tower / engines / liftoff / ascent / high / staging / ship / catch）+ 追踪目标 + 自由观察 OrbitControls（双击退出）。
- 任务控制中心 UI：左面板（播放控制、时间轴、倍速、分离参数、摄像机、追踪目标、截图），右面板（遥测、3-10-20 发动机图、火焰/烟雾滑杆、筷子臂手动控制），顶栏时钟/SIM/画质；窄屏抽屉。
- 保存 3D 视口 PNG、启动页进度（11 项资产）、字体 Chakra Petch + JetBrains Mono、画质三档 HIGH/MED/LOW。

### 1.5 构建、文档与仓库
- 模块化开发：原生 ES Modules + import map，`node server.mjs 4173 .`；无 npm 运行时依赖。
- 单文件构建 `tools/build.mjs`（esbuild IIFE + CSS/字体内联 + 11 个二进制资产 base64 内联）。
  - 产物 `starship-launch-simulator.html`（13,449,681 B；SHA-1 `c3a72bdf8d4ce27089d0f3772018713f44f41cec`，与 `dist/index.html` 及工作区根目录副本一致）。
- 文档：`README.md`（中文）、`README.en.md`（英文，完整翻译）、`ASSET_ATTRIBUTION.md`；顶部有语言互链。**改功能/操作/时间轴后需同步两份 README 与 ASSET_ATTRIBUTION（如需）**。`docs/screenshots/01…06.png` 是 2026-12-14 23:24 拍摄（早于筷子捕获镜头加入；如需更新可重拍，未包含 catch 截图）。
- Git：本地已 `git init -b main`，remote `origin = https://github.com/wantlvm-lab/starship-launch-simulator.git`；仓库为 **public**。提交历史：
  - `0288806` 初始完整工程 + 单文件
  - `ec2883a` 英文 README + 语言链接（之后的 PROJECT_CONTEXT 更新可能再追加 commit）
- 不要使用 `wantlvm` GitHub 账号（用户已弃用）；误建的 `wantlvm/starship-launch-simulator` 已删除。

### 1.6 已验证项（最后一次测试记录，2026-12-14/15）
- 开发服务器与单文件 `file://` 加载正常，控制台零 error/warning。
- 热分离/返场/捕获连续性：tSep=85/100/125 采样 0.05 s，`maxStep` 4.27–5.07 m、最小 base 间距 72.30 m、无跳变/穿模；三档均能在 `tSep+102` 落台 `(0,18,0)`，滑车 72 m、筷子臂闭合；物理 booster 末尾 alt/dr/v=0。
- 前 20 秒：T−30/−25/−20/−15/−10 相机位置严格 `[92,28,150]`、海面 `uTime=-10`（完全静止）。
- z-fighting 闪烁：修复前 t≈15.42 单帧 33,987 个闪烁像素；修复后同点 ~1,700（火焰自身噪点），扫描 T+8→+52 与 T+52→+98 除镜头切换过渡（7.5–8.5、50–51.6、92.5–92.9 s）外无 >1500 像素尖峰。
- 多语言：Chromium `locale=en-US` 下 `body.innerText` CJK 计数 0、`lang=en`、标题正确；`zh-CN` 下保持中文；单文件 `file://` 英文模式同样无 CJK、零报错。
- 速度条：七个按钮 `0.25× 0.5× 1× 2× 5× 7× 10×`。
- 画质/视角/倒放/截图/手动发动机/筷子臂等此前已验证；最新 13.4 MB 版本未重新跑完整 perf 与移动端。
- 测试注意：用 Playwright `page.screenshot()` 或渲染后同帧 `canvas` 拷贝；不要跨 rAF 读 canvas（会偶发读到上一帧导致假闪烁）。临时脚本都在 `/tmp/*.mjs`（可能被系统清理）。

---

## 2. 尚未完成的功能 / 明确未做项

1. **GLB 箭体关节动画**：GLB 按材质合并，襟翼、栅格翼、发动机喷管是静态网格；目前只有火焰锚点摆动与助推器整体翻转/返场旋转，没有独立关节动画。需 Blender 拆分节点重导 glTF。
2. ~~助推器着陆点火/回收~~：已完成（返场 → 着陆点火 → 筷子捕获，tSep+102；夹持位置 72 m 在栅格翼下方）；仍未模拟着陆腿/海上溅落。
3. **真实轨道力学**：弹道/遥测为解析演示级模型，非轨道传播器；分离后物理表为 Hermite 合成轨迹，速度峰值偏大但属时间压缩演示。
4. **专用海洋/海水素材**：`reusable-assets` 没有专门海水贴图；现用离线生成贴图；如后续补入可替换 `vendor/ocean/*` 并更新 `INLINE_ASSETS`。
5. **更多资产库环境物**：`coast_line_01`、`coastal_cliff_01`、`coast_land_rocks_02`、`blenderkit` 建筑、`polyhaven_aaa` 材质等未接入。
6. **截图/导出**：截图只导出 3D 视口（不含 UI）；无视频导出。
7. **正式自动化测试套件**：仓库内没有 test 目录；验证均用 `/tmp` 临时 Playwright 脚本。建议将 continuity / flicker / i18n / catch / standalone smoke 整理进 `tools/test/`。
8. **性能复测与移动端适配**：最新 13.4 MB 版本未复测帧率；窄屏抽屉 CSS 未回归。
9. **声音**：无音频/发动机声效。
10. **多语言**：已实现自动中/英文（非中文默认英文）+ `?lang=` 参数；尚无 UI 内手动语言切换按钮，也未做第三种语言；中文 README 与英文 README 需手动同步。
11. **手动模式弹道耦合**：手动发动机不影响弹道（设计取舍，README 已说明）。
12. **文档截图**：`docs/screenshots` 还是加入 catch 镜头与英文 UI 之前拍的 6 张；未包含 booster catch 截图。

---

## 3. 当前项目架构与文件目录

```
/Users/weixiongli/workspace/
├── starship-launch-simulator.html      # ★ 自包含单文件交付物（13,449,681 B）
├── starship-launch-simulator/          # 工程目录（git repo，origin=wantlvm-lab）
│   ├── PROJECT_CONTEXT.md              # 本文件
│   ├── README.md                       # 中文使用说明 / 功能 / 验收 / 资产署名
│   ├── README.en.md                    # 英文 README（完整翻译）
│   ├── ASSET_ATTRIBUTION.md            # 第三方资产署名与许可
│   ├── starship-launch-simulator.html  # 单文件构建产物
│   ├── dist/index.html                 # 单文件副本（校验一致）
│   ├── index.html                      # 模块化入口（import map → vendor/three.module.js）
│   ├── server.mjs                      # 零依赖静态服务器（默认 4173）
│   ├── package.json                    # scripts: start/dev/build
│   ├── docs/screenshots/01…06.png      # 6 张 1440×900 预览截图（早于 catch/i18n）
│   ├── tools/{build.mjs, make_ocean_assets.mjs, bin/esbuild}
│   ├── vendor/{three.module.js, addons/, models/, earth/, ocean/, coast/, fonts/}
│   └── src/
│       ├── main.js                     # 启动流程、applyStaticI18n()、preloadAssets、主循环
│       ├── assets.js                   # ASSET_URLS + preloadAssets（11 项）
│       ├── config.js                   # MISSION（含 boosterApproachDt/LandingBurnDt/CatchDt/ApproachY）、SPEEDS(含7/10)、CAMERA_VIEWS、QUALITIES(en)、发动机定义(ringEn/kindEn)、getPhase、getEvents、QUICK_JUMPS(en)
│       ├── i18n.js                     # 语言检测 (LANG/IS_EN/loc) + applyStaticI18n()
│       ├── styles.css                  # UI 样式（含窄屏抽屉）
│       ├── sim/
│       │   ├── simulation.js           # 唯一状态源：时间/播放/参数/视角/手动覆盖
│       │   ├── trajectory.js           # stack/ship/booster 物理表 + visTable（含 Hermite 返场/catch boosterReturnState）+ visualPose(t) + visualBase/spaceFactor
│       │   └── engines.js              # 自动点火时序（含 boostback + landing burn）、stackThrottleEnvelope、hotStageIntensity、delugeIntensity、autoArmPose(t,tSep)
│       ├── three/
│       │   ├── Simulator.js            # 每帧编排；catchShot 的 focusAlt/spaceK 逻辑；autoArmPose(t,tSep)
│       │   ├── environment.js          # 天空/海面(polygonOffset+uTime冻结)/地球/大气壳/局部淡入淡出/灯光/EnvMap
│       │   ├── rocket.js               # GLB 装配、材质、33+6 火焰锚点、热分离光环、gimbal
│       │   ├── tower.js                # 塔/滑车/筷子臂/发射台/水幕/灯杆
│       │   ├── flames.js               # 火焰 Shader、39 路火焰、热分离喷流、发光 Sprite
│       │   ├── smoke.js                # GPU 体积粒子（含 RCS、landing 尾焰水汽、catch 尘环）+ 火花
│       │   ├── CameraDirector.js       # 6 手动视角 + 9 电影镜头（含 shot 9 catch）+ OrbitControls
│       │   ├── postfx.js               # RenderPass → HeatHaze → UnrealBloom → OutputPass
│       │   ├── materials.js            # 程序化 canvas 贴图与材质
│       │   └── geometry.js             # 几何工具函数
│       └── ui/ui.js                    # 面板绑定、遥测、发动机地图、时间轴、字幕、快捷键、抽屉、i18n 动态文案
```

### 关键实现要点（继续开发时最常改的地方）
- **模拟时间流**：`main.js` 每帧 `simulator.update(dt)`（内部先 `sim.advance(dt)`），返回 `view` 给 `ui.update(view)`；视觉状态是 `(t, tSep, manual overrides)` 纯函数；粒子出生参数在 `smoke.rebuild(trajectory, tSep, tSeco)` 一次性生成，tSep 改变时重建。
- **弹道/姿态**：`Simulator.update()` 用 `tr = sim.trajectory.sample(t)` 取物理遥测，用 `vp = sim.trajectory.visualPose(t)` 取世界坐标与 rotZ；`rocket.setPose(boostPos, boostQuat, shipPos, shipQuat)`。
- **`Trajectory` 常量**：`STACK_L = MISSION.stackOffset = 72.3`；`BOOSTER_COM = 35.0`；`VIS = { shipA0: 0.22, shipABoost: 12.0, shipTau: 3.6, gShip: 0.28, flip0: 3.4, flip1: 7.4, bb0: 7.8, bb1: 21.0, bbAccel: 4.8, gBoost: 0.0 }`（`bbAccel` 未实际使用，实际用 `bbAccelVis`，清理可选）；`BB_ENV_INTEGRAL` 由 `bbEnvelopePhys` 积分；返场常量在 `MISSION`。
- **返场/捕获**：`boosterReturnState(tau, retState)`（`trajectory.js`）内部 Hermite，阶段划分：21–86 返场（含 24–80 转正 rot 2π），86–102 垂直下降（`baseY = 18 + 142*(1-u)^2`），≥102 固定 `(0,18,0)`。改这些参数需回归 tSep 85/100/125 的 maxStep/minGap/捕获位置。`autoArmPose(t, tSep)` 与 `engines.js` 着陆点火窗口需同步 `tCatch`。
- **海面 Shader**：`environment.js` 的 `OCEAN_FRAG`；`oceanUniforms.uTime.value = Math.max(simT, -10)`；`oceanMat.polygonOffset(4,8)`、海面 `y=-1.0`；地面层 polygonOffset 如 1.2 所述，改高度/材质时保持分层顺序，避免 z-fighting 回归。
- **地球交接**：`Environment.update({simT, spaceK, camera, realT})` 的 `blend = smoothstep(430, 760, camH)`；新增局部材质必须 `_registerLocal(mat)`。`Simulator` 中 `catchShot` 时 `focusAlt = tr.booster.alt`、`spaceK = spaceFactor(boostAlt)`，否则用 ship/target。
- **镜头**：`CameraDirector.getCineShots(tSep)` 定义 9 shot；`poseEstablish` 静态；shot 9 `catch` 硬切（blend 0）从 `tSep+88` 起。UI `VIEW_TO_SHOT` 含 `catch:'wide'`；字幕覆盖逻辑在 `ui.js`。
- **i18n**：静态文本在 `src/i18n.js` 的 `TEXT_MAP`/`ATTR_MAP`；新增静态中文需加进字典；动态文本用 `loc(zh,en)`；隐藏重复规则会自动隐藏翻译后与同级文本相同的副标题，但如果新增结构导致英文重复/溢出需检查（如已把「自动时序/手动点火/手动控制」英文缩短为 Auto/Manual，把「猛禽发动机」映射为空保留 count chip）。
- **构建**：新增二进制资产时：放到 `vendor/...` → `src/assets.js` 引用 → `tools/build.mjs` 的 `INLINE_ASSETS` 添加 → `node tools/build.mjs` → 拷贝到 `/Users/weixiongli/workspace/starship-launch-simulator.html` → 同步更新 `README.md`、`README.en.md`、`ASSET_ATTRIBUTION.md`、截图（如需）→ commit & push。
- **调试入口**：`window.__sim = { sim, simulator, ui, ready }`、`window.__view`。
- **本地测试环境**：Playwright 全局 `/opt/homebrew/lib/node_modules/`；chromium 启动参数 `--use-gl=angle --use-angle=metal --enable-webgl --ignore-gpu-blocklist`；`locale` 在 `browser.newContext({ locale: 'en-US' })` 指定测试语言；服务：`node server.mjs 4173 . &`（当前停止）。

---

## 4. 已知 Bug / 待解决问题 / 需要注意的坑

### 已修复但需防止回归（历史 Bug）
1. **海面纹理闪烁（两次修复）**：现为预滤波贴图 + mipmap/各向异性过滤；不要改回 `vnoise`/`fbm` 海面，不要调低 anisotropy；`ocean_normal.jpg` 保持 1024 / 法线 std≈0.24。
2. **地球紫色罩 / 过曝**：大气壳必须 `R+420`；云层阈值 `smoothstep(0.24,0.84,...)*0.86`。
3. **分离瞬间星舰瞬移/穿模**：现由 `visualPose` 连续保证；回归检查 tSep 前后 0.05 s `maxStep` < ~5.5 m、`minGap ≥ 72 m`（当前实测 72.30 m）。
4. **分离后烟柱/RCS/火花锚点错位**：`smoke.js` 必须继续用 `visualPose(t)`。
5. **助推器绕底部旋转甩动**：必须绕质心（`BOOSTER_COM=35`）反推 base。
6. **分离时刻可配置一致性**：`bbPhys`/`bbAccelVis` 动态缩放；改 `VIS`/`BB_ENV_INTEGRAL`/返场常量需三档回归（85/100/125）。
7. **构建脚本 `$&` 注入**：`tools/build.mjs` 替换必须用函数 `() => ...`。
8. **GLB 资产加载失败**：单文件必须 11/11 内联。
9. **地面/海面 z-fighting 闪烁（2026-12-14 修复）**：用户报“星星往天上飞一定距离一直闪一层白色”。根因 `near=0.5/far=150000` 深度精度在 1–10 km 仅 ~0.5 m 量级，海面 y=-0.55 与沙地/场坪 0.05–0.15 同量级，相机升空后整片来回翻转。修复：海面 polygonOffset(4,8) 且 y=-1.0；地形 (1,2)；滩涂/碎石环 (-1,-2)；道路/场坪 (-2,-4)。**回归检查**：t≈15.4 s 单帧底部整条应无闪烁；扫描 T+8→+52 无 >1500 px 尖峰（除镜头切换）。
10. **开场镜头/海面“海平面上升”闪烁（2026-12-14 修复）**：shot 1 原 19.5s 下推镜头 + 海浪滚动让用户以为海面在上升/闪；现 `poseEstablish` 固定机位、`shake:0`、T−10 才切 shot 2；`oceanUniforms.uTime = Math.max(simT,-10)`。改开场镜头注意保持前 20s 静止（`establish` 结束 -10 与 `tower` 起点 -10 必须对齐，否则 getShotInfo 有缝隙）。
11. **捕获时夹在栅格翼上（2026-12-14 修复）**：栅格翼在 booster 局部 y≈65–66（base y=18 时世界 y≈83–84）；滑车捕获高度从 84 降到 72（夹在下方筒段），且 UI 滑车滑杆映射范围从 76–100 扩为 64–100（`simulation.js`、`Simulator.js`、`ui.js`、`index.html` 四处的 64/36 需一致）。
12. **捕获镜头切回地面光照**：`Simulator` 必须在 `catchShot` 时用 booster alt 计算 `spaceK`，否则地面会按 ship 高度渲染成太空黑夜；shot 9 为硬切，不要随意加 blend（曾试 1.4 s 导致相机穿过空天）。
13. **i18n 变量遮蔽**：`ui.js` 里 helper 必须叫 `loc`，不能用 `t`（`const t = sim.t` 会遮蔽）。

### 仍存在的已知现象 / 限制（非阻塞）
- **分离后物理遥测与视觉轨迹是两套演示级模型**：视觉近场模型经过艺术缩放；物理表是合成返航/Hermite 轨迹，方向一致、数值不一一对应；README/trajectory 注释已标 SIM。
- **物理 booster 返场速度峰值偏大**（tSep=125 时 Hermite 峰值约 3.5 km/s）：时间轴压缩所致；如介意可降低峰值（梯形速度剖面）或调整时间轴。
- **热分离镜头后段火箭很小**（`dist ≈ 235 + 1.18*sepD`，t=121 约 1675 m）；可拆 shot 7，会改镜头编号/字幕（注意现在是 9 镜头）。
- **手动「火箭跟随」追踪助推器时镜头随姿态翻转**：`poseChase` 偏移乘了 booster quat；可改世界朝上偏移。
- **低画质/视角切换后约 1 s 过渡**：立即截图可能拍到空天；UI 字幕 160ms 淡入淡出，拍文档图等 0.8–1.2 s。
- **海平线细亮边**：海面雾色与天空地平线交界；可统一 `uFogColor` 或加雾带。
- **RCS 粒子淡小**：40 个 1.5–10 m 粒子远景少量可见。
- **`VIS.bbAccel` 未使用字段** 待清理；**README 性能数字**是旧版测得，最新 13.4 MB 未复测。
- **shot 9 catch 覆盖 SECO**：`tSeco = min(222, tSep+112)`；tSep=85 时 tSeco=197 在捕获(187)之后，tSep=125 时 tSeco=222 在捕获(227)之前，均落在 shot 9 内；字幕只看 shot 9 状态，phase 面板仍显示 seco 阶段，若要让字幕显示 SECO 可再改 `ui.js` caption 逻辑。
- **`docs/screenshots/` 未更新**（无 catch / 无英文界面截图）。
- **`.omc/` 等工具目录**不在 git（已 `.gitignore`），不要提交；不要手动编辑单文件产物（由源码构建）。

---

## 5. 下一步开发计划（建议优先级）

### P0 — 回归与验收
1. 跑一遍三档分离 85/100/125、9 镜头（含 catch）、6 视角、画质三档、倒放、7×/10×、中/英文界面、单文件；确认零 console error。
2. 复测 1440×900 DPR1/DPR2 帧率与移动端窄屏。
3. 把 `/tmp` 临时脚本整理成仓库内 `tools/test/`（trajectory continuity、flicker scan、i18n smoke、catch、standalone file smoke），可加 `npm test`。

### P1 — 视觉/资产增强
4. `reusable-assets` 的 `coast_line_01`/`coastal_cliff_01`/`coast_land_rocks_02` 用 Blender 转 glTF 接入海岸地形（更新 `ASSET_URLS`、`INLINE_ASSETS`、`ASSET_ATTRIBUTION.md`）。
5. 更真实海面（泡沫/涌浪贴图）并回归帧差分。
6. Blender 重导带节点的 GLB（襟翼/栅格翼/喷管）做关节动画。

### P2 — 物理/镜头完善
7. 优化热分离/返航/捕获镜头（拆分 shot 7、增加推进/追焦；同步 `getCineShots`、`VIEW_TO_SHOT`、字幕、中英文 README）。
8. 物理 booster 表改用更合理的梯形/真实推力剖面，降低返场速度峰值；重新核对遥测。
9. 增加 UI 内语言切换按钮（当前仅自动检测 + `?lang=`）；或支持更多语言。

### P3 — 体验与工程化
10. 移动端/触控优化；11. 可选音效；12. 清理 `VIS.bbAccel`、补 JSDoc、重拍截图（含 catch/英文 UI）、更新 README 性能数据。

---

## 6. 常用命令速查

```bash
cd /Users/weixiongli/workspace/starship-launch-simulator

# 开发服务器（当前已停止）
node server.mjs 4173 .
# 浏览器打开 http://127.0.0.1:4173/（英文可加 ?lang=en 或浏览器语言 en-US）

# 重新生成海面贴图（改波谱后）
node tools/make_ocean_assets.mjs
sips -s format jpeg -s formatOptions 88 vendor/ocean/ocean_normal.png --out vendor/ocean/ocean_normal.jpg
sips -s format jpeg -s formatOptions 85 vendor/ocean/ocean_detail.png --out vendor/ocean/ocean_detail.jpg
rm vendor/ocean/*.png

# 构建单文件（输出 inlined 11/11 binary assets）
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
- 沙滩 PBR：`/Users/weixiongli/Documents/Antigravity Workspace/reusable-assets/starbase_env/aerial_beach_01/`
- 热分离参考视频/模型：`.../reusable-assets/starship/clips_1080p/act5_hot_staging.mp4`、`.../starship/models/starship_hot_staging.blend`、`.../starship/scripts/render_starship_5tests_clips.py`（仅参考；浏览器不能直接加载 `.blend`）
