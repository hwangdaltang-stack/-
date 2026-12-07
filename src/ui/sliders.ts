import { BRUSH_MAX, BRUSH_MIN } from '../tools/liquify';

/** 슬라이더(0~1000) ↔ 붓 크기(4~200px). 로그 눈금이라 작은 값 쪽이 촘촘하다. */
export function sizeFromSlider(t: number): number {
  return BRUSH_MIN * Math.pow(BRUSH_MAX / BRUSH_MIN, t / 1000);
}
export function sliderFromSize(px: number): number {
  return (1000 * Math.log(px / BRUSH_MIN)) / Math.log(BRUSH_MAX / BRUSH_MIN);
}

/** 슬라이더(0~1000) ↔ 세기(0.01~1). 제곱 눈금이라 약한 쪽이 촘촘하다. */
export function strengthFromSlider(t: number): number {
  return 0.01 + 0.99 * Math.pow(t / 1000, 2);
}
export function sliderFromStrength(s: number): number {
  return 1000 * Math.sqrt(Math.max(0, (s - 0.01) / 0.99));
}
