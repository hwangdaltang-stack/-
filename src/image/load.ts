import type { Size } from '../types';

export const MAX_LONG_SIDE = 4032;

/** 긴 변이 maxLong을 넘으면 비율을 유지해 줄인다. */
export function targetSize(src: Size, maxLong = MAX_LONG_SIDE): Size {
  const long = Math.max(src.w, src.h);
  if (long <= maxLong) return { w: src.w, h: src.h };
  const k = maxLong / long;
  return { w: Math.round(src.w * k), h: Math.round(src.h * k) };
}

/**
 * 파일 → 회전 반영·축소된 캔버스. <img>는 EXIF 회전을 적용해 디코드하므로
 * naturalWidth/Height와 drawImage 결과가 모두 "보이는 방향" 기준이다.
 */
export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error('사진을 열 수 없어요');
    }
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('사진을 열 수 없어요');
    const size = targetSize({ w: img.naturalWidth, h: img.naturalHeight });
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('사진을 열 수 없어요');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size.w, size.h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
