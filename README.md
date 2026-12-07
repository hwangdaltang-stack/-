# 단체사진 보정 (1단계: 보정 화면)

단체사진 한 장을 여러 사람이 순서대로 돌아가며 각자 자기 얼굴만 보정하는 폰 웹 서비스입니다.
지금은 **1단계**로, 폰 한 대에서 사진 한 장을 보정하는 화면만 있습니다. 서버·방 기능은 아직 없습니다.

- 설계: `docs/superpowers/specs/2026-12-07-stage1-retouch-editor-design.md`
- 구현 계획: `docs/superpowers/plans/2026-12-07-stage1-retouch-editor.md`

## 기능

- 두 손가락 확대·이동 (최대 800%), 한 손가락 보정
- **밀기**: 붓 크기(4~200px, 화면 기준), 세기(1~100%), 붓 띄우기(0~120px)
- **피부**: 얼굴을 누르면 얼굴 영역을 자동으로 잡고(눈·눈썹·입 제외) 슬라이더로 보정. 인식이 안 되면 "직접 영역 잡기"
- **되돌리기**: 한 동작씩
- **전후**: 버튼을 누르고 있는 동안 원본 표시
- **저장**: 원래 해상도 JPEG (공유 시트 또는 내려받기)
- 사진은 폰 밖으로 나가지 않습니다. 얼굴 인식도 폰 안에서 합니다.

## 개발

Node 22가 필요합니다.

```bash
npm install
npm run dev        # http://localhost:5173 (같은 와이파이의 폰에서도 열 수 있음)
npm run fixtures   # 시험용 사진 생성 (Python + Pillow 필요)
npm test           # 계산 테스트
npm run e2e        # 브라우저 테스트 (Playwright)
npm run build      # 배포용 dist/ 생성
```

`npm run dev`/`build`는 처음에 얼굴 인식 모델(약 3.6MB)을 내려받아 `public/models/`에 둡니다.

## 배포 (Cloudflare Workers)

처음 한 번만 직접 연결합니다. 그다음부터는 `main`에 올릴 때마다 자동 배포됩니다.
배포 설정은 `wrangler.jsonc`에 있습니다 (빌드 결과 `dist/`를 정적 파일로 제공).

1. https://dash.cloudflare.com → **Compute → Workers & Pages**
2. **Create application → From Git repository**
3. GitHub 연결 후 저장소 `hwangdaltang-stack/-` 선택
4. 설정
   - Project name: `group-retouch`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
5. **Deploy** → 몇 분 뒤 `https://group-retouch.<계정>.workers.dev` 주소가 생깁니다.

## 1단계 확인 방법 (폰에서)

1. 폰에서 배포 주소를 엽니다.
2. **단체사진 불러오기**로 사진을 고릅니다.
3. 두 손가락으로 얼굴을 **400% 이상** 확대합니다 (확대하면 위에 배율이 잠깐 보입니다).
4. **밀기**에서 크기를 가장 작게, 세기를 가장 약하게 놓습니다.
5. 코끝을 살짝 밉니다. 붓 원은 손가락보다 조금 위에 있습니다.
   → 코끝만 조금 움직이고 주변은 따라오지 않아야 합니다.
6. **되돌리기**로 한 단계씩 취소되는지 봅니다.
7. **전후**를 꾹 누르는 동안 원본이 보이는지 봅니다.
8. **피부** → 얼굴을 누르고 → **보정 정도**를 움직여 봅니다.
9. **저장**으로 사진을 저장합니다.
