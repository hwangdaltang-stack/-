import type { Rect, Size } from '../types';
import { FULLSCREEN_VS, createProgram, uniforms } from './gl';
import { featherOf, maskBounds, maskScale, type SkinEdit, type SkinMask, type SkinLayerLike } from '../tools/skin';
import skinFs from './shaders/skin.glsl?raw';
import copyFs from './shaders/copy.glsl?raw';

const MASK_RES = 128; // 마스크를 이 정도 크기로 그린다 (얼굴 폭 기준)

function createRGBA8(gl: WebGL2RenderingContext, w: number, h: number) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** 3회 상자 흐림 ≈ 가우시안 (작은 마스크용) */
function blur(data: Uint8Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const tmp = new Float32Array(w * h);
  const src = Float32Array.from(data);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
      tmp[y * w + x] = s / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
      src[y * w + x] = s / n;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.round(src[i]);
}

type MaskTex = { tex: WebGLTexture; rect: Rect };

/** 원본 + 피부 보정 목록 → 피부 레이어. 바뀐 영역만 원본에서 다시 계산(누적하지 않음). */
export class SkinLayer implements SkinLayerLike {
  readonly texture: WebGLTexture;
  private gl: WebGL2RenderingContext;
  private photoTex: WebGLTexture;
  private size: Size;
  private fbo: WebGLFramebuffer;
  private vao: WebGLVertexArrayObject;
  private skinProg: WebGLProgram;
  private copyProg: WebGLProgram;
  private su: Record<string, WebGLUniformLocation | null>;
  private cu: Record<string, WebGLUniformLocation | null>;
  private masks = new WeakMap<SkinMask, MaskTex>();
  private scratch: { tex: WebGLTexture; w: number; h: number } | null = null;

  constructor(gl: WebGL2RenderingContext, photoTex: WebGLTexture, size: Size) {
    this.gl = gl;
    this.photoTex = photoTex;
    this.size = { ...size };
    this.texture = createRGBA8(gl, size.w, size.h);
    this.fbo = gl.createFramebuffer()!;
    this.vao = gl.createVertexArray()!;
    this.skinProg = createProgram(gl, FULLSCREEN_VS, skinFs);
    this.copyProg = createProgram(gl, FULLSCREEN_VS, copyFs);
    this.su = uniforms(gl, this.skinProg, ['uSrc', 'uMask', 'uSize', 'uOrigin', 'uMaskRect', 'uRadius', 'uAmount']);
    this.cu = uniforms(gl, this.copyProg, ['uSrc', 'uOffset']);
    this.copy(photoTex, this.texture, { x: 0, y: 0, w: size.w, h: size.h }, 0, 0);
  }

  private clip(r: Rect): Rect {
    const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(this.size.w, Math.ceil(r.x + r.w)), y1 = Math.min(this.size.h, Math.ceil(r.y + r.h));
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  private target(tex: WebGLTexture) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }

