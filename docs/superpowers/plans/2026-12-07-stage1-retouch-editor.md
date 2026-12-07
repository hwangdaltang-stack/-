# 1단계 보정 화면 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 폰 브라우저에서 단체사진 한 장을 800%까지 확대해 작은 붓으로 밀기·피부 보정·되돌리기·전후 비교를 할 수 있는 정적 웹앱.

**Architecture:** 원본은 WebGL 텍스처로 불변 보관하고, 피부 보정 레이어와 변형 맵(RG16F)을 GPU에서 합성해 그린다. 화면↔사진 좌표 변환은 `camera.ts` 한 곳에서만 하며, 모든 도구는 사진 좌표로 동작한다. 손가락 입력은 순수 상태기계(`gestures.ts`)가 "보정"과 "확대"로 나눈다.

**Tech Stack:** Vite, TypeScript(strict), WebGL2, @mediapipe/tasks-vision(Face Landmarker), Vitest, Playwright(사전 설치된 Chromium, 터치 흉내), Cloudflare Pages.

**Spec:** `docs/superpowers/specs/2026-12-07-stage1-retouch-editor-design.md`

## Global Constraints

- 원본 픽셀은 절대 수정하지 않는다. 보정은 변형 맵과 `SkinEdit[]`로만 존재한다.
- 불러오기: 긴 변 ≤ 4032px는 그대로, 초과 시 긴 변 4032px로 축소. EXIF 회전 반영.
- 배율 `scale` = 화면 CSS px / 사진 px. 최소 = 화면 맞춤 배율, 최대 = 8 (800%).
- 붓 크기 4~200 화면 CSS px, 세기 1~100%, 붓 띄우기 기본 70px(0~120px).
- 터치 대상 최소 48×48 CSS px, 버튼·슬라이더는 화면 아래쪽.
- 되돌리기 저장 상한 200MB, 초과 시 가장 오래된 단계부터 폐기. redo 없음.
- 사진·얼굴 데이터는 외부로 전송하지 않는다. MediaPipe wasm·모델 파일은 우리 사이트(`public/`)에서 제공.
- 기준 브라우저: 아이폰 Safari(최신 2개 메이저), 안드로이드 Chrome.
- 서버, 로그인, 방 기능 없음.

## Review Focus

1. **세로로 찍힌(EXIF 회전) 사진** → 똑바로 보이고, 밀기 위치가 손가락과 일치해야 한다. (Task 2 테스트)
2. **단체사진 속 작은 얼굴** (사진 폭의 5% 크기) → 탭하면 잡혀야 한다. 전체 사진을 한 번에 인식하면 작은 얼굴을 놓치므로 탭 주변을 잘라 인식한다. (Task 8 테스트)
3. **밀기 도중 두 번째 손가락** → 진행 중인 밀기는 흔적 없이 취소되고 확대로 전환. (Task 4, Task 6 테스트)
4. **사진 가장자리·화면 위쪽 끝에서 밀기**(띄운 붓이 화면 밖) → 오류·번짐 없이 사진 안 영역만 변형. (Task 5, Task 7 테스트)
5. **아이폰 메모리/GPU 한계** (4032×3024, half-float 렌더 미지원, WebGL 컨텍스트 손실) → 첫 화면에 원인과 함께 안내 문구, 앱이 하얗게 멈추지 않음. (Task 3 테스트)

---

## 파일 구조

```
index.html                     앱 껍데기, viewport meta(user-scalable=no)
package.json, tsconfig.json, vite.config.ts, vitest.config.ts, playwright.config.ts
public/mediapipe/              tasks-vision wasm (빌드 전 스크립트로 복사)
public/models/face_landmarker.task
scripts/fetch-assets.mjs       wasm 복사 + 모델 다운로드
src/main.ts                    조립: 불러오기 → 렌더러 → 입력 → UI
src/types.ts                   Point, Rect, Size
src/view/camera.ts             배율·이동, 좌표 변환 (순수 함수)
src/view/gestures.ts           포인터 → 보정/확대 분기 (순수 상태기계)
src/image/load.ts              파일 → 회전 반영·축소된 캔버스
src/render/gl.ts               WebGL2 컨텍스트, 기능 검사, 공용 헬퍼
src/render/renderer.ts         최종 합성 그리기
src/render/displacement.ts     변형 맵 텍스처와 밀기 셰이더
src/render/skinLayer.ts        피부 보정 레이어 계산 셰이더
src/render/shaders/*.glsl      셰이더 소스
src/tools/liquify.ts           밀기 도구 (붓 환산, 획 쪼개기, 이력 항목)
src/tools/faceDetect.ts        탭 주변 얼굴 찾기
src/tools/skin.ts              피부 마스크 정의, SkinEdit 관리
src/history.ts                 되돌리기 스택
src/ui/toolbar.ts              하단 버튼·슬라이더
src/ui/brushOverlay.ts         붓 원·손가락 연결선·배율 표시
tests/unit/*.test.ts           Vitest
tests/e2e/*.spec.ts            Playwright
tests/fixtures/                시험 사진 (직접 만든 합성 이미지 + 공개 라이선스 단체사진 1장)
```

