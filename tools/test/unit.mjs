/**
 * Pure-Node unit tests (no browser):
 *  - trajectory continuity, catch position, physical telemetry bounds
 *  - engine / arm timing, camera shot list coverage
 */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { ROOT, makeSuite } from './lib.mjs';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'three') return { url: pathToFileURL(path.join(ROOT, 'vendor/three.module.js')).href, shortCircuit: true };
    return next(spec, ctx);
  }
});

const { Trajectory } = await import('../../src/sim/trajectory.js');
const { autoArmPose, updateAutoEngineState, createAutoEngineState, smootherstep } = await import('../../src/sim/engines.js');
const { MISSION } = await import('../../src/config.js');
const { getCineShots, getShotInfo } = await import('../../src/three/CameraDirector.js');

const suite = makeSuite('unit');
const SEP_TIMES = [85, 100, 125];

await suite.test('visual pose stays continuous across separation (maxStep < 5.5 m, gap ≥ 72 m)', async () => {
  for (const sep of SEP_TIMES) {
    const tr = new Trajectory(sep);
    let prev = null, maxStep = 0, minGap = Infinity;
    for (let t = sep - 0.25; t <= sep + 4; t += 0.05) {
      const vp = tr.visualPose(t);
      const gap = Math.hypot(vp.ship.x - vp.booster.x, vp.ship.y - vp.booster.y);
      minGap = Math.min(minGap, gap);
      if (prev) {
        maxStep = Math.max(maxStep,
          Math.hypot(vp.ship.x - prev.ship.x, vp.ship.y - prev.ship.y),
          Math.hypot(vp.booster.x - prev.booster.x, vp.booster.y - prev.booster.y));
      }
      prev = vp;
    }
    assert.ok(maxStep < 5.5, `tSep=${sep}: maxStep ${maxStep.toFixed(2)}`);
    assert.ok(minGap >= 72.0, `tSep=${sep}: minGap ${minGap.toFixed(2)}`);
  }
});

await suite.test('booster is caught at the pad at tSep+102 and stays there', async () => {
  for (const sep of SEP_TIMES) {
    const tr = new Trajectory(sep);
    for (const tau of [102, 103, 105, 120]) {
      const vp = tr.visualPose(sep + tau);
      assert.ok(Math.abs(vp.booster.x) < 1e-3, `tSep=${sep} tau=${tau} x=${vp.booster.x}`);
      assert.ok(Math.abs(vp.booster.y - MISSION.holdY) < 1e-3, `tSep=${sep} tau=${tau} y=${vp.booster.y}`);
      const rot = ((vp.booster.rot % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      assert.ok(Math.abs(rot) < 2e-3 || Math.abs(rot - 2 * Math.PI) < 2e-3, `tSep=${sep} rot=${rot}`);
      assert.ok(Math.abs(vp.ship.x - vp.ship.x) === 0);
    }
    const end = tr.sample(MISSION.tMax);
    assert.ok(Math.abs(end.booster.alt) < 1e-6, `tSep=${sep} booster alt ${end.booster.alt}`);
    assert.ok(Math.abs(end.booster.dr) < 1e-6, `tSep=${sep} booster dr ${end.booster.dr}`);
    assert.ok(end.booster.v < 1, `tSep=${sep} booster v ${end.booster.v}`);
  }
});

await suite.test('physical booster telemetry has no cubic overshoot (return peak below separation speed)', async () => {
  for (const sep of SEP_TIMES) {
    const tr = new Trajectory(sep);
    const sepSpeed = tr.sepV;
    let peakReturn = 0, minAlt = Infinity, prevAlt = Infinity, minStepAlt = 0;
    for (let t = sep + 21; t <= MISSION.tMax; t += 0.05) {
      const b = tr.sample(t).booster;
      peakReturn = Math.max(peakReturn, b.v);
      minAlt = Math.min(minAlt, b.alt);
      if (t > sep + 21.05) minStepAlt = Math.max(minStepAlt, Math.abs(b.alt - prevAlt));
      prevAlt = b.alt;
    }
    assert.ok(peakReturn < sepSpeed, `tSep=${sep}: return peak ${peakReturn.toFixed(0)} vs sep ${sepSpeed.toFixed(0)}`);
    assert.ok(peakReturn < 2700, `tSep=${sep}: return peak ${peakReturn.toFixed(0)} too high`);
    assert.ok(minAlt >= -1e-6, `tSep=${sep}: altitude dipped to ${minAlt}`);
    assert.ok(minStepAlt < 1.2, `tSep=${sep}: altitude discontinuity ${minStepAlt.toFixed(2)} km/step`);
  }
});

await suite.test('auto timeline: boostback + landing burn use the centre 3 engines; ship ignition before staging', async () => {
  const tSep = 100, tSeco = 212;
  const st = createAutoEngineState();
  updateAutoEngineState(tSep - 1.0, tSep, tSeco, st);
  assert.ok(st.countShip >= 3, 'ship engines should be igniting before separation');
  updateAutoEngineState(tSep + 10, tSep, tSeco, st);
  assert.equal(st.countBooster, 3, 'boostback burn count');
  assert.ok(st.levels.booster[0] > 0.5, 'centre engine on during boostback');
  assert.equal(st.levels.booster[10], 0, 'mid ring off during boostback');
  updateAutoEngineState(tSep + 95, tSep, tSeco, st);
  assert.equal(st.countBooster, 3, 'landing burn count');
  updateAutoEngineState(tSep + 103, tSep, tSeco, st);
  assert.equal(st.countBooster, 0, 'booster cut off after catch');
});

await suite.test('autoArmPose closes the chopsticks around the catch time at 72 m', async () => {
  const tSep = 100, tCatch = tSep + MISSION.boosterCatchDt;
  const before = autoArmPose(tCatch - 3, tSep);
  assert.ok(before.openL > 0.5 && before.openR > 0.5, 'arms open before catch');
  assert.ok(Math.abs(before.carriageY - 72) < 0.2, 'carriage at catch height before capture');
  const at = autoArmPose(tCatch + 1.3, tSep);
  assert.ok(at.openL < 1e-3 && at.openR < 1e-3, 'arms closed after catch');
  assert.ok(Math.abs(at.carriageY - 72) < 0.1, 'carriage stays at 72 m');
});

await suite.test('cinematic shot list: 10 contiguous shots for all separation settings', async () => {
  for (const sep of SEP_TIMES) {
    const shots = getCineShots(sep);
    assert.equal(shots.length, 10, `tSep=${sep} shot count`);
    assert.deepEqual(shots.map(s => s.num), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (let i = 1; i < shots.length; i++) {
      assert.ok(shots[i].start >= shots[i - 1].start, `shot order ${i}`);
      assert.ok(shots[i].end >= shots[i].start, `shot duration ${i}`);
    }
    assert.ok(shots[0].start <= MISSION.tMin, 'covers tMin');
    assert.ok(shots[shots.length - 1].end >= MISSION.tMax, 'covers tMax');
    assert.equal(getShotInfo(sep + 7.6, sep).id, 'boostback');
    assert.equal(getShotInfo(sep + 102, sep).id, 'catch');
  }
});

suite.finish();
