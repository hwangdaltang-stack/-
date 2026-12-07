import './style.css';
import { loadPhoto } from './image/load';
import { createGL } from './render/gl';
import { Renderer } from './render/renderer';
import { clampCamera, fitCamera, type Camera } from './view/camera';
import type { Size } from './types';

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
    setCamera(fitCamera(renderer.size, viewSize()));
  }

  // 테스트·디버그용 읽기 훅
  (window as unknown as { __app: unknown }).__app = {
    renderer,
    get camera() { return camera; },
    setCamera(c: Camera) { setCamera(c); return camera; },
    async loadUrl(url: string) { await loadBlob(await (await fetch(url)).blob()); },
    loadBlob,
  };
}