---

### Task 1: 프로젝트 뼈대 + 카메라 좌표 계산

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/types.ts`, `src/view/camera.ts`
- Test: `tests/unit/camera.test.ts`

**Interfaces:**
- Produces:
  - `type Point = {x:number; y:number}`, `type Size = {w:number; h:number}`, `type Rect = {x:number; y:number; w:number; h:number}` (`src/types.ts`)
  - `type Camera = {scale:number; tx:number; ty:number}` — 화면 = 사진 × scale + (tx,ty)
  - `screenToImage(cam: Camera, p: Point): Point`, `imageToScreen(cam: Camera, p: Point): Point`
  - `fitCamera(img: Size, view: Size): Camera` — 사진 전체가 가운데 들어가는 배율
  - `const MAX_SCALE = 8`
  - `pinchCamera(start: Camera, a0: Point, b0: Point, a1: Point, b1: Point, img: Size, view: Size): Camera` — 시작 두 점 → 현재 두 점으로 확대·이동, 두 점 중점 아래 사진 위치가 유지됨
  - `clampCamera(cam: Camera, img: Size, view: Size): Camera` — scale을 [fit, MAX_SCALE]로, 사진이 화면 밖으로 완전히 나가지 않게(사진이 화면보다 작으면 가운데 정렬)

- [ ] **Step 1:** `npm create vite`(vanilla-ts) 수준의 최소 구성을 직접 작성하고 `vitest`, `@playwright/test`(사전 설치된 브라우저 사용, `playwright install` 금지), `typescript` 설치. `npm run dev|build|test|e2e` 스크립트.
- [ ] **Step 2: 실패하는 테스트 작성** — `tests/unit/camera.test.ts`
  ```ts
  test('왕복 변환 오차 < 0.01px (배율 0.1~8)', ...)       // 무작위 점 100개 × 배율 [0.1,0.5,1,4,8]
  test('fitCamera: 4032x3024를 390x844에 맞추면 scale≈390/4032, 세로 가운데', ...)
  test('pinch: 두 손가락 간격 4배 → scale 4배, 중점 아래 사진 좌표 불변(오차<0.01)', ...)
  test('clamp: scale 20 요청 → 8', ...)
  test('clamp: 맞춤보다 작게 축소 요청 → 맞춤 배율', ...)
  test('clamp: 사진을 화면 밖으로 완전히 밀면 가장자리가 화면 안에 남음', ...)
  ```
- [ ] **Step 3:** `npx vitest run tests/unit/camera.test.ts` → FAIL (모듈 없음)
- [ ] **Step 4:** `src/view/camera.ts` 구현
- [ ] **Step 5:** 같은 명령 → PASS
- [ ] **Step 6:** Commit `feat: 프로젝트 뼈대와 카메라 좌표 변환`

---

### Task 2: 사진 불러오기 (회전 반영·축소)

**Files:**
- Create: `src/image/load.ts`, `tests/fixtures/` (합성 이미지 생성 스크립트 `tests/fixtures/make.mjs`: 격자 무늬 6000×4000 JPEG, EXIF Orientation=6인 400×300 JPEG)
- Test: `tests/unit/load.test.ts`, `tests/e2e/load.spec.ts`

**Interfaces:**
- Produces:
  - `targetSize(src: Size, maxLong = 4032): Size` — 비율 유지, 정수 반올림, 작으면 그대로
  - `loadPhoto(file: Blob): Promise<HTMLCanvasElement>` — `<img>` 디코드(브라우저가 EXIF 회전 적용, `image-orientation: from-image`) → `targetSize` 크기 캔버스에 그리기. 실패 시 `Error('사진을 열 수 없어요')`

- [ ] **Step 1: 실패 테스트** — unit: `targetSize({w:6000,h:4000}) → {w:4032,h:2688}`, `{w:3000,h:4000} → {w:3024,h:4032}`, `{w:1000,h:800} → 그대로`. e2e: 회전 픽스처를 불러온 캔버스 크기가 300×400(세로)인지, 6000×4000 픽스처 → 4032×2688.
- [ ] **Step 2:** `npx vitest run tests/unit/load.test.ts` → FAIL
- [ ] **Step 3:** 구현. e2e는 `src/main.ts`에 임시 테스트 훅 `window.__app` 노출(이후 Task에서도 사용, 프로덕션 빌드에서도 무해한 읽기 전용).
- [ ] **Step 4:** `npx vitest run` + `npx playwright test tests/e2e/load.spec.ts --trace off` → PASS
- [ ] **Step 5:** Commit `feat: 사진 불러오기(회전·축소)`

---

### Task 3: WebGL 렌더러 + 기능 검사

**Files:**
- Create: `src/render/gl.ts`, `src/render/renderer.ts`, `src/render/shaders/composite.glsl`, `src/main.ts`(조립 시작)
- Test: `tests/e2e/render.spec.ts`

**Interfaces:**
- Consumes: `Camera`, `loadPhoto`
- Produces:
  - `createGL(canvas: HTMLCanvasElement): {gl: WebGL2RenderingContext; caps: GLCaps} | {error: string}` — `GLCaps = {halfFloatRender: boolean; floatRender: boolean; maxTexture: number}`. 변형 맵 렌더 대상 형식 결정: `EXT_color_buffer_half_float`(또는 `EXT_color_buffer_float`) 없으면 `error`
  - `class Renderer { constructor(gl, caps); setPhoto(src: HTMLCanvasElement): void; setCamera(cam: Camera): void; setMode(m: 'edited'|'original'): void; requestRender(): void; readScreenPixel(p: Point): [number,number,number,number] /*테스트용*/ ; get displacement(): DisplacementField /*Task 5*/ ; get skin(): SkinLayer /*Task 8*/ }`
  - 캔버스 내부 해상도 = CSS 크기 × devicePixelRatio. 텍스처 필터: 축소 시 mipmap(LINEAR_MIPMAP_LINEAR), 확대 시 LINEAR.
  - 합성 셰이더 입력: `uPhoto`(원본), `uSkin`(피부 레이어, 초기엔 원본과 동일), `uDisp`(변형 맵, 초기 0). 화면 픽셀 → 사진 좌표 p → `uSkin` at `p + D(p)`. `original` 모드는 `uPhoto` at p.
  - 이 Task에서는 피부·변형 맵 자리에 원본/0 텍스처를 꽂아 둔다.
  - 실패 처리: 오류·`webglcontextlost` 시 화면 가운데 안내 문구(`이 폰에서는 보정 화면을 열 수 없어요: <원인>`).
- [ ] **Step 1: 실패 테스트** (Playwright, chromium, 뷰포트 390×844, deviceScaleFactor 3, hasTouch)
  ```ts
  test('격자 픽스처 표시: 특정 사진 좌표의 색이 화면 해당 위치에 나옴 (scale 1, 8)', ...)
  test('800% 확대 시 사진 1px 경계가 화면에서 8 CSS px 폭으로 보임(흐림 없이 선형 보간 범위 내)', ...)
  test('WebGL2 미지원 흉내(getContext 스텁 null) → 안내 문구 표시', ...)
  test('webglcontextlost 이벤트 → 안내 문구 표시', ...)
  ```
- [ ] **Step 2:** `npx playwright test tests/e2e/render.spec.ts --trace off` → FAIL
- [ ] **Step 3:** 구현. 변경 시에만 rAF 1회 그리기.
- [ ] **Step 4:** 같은 명령 → PASS. 아이폰 크기 스크린샷 저장(`test-results/`).
- [ ] **Step 5:** Commit `feat: WebGL 렌더러와 기능 검사`

---

### Task 4: 손가락 구분 + 확대/이동 연결

**Files:**
- Create: `src/view/gestures.ts`
- Modify: `src/main.ts` (캔버스 포인터 이벤트 → `GestureRouter` → 카메라)
- Test: `tests/unit/gestures.test.ts`, `tests/e2e/pinch.spec.ts`

**Interfaces:**
- Consumes: `pinchCamera`, `clampCamera`
- Produces:
  ```ts
  interface GestureHandlers {
    strokeStart(p: Point): void; strokeMove(p: Point): void; strokeEnd(): void; strokeCancel(): void;
    pinchStart(a: Point, b: Point): void; pinchMove(a: Point, b: Point): void; pinchEnd(): void;
  }
  class GestureRouter { constructor(h: GestureHandlers);
    down(id: number, p: Point): void; move(id: number, p: Point): void; up(id: number): void; cancel(id: number): void; }
  ```
  규칙: 1개 → stroke. 획 중 2번째 손가락 → `strokeCancel` 후 `pinchStart`. 2개 중 하나 뗌 → `pinchEnd`, 이후 **모든 손가락을 뗄 때까지 무시**. 3번째 손가락 무시. 좌표는 화면 CSS px.
  캔버스 CSS `touch-action:none`, `index.html`에 `user-scalable=no`, iOS `gesturestart` preventDefault.
- [ ] **Step 1: 실패 테스트** (unit, 핸들러 호출 기록 비교)
  ```ts
  test('한 손가락 down/move/up → strokeStart, strokeMove, strokeEnd', ...)
  test('획 중 두 번째 손가락 → strokeCancel, pinchStart 순서', ...)
  test('핀치 후 한 손가락만 남아 움직여도 stroke 이벤트 없음', ...)
  test('모두 뗀 뒤 새 한 손가락 → 다시 strokeStart', ...)
  test('pointercancel → 진행 중 획 strokeCancel', ...)
  ```
  e2e: CDP `Input.dispatchTouchEvent`로 두 손가락 벌리기 → `__app.camera.scale`이 4배 근처, 중점 아래 사진 좌표 유지.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npx vitest run tests/unit/gestures.test.ts` + `npx playwright test tests/e2e/pinch.spec.ts --trace off` → PASS
