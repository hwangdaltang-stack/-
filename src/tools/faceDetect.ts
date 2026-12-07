import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Face, Point } from '../types';
import { convexHull, polygonContains } from './skin';

type Conn = { start: number; end: number }[];
let landmarker: FaceLandmarker | null = null;
let loading: Promise<void> | null = null;

/** 모델·wasm을 우리 사이트(/mediapipe, /models)에서 불러온다. 외부 요청 없음. */
export function initFaceDetector(): Promise<void> {
  if (landmarker) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      const base = new URL('mediapipe', document.baseURI).href.replace(/\/$/, '');
      const fileset = await FilesetResolver.forVisionTasks(base);
      landmarker = await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL('models/face_landmarker.task', document.baseURI).href, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 6,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
      });
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

const DETECT_MAX = 640; // 인식기에 넣는 잘라낸 이미지의 최대 변
const MIN_FIRST_CROP = 1024; // 첫 잘라내기의 최소 변 (사진 px)

function idx(c: Conn): number[] {
  return [...new Set(c.flatMap((e) => [e.start, e.end]))];
}

/**
 * 탭 점 주변을 큰 정사각형부터 절반씩 줄여가며 잘라 인식한다.
 * 단체사진의 작은 얼굴은 사진 전체로는 놓치기 쉽기 때문.
 * viewRadius = 지금 화면에 보이는 영역의 반지름(사진 px). 확대했을 때도 최소 1024px부터 본다.
 */
export async function detectFaceAt(photo: HTMLCanvasElement, p: Point, viewRadius: number): Promise<Face | null> {
  await initFaceDetector();
  const lm = landmarker!;
  const groups = [
    FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
    FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
    FaceLandmarker.FACE_LANDMARKS_LIPS,
  ].map(idx);
  const ovalIdx = idx(FaceLandmarker.FACE_LANDMARKS_FACE_OVAL);

  const longSide = Math.max(photo.width, photo.height);
  // 크게 확대한 상태에서도 얼굴 전체가 들어가도록 최소 1024px부터 시작
  let side = Math.min(Math.max(viewRadius * 2, MIN_FIRST_CROP), longSide);
  const crop = document.createElement('canvas');
  while (side >= 128) {
    const s = Math.round(side);
    const x0 = Math.round(Math.min(Math.max(0, p.x - s / 2), Math.max(0, photo.width - s)));
    const y0 = Math.round(Math.min(Math.max(0, p.y - s / 2), Math.max(0, photo.height - s)));
    const cw = Math.min(s, photo.width), ch = Math.min(s, photo.height);
    const k = Math.min(1, DETECT_MAX / Math.max(cw, ch));
    crop.width = Math.round(cw * k);
    crop.height = Math.round(ch * k);
    crop.getContext('2d')!.drawImage(photo, x0, y0, cw, ch, 0, 0, crop.width, crop.height);
    const res = lm.detect(crop);
    for (const marks of res.faceLandmarks) {
      const toImg = (i: number): Point => ({ x: x0 + marks[i].x * cw, y: y0 + marks[i].y * ch });
      const oval = convexHull(ovalIdx.map(toImg));
      if (!polygonContains(oval, p)) continue;
      const xs = oval.map((q) => q.x), ys = oval.map((q) => q.y);
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      return { box, oval, exclude: groups.map((g) => convexHull(g.map(toImg))) };
    }
    side /= 2;
  }
  return null;
}
