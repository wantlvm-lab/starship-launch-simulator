/* ============================================================================
 * Mission configuration — simulated profile (NOT real flight telemetry)
 * All times are simulation seconds relative to liftoff (T+0).
 * ========================================================================== */

export const MISSION = {
  tMin: -30,
  tMax: 240,
  tLiftoff: 0.45,
  defaultSep: 100,
  sepMin: 85,
  sepMax: 125,
  secoOffset: 112,
  secoLead: 18,            // tSeco = min(tMax - secoLead, tSep + secoOffset)

  // Booster recovery (timeline offsets after separation, seconds)
  boosterApproachDt: 86,     // booster upright over the pad, starts vertical descent (m)
  boosterLandingBurnDt: 88,  // centre 3 engines relight for the landing burn
  boosterCatchDt: 102,       // booster is caught by the chopsticks
  boosterApproachY: 160,     // visual world base height at the approach gate (m)

  // Visual world geometry (metres)
  holdY: 18.0,             // top of the launch mount = base of the rocket
  stackOffset: 72.3,       // ship engine-exit plane, in booster stack coordinates (matches GLB stack)
  towerX: -25.0,
  towerHeight: 146.0,

  // Visual altitude / downrange mapping from simulated km → world metres.
  // A cinematic (non-linear) mapping keeps the ascent readable in real time.
  visA: 180,
  visB: 8
};

export const SPEEDS = [0.25, 0.5, 1, 2, 5, 7, 10];

export const CAMERA_VIEWS = [
  { id: 'wide',    zh: '发射塔全景', en: 'PAD WIDE',       icon: 'tower' },
  { id: 'engines', zh: '底部仰视',   en: 'ENGINE BAY',     icon: 'engine' },
  { id: 'arms',    zh: '机械臂视角', en: 'CHOPSTICK CAM',  icon: 'arm' },
  { id: 'ground',  zh: '地面追踪',   en: 'GROUND TRACK',   icon: 'ground' },
  { id: 'chase',   zh: '火箭跟随',   en: 'VEHICLE CHASE',  icon: 'rocket' },
  { id: 'free',    zh: '自由观察',   en: 'FREE ORBIT',     icon: 'orbit' }
];

export const QUALITIES = [
  { id: 'high',   label: 'HIGH',   zh: '高', en: 'High' },
  { id: 'medium', label: 'MED',    zh: '中', en: 'Medium' },
  { id: 'low',    label: 'LOW',    zh: '低', en: 'Low' }
];

/* ---------------------------------------------------------------------------
 *  Engine layout — 33 Raptors on Super Heavy, 6 on Starship
 *  ring: 'center' (3) · 'mid' (10) · 'outer' (20)
 *  Positions are local to the rocket axis in metres (x, z); flame points down.
 * ------------------------------------------------------------------------- */
function spreadOrder(n) {
  const half = Math.ceil(n / 2);
  const order = [];
  for (let i = 0; i < half; i++) {
    order.push(i);
    if (i + half < n) order.push(i + half);
  }
  return order;
}

function buildBoosterEngines() {
  const list = [];
  const rings = [
    { ring: 'center', zh: '中心环', en: 'Center ring', count: 3,  radius: 0.76, start: 90,  step: 120, base: -3.02, dt: 0.10, ramp: 0.55, exitRadius: 0.53, nozzle: 0.56 },
    { ring: 'mid',    zh: '内环',   en: 'Inner ring', count: 10, radius: 2.42, start: 18,  step: 36,  base: -2.42, dt: 0.07, ramp: 0.55, exitRadius: 0.53, nozzle: 0.56 },
    { ring: 'outer',  zh: '外环',   en: 'Outer ring', count: 20, radius: 4.22, start: 9,   step: 18,  base: -1.55, dt: 0.06, ramp: 0.55, exitRadius: 0.53, nozzle: 0.56 }
  ];
  let id = 0;
  for (const def of rings) {
    const order = spreadOrder(def.count);
    for (let i = 0; i < def.count; i++) {
      const ang = (def.start + i * def.step) * Math.PI / 180;
      const rank = order.indexOf(i);
      id++;
      list.push({
        id, idx: id - 1, group: 'booster', name: `B-${String(id).padStart(2, '0')}`,
        ring: def.ring, ringZh: def.zh, ringEn: def.en, ringIndex: i,
        angle: ang, radius: def.radius,
        x: Math.cos(ang) * def.radius, z: Math.sin(ang) * def.radius,
        ignTime: def.base + rank * def.dt,      // absolute mission time (s)
        ramp: def.ramp,
        exitRadius: def.exitRadius, nozzleRadius: def.nozzle,
        isCenter: def.ring === 'center', isOuter: def.ring === 'outer'
      });
    }
  }
  return list;
}

