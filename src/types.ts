export type Point = { x: number; y: number };
export type Size = { w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** 사진 좌표의 얼굴 윤곽. exclude = [왼눈, 오른눈, 왼눈썹, 오른눈썹, 입술] */
export type Face = { box: Rect; oval: Point[]; exclude: Point[][] };
