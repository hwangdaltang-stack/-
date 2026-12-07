"""시험용 '단체사진' 합성: MediaPipe 공개 예제 portrait.jpg를 크기를 달리해 배치.
결과는 tests/fixtures/.cache/group.jpg (저장소에 넣지 않음). 실행: python3 tests/fixtures/make_group.py"""
import json, urllib.request
from pathlib import Path
from PIL import Image

cache = Path(__file__).parent / ".cache"
cache.mkdir(exist_ok=True)
src = cache / "portrait.jpg"
if not src.exists():
    urllib.request.urlretrieve("https://storage.googleapis.com/mediapipe-assets/portrait.jpg", src)

portrait = Image.open(src).convert("RGB")  # 820x1024, 얼굴 중심 ≈ (401,227), 얼굴 폭 ≈ 200
W, H = 4000, 2400
group = Image.new("RGB", (W, H), (130, 180, 230))  # 위쪽은 하늘색 배경
faces = []
for (x0, y0, s) in [(100, 1000, 1.0), (1100, 1000, 1.0), (2200, 1200, 0.5), (2800, 1100, 0.75)]:
    p = portrait.resize((round(820 * s), round(1024 * s)), Image.LANCZOS)
    group.paste(p, (x0, y0))
    faces.append({"x": x0 + 401 * s, "y": y0 + 227 * s, "width": 200 * s})
group.save(cache / "group.jpg", quality=92)
(cache / "group.json").write_text(json.dumps({"size": [W, H], "faces": faces, "sky": {"x": 2000, "y": 300}}))
print("ok", faces)
