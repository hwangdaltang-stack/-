import './style.css';
import { loadPhoto } from './image/load';
import { createGL, type GLCaps } from './render/gl';
import { Renderer } from './render/renderer';
import { DisplacementField } from './render/displacement';
import { SkinLayer } from './render/skinLayer';
import { History } from './history';
import { LiquifyTool } from './tools/liquify';
import { SkinTool, maskContains, type SkinMask } from './tools/skin';
import { detectFaceAt, initFaceDetector } from './tools/faceDetect';
import { BrushOverlay, OFFSET_DEFAULT, brushPoint } from './ui/brushOverlay';
import { EllipseOverlay } from './ui/ellipseOverlay';
import { Toolbar, exportPhoto, saveBlob, type ToolName } from './ui/toolbar';
import { clampCamera, fitCamera, pinchCamera, screenToImage, type Camera } from './view/camera';
import { GestureRouter, type GestureHandlers } from './view/gestures';
import type { Point, Size } from './types';

const app = document.getElementById('app')!;

function showError(reason: string) {
  let el = app.querySelector<HTMLDivElement>('.error');
  if (!el) {
    el = document.createElement('div');
    el.className = 'error';
    app.appendChild(el);
  }
  el.textContent = `이 폰에서는 보정 화면을 열 수 없어요: ${reason}`;
}

const canvas = document.createElement('canvas');
canvas.id = 'view';
app.appendChild(canvas);

canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  showError('그래픽 메모리가 부족해요. 다른 앱을 닫고 다시 열어 주세요');
});

const res = createGL(canvas);
if ('error' in res) showError(res.error);
else start(res.gl, res.caps);

