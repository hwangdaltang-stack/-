// MediaPipe wasm을 public/mediapipe로 복사하고 얼굴 모델을 public/models로 내려받는다 (이미 있으면 건너뜀).
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

mkdirSync('public/mediapipe', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe', { recursive: true });

mkdirSync('public/models', { recursive: true });
const model = 'public/models/face_landmarker.task';
if (!existsSync(model)) {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`모델 다운로드 실패: ${res.status}`);
  writeFileSync(model, Buffer.from(await res.arrayBuffer()));
  console.log('downloaded', model);
}
