export type GLCaps = { halfFloatRender: boolean; floatRender: boolean; maxTexture: number };

export function createGL(
  canvas: HTMLCanvasElement,
): { gl: WebGL2RenderingContext; caps: GLCaps } | { error: string } {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
  });
  if (!gl) return { error: 'WebGL2를 지원하지 않아요' };
  const floatRender = !!gl.getExtension('EXT_color_buffer_float');
  const halfFloatRender = floatRender || !!gl.getExtension('EXT_color_buffer_half_float');
  if (!halfFloatRender) return { error: '필요한 그래픽 기능(부동소수 렌더링)이 없어요' };
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  return { gl, caps: { halfFloatRender, floatRender, maxTexture } };
}

/** 정점 버퍼 없이 화면 전체 삼각형을 그리는 공용 정점 셰이더 */
export const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export function createProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error('셰이더 오류: ' + gl.getShaderInfoLog(s));
    }
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error('셰이더 연결 오류: ' + gl.getProgramInfoLog(p));
  }
  return p;
}

export function uniforms(gl: WebGL2RenderingContext, p: WebGLProgram, names: string[]) {
  const out: Record<string, WebGLUniformLocation | null> = {};
  for (const n of names) out[n] = gl.getUniformLocation(p, n);
  return out;
}

/** 2채널 반정밀 부동소수 텍스처 (변형 맵 등) */
export function createRG16F(gl: WebGL2RenderingContext, w: number, h: number, data: Uint16Array | null = null) {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.HALF_FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
