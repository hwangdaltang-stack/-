#version 300 es
precision highp float;
uniform sampler2D uDisp;     // 현재 변형 맵 (사진 px 단위)
uniform vec2 uSize;          // 사진 크기
uniform vec2 uOrigin;        // 계산 영역 왼쪽 위 (사진 px)
uniform vec2 uCenter;        // 붓 중심 (사진 좌표)
uniform vec2 uMove;          // s·v
uniform float uRadius;       // 붓 반경 (사진 px)
out vec4 outColor;

void main() {
  vec2 p = uOrigin + gl_FragCoord.xy;            // 픽셀 중심의 사진 좌표
  float t = length(p - uCenter) / uRadius;
  float w = 1.0 - smoothstep(0.0, 1.0, t);       // 중심 1 → 가장자리 0
  if (w <= 0.0) {
    outColor = vec4(texelFetch(uDisp, ivec2(p), 0).rg, 0.0, 1.0);
    return;
  }
  vec2 q = p - w * uMove;
  vec2 d = texture(uDisp, q / uSize).rg;
  outColor = vec4(d - w * uMove, 0.0, 1.0);
}