function start(gl: WebGL2RenderingContext, caps: GLCaps) {
  const renderer = new Renderer(gl, caps);
  const history = new History();
  const settings = { offsetPx: OFFSET_DEFAULT };
  let camera: Camera = { scale: 1, tx: 0, ty: 0 };
  let photo: HTMLCanvasElement | null = null;
  let field: DisplacementField | null = null;
  let skinLayer: SkinLayer | null = null;
  let liquify: LiquifyTool | null = null;
  let skin: SkinTool | null = null;
  const brush = { px: 40, strength: 0.3 };

  const brushOverlay = new BrushOverlay(app);
  const ellipseOverlay = new EllipseOverlay(app);
  const viewSize = (): Size => ({ w: canvas.clientWidth, h: canvas.clientHeight });

  const toolbar = new Toolbar(app, {
    onLoad: (f) => void loadBlob(f).catch((e) => toolbar.toast((e as Error).message)),
    onSave: () => void save(),
    onUndo: () => {
      // 보정 중인 손가락이 있으면 무시 (진행 중인 획의 기준 상태가 꼬이지 않게)
      if (liquify?.active || skinDrag?.kind === 'move') return;
      history.undo();
      sync();
    },
    onCompare: (on) => renderer.setMode(on ? 'original' : 'edited'),
    onTool: () => sync(),
    onBrush: (px) => { brush.px = px; if (liquify) liquify.brushPx = px; },
    onStrength: (s) => { brush.strength = s; if (liquify) liquify.strength = s; },
    onOffset: (px) => { settings.offsetPx = px; },
    onSkinAmount: (v, final) => {
      const sel = skin?.selected;
      if (!sel || !skin) return;
      skin.setAmount(sel.id, v);
      if (final) skin.commitAmount(sel.id);
    },
    onManualArea: () => manualArea(),
  }, { brushPx: brush.px, strength: brush.strength, offsetPx: settings.offsetPx });

  history.onChange(() => sync());

  /** 화면 표시를 현재 상태에 맞춤 */
  function sync() {
    toolbar.setCanUndo(history.canUndo);
    const sel = toolbar.tool === 'skin' ? skin?.selected ?? null : null;
    toolbar.setSkinAmount(sel ? sel.amount : null);
    const m = sel?.mask;
    ellipseOverlay.show(m && m.kind === 'ellipse' ? m : null, camera);
  }

  function setCamera(c: Camera) {
    camera = photo ? clampCamera(c, renderer.size, viewSize()) : c;
    renderer.setCamera(camera);
    sync();
  }

  function onResize() {
    renderer.resize(viewSize(), window.devicePixelRatio || 1);
    if (photo) setCamera(camera);
  }
  new ResizeObserver(onResize).observe(canvas);
  onResize();

  async function loadBlob(blob: Blob) {
    photo = await loadPhoto(blob);
    renderer.setPhoto(photo);
    history.clear();
    field?.dispose();
    field = new DisplacementField(gl, renderer.size, caps);
    renderer.setDispTexture(field.texture);
    skinLayer?.dispose();
    skinLayer = new SkinLayer(gl, renderer.photoTexture!, renderer.size);
    renderer.setSkinTexture(skinLayer.texture);
    const redraw = () => renderer.requestRender();
    liquify = new LiquifyTool(field, history, redraw);
    liquify.brushPx = brush.px;
    liquify.strength = brush.strength;
    skin = new SkinTool(skinLayer, history, () => { redraw(); sync(); });
    toolbar.setHasPhoto(true);
    setCamera(fitCamera(renderer.size, viewSize()));
    void initFaceDetector().catch(() => {}); // 미리 불러두기
  }

  async function save() {
    if (!photo) return;
    toolbar.toast('저장하는 중…', 0);
    try {
      await saveBlob(await exportPhoto(renderer));
      toolbar.hideToast();
    } catch (e) {
      toolbar.toast((e as Error).message);
    }
  }

  // ── 피부: 얼굴 누르기, 직접 영역 잡기 ──
  let lastMissed: Point | null = null;

  async function tapSkin(screenP: Point) {
    if (!skin || !photo) return;
    const p = screenToImage(camera, screenP);
    const existing = skin.editAt(p);
    if (existing) { skin.choose(existing.id); sync(); return; }
    toolbar.toast('얼굴 찾는 중…', 0);
    const v = viewSize();
    const viewRadius = Math.max(v.w, v.h) / 2 / camera.scale;
    try {
      const face = await detectFaceAt(photo, p, viewRadius);
      if (face) {
        toolbar.hideToast();
        skin.select({ kind: 'face', face });
      } else {
        lastMissed = p;
        toolbar.toast('얼굴을 찾지 못했어요. 아래 ‘직접 영역 잡기’로 잡아 주세요');
      }
    } catch {
      lastMissed = p;
      toolbar.toast('얼굴 인식을 쓸 수 없어요. ‘직접 영역 잡기’로 잡아 주세요');
    }
    sync();
  }

  function manualArea() {
    if (!skin || !photo) return;
    const v = viewSize();
    const c = lastMissed ?? screenToImage(camera, { x: v.w / 2, y: v.h / 2 });
    lastMissed = null;
    toolbar.hideToast();
    skin.select({ kind: 'ellipse', cx: c.x, cy: c.y, rx: 60 / camera.scale, ry: 75 / camera.scale, rot: 0 });
    sync();
  }

  // 타원 크기 핸들
  {
    let start: { id: number; mask: Extract<SkinMask, { kind: 'ellipse' }> } | null = null;
    const hEl = ellipseOverlay.handle;
    hEl.addEventListener('pointerdown', (e) => {
      const sel = skin?.selected;
      if (!sel || sel.mask.kind !== 'ellipse') return;
      hEl.setPointerCapture(e.pointerId);
      start = { id: sel.id, mask: sel.mask };
    });
    hEl.addEventListener('pointermove', (e) => {
      if (!start || !skin) return;
      const r = canvas.getBoundingClientRect();
      const p = screenToImage(camera, { x: e.clientX - r.left, y: e.clientY - r.top });
      const min = 8 / camera.scale;
      const rx = Math.max(min, Math.abs(p.x - start.mask.cx) / Math.SQRT1_2);
      const ry = Math.max(min, Math.abs(p.y - start.mask.cy) / Math.SQRT1_2);
      skin.setMask(start.id, { ...start.mask, rx, ry });
      sync();
    });
    const end = () => { if (start && skin) skin.commitMask(start.id); start = null; sync(); };
    hEl.addEventListener('pointerup', end);
    hEl.addEventListener('pointercancel', end);
  }

  // ── 한 손가락 ──
  let strokeOffset = 0;
  let skinDrag: { kind: 'tap'; at: Point; moved: boolean } | { kind: 'move'; id: number; from: Point; mask: Extract<SkinMask, { kind: 'ellipse' }> } | null = null;

  const brushAt = (finger: Point) => {
    const b = brushPoint(finger, strokeOffset, viewSize());
    brushOverlay.show(finger, b, liquify?.brushPx ?? brush.px);
    return b;
  };

  const tool = (): ToolName => toolbar.tool;
  const stroke = {
    start(p: Point) {
      if (tool() === 'liquify') {
        if (!liquify) return;
        strokeOffset = settings.offsetPx; // 획 동안 간격 고정
        liquify.begin(brushAt(p), camera);
        return;
      }
      const sel = skin?.selected;
      const ip = screenToImage(camera, p);
      if (sel && sel.mask.kind === 'ellipse' && maskContains(sel.mask, ip)) {
        skinDrag = { kind: 'move', id: sel.id, from: ip, mask: sel.mask };
      } else {
        skinDrag = { kind: 'tap', at: p, moved: false };
      }
    },
    move(p: Point) {
      if (tool() === 'liquify') { liquify?.move(brushAt(p), camera); return; }
      if (!skinDrag || !skin) return;
      if (skinDrag.kind === 'tap') {
        if (Math.hypot(p.x - skinDrag.at.x, p.y - skinDrag.at.y) > 10) skinDrag.moved = true;
        return;
      }
      const ip = screenToImage(camera, p);
      skin.setMask(skinDrag.id, { ...skinDrag.mask, cx: skinDrag.mask.cx + ip.x - skinDrag.from.x, cy: skinDrag.mask.cy + ip.y - skinDrag.from.y });
      sync();
    },
    end() {
      if (tool() === 'liquify') { brushOverlay.hide(); liquify?.end(); return; }
      const d = skinDrag;
      skinDrag = null;
      if (!d || !skin) return;
      if (d.kind === 'move') { skin.commitMask(d.id); sync(); }
      else if (!d.moved) void tapSkin(d.at);
    },
    cancel() {
      if (tool() === 'liquify') { brushOverlay.hide(); liquify?.cancel(); return; }
      if (skinDrag?.kind === 'move' && skin) { skin.cancelMask(skinDrag.id); sync(); }
      skinDrag = null;
    },
  };

  // ── 두 손가락 ──
  let pinchStart: { cam: Camera; a: Point; b: Point } | null = null;
  const handlers: GestureHandlers = {
    strokeStart: (p) => stroke.start(p),
    strokeMove: (p) => stroke.move(p),
    strokeEnd: () => stroke.end(),
    strokeCancel: () => stroke.cancel(),
    pinchStart: (a, b) => { pinchStart = { cam: camera, a, b }; },
    pinchMove: (a, b) => {
      if (!pinchStart || !photo) return;
      setCamera(pinchCamera(pinchStart.cam, pinchStart.a, pinchStart.b, a, b, renderer.size, viewSize()));
      brushOverlay.showZoom(camera.scale);
    },
    pinchEnd: () => { pinchStart = null; },
  };
  const router = new GestureRouter(handlers);
  const local = (e: PointerEvent): Point => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    router.down(e.pointerId, local(e));
  });
  canvas.addEventListener('pointermove', (e) => router.move(e.pointerId, local(e)));
  canvas.addEventListener('pointerup', (e) => router.up(e.pointerId));
  canvas.addEventListener('pointercancel', (e) => router.cancel(e.pointerId));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // iOS Safari 페이지 확대 제스처 막기
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  // 테스트·디버그용 읽기 훅
  (window as unknown as { __app: unknown }).__app = {
    renderer,
    history,
    settings,
    get camera() { return camera; },
    setCamera(c: Camera) { setCamera(c); return camera; },
    get field() { return field; },
    get liquify() { return liquify; },
    get skin() { return skin; },
    get skinLayer() { return skinLayer; },
    get photo() { return photo; },
    undo: () => history.undo(),
    exportPhoto: () => exportPhoto(renderer),
    async loadUrl(url: string) { await loadBlob(await (await fetch(url)).blob()); },
    loadBlob,
  };
}
