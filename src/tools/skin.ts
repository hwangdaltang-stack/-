import type { History } from '../history';
import type { Face, Point, Rect } from '../types';

export type SkinMask =
  | { kind: 'face'; face: Face }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rot: number };

export type SkinEdit = { id: number; mask: SkinMask; amount: number /* 0~100 */ };

export const DEFAULT_AMOUNT = 50;

export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function polygonContains(poly: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** 볼록 껍질 (시계 반대 방향) */
export function convexHull(points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** 마스크 크기 기준 길이 (얼굴 폭 또는 타원 지름) */
export function maskScale(m: SkinMask): number {
  return m.kind === 'face' ? m.face.box.w : 2 * Math.max(m.rx, m.ry);
}

/** 깃털 반경 = 크기의 3% */
export function featherOf(m: SkinMask): number {
  return Math.max(1.5, maskScale(m) * 0.03);
}

/** 마스크가 영향을 주는 사진 영역 (깃털 여유 포함, 정수) */
export function maskBounds(m: SkinMask): Rect {
  let x0: number, y0: number, x1: number, y1: number;
  if (m.kind === 'face') {
    const xs = m.face.oval.map((p) => p.x), ys = m.face.oval.map((p) => p.y);
    x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys);
  } else {
    const c = Math.cos(m.rot), s = Math.sin(m.rot);
    const hx = Math.hypot(m.rx * c, m.ry * s), hy = Math.hypot(m.rx * s, m.ry * c);
    x0 = m.cx - hx; x1 = m.cx + hx; y0 = m.cy - hy; y1 = m.cy + hy;
  }
  const f = featherOf(m) * 2 + 1;
  x0 = Math.floor(x0 - f); y0 = Math.floor(y0 - f);
  x1 = Math.ceil(x1 + f); y1 = Math.ceil(y1 + f);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 탭한 점이 이 마스크(얼굴 윤곽/타원) 안인가 */
export function maskContains(m: SkinMask, p: Point): boolean {
  if (m.kind === 'face') return polygonContains(m.face.oval, p);
  const c = Math.cos(-m.rot), s = Math.sin(-m.rot);
  const dx = p.x - m.cx, dy = p.y - m.cy;
  const u = (dx * c - dy * s) / m.rx, v = (dx * s + dy * c) / m.ry;
  return u * u + v * v <= 1;
}

export interface SkinLayerLike {
  update(edits: SkinEdit[], dirty: Rect): void;
}

export class SkinTool {
  edits: SkinEdit[] = [];
  private nextId = 1;
  private selectedId: number | null = null;
  private pendingFrom = new Map<number, number>();
  private pendingMask = new Map<number, SkinMask>();

  constructor(private layer: SkinLayerLike, private history: History, private onChange: () => void) {}

  get selected(): SkinEdit | null {
    return this.edits.find((e) => e.id === this.selectedId) ?? null;
  }

  private refresh(m: SkinMask) {
    this.layer.update(this.edits, maskBounds(m));
    this.onChange();
  }

  /** 이미 보정한 영역 중 p를 포함하는 가장 최근 보정 */
  editAt(p: Point): SkinEdit | null {
    for (let i = this.edits.length - 1; i >= 0; i--) if (maskContains(this.edits[i].mask, p)) return this.edits[i];
    return null;
  }

  /** 새 영역 보정 시작 (기본 세기 50, 이력 1개) */
  select(mask: SkinMask): SkinEdit {
    const edit: SkinEdit = { id: this.nextId++, mask, amount: DEFAULT_AMOUNT };
    this.edits.push(edit);
    this.selectedId = edit.id;
    this.refresh(mask);
    this.history.push({
      bytes: 256,
      undo: () => {
        this.edits = this.edits.filter((e) => e !== edit);
        if (this.selectedId === edit.id) this.selectedId = null;
        this.refresh(mask);
      },
      dispose: () => {},
    });
    return edit;
  }

  /** 기존 보정을 선택 (이력 없음) */
  choose(id: number | null): void {
    this.selectedId = id;
  }

  /** 슬라이더를 움직이는 동안 실시간 반영 */
  setAmount(id: number, amount: number): void {
    const e = this.edits.find((x) => x.id === id);
    if (!e) return;
    if (!this.pendingFrom.has(id)) this.pendingFrom.set(id, e.amount);
    e.amount = Math.max(0, Math.min(100, amount));
    this.refresh(e.mask);
  }

  /** 슬라이더를 놓으면 이력 1개 */
  commitAmount(id: number): void {
    const from = this.pendingFrom.get(id);
    this.pendingFrom.delete(id);
    const e = this.edits.find((x) => x.id === id);
    if (!e || from === undefined || from === e.amount) return;
    this.history.push({
      bytes: 64,
      undo: () => { e.amount = from; this.refresh(e.mask); },
      dispose: () => {},
    });
  }

  /** 직접 잡은 영역을 옮기거나 크기를 바꾸는 동안 실시간 반영 */
  setMask(id: number, mask: SkinMask): void {
    const e = this.edits.find((x) => x.id === id);
    if (!e) return;
    if (!this.pendingMask.has(id)) this.pendingMask.set(id, e.mask);
    const old = e.mask;
    e.mask = mask;
    this.layer.update(this.edits, unionRect(maskBounds(old), maskBounds(mask)));
    this.onChange();
  }

  /** 손을 떼면 이력 1개 */
  commitMask(id: number): void {
    const from = this.pendingMask.get(id);
    this.pendingMask.delete(id);
    const e = this.edits.find((x) => x.id === id);
    if (!e || !from || from === e.mask) return;
    const to = e.mask;
    this.history.push({
      bytes: 64,
      undo: () => {
        e.mask = from;
        this.layer.update(this.edits, unionRect(maskBounds(from), maskBounds(to)));
        this.onChange();
      },
      dispose: () => {},
    });
  }

  /** 진행 중 이동 취소 */
  cancelMask(id: number): void {
    const from = this.pendingMask.get(id);
    if (from) this.setMask(id, from);
    this.pendingMask.delete(id);
  }

  clear(): void {
    this.pendingMask.clear();
    this.edits = [];
    this.selectedId = null;
    this.pendingFrom.clear();
  }
}
