import type { Point, Size } from '../types';

/** 화면 좌표 = 사진 좌표 × scale + (tx, ty). 화면 단위는 CSS px. */
export type Camera = { scale: number; tx: number; ty: number };

/** 최대 배율: 사진 1px = 화면 8 CSS px (800%). */
export const MAX_SCALE = 8;

export function screenToImage(cam: Camera, p: Point): Point {
  return { x: (p.x - cam.tx) / cam.scale, y: (p.y - cam.ty) / cam.scale };
}

export function imageToScreen(cam: Camera, p: Point): Point {
  return { x: p.x * cam.scale + cam.tx, y: p.y * cam.scale + cam.ty };
}

export function fitScale(img: Size, view: Size): number {
  return Math.min(view.w / img.w, view.h / img.h);
}

export function fitCamera(img: Size, view: Size): Camera {
  const scale = fitScale(img, view);
  return { scale, tx: (view.w - img.w * scale) / 2, ty: (view.h - img.h * scale) / 2 };
}

function clampAxis(t: number, shown: number, view: number): number {
  if (shown <= view) return (view - shown) / 2;
  return Math.min(0, Math.max(view - shown, t));
}

export function clampCamera(cam: Camera, img: Size, view: Size): Camera {
  const minScale = Math.min(fitScale(img, view), MAX_SCALE);
  const scale = Math.min(MAX_SCALE, Math.max(minScale, cam.scale));
  return {
    scale,
    tx: clampAxis(cam.tx, img.w * scale, view.w),
    ty: clampAxis(cam.ty, img.h * scale, view.h),
  };
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** 시작 두 손가락(a0,b0) → 현재 두 손가락(a1,b1). 시작 중점 아래 사진 위치가 현재 중점으로 따라온다. */
export function pinchCamera(
  start: Camera, a0: Point, b0: Point, a1: Point, b1: Point, img: Size, view: Size,
): Camera {
  const d0 = Math.max(1, dist(a0, b0));
  const minScale = Math.min(fitScale(img, view), MAX_SCALE);
  const scale = Math.min(MAX_SCALE, Math.max(minScale, start.scale * (dist(a1, b1) / d0)));
  const anchor = screenToImage(start, mid(a0, b0));
  const m1 = mid(a1, b1);
  return clampCamera({ scale, tx: m1.x - anchor.x * scale, ty: m1.y - anchor.y * scale }, img, view);
}
