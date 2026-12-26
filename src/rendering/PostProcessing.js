import * as THREE from 'three';
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

/** Lente mojado + aberración cromática + desenfoque radial de velocidad, en un único muestreo de la imagen. */
class LensEffect extends Effect {
  constructor() {
    super('LensEffect', /* glsl */ `
      uniform float uT, uWet, uSpeed, uChroma, uHurt;
      vec3 N13(float p){ vec3 p3 = fract(vec3(p) * vec3(0.1031, 0.11369, 0.13787)); p3 += dot(p3, p3.yzx + 19.19); return fract(vec3((p3.x + p3.y) * p3.z, (p3.x + p3.z) * p3.y, (p3.y + p3.z) * p3.x)); }
      float saw(float b, float t){ return smoothstep(0.0, b, t) * smoothstep(1.0, b, t); }
      // Gotas que resbalan por el vidrio dejando rastro (altura del agua).
      float slide(vec2 uv, float t){
        vec2 UV = uv; uv.y += t * 0.75; vec2 a = vec2(6.0, 1.0), grid = a * 2.0, id = floor(uv * grid);
        uv.y += fract(sin(id.x * 12345.564) * 7658.76); id = floor(uv * grid); vec3 n = N13(id.x * 35.2 + id.y * 2376.1); vec2 st = fract(uv * grid) - vec2(0.5, 0.0);
        float x = n.x - 0.5, y = UV.y * 20.0, w = sin(y + sin(y)); x += w * (0.5 - abs(x)) * (n.z - 0.5); x *= 0.7;
        float ti = fract(t + n.z); y = (saw(0.85, ti) - 0.5) * 0.9 + 0.5; float d = length((st - vec2(x, y)) * a.yx), m = (1.0 - smoothstep(0.0, 0.38, d));
        float r = sqrt((1.0 - smoothstep(y, 1.0, st.y))), cd = abs(st.x - x), trail = (1.0 - smoothstep(0.12 * r * r, 0.2 * r, cd)) * smoothstep(-0.02, 0.02, st.y - y) * r * r;
        y = fract(UV.y * 10.0) + (st.y - 0.5); float dd = length(st - vec2(x, y)); return m + (1.0 - smoothstep(0.0, 0.28, dd)) * trail;
      }
      float beads(vec2 uv, float t){ uv *= 26.0; vec2 id = floor(uv); uv = fract(uv) - 0.5; vec3 n = N13(id.x * 107.45 + id.y * 3543.654); float d = length(uv - (n.xy - 0.5) * 0.7); return (1.0 - smoothstep(0.0, 0.28, d)) * fract(n.z * 10.0) * saw(0.025, fract(t + n.z)); }
      float water(vec2 uv, float t, float edge){ return (beads(uv, t * 0.6) * 0.5 + slide(uv, t) * 0.9 + slide(uv * 1.85 + 3.0, t * 1.2) * 0.6) * edge; }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec2 c = uv - 0.5; float r2 = dot(c, c); vec2 off = vec2(0.0);
        float edge = smoothstep(0.12, 0.5, r2) * uWet;             // sólo en los bordes: el centro queda limpio para jugar
        if (edge > 0.001) { vec2 p = vec2(uv.x * aspect, uv.y) * 0.9; float t = uT * 0.16, e = 0.004, h = water(p, t, edge); off = vec2(water(p + vec2(e, 0.0), t, edge) - h, water(p + vec2(0.0, e), t, edge) - h) * -0.065; }
        vec2 q = clamp(uv + off, 0.001, 0.999); float ca = uChroma * r2;
        vec3 col = vec3(0.0); float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), blur = uSpeed * smoothstep(0.03, 0.4, r2) * 0.05;
        if (blur + ca > 0.0004) {
          for (int i = 0; i < 6; i++) { float k = (float(i) + jit) / 6.0; vec2 s = q - c * blur * k; col += vec3(texture2D(inputBuffer, s - c * ca).r, texture2D(inputBuffer, s).g, texture2D(inputBuffer, s + c * ca).b); }
          col /= 6.0;
        } else col = texture2D(inputBuffer, q).rgb;
        col = mix(col, vec3(0.5, 0.0, 0.0), uHurt * smoothstep(0.08, 0.5, r2) * 0.75);
        // Sutil curva S cinematográfica de contraste sin quemar altas luces (0 pases extra).
        col = max(col, vec3(0.0));
        vec3 sc = col / (col + vec3(1.0));
        col = mix(col, col * (0.94 + 0.14 * sc), 0.55);
        outputColor = vec4(col, inputColor.a);
      }`, { blendFunction: BlendFunction.SRC, uniforms: new Map([['uT', new THREE.Uniform(0)], ['uWet', new THREE.Uniform(0.6)], ['uSpeed', new THREE.Uniform(0)], ['uChroma', new THREE.Uniform(0)], ['uHurt', new THREE.Uniform(0)]]) });
  }
  set(k, v) { this.uniforms.get(k).value = v; }
}

const AO = [null, { aoSamples: 8, denoiseSamples: 4, halfRes: true }, { aoSamples: 14, denoiseSamples: 6, halfRes: false }, { aoSamples: 20, denoiseSamples: 8, halfRes: false }];

/** Orden: escena -> N8AO -> bloom -> lente/viñeta/tone mapping ACES -> SMAA. */
export class PostProcessing {
  constructor(renderer, scene, camera, settings) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(scene, camera));

    this.ao = new N8AOPostPass(scene, camera, 16, 16);
    Object.assign(this.ao.configuration, { aoRadius: 1.8, distanceFalloff: 0.85, intensity: 2.8, denoiseRadius: 8, gammaCorrection: false });
    this.ao.configuration.color = new THREE.Color(0x05070a);
    this.composer.addPass(this.ao);

    // Umbral > 1 en HDR lineal: sólo emisores (faros, frenos, farolas) y destellos especulares.
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.15, luminanceSmoothing: 0.45, intensity: 0.78, radius: 0.7, levels: 7 });
    this.composer.addPass(new EffectPass(camera, this.bloom));

    this.lens = new LensEffect();
    this.vignette = new VignetteEffect({ offset: 0.3, darkness: 0.48 });
    this.composer.addPass(new EffectPass(camera, this.lens, new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), this.vignette));
    this.smaa = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.HIGH }));
    this.composer.addPass(this.smaa);

    settings.watch('ao', (q) => { this.ao.enabled = q > 0; if (q > 0) Object.assign(this.ao.configuration, AO[q]); });
    settings.watch('bloom', (v) => { this.bloom.intensity = 0.78 * v; });
    settings.watch('lens', (v) => this.lens.set('uWet', v));
    settings.watch('smaa', (on) => { this.smaa.enabled = on; this.composer.passes.at(-2).renderToScreen = !on; this.smaa.renderToScreen = on; });
    this.chroma = 0; this.speed = 0;
  }
  setSize(w, h) { this.composer.setSize(w, h, false); }
  update(dt, time, { speed, hitched, hurt, rain, wetBase }) {
    const k = 1 - Math.exp(-4 * dt); this.speed += (speed - this.speed) * k; this.chroma += ((hitched ? 0.006 : 0) + speed * 0.009 - this.chroma) * k;
    this.lens.set('uT', time % 900); this.lens.set('uSpeed', this.speed); this.lens.set('uChroma', this.chroma); this.lens.set('uHurt', hurt); this.lens.set('uWet', wetBase * Math.min(1, rain * 1.3));
  }
  render(dt) { this.composer.render(dt); }
}