  private copy(src: WebGLTexture, dst: WebGLTexture, dstRect: Rect, ox: number, oy: number) {
    const gl = this.gl;
    this.target(dst);
    gl.viewport(dstRect.x, dstRect.y, dstRect.w, dstRect.h);
    gl.useProgram(this.copyProg);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.cu.uSrc, 0);
    gl.uniform2i(this.cu.uOffset, ox, oy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private scratchFor(w: number, h: number) {
    if (!this.scratch || this.scratch.w < w || this.scratch.h < h) {
      if (this.scratch) this.gl.deleteTexture(this.scratch.tex);
      const sw = Math.max(w, this.scratch?.w ?? 0), sh = Math.max(h, this.scratch?.h ?? 0);
      this.scratch = { tex: createRGBA8(this.gl, sw, sh), w: sw, h: sh };
    }
    return this.scratch.tex;
  }

  /** 마스크를 작은 캔버스에 그려 깃털 처리 후 텍스처로 (보정마다 1회, 캐시) */
  private maskTexture(m: SkinMask): MaskTex {
    const cached = this.masks.get(m);
    if (cached) return cached;
    const rect = maskBounds(m);
    const k = MASK_RES / Math.max(1, maskScale(m));
    const w = Math.max(4, Math.ceil(rect.w * k)), h = Math.max(4, Math.ceil(rect.h * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    const tx = (x: number) => (x - rect.x) * (w / rect.w), ty = (y: number) => (y - rect.y) * (h / rect.h);
    ctx.fillStyle = '#fff';
    if (m.kind === 'face') {
      const poly = (pts: { x: number; y: number }[]) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(tx(p.x), ty(p.y)) : ctx.moveTo(tx(p.x), ty(p.y))));
        ctx.closePath();
        ctx.fill();
      };
      poly(m.face.oval);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      // 눈·눈썹·입은 조금 넓혀서 제외 (깃털이 안으로 번지지 않게)
      for (const ex of m.face.exclude) {
        const cx = ex.reduce((a, p) => a + p.x, 0) / ex.length, cy = ex.reduce((a, p) => a + p.y, 0) / ex.length;
        const grow = featherOf(m) * 2;
        poly(ex.map((p) => {
          const d = Math.hypot(p.x - cx, p.y - cy) || 1;
          return { x: p.x + ((p.x - cx) / d) * grow, y: p.y + ((p.y - cy) / d) * grow };
        }));
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(tx(m.cx), ty(m.cy), m.rx * (w / rect.w), m.ry * (h / rect.h), m.rot, 0, Math.PI * 2);
      ctx.fill();
    }
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const a = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) a[i] = rgba[i * 4 + 3];
    blur(a, w, h, Math.max(1, Math.round(featherOf(m) * k * 0.6)));
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, a);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const mt = { tex, rect };
    this.masks.set(m, mt);
    return mt;
  }

  update(edits: SkinEdit[], dirty: Rect): void {
    const r = this.clip(dirty);
    if (r.w === 0 || r.h === 0) return;
    this.copy(this.photoTex, this.texture, r, 0, 0);
    const gl = this.gl;
    for (const e of edits) {
      if (e.amount <= 0) continue;
      const b = maskBounds(e.mask);
      const x0 = Math.max(r.x, b.x), y0 = Math.max(r.y, b.y);
      const x1 = Math.min(r.x + r.w, b.x + b.w), y1 = Math.min(r.y + r.h, b.y + b.h);
      if (x1 <= x0 || y1 <= y0) continue;
      const area = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const mt = this.maskTexture(e.mask);
      const scratch = this.scratchFor(area.w, area.h);
      this.target(scratch);
      gl.viewport(0, 0, area.w, area.h);
      gl.useProgram(this.skinProg);
      gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.su.uSrc, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, mt.tex);
      gl.uniform1i(this.su.uMask, 1);
      gl.uniform2f(this.su.uSize, this.size.w, this.size.h);
      gl.uniform2f(this.su.uOrigin, area.x, area.y);
      gl.uniform4f(this.su.uMaskRect, mt.rect.x, mt.rect.y, mt.rect.w, mt.rect.h);
      gl.uniform1f(this.su.uRadius, Math.max(1.5, maskScale(e.mask) * (0.012 + 0.016 * e.amount / 100)));
      gl.uniform1f(this.su.uAmount, e.amount / 100);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.copy(scratch, this.texture, area, -area.x, -area.y);
    }
  }

  /** 테스트용: 영역 RGBA 값 (skin = 피부 레이어, photo = 원본) */
  readRegion(rect: Rect, which: 'skin' | 'photo' = 'skin'): number[] {
    const gl = this.gl;
    const r = this.clip(rect);
    this.target(which === 'skin' ? this.texture : this.photoTex);
    const out = new Uint8Array(r.w * r.h * 4);
    gl.readPixels(r.x, r.y, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return Array.from(out);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    if (this.scratch) gl.deleteTexture(this.scratch.tex);
    gl.deleteFramebuffer(this.fbo);
  }
}
