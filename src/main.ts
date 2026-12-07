import './style.css';
import { loadPhoto } from './image/load';
import { createGL } from './render/gl';
import { Renderer } from './render/renderer';
import { DisplacementField } from './render/displacement';
import { History } from './history';
import { LiquifyTool } from './tools/liquify';
import { SkinLayer } from './render/skinLayer';
import { SkinTool } from './tools/skin';
import { BrushOverlay, OFFSET_DEFAULT, brushPoint } from './ui/brushOverlay';
import { clampCamera, fitCamera, pinchCamera, type Camera } from './view/camera';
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
if ('error' in res) {
  showError(res.error);
} else {
  start(res.gl, res.caps);
}

function start(gl: WebGL2RenderingContext, caps: import('./render/gl').GLCaps) {
  const renderer = new Renderer(gl, caps);
  let camera: Camera = { scale: 1, tx: 0, ty: 0 };
  let photo: HTMLCanvasElement | null = null;
  let field: DisplacementField | null = null;
  const history = new History();
  let liquify: LiquifyTool | null = null;
  let skinLayer: SkinLayer | null = null;
  let skin: SkinTool | null = null;

  const viewSize = (): Size => ({ w: canvas.clientWidth, h: canvas.clientHeight });

  function setCamera(c: Camera) {
    camera = photo ? clampCamera(c, renderer.size, viewSize()) : c;
    renderer.setCamera(camera);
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
    field?.dispose();
    field = new DisplacementField(gl, renderer.size, caps);
    renderer.setDispTexture(field.texture);
    history.clear();
    skinLayer?.dispose();
    skinLayer = new SkinLayer(gl, renderer.photoTexture!, renderer.size);
    renderer.setSkinTexture(skinLayer.texture);
    skin = new SkinTool(skinLayer, history, () => renderer.requestRender());
    const prev = liquify;
    liquify = new LiquifyTool(field, history, () => renderer.requestRender());
    if (prev) { liquify.brushPx = prev.brushPx; liquify.strength = prev.strength; }
    setCamera(fitCamera(renderer.size, viewSize()));
  }

  // ── 손가락 입력 ──
  let pinchStart: { cam: Camera; a: Point; b: Point } | null = null;
  const settings = { offsetPx: OFFSET_DEFAULT };
  const overlay = new BrushOverlay(app);
  let strokeOffset = 0;
  const brushAt = (finger: Point) => {
    const b = brushPoint(finger, strokeOffset, viewSize());
    if (liquify) overlay.show(finger, b, liquify.brushPx);
    return b;
  };
  const stroke = {
    start: (p: Point) => {
      if (!liquify) return;
      strokeOffset = settings.offsetPx; // 획 동안 간격 고정
      liquify.begin(brushAt(p), camera);
    },
    move: (p: Point) => liquify?.move(brushAt(p), camera),
    end: () => { overlay.hide(); liquify?.end(); },
    cancel: () => { overlay.hide(); liquify?.cancel(); },
  };
  const handlers: GestureHandlers = {
    strokeStart: (p) => stroke.start(p),
    strokeMove: (p) => stroke.move(p),
    strokeEnd: () => stroke.end(),
    strokeCancel: () => stroke.cancel(),
    pinchStart: (a, b) => { pinchStart = { cam: camera, a, b }; },
    pinchMove: (a, b) => {
      if (!pinchStart || !photo) return;
      setCamera(pinchCamera(pinchStart.cam, pinchStart.a, pinchStart.b, a, b, renderer.size, viewSize()));
      overlay.showZoom(camera.scale);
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
  // iOS Safari 페이지 확대 제스처 막기
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  // 테스트·디버그용 읽기 훅
  (window as unknown as { __app: unknown }).__app = {
    renderer,
    get camera() { return camera; },
    get field() { return field; },
    get liquify() { return liquify; },
    get skin() { return skin; },
    get skinLayer() { return skinLayer; },
    get photo() { return photo; },
    history,
    settings,
    undo: () => history.undo(),
    setCamera(c: Camera) { setCamera(c); return camera; },
    async loadUrl(url: string) { await loadBlob(await (await fetch(url)).blob()); },
    loadBlob,
    stroke,
  };
}
