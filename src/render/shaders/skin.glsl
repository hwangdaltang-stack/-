#version 300 es
precision highp float;
uniform sampler2D uSrc;      // 현재 피부 레이어 (원본 + 앞선 보정)
uniform sampler2D uMask;     // 이 보정의 마스크 (깃털 처리됨)
uniform vec2 uSize;          // 사진 크기
uniform vec2 uOrigin;        // 계산 영역 왼쪽 위
uniform vec4 uMaskRect;      // 마스크가 덮는 사진 영역 x,y,w,h
uniform float uRadius;       // 평활화 반경 (사진 px)
uniform float uAmount;       // 0~1
out vec4 outColor;

const int N = 32;
const float GOLDEN = 2.39996323;

vec3 at(vec2 p) { return texture(uSrc, p / uSize).rgb; }
float mk(vec2 p) {
  vec2 uv = (p - uMaskRect.xy) / uMaskRect.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  return texture(uMask, uv).r;
}

void main() {
  vec2 p = uOrigin + gl_FragCoord.xy;
  vec3 c = texelFetch(uSrc, ivec2(p), 0).rgb;
  float m = mk(p) * uAmount;
  if (m <= 0.0) { outColor = vec4(c, 1.0); return; }

  // 경계 보존 평활화 (바이래터럴): 결·잡티 완화, 마스크 밖(눈·입·머리카락) 색은 섞지 않음
  vec3 sum = c; float wsum = 1.0;
  vec3 mid = c; float msum = 1.0;
  vec3 far = vec3(0.0); float fsum = 0.0;
  float sigS = uRadius * 0.6;
  for (int i = 0; i < N; i++) {
    float a = float(i) * GOLDEN;
    float r = sqrt((float(i) + 0.5) / float(N));
    vec2 dir = vec2(cos(a), sin(a));
    vec2 q = p + dir * r * uRadius;
    float mq = step(0.02, mk(q));
    vec3 s = at(q);
    vec3 d = s - c;
    float w = exp(-dot(d, d) / (2.0 * (0.004 + 0.03 * uAmount))) * exp(-(r * uRadius) * (r * uRadius) / (2.0 * sigS * sigS)) * mq;
    sum += s * w; wsum += w;
    mid += s * mq; msum += mq;
    vec2 qf = p + dir * r * uRadius * 4.0;      // 넓은 범위 평균 (톤 균일화)
    float mf = step(0.02, mk(qf));
    far += at(qf) * mf; fsum += mf;
  }
  vec3 smoothC = sum / wsum;
  vec3 tone = fsum > 0.0 ? (far / fsum - mid / msum) : vec3(0.0);
  vec3 res = smoothC + 0.3 * uAmount * tone;
  outColor = vec4(mix(c, clamp(res, 0.0, 1.0), m), 1.0);
}
