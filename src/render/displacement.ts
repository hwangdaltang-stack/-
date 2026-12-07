import type { Point, Rect, Size } from '../types';
import { FULLSCREEN_VS, createProgram, createRG16F, uniforms, type GLCaps } from './gl';
import pushFs from './shaders/push.glsl?raw';
import copyFs from './shaders/copy.glsl?raw';

export type DisplacementPatch = { rect: Rect; texture: WebGLTexture; bytes: number; dispose(): void };

const BYTES_PER_TEXEL = 4; // RG16F

/**
 * 사진과 같은 크기의 변형 맵. 화면 픽셀 p는 (피부 레이어)의 p + D(p) 위치를 보여준다.
 * 같은 텍스처를 읽으며 쓰지 않도록, 바뀌는 영역만 임시 텍스처에 계산한 뒤 복사한다.
 */
export class DisplacementField {
  readonly gl: WebGL2RenderingContext;
  readonly caps: GLCaps;
  readonly size: Size;
  readonly texture: WebGLTexture;
  private startTex: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private vao: WebGLVertexArrayObject;
  private pushProg: WebGLProgram;
  private copyProg: WebGLProgram;
  private pu: Record<string, WebGLUniformLocation | null>;
  private cu: Record<string, WebGLUniformLocation | null>;
  private scratch: { tex: WebGLTexture; w: number; h: number } | null = null;

  constructor(gl: WebGL2RenderingContext, size: Size, caps: GLCaps) {
    this.gl = gl;
    this.caps = caps;
    this.size = { w: size.w, h: size.h };
    this.texture = createRG16F(gl, size.w, size.h);
    this.startTex = createRG16F(gl, size.w, size.h);
    this.fbo = gl.createFramebuffer()!;
    this.vao = gl.createVertexArray()!;
    this.pushProg = createProgram(gl, FULLSCREEN_VS, pushFs);
    this.copyProg = createProgram(gl, FULLSCREEN_VS, copyFs);
    this.pu = uniforms(gl, this.pushProg, ['uDisp', 'uSize', 'uOrigin', 'uCenter', 'uMove', 'uRadius']);
    this.cu = uniforms(gl, this.copyProg, ['uSrc', 'uOffset']);
    this.clear(this.texture);
    this.clear(this.startTex);
  }

  private target(tex: WebGLTexture) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }

  private clear(tex: WebGLTexture) {
    const gl = this.gl;
    this.target(tex);
    gl.viewport(0, 0, this.size.w, this.size.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** src의 (dst 영역 + offset) 텍셀을 dst 텍스처의 dstRect에 그대로 복사 */
  private copy(src: WebGLTexture, dst: WebGLTexture, dstRect: Rect, offset: Point) {
    const gl = this.gl;
    this.target(dst);
    gl.viewport(dstRect.x, dstRect.y, dstRect.w, dstRect.h);
    gl.useProgram(this.copyProg);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(this.cu.uSrc, 0);
    gl.uniform2i(this.cu.uOffset, offset.x, offset.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private clip(r: Rect): Rect {
    const x0 = Math.max(0, Math.floor(r.x));
    const y0 = Math.max(0, Math.floor(r.y));
    const x1 = Math.min(this.size.w, Math.ceil(r.x + r.w));
    const y1 = Math.min(this.size.h, Math.ceil(r.y + r.h));
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  private scratchFor(w: number, h: number): WebGLTexture {
    if (!this.scratch || this.scratch.w < w || this.scratch.h < h) {
      if (this.scratch) this.gl.deleteTexture(this.scratch.tex);
      const sw = Math.max(w, this.scratch?.w ?? 0);
      const sh = Math.max(h, this.scratch?.h ?? 0);
      this.scratch = { tex: createRG16F(this.gl, sw, sh), w: sw, h: sh };
    }
    return this.scratch.tex;
  }

  /** 붓 중심 center에서 delta만큼 밀기 (사진 좌표). 바뀐 영역 반환. */
  push(center: Point, delta: Point, radius: number, strength: number): Rect {
    const r = this.clip({ x: center.x - radius, y: center.y - radius, w: radius * 2, h: radius * 2 });
    if (r.w === 0 || r.h === 0 || radius <= 0) return r;
    const gl = this.gl;
    const scratch = this.scratchFor(r.w, r.h);
    this.target(scratch);
    gl.viewport(0, 0, r.w, r.h);
    gl.useProgram(this.pushProg);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.pu.uDisp, 0);
    gl.uniform2f(this.pu.uSize, this.size.w, this.size.h);
    gl.uniform2f(this.pu.uOrigin, r.x, r.y);
    gl.uniform2f(this.pu.uCenter, center.x, center.y);
    gl.uniform2f(this.pu.uMove, delta.x * strength, delta.y * strength);
    gl.uniform1f(this.pu.uRadius, radius);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.copy(scratch, this.texture, r, { x: -r.x, y: -r.y });
    return r;
  }

  /** 획 시작: 현재 맵 전체를 보관 (되돌리기·취소용) */
  beginStroke(): void {
    this.copy(this.texture, this.startTex, { x: 0, y: 0, w: this.size.w, h: this.size.h }, { x: 0, y: 0 });
  }

  /** 획 시작 시점 맵에서 r 영역만 잘라 보관 */
  takeStrokePatch(rect: Rect): DisplacementPatch {
    const r = this.clip(rect);
    const tex = createRG16F(this.gl, Math.max(1, r.w), Math.max(1, r.h));
    if (r.w > 0 && r.h > 0) this.copy(this.startTex, tex, { x: 0, y: 0, w: r.w, h: r.h }, { x: r.x, y: r.y });
    const gl = this.gl;
    return { rect: r, texture: tex, bytes: r.w * r.h * BYTES_PER_TEXEL, dispose: () => gl.deleteTexture(tex) };
  }

  /** 보관한 패치를 덮어써 그 획 이전 상태로 복원 */
  restore(p: DisplacementPatch): void {
    if (p.rect.w === 0 || p.rect.h === 0) return;
    this.copy(p.texture, this.texture, p.rect, { x: -p.rect.x, y: -p.rect.y });
  }

  /** 진행 중 획 취소: r 영역을 획 시작 상태로 */
  cancelStroke(rect: Rect): void {
    const r = this.clip(rect);
    if (r.w === 0 || r.h === 0) return;
    this.copy(this.startTex, this.texture, r, { x: 0, y: 0 });
  }

  /** 테스트용: 영역의 (dx,dy) 값들 */
  readRegion(rect: Rect): Float32Array {
    const gl = this.gl;
    const r = this.clip(rect);
    this.target(this.texture);
    const rgba = new Float32Array(r.w * r.h * 4);
    gl.readPixels(r.x, r.y, r.w, r.h, gl.RGBA, gl.FLOAT, rgba);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = new Float32Array(r.w * r.h * 2);
    for (let i = 0; i < r.w * r.h; i++) { out[i * 2] = rgba[i * 4]; out[i * 2 + 1] = rgba[i * 4 + 1]; }
    return out;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    gl.deleteTexture(this.startTex);
    if (this.scratch) gl.deleteTexture(this.scratch.tex);
    gl.deleteFramebuffer(this.fbo);
  }
}
