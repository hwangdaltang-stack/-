import type { Renderer } from '../render/renderer';
import { OFFSET_MAX } from './brushOverlay';
import { sizeFromSlider, sliderFromSize, sliderFromStrength, strengthFromSlider } from './sliders';

export type ToolName = 'liquify' | 'skin';

export interface ToolbarHandlers {
  onLoad(file: File): void;
  onSave(): void;
  onUndo(): void;
  onCompare(holding: boolean): void;
  onTool(t: ToolName): void;
  onBrush(px: number): void;
  onStrength(s: number): void;
  onOffset(px: number): void;
  onSkinAmount(v: number, final: boolean): void;
  onManualArea(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, cls = '') {
  const e = document.createElement(tag);
  Object.assign(e, props);
  if (cls) e.className = cls;
  return e;
}

function slider(name: string, label: string, min: number, max: number, value: number) {
  const wrap = el('label', {}, 'slider');
  const text = el('span', { textContent: label }, 'slider-label');
  const val = el('span', {}, 'slider-value');
  const input = el('input', { type: 'range', name, min: String(min), max: String(max), step: '1', value: String(value) });
  input.setAttribute('aria-label', label);
  wrap.append(text, input, val);
  return { wrap, input, val };
}

/** 하단 도구 막대와 위쪽 막대. 버튼·슬라이더는 모두 엄지로 누르기 쉬운 48px 이상. */
export class Toolbar {
  private _tool: ToolName = 'liquify';
  private root: HTMLElement;
  private top: HTMLDivElement;
  private bottom: HTMLDivElement;
  private empty: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private toastTimer = 0;
  private liquifyRow: HTMLDivElement;
  private skinRow: HTMLDivElement;
  private undoBtn: HTMLButtonElement;
  private toolBtns: Record<ToolName, HTMLButtonElement>;
  private amount: ReturnType<typeof slider>;
  private size: ReturnType<typeof slider>;
  private strength: ReturnType<typeof slider>;
  private offset: ReturnType<typeof slider>;
  private manualBtn: HTMLButtonElement;

  constructor(root: HTMLElement, private h: ToolbarHandlers, init: { brushPx: number; strength: number; offsetPx: number }) {
    this.root = root;
    const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      if (f) h.onLoad(f);
      file.value = '';
    });
    const pick = () => file.click();

    // 사진이 없을 때
    this.empty = el('div', {}, 'empty');
    const bigLoad = el('button', { textContent: '단체사진 불러오기' }, 'big');
    bigLoad.addEventListener('click', pick);
    this.empty.append(bigLoad);

    // 위쪽 막대 (드물게 쓰는 것)
    this.top = el('div', {}, 'top');
    const load = el('button', { textContent: '불러오기' });
    load.addEventListener('click', pick);
    const save = el('button', { textContent: '저장' }, 'primary');
    save.addEventListener('click', () => h.onSave());
    this.top.append(load, el('div', {}, 'spacer'), save);

    // 아래쪽 막대
    this.bottom = el('div', {}, 'bottom');
    this.size = slider('size', '크기', 0, 1000, sliderFromSize(init.brushPx));
    this.strength = slider('strength', '세기', 0, 1000, sliderFromStrength(init.strength));
    this.offset = slider('offset', '띄우기', 0, OFFSET_MAX, init.offsetPx);
    this.size.input.addEventListener('input', () => { h.onBrush(sizeFromSlider(+this.size.input.value)); this.labels(); });
    this.strength.input.addEventListener('input', () => { h.onStrength(strengthFromSlider(+this.strength.input.value)); this.labels(); });
    this.offset.input.addEventListener('input', () => { h.onOffset(+this.offset.input.value); this.labels(); });
    this.liquifyRow = el('div', {}, 'rows');
    this.liquifyRow.append(this.size.wrap, this.strength.wrap, this.offset.wrap);

