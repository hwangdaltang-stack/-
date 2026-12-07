#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform ivec2 uOffset;   // 원본 텍셀 = 대상 텍셀 + uOffset
out vec4 outColor;
void main() {
  outColor = texelFetch(uSrc, ivec2(gl_FragCoord.xy) + uOffset, 0);
}
