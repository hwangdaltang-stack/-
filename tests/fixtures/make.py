"""시험용 합성 사진 생성: python3 tests/fixtures/make.py"""
from pathlib import Path
from PIL import Image, ImageDraw

here = Path(__file__).parent

# 6000x4000 격자 (축소 확인용)
big = Image.new("RGB", (6000, 4000), (200, 200, 200))
d = ImageDraw.Draw(big)
for x in range(0, 6000, 200):
    d.line([(x, 0), (x, 3999)], fill=(40, 40, 40), width=4)
for y in range(0, 4000, 200):
    d.line([(0, y), (5999, y)], fill=(40, 40, 40), width=4)
big.save(here / "grid-6000x4000.jpg", quality=70)

# 저장 400x300 + EXIF Orientation=6 → 보이는 모습 300x400. 저장 기준 왼쪽 위에 빨간 사각형.
rot = Image.new("RGB", (400, 300), (255, 255, 255))
ImageDraw.Draw(rot).rectangle([0, 0, 59, 59], fill=(255, 0, 0))
exif = Image.Exif()
exif[0x0112] = 6
rot.save(here / "rotated-exif6.jpg", quality=95, exif=exif)

# 1024x768 격자: 사진 1px 단위 체크무늬 영역 포함 (렌더·밀기 확인용)
g = Image.new("RGB", (1024, 768), (128, 128, 128))
px = g.load()
for y in range(768):
    for x in range(1024):
        if (x // 32 + y // 32) % 2 == 0:
            px[x, y] = (230, 230, 230)
        else:
            px[x, y] = (30, 30, 30)
g.save(here / "grid-1024.png")