- [ ] **Step 5:** Commit `feat: 한/두 손가락 구분과 확대·이동`

---

### Task 5: 변형 맵과 밀기 계산 (GPU)

**Files:**
- Create: `src/render/displacement.ts`, `src/render/shaders/push.glsl`, `src/render/shaders/copy.glsl`
- Modify: `src/render/renderer.ts` (`uDisp`에 실제 변형 맵 연결)
- Test: `tests/e2e/displacement.spec.ts`

**Interfaces:**
- Consumes: `GLCaps`
- Produces:
  ```ts
  class DisplacementField {
    constructor(gl: WebGL2RenderingContext, size: Size, caps: GLCaps);
    readonly texture: WebGLTexture;           // RG16F(또는 RG32F), 사진 크기, 단위 = 사진 px
    push(center: Point, delta: Point, radius: number, strength: number): Rect; // 사진 좌표, 바뀐 영역 반환(사진 경계로 잘림)
    beginStroke(): void;                       // 현재 맵을 strokeStart 텍스처로 통째 복사 (GPU→GPU)
    takeStrokePatch(r: Rect): DisplacementPatch; // strokeStart에서 r 영역을 작은 텍스처로 복사 (되돌리기용)
    restore(p: DisplacementPatch): void;       // 패치를 현재 맵에 덮어써 이전 상태 복원
    cancelStroke(r: Rect): void;               // strokeStart의 r 영역을 현재 맵에 복원
    readRegion(r: Rect): Float32Array;         // 테스트용
  }
  type DisplacementPatch = { rect: Rect; texture: WebGLTexture; bytes: number; dispose(): void };
  ```
  밀기 셰이더(scissor = 바뀐 영역, 작은 임시 텍스처로 계산 후 복사; 같은 텍스처 읽기·쓰기 금지):
  ```
  w(p) = smoothstep(1, 0, |p − c| / r)          // 중심 1 → 가장자리 0
  D'(p) = D(p − w·s·v) − w·s·v                 // s = strength(0.01~1), v = delta
  ```
  > 설계 문서의 "변경분을 빼서 되돌리기"는, 같은 결과를 더 단순하고 정확하게 내는 "획 시작 전 영역 저장 → 되돌릴 때 덮어쓰기"로 구현한다 (되돌리기는 항상 최근 획부터이므로 동일).
  메모리: 사진 4032×3024 기준 변형 맵 2장(현재+획 시작) ≈ 98MB(RG16F).
