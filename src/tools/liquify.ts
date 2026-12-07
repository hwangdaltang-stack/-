import type { DisplacementField } from '../render/displacement';
import type { History } from '../history';
import type { Point, Rect } from '../types';
import { screenToImage, type Camera } from '../view/camera';

/** 화면 기준 붓 반경 → 사진 위 반경. 확대할수록 작아진다. */
export function brushRadiusImage(screenRadius: number, cam: Camera): number {
  return screenRadius / cam.scale;
}

/** from→to를 간격 ≤ radius·0.25로 쪼갠 점들 (from 제외, to 포함) */
export function splitSegment(from: Point, to: Point, radius: number): Point[] {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len === 0) return [];
  const step = Math.max(1e-6, radius * 0.25);
  const n = Math.max(1, Math.ceil(len / step));
  const out: Point[] = [];
  for (let i = 1; i < n; i++) {
    out.push({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n });
  }
  out.push({ x: to.x, y: to.y });
  return out;
}

function union(a: Rect | null, b: Rect): Rect {
  if (b.w === 0 || b.h === 0) return a ?? b;
  if (!a || a.w === 0 || a.h === 0) return b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export const BRUSH_MIN = 4;
export const BRUSH_MAX = 200;

export class LiquifyTool {
  /** 화면 CSS px 기준 붓 반경 (4~200) */
  brushPx = 40;
  /** 세기 0.01~1 */
  strength = 0.3;
  private last: Point | null = null;
  private dirty: Rect | null = null;

  constructor(private field: DisplacementField, private history: History, private onChange: () => void) {}

  /** 손가락을 대고 있는 중인가 */
  get active(): boolean { return this.last !== null; }

  begin(screenP: Point, cam: Camera): void {
    this.field.beginStroke();
    this.last = screenToImage(cam, screenP);
    this.dirty = null;
  }

  move(screenP: Point, cam: Camera): void {
    if (!this.last) return;
    const cur = screenToImage(cam, screenP);
    const radius = brushRadiusImage(this.brushPx, cam);
    let prev = this.last;
    for (const p of splitSegment(prev, cur, radius)) {
      const r = this.field.push(prev, { x: p.x - prev.x, y: p.y - prev.y }, radius, this.strength);
      this.dirty = union(this.dirty, r);
      prev = p;
    }
    this.last = cur;
    this.onChange();
  }

  end(): void {
    const dirty = this.dirty;
    this.last = null;
    this.dirty = null;
    if (!dirty || dirty.w === 0 || dirty.h === 0) return;
    const patch = this.field.takeStrokePatch(dirty);
    const field = this.field;
    const onChange = this.onChange;
    this.history.push({
      bytes: patch.bytes,
      undo: () => { field.restore(patch); onChange(); },
      dispose: () => patch.dispose(),
    });
  }

  cancel(): void {
    if (this.dirty) this.field.cancelStroke(this.dirty);
    this.last = null;
    this.dirty = null;
    this.onChange();
  }
}
