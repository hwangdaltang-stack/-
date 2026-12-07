import type { Point, Size } from '../types';

export const OFFSET_DEFAULT = 70;
export const OFFSET_MAX = 120;

/** 붓 위치 = 손가락보다 offset만큼 위. 화면 위쪽 끝을 넘지 않는다. */
export function brushPoint(finger: Point, offsetPx: number, _view: Size): Point {
  return { x: finger.x, y: Math.max(0, finger.y - offsetPx) };
}

/** 붓 원·손가락 연결선·배율 표시 (DOM, WebGL 그리기와 분리) */
export class BrushOverlay {
  private circle: HTMLDivElement;
  private line: HTMLDivElement;
  private zoom: HTMLDivElement;
  private zoomTimer = 0;

  constructor(parent: HTMLElement) {
    this.circle = document.createElement('div');
    this.circle.className = 'brush';
    this.line = document.createElement('div');
    this.line.className = 'brush-line';
    this.zoom = document.createElement('div');
    this.zoom.className = 'zoom';
    for (const el of [this.line, this.circle, this.zoom]) {
      el.hidden = true;
      parent.appendChild(el);
    }
  }

  show(finger: Point, brush: Point, radiusPx: number): void {
    const c = this.circle;
    c.hidden = false;
    c.style.width = c.style.height = `${radiusPx * 2}px`;
    c.style.transform = `translate(${brush.x - radiusPx}px, ${brush.y - radiusPx}px)`;
    const dx = finger.x - brush.x, dy = finger.y - brush.y;
    const len = Math.hypot(dx, dy);
    this.line.hidden = len < 1;
    if (len >= 1) {
      this.line.style.width = `${len}px`;
      this.line.style.transform = `translate(${brush.x}px, ${brush.y}px) rotate(${Math.atan2(dy, dx)}rad)`;
    }
  }

  hide(): void {
    this.circle.hidden = true;
    this.line.hidden = true;
  }

  showZoom(scale: number): void {
    this.zoom.textContent = `${Math.round(scale * 100)}%`;
    this.zoom.hidden = false;
    clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => { this.zoom.hidden = true; }, 1000);
  }
}
