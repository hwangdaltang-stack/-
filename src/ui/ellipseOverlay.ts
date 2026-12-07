import type { Camera } from '../view/camera';

export type Ellipse = { cx: number; cy: number; rx: number; ry: number };

/** 직접 잡은 타원 영역 표시 + 크기 핸들(48px). 좌표는 사진 기준, 화면 위치는 카메라로 계산. */
export class EllipseOverlay {
  private box: HTMLDivElement;
  readonly handle: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.box = document.createElement('div');
    this.box.className = 'ellipse';
    this.handle = document.createElement('div');
    this.handle.className = 'ellipse-handle';
    this.handle.setAttribute('aria-label', '영역 크기');
    this.box.hidden = this.handle.hidden = true;
    parent.append(this.box, this.handle);
  }

  show(e: Ellipse | null, cam: Camera): void {
    if (!e) { this.box.hidden = this.handle.hidden = true; return; }
    this.box.hidden = this.handle.hidden = false;
    const x = e.cx * cam.scale + cam.tx, y = e.cy * cam.scale + cam.ty;
    const rx = e.rx * cam.scale, ry = e.ry * cam.scale;
    Object.assign(this.box.style, { width: `${rx * 2}px`, height: `${ry * 2}px`, transform: `translate(${x - rx}px, ${y - ry}px)` });
    // 핸들은 오른쪽 아래 45° 지점
    const hx = x + rx * Math.SQRT1_2, hy = y + ry * Math.SQRT1_2;
    this.handle.style.transform = `translate(${hx - 24}px, ${hy - 24}px)`;
  }
}