    this.amount = slider('amount', '보정 정도', 0, 100, 50);
    this.amount.input.addEventListener('input', () => { h.onSkinAmount(+this.amount.input.value, false); this.labels(); });
    this.amount.input.addEventListener('change', () => h.onSkinAmount(+this.amount.input.value, true));
    this.manualBtn = el('button', { textContent: '직접 영역 잡기' }, 'wide');
    this.manualBtn.addEventListener('click', () => h.onManualArea());
    const hint = el('div', { textContent: '보정할 얼굴을 눌러 주세요' }, 'hint');
    this.skinRow = el('div', {}, 'rows');
    this.skinRow.append(hint, this.amount.wrap, this.manualBtn);

    const buttons = el('div', {}, 'buttons');
    const liq = el('button', { textContent: '밀기' }, 'tool');
    const skin = el('button', { textContent: '피부' }, 'tool');
    liq.setAttribute('aria-label', '밀기');
    skin.setAttribute('aria-label', '피부');
    liq.addEventListener('click', () => this.setTool('liquify', true));
    skin.addEventListener('click', () => this.setTool('skin', true));
    this.toolBtns = { liquify: liq, skin };
    this.undoBtn = el('button', { textContent: '되돌리기', disabled: true });
    this.undoBtn.setAttribute('aria-label', '되돌리기');
    this.undoBtn.addEventListener('click', () => h.onUndo());
    const compare = el('button', { textContent: '전후' }, 'compare');
    compare.setAttribute('aria-label', '전후');
    const hold = (on: boolean) => (e: Event) => { e.preventDefault(); h.onCompare(on); };
    compare.addEventListener('pointerdown', hold(true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) compare.addEventListener(ev, hold(false));
    compare.addEventListener('contextmenu', (e) => e.preventDefault());
    buttons.append(liq, skin, this.undoBtn, compare);

    this.bottom.append(this.liquifyRow, this.skinRow, buttons);
    this.toastEl = el('div', { hidden: true }, 'toast');
    root.append(file, this.empty, this.top, this.bottom, this.toastEl);
    this.setTool('liquify', false);
    this.setHasPhoto(false);
    this.setSkinAmount(null);
    this.labels();
  }

  get tool(): ToolName { return this._tool; }

  private labels() {
    this.size.val.textContent = `${Math.round(sizeFromSlider(+this.size.input.value))}`;
    this.strength.val.textContent = `${Math.round(strengthFromSlider(+this.strength.input.value) * 100)}%`;
    this.offset.val.textContent = `${this.offset.input.value}`;
    this.amount.val.textContent = this.amount.input.disabled ? '' : this.amount.input.value;
  }

  setTool(t: ToolName, notify: boolean): void {
    this._tool = t;
    this.liquifyRow.hidden = t !== 'liquify';
    this.skinRow.hidden = t !== 'skin';
    for (const [k, b] of Object.entries(this.toolBtns)) b.classList.toggle('active', k === t);
    if (notify) this.h.onTool(t);
  }

  setHasPhoto(has: boolean): void {
    this.empty.hidden = has;
    this.top.hidden = !has;
    this.bottom.hidden = !has;
  }

  setCanUndo(can: boolean): void { this.undoBtn.disabled = !can; }

  /** null = 선택된 영역 없음(비활성) */
  setSkinAmount(v: number | null): void {
    this.amount.input.disabled = v === null;
    if (v !== null) this.amount.input.value = String(v);
    this.labels();
  }

  toast(msg: string, ms = 3500): void {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    if (ms > 0) this.toastTimer = window.setTimeout(() => { this.toastEl.hidden = true; }, ms);
  }

  hideToast(): void { this.toastEl.hidden = true; }

  get element(): HTMLElement { return this.root; }
}

/** 보정본을 사진 원래 크기로 JPEG(0.92)로 */
export async function exportPhoto(renderer: Renderer): Promise<Blob> {
  const img = renderer.renderFullSize();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('저장할 수 없어요'))), 'image/jpeg', 0.92));
}

/** 공유 시트(가능하면) 또는 내려받기 */
export async function saveBlob(blob: Blob, name = 'retouched.jpg'): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
