import * as THREE from '../../vendor/three.module.js';
import { EffectComposer } from '../../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '../../vendor/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../../vendor/addons/postprocessing/OutputPass.js';

const HeatHazeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uStrength: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.35) },
    uRadius: { value: new THREE.Vector2(0.3, 0.3) }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uStrength;
    uniform vec2 uCenter, uRadius;
    varying vec2 vUv;
    void main() {
      vec2 e = (vUv - uCenter) / uRadius;
      float mask = smoothstep(1.0, 0.12, length(e));
      float s = uStrength * mask;
      float n1 = sin(vUv.y * 130.0 + uTime * 7.0 + sin(vUv.x * 47.0 + uTime * 2.3) * 2.6);
      float n2 = sin(vUv.x * 88.0 - uTime * 9.0 + sin(vUv.y * 79.0 + uTime * 3.1) * 1.7);
      vec2 off = vec2(n1 * 0.62 + n2 * 0.38, n2 * 0.45 - n1 * 0.2) * s;
      vec2 uv1 = clamp(vUv + off, vec2(0.0005), vec2(0.9995));
      vec2 uv2 = clamp(vUv + off * 0.55 + vec2(0.0009, 0.0) * mask, vec2(0.0005), vec2(0.9995));
      vec3 c1 = texture2D(tDiffuse, uv1).rgb;
      vec3 c2 = texture2D(tDiffuse, uv2).rgb;
      gl_FragColor = vec4(mix(c1, c2, 0.55), 1.0);
    }`
};

export class PostFX {
  constructor(renderer, scene, camera, width, height, dpr) {
    this.renderer = renderer;
    const target = new THREE.WebGLRenderTarget(Math.round(width * dpr), Math.round(height * dpr), {
      type: THREE.HalfFloatType, samples: 4
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.setPixelRatio(dpr);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.heatPass = new ShaderPass(HeatHazeShader);
    this.composer.addPass(this.heatPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.36, 0.55, 1.08);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.composer.setSize(width, height);
  }

  setSize(width, height, dpr) {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
  }

  setQuality(q) {
    this.bloomPass.enabled = q !== 'low';
    this.heatPass.enabled = q !== 'low';
    this.bloomPass.strength = q === 'medium' ? 0.3 : 0.36;
  }

  setHeat({ center, radius, strength, time }) {
    const u = this.heatPass.uniforms;
    if (center) u.uCenter.value.copy(center);
    if (radius) u.uRadius.value.copy(radius);
    u.uStrength.value = strength;
    u.uTime.value = time;
  }

  render() { this.composer.render(); }
}