- [ ] **Step 1: 실패 테스트** (Playwright, 페이지 안에서 실행)
  ```ts
  test('push 후 붓 반경 밖의 D는 모두 0', ...)
  test('push 중심의 D ≈ −s·v (오차 2%)', ...)
  test('세기 0.01이면 중심 이동량이 세기 1의 1%', ...)
  test('사진 모서리(0,0)에서 push → 반환 Rect가 사진 안, 오류 없음', ...)
  test('beginStroke → push 3회 → takeStrokePatch → restore → D가 시작 전과 일치(오차 < 1e-3)', ...)
  test('cancelStroke → 획 시작 전과 일치', ...)
  ```
- [ ] **Step 2:** `npx playwright test tests/e2e/displacement.spec.ts --trace off` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** Commit `feat: 변형 맵과 밀기 셰이더`

---

### Task 6: 밀기 도구 + 되돌리기

**Files:**
- Create: `src/tools/liquify.ts`, `src/history.ts`
- Modify: `src/main.ts` (stroke 핸들러 → `LiquifyTool`)
- Test: `tests/unit/liquify.test.ts`, `tests/unit/history.test.ts`, `tests/e2e/liquify.spec.ts`

**Interfaces:**
- Consumes: `DisplacementField`, `screenToImage`, `GestureHandlers`
- Produces:
  ```ts
  // history.ts
  interface HistoryEntry { bytes: number; undo(): void; dispose(): void }
  class History { constructor(maxBytes = 200 * 1024 * 1024);
    push(e: HistoryEntry): void; undo(): boolean; get canUndo(): boolean; get bytes(): number; clear(): void }
  // liquify.ts
  brushRadiusImage(screenRadius: number, cam: Camera): number   // = screenRadius / cam.scale
  splitSegment(from: Point, to: Point, radius: number): Point[]   // 간격 ≤ radius·0.25, 끝점 포함, from 제외
  class LiquifyTool { constructor(field: DisplacementField, history: History, onChange: () => void);
    brushPx: number /*4~200, 기본 40*/; strength: number /*0.01~1, 기본 0.3*/;
    begin(screenP: Point, cam: Camera): void; move(screenP: Point, cam: Camera): void; end(): void; cancel(): void; }
  ```
  `end()`는 누적 바뀐 영역(Rect 합)으로 `takeStrokePatch` → `History.push({bytes, undo: ()=>field.restore(patch), dispose})`. 움직임 없는 탭은 이력 추가 안 함. `cancel()`은 `field.cancelStroke`.
