#version 300 es
precision highp float;
uniform sampler2D uPhoto;   // 원본 (불변)
uniform sampler2D uSkin;    // 피부 보정 레이어
uniform sampler2D uDisp;    // 변형 맵 (사진 px 단위)
uniform vec2 uImgSize;
uniform vec3 uCam;          // scale, tx, ty (CSS px)
uniform float uDpr;
uniform vec2 uCanvasPx;
uniform int uMode;          // 0 = 보정본, 1 = 원본
out vec4 outColor;

void main() {
  vec2 css = vec2(gl_FragCoord.x, uCanvasPx.y - gl_FragCoord.y) / uDpr;
  vec2 p = (css - uCam.yz) / uCam.x;          // 사진 좌표
  vec2 uv = p / uImgSize;
  vec2 d = texture(uDisp, uv).rg;
  vec4 edited = texture(uSkin, (p + d) / uImgSize);
  vec4 original = texture(uPhoto, uv);
  vec4 c = uMode == 1 ? original : edited;
  bool inside = all(greaterThanEqual(p, vec2(0.0))) && all(lessThan(p, uImgSize));
  outColor = inside ? vec4(c.rgb, 1.0) : vec4(0.07, 0.07, 0.08, 1.0);
}
