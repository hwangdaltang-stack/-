import type { Camera } from '../view/camera';
import type { Point, Size } from '../types';
import { FULLSCREEN_VS, createProgram, createRG16F, uniforms, type GLCaps } from './gl';
import compositeFs from './shaders/composite.glsl?raw';

export type RenderMode = 'edited' | 'original';

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly caps: GLCaps;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null>;
  private vao: WebGLVertexArrayObject;
  private photoTex: WebGLTexture | null = null;
  private skinTex: WebGLTexture | null = null;
  private dispTex: WebGLTexture | null = null;
  private zeroDisp: WebGLTexture;
  private _size: Size = { w: 1, h: 1 };
  private cam: Camera = { scale: 1, tx: 0, ty: 0 };
  private mode: RenderMode = 'edited';
  private dpr = 1;
  private raf = 0;

  constructor(gl: WebGL2RenderingContext, caps: GLCaps) {
    this.gl = gl;
    this.caps = caps;
    this.prog = createProgram(gl, FULLSCREEN_VS, compositeFs);
    this.u = uniforms(gl, this.prog, ['uPhoto', 'uSkin', 'uDisp', 'uImgSize', 'uCam', 'uDpr', 'uCanvasPx', 'uMode']);
    this.vao = gl.createVertexArray()!;
    this.zeroDisp = createRG16F(gl, 1, 1, new Uint16Array(2));
  }

  get size(): Size { return this._size; }
  get photoTexture(): WebGLTexture | null { return this.photoTex; }
  get camera(): Camera { return this.cam; }

  setPhoto(src: HTMLCanvasElement): void {
    const gl = this.gl;
    if (this.photoTex) gl.deleteTexture(this.photoTex);
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.photoTex = t;
    this._size = { w: src.width, h: src.height };
    this.requestRender();
  }

  /** 피부 보정 레이어 텍스처 (null = 원본 그대로) */
  setSkinTexture(t: WebGLTexture | null): void { this.skinTex = t; this.requestRender(); }
  /** 변형 맵 텍스처 (null = 변형 없음) */
  setDispTexture(t: WebGLTexture | null): void { this.dispTex = t; this.requestRender(); }

  setCamera(cam: Camera): void { this.cam = cam; this.requestRender(); }
  setMode(m: RenderMode): void { this.mode = m; this.requestRender(); }

  /** 캔버스 CSS 크기와 기기 픽셀 비율에 맞춰 내부 해상도 설정 */
  resize(css: Size, dpr: number): void {
    const c = this.gl.canvas as HTMLCanvasElement;
    this.dpr = dpr;
    const w = Math.max(1, Math.round(css.w * dpr));
    const h = Math.max(1, Math.round(css.h * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.requestRender();
  }

  requestRender(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.renderNow(); });
  }

  renderNow(): void {
    const c = this.gl.canvas as HTMLCanvasElement;
    this.draw(null, c.width, c.height, this.cam, this.dpr, this.mode);
  }

  private draw(fbo: WebGLFramebuffer | null, w: number, h: number, cam: Camera, dpr: number, mode: RenderMode): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    if (!this.photoTex) {
      gl.clearColor(0.07, 0.07, 0.08, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    const bind = (unit: number, tex: WebGLTexture, name: string) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.u[name], unit);
    };
    bind(0, this.photoTex, 'uPhoto');
    bind(1, this.skinTex ?? this.photoTex, 'uSkin');
    bind(2, this.dispTex ?? this.zeroDisp, 'uDisp');
    gl.uniform2f(this.u.uImgSize, this._size.w, this._size.h);
    gl.uniform3f(this.u.uCam, cam.scale, cam.tx, cam.ty);
    gl.uniform1f(this.u.uDpr, dpr);
    gl.uniform2f(this.u.uCanvasPx, w, h);
    gl.uniform1i(this.u.uMode, mode === 'original' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 보정본을 사진 원래 크기로 그려 RGBA 픽셀(위쪽 행부터)로 반환 */
  renderFullSize(): ImageData {
    const gl = this.gl;
    const { w, h } = this._size;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    this.draw(fbo, w, h, { scale: 1, tx: 0, ty: 0 }, 1, 'edited');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const raw = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    // 그리기 결과의 0행 = 사진 맨 아래 행 → 위아래 뒤집기
    const out = new ImageData(w, h);
    const row = w * 4;
    for (let y = 0; y < h; y++) out.data.set(raw.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    return out;
  }

  /** 테스트용: 화면 CSS 좌표의 픽셀 [r,g,b,a] */
  readScreenPixel(p: Point): number[] {
    const gl = this.gl;
    this.renderNow();
    const c = gl.canvas as HTMLCanvasElement;
    const x = Math.floor(p.x * this.dpr);
    const y = c.height - 1 - Math.floor(p.y * this.dpr);
    const out = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return Array.from(out);
  }
}