- [ ] **Step 1: 실패 테스트**
  ```ts
  test('brushRadiusImage(4, scale 4) === 1', ...)
  test('splitSegment: 길이 10, radius 4 → 간격 ≤ 1인 점 10개 이상, 마지막 = to', ...)
  test('History: 상한 초과 시 가장 오래된 항목 dispose되고 undo 불가', ...)
  test('History: undo는 최근 것부터 1개씩, 비면 false', ...)
  ```
  e2e: 격자 사진, 400% 확대, 붓 4px·세기 1%로 한 손가락 짧게 밀기 →
  `바뀐 사진 픽셀은 모두 붓 중심 반경 1px+여유 2px 안`, `되돌리기 → 화면 픽셀이 밀기 전과 동일`, `밀기 중 두 번째 손가락 → 화면이 밀기 전과 동일, 이력 0개`.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npx vitest run` + `npx playwright test tests/e2e/liquify.spec.ts --trace off` → PASS
- [ ] **Step 5:** Commit `feat: 밀기 도구와 되돌리기`

---

### Task 7: 붓 표시와 손가락 띄우기

**Files:**
- Create: `src/ui/brushOverlay.ts`
- Modify: `src/tools/liquify.ts` 호출부(`main.ts`)에서 손가락 대신 붓 위치를 넘김
- Test: `tests/unit/brushOverlay.test.ts`, `tests/e2e/brush.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  brushPoint(finger: Point, offsetPx: number, view: Size): Point  // (finger.x, finger.y − offset); y<0이면 0으로 (화면 밖으로 나가지 않음)
  class BrushOverlay { constructor(parent: HTMLElement);
    show(finger: Point, brush: Point, radiusPx: number): void; hide(): void; showZoom(scale: number): void /*“420%” 1초 표시*/ }
  ```
  `offsetPx`는 획 시작 시 고정. 원은 흰 1.5px + 검정 1.5px 두 겹 테두리, 손가락–원 사이 1px 선. DOM/CSS(transform)로 그려 WebGL 다시 그리기와 분리.
- [ ] **Step 1: 실패 테스트** — `brushPoint({x:100,y:300},70,…) → {x:100,y:230}`, `brushPoint({x:100,y:30},70,…) → y 0`, offset 0이면 손가락과 동일. e2e: 터치 중 원의 화면 위치·지름 = 붓 위치·2×brushPx, 손가락을 떼면 사라짐.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** 실행 → PASS
- [ ] **Step 5:** Commit `feat: 붓 원 표시와 손가락 띄우기`

---

### Task 8: 얼굴 찾기 + 피부 보정

**Files:**
- Create: `scripts/fetch-assets.mjs`, `src/tools/faceDetect.ts`, `src/tools/skin.ts`, `src/render/skinLayer.ts`, `src/render/shaders/skin.glsl`, `src/render/shaders/mask.glsl`
- Modify: `src/render/renderer.ts` (`uSkin` 연결), `package.json` (`predev`/`prebuild`에서 fetch-assets)
- Test: `tests/unit/skin.test.ts`, `tests/e2e/skin.spec.ts`, 픽스처: 공개 라이선스(CC0/퍼블릭 도메인) 단체사진 1장 — 출처를 `tests/fixtures/SOURCES.md`에 기록

**Interfaces:**
- Consumes: `Renderer`, `History`, `screenToImage`
- Produces:
  ```ts
  // faceDetect.ts
  type Face = { box: Rect; oval: Point[]; exclude: Point[][] /*양 눈, 양 눈썹, 입술*/ }  // 사진 좌표
  initFaceDetector(): Promise<void>                    // /mediapipe, /models에서 로드 (외부 요청 없음)
  detectFaceAt(photo: HTMLCanvasElement, p: Point, viewRadius: number): Promise<Face | null>
  ```
  `detectFaceAt`: 탭 점 중심 정사각형 잘라내기를 변 = `viewRadius×2`, ×1, ×0.5 순(사진 경계 안, 최소 128px)으로 Face Landmarker에 넣어, 탭 점을 `oval` 안에 포함하는 첫 얼굴을 사진 좌표로 변환해 반환. 없으면 null. (`viewRadius` = 현재 화면에 보이는 영역 반지름, 사진 px)
  ```ts
  // skin.ts
  type SkinMask = { kind: 'face'; face: Face } | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rot: number };
  type SkinEdit = { id: number; mask: SkinMask; amount: number /*0~100*/ };
  maskBounds(m: SkinMask): Rect                         // 깃털 여유 포함
  class SkinTool { constructor(layer: SkinLayer, history: History, onChange: () => void);
    select(mask: SkinMask): SkinEdit;  setAmount(id: number, amount: number): void /*실시간*/; commitAmount(id: number): void /*슬라이더 놓을 때 이력 1개*/ ;
    get selected(): SkinEdit | null }
  // skinLayer.ts
  class SkinLayer { constructor(gl, photoTex, size: Size); readonly texture: WebGLTexture; update(edits: SkinEdit[], dirty: Rect): void }
  ```
  `SkinLayer.update`: dirty 영역만, 원본에서 다시 계산(누적 금지). 마스크는 다각형 래스터화(oval 포함, exclude 제외) 후 가장자리 블러(얼굴 폭 3%). 보정 = 가이디드 필터(반경 ≈ 얼굴 폭 1.5%, eps 0.01) 결과와 원본을 `amount/100 × mask`로 섞고, 저주파 색 편차를 `0.3×amount/100`만큼 평균 쪽으로 당김(톤 균일화).
  얼굴 미인식 시: "직접 영역 잡기" 버튼 → 탭 위치에 타원(rx = 화면 60px/scale) 생성, 한 손가락 끌기 = 이동, 두 손가락 = 확대(카메라), 타원 핸들(48px) 끌기 = 크기.
- [ ] **Step 1: 실패 테스트**
  ```ts
  // unit
  test('maskBounds(ellipse) 가 타원과 깃털 여유를 포함', ...)
  test('setAmount 반복 후 commitAmount → 이력 1개, undo → 이전 amount', ...)
  // e2e (픽스처 단체사진)
  test('가장 작은 얼굴(사진 폭 ~5%) 탭 → Face 반환, oval이 탭 점 포함', ...)
  test('배경(하늘) 탭 → null', ...)
  test('amount 100: 마스크 안 피부 픽셀의 국소 분산 감소 ≥ 30%, 눈 영역·마스크 밖 픽셀 변화 없음(차 ≤ 1/255)', ...)
  test('피부 보정 후 밀기 → 밀린 위치에 보정된 피부가 보임', ...)
  test('네트워크 요청 감시: 사진 처리 중 외부 도메인 요청 0건', ...)
  ```
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현 (`fetch-assets.mjs`: `node_modules/@mediapipe/tasks-vision/wasm` → `public/mediapipe/`, 모델은 공식 저장소 URL에서 1회 다운로드, 이미 있으면 건너뜀)
- [ ] **Step 4:** `npx vitest run` + `npx playwright test tests/e2e/skin.spec.ts --trace off` → PASS
- [ ] **Step 5:** Commit `feat: 얼굴 찾기와 피부 보정`

---

### Task 9: 하단 도구 막대, 전후 비교, 결과 저장

**Files:**
- Create: `src/ui/toolbar.ts`, `src/style.css`
- Modify: `src/main.ts`
- Test: `tests/e2e/toolbar.spec.ts`

**Interfaces:**
- Consumes: `LiquifyTool`, `SkinTool`, `History`, `Renderer.setMode`, `detectFaceAt`, `BrushOverlay`
- Produces:
  ```ts
  type ToolName = 'liquify' | 'skin';
  class Toolbar { constructor(root: HTMLElement, deps: {...위 Consumes}); get tool(): ToolName }
  exportPhoto(renderer: Renderer): Promise<Blob>  // 사진 원래 크기(불러온 크기)로 오프스크린 렌더 → JPEG 0.92
  ```
  배치(세로 화면): 상단 `[불러오기] … [저장] 배율` / 하단 1줄 = 현재 도구 슬라이더(밀기: 크기·세기, 피부: 보정 정도) / 하단 2줄 = `[밀기] [피부] [↶ 되돌리기] [전후(꾹)]`. 모든 터치 대상 ≥ 48px, 하단은 `env(safe-area-inset-bottom)` 여백. 설정(⚙)에 붓 띄우기 거리 슬라이더.
  전후: 버튼 `pointerdown` → `setMode('original')`, `pointerup/cancel/leave` → `'edited'`. 카메라 유지.
  저장: `navigator.share({files})` 가능하면 공유 시트, 아니면 `<a download>`.
  사진 없을 때: 가운데 큰 `[단체사진 불러오기]` 버튼만.
- [ ] **Step 1: 실패 테스트**
  ```ts
  test('모든 버튼·슬라이더 bounding box ≥ 48×48, 화면 아래쪽 40% 안 (불러오기·저장·배율 제외)', ...)
  test('전후 버튼 누르는 동안 화면 = 원본, 떼면 보정본, 배율 그대로', ...)
  test('되돌리기 버튼: 이력 없으면 비활성', ...)
  test('저장: 결과 Blob 크기 = 불러온 사진 크기, 밀기 반영됨', ...)
  ```
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npm test && npm run e2e` 전체 → PASS. 아이폰 크기 스크린샷(deviceScaleFactor 2) 사용자에게 공유.
- [ ] **Step 5:** Commit `feat: 하단 도구 막대, 전후 비교, 저장`

---

### Task 10: 배포 + 사용자 확인

**Files:**
- Create: `README.md` (실행·배포·확인 방법), `public/_headers` (`Cache-Control: no-cache` for `index.html`)

- [ ] **Step 1:** `npm run build` 성공, `npx vite preview` 위에서 `npm run e2e` 전체 PASS.
- [ ] **Step 2:** `git push -u origin main`.
- [ ] **Step 3:** 사용자에게 Cloudflare Pages 연결 안내 (사용자가 직접 클릭): Cloudflare 가입 → Workers & Pages → Create → Pages → GitHub 연결 → 저장소 `hwangdaltang-stack/-` → Framework preset 없음, Build command `npm run build`, Output `dist` → Deploy. 이후 push마다 자동 배포.
- [ ] **Step 4:** 사용자 확인 체크리스트(README에도 기록): 폰에서 주소 열기 → 단체사진 불러오기 → 400% 이상 확대 → 붓 최소·세기 최소 → 코끝만 살짝 밀기 → 주변이 따라오지 않는지 → 되돌리기 → 전후 꾹 → 피부 탭·슬라이더 → 저장.
- [ ] **Step 5:** Commit `docs: 실행·배포·확인 방법`
