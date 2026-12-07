import type { Point } from '../types';

export interface GestureHandlers {
  strokeStart(p: Point): void;
  strokeMove(p: Point): void;
  strokeEnd(): void;
  strokeCancel(): void;
  pinchStart(a: Point, b: Point): void;
  pinchMove(a: Point, b: Point): void;
  pinchEnd(): void;
}

type Mode = 'idle' | 'stroke' | 'pinch' | 'blocked';

/**
 * 손가락 1개 = 보정(stroke), 2개 = 확대·이동(pinch).
 * 획 중 두 번째 손가락이 닿으면 획을 취소하고 핀치로 전환한다.
 * 핀치가 끝나면 모든 손가락을 뗄 때까지 보정하지 않는다(남은 한 손가락으로 다시 핀치는 가능).
 * 좌표는 화면 CSS px.
 */
export class GestureRouter {
  private mode: Mode = 'idle';
  private pts = new Map<number, Point>();
  constructor(private h: GestureHandlers) {}

  private pair(): [Point, Point] {
    const [a, b] = [...this.pts.values()];
    return [a, b];
  }

  down(id: number, p: Point): void {
    if (this.pts.size >= 2) return; // 세 번째 손가락 무시
    if (this.mode === 'idle') {
      this.pts.set(id, p);
      this.mode = 'stroke';
      this.h.strokeStart(p);
      return;
    }
    if (this.mode === 'stroke' || this.mode === 'blocked') {
      if (this.mode === 'stroke') this.h.strokeCancel();
      this.pts.set(id, p);
      this.mode = 'pinch';
      this.h.pinchStart(...this.pair());
    }
  }

  move(id: number, p: Point): void {
    if (!this.pts.has(id)) return;
    this.pts.set(id, p);
    if (this.mode === 'stroke') this.h.strokeMove(p);
    else if (this.mode === 'pinch') this.h.pinchMove(...this.pair());
  }

  up(id: number): void {
    this.release(id, false);
  }

  cancel(id: number): void {
    this.release(id, true);
  }

  private release(id: number, cancelled: boolean): void {
    if (!this.pts.delete(id)) return;
    if (this.mode === 'stroke') {
      if (cancelled) this.h.strokeCancel();
      else this.h.strokeEnd();
      this.mode = 'idle';
    } else if (this.mode === 'pinch') {
      this.h.pinchEnd();
      this.mode = 'blocked';
    }
    if (this.pts.size === 0) this.mode = 'idle';
  }
}