function buildShipEngines() {
  const list = [];
  const defs = [
    { kind: 'SL',   zh: '海平面型', en: 'Sea-level', count: 3, radius: 0.82, start: 30, step: 120, base: -1.95, dt: 0.08, ramp: 0.55, exitRadius: 0.42, nozzle: 0.45 },
    { kind: 'RVac', zh: '真空型', en: 'Vacuum', count: 3, radius: 2.46, start: 60, step: 120, base: -1.65, dt: 0.08, ramp: 0.55, exitRadius: 0.70, nozzle: 0.90 }
  ];
  let id = 0;
  for (const def of defs) {
    for (let i = 0; i < def.count; i++) {
      const ang = (def.start + i * def.step) * Math.PI / 180;
      id++;
      list.push({
        id, idx: id - 1, group: 'ship', name: `S-${String(id).padStart(2, '0')}`,
        kind: def.kind, kindZh: def.zh, kindEn: def.en, ring: def.kind,
        angle: ang, radius: def.radius,
        x: Math.cos(ang) * def.radius, z: Math.sin(ang) * def.radius,
        ignOffset: def.base + i * def.dt,       // relative to separation time
        ramp: def.ramp,
        exitRadius: def.exitRadius, nozzleRadius: def.nozzle
      });
    }
  }
  return list;
}

export const BOOSTER_ENGINES = buildBoosterEngines();
export const SHIP_ENGINES = buildShipEngines();

/* ---------------------------------------------------------------------------
 *  Phases
 * ------------------------------------------------------------------------- */
export function getPhase(t, tSep, tSeco) {
  if (t < -10)      return { id: 'prelaunch', zh: '发射前准备', en: 'PRE-LAUNCH',        tone: 'cyan',   code: 'P-01' };
  if (t < -3)       return { id: 'countdown', zh: '终端倒计时', en: 'TERMINAL COUNT',    tone: 'cyan',   code: 'P-02' };
  if (t < 0)        return { id: 'ignition',  zh: '发动机点火', en: 'IGNITION SEQUENCE', tone: 'amber',  code: 'P-03' };
  if (t < 8)        return { id: 'liftoff',   zh: '升空',       en: 'LIFTOFF',           tone: 'amber',  code: 'P-04' };
  if (t < tSep - 2) return { id: 'ascent',    zh: '一级上升段', en: 'BOOSTER ASCENT',    tone: 'cyan',   code: 'P-05' };
  if (t < tSep)     return { id: 'hotstage',  zh: '热分离准备', en: 'HOT-STAGING',       tone: 'amber',  code: 'P-06' };
  if (t < tSep + 7.6) return { id: 'sep',     zh: '级间分离 · 翻转', en: 'STAGE SEP · BOOSTER FLIP', tone: 'amber', code: 'P-07' };
  if (t < tSep + 21.4) return { id: 'boostback', zh: '助推器返航点火', en: 'BOOSTBACK BURN', tone: 'violet', code: 'P-08' };
  if (t < tSeco - 0.7) return { id: 'ship',   zh: '二级上升',   en: 'SHIP ASCENT',       tone: 'cyan',   code: 'P-09' };
  if (t < tSeco + 4) return { id: 'seco',     zh: '二级关机',   en: 'SECO · CUTOFF',     tone: 'violet', code: 'P-10' };
  return { id: 'coast', zh: '滑行段', en: 'COAST', tone: 'violet', code: 'P-11' };
}

export function getEvents(tSep, tSeco) {
  return [
    { id: 'deluge',    t: -30,        zh: '水冷启动', en: 'DELUGE',    kind: 'marker' },
    { id: 'count',     t: -10,        zh: '倒计时',   en: 'COUNT',     kind: 'marker' },
    { id: 'ignition',  t: -3,         zh: '点火序列', en: 'IGNITION',  kind: 'major'  },
    { id: 'liftoff',   t: 0,          zh: '升空',     en: 'LIFTOFF',   kind: 'major'  },
    { id: 'climb',     t: 10,         zh: '持续爬升', en: 'CLIMB',     kind: 'marker' },
    { id: 'high',      t: 60,         zh: '高空飞行', en: 'HIGH ALT',  kind: 'marker' },
    { id: 'shipign',   t: tSep - 2,   zh: '二级点火', en: 'SHIP IGN',  kind: 'minor'  },
    { id: 'staging',   t: tSep,       zh: '级间分离', en: 'STAGING',   kind: 'major'  },
    { id: 'boostback', t: tSep + 7.8, zh: '返航点火', en: 'BOOSTBACK', kind: 'marker' },
    { id: 'landing',   t: tSep + MISSION.boosterLandingBurnDt, zh: '着陆点火', en: 'LANDING BURN', kind: 'minor' },
    { id: 'catch',     t: tSep + MISSION.boosterCatchDt, zh: '筷子捕获', en: 'CATCH', kind: 'major' },
    { id: 'seco',      t: tSeco,      zh: '二级关机', en: 'SECO',      kind: 'major'  }
  ];
}

export const QUICK_JUMPS = [
  { id: 'ignition', zh: 'T-3 点火',    en: 'T-3 IGNITE',   t: (tSep, tSeco) => -3.3 },
  { id: 'liftoff',  zh: 'T+0 升空',    en: 'T+0 LIFTOFF',  t: () => 0.5 },
  { id: 'high',     zh: 'T+60 高空',   en: 'T+60 HIGH',    t: () => 60 },
  { id: 'staging',  zh: '级间分离',     en: 'STAGING',      t: (tSep) => tSep - 0.4 },
  { id: 'ship',     zh: '二级飞行',     en: 'SHIP ASCENT',  t: (tSep) => tSep + 24 },
  { id: 'catch',    zh: '助推器回收',   en: 'BOOSTER CATCH', t: (tSep) => tSep + 86 }
];
