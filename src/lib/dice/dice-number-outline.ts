// Thick outlines round the numbers on the 3D dice.
//
// dice-box-threejs strokes each number's outline 5px wide on a face
// texture 256px or more across, whose numbers are drawn about 110px
// tall. Half of that stroke sits under the number's own fill, so the
// outline showed as a hairline, and outlined looks such as Fire were
// still hard to read. The library has no setting for it, so for the
// span of each face-texture draw (createTextMaterial, synchronous) the
// canvas stroke is widened in proportion to the number's font size,
// with round joins so the corners of 4 and 7 do not spike. Everything
// else the library draws keeps the canvas's own strokeText.
//
// If a library update renames the method, the wrap is skipped and the
// dice keep the thin outline: they still roll.

import { numberOutlineWidth } from "./dice-look";

type FaceDrawer = (...args: unknown[]) => unknown;
type BoxWithFactory = { DiceFactory?: { createTextMaterial?: FaceDrawer } };

const WRAPPED = Symbol("thickNumberOutlines");

export function thickenNumberOutlines(box: unknown): void {
  const factory = (box as BoxWithFactory | null)?.DiceFactory;
  const draw = factory?.createTextMaterial;
  if (!factory || typeof draw !== "function" || (draw as { [WRAPPED]?: true })[WRAPPED]) return;
  if (typeof CanvasRenderingContext2D === "undefined") return;
  const wrapped = function (this: unknown, ...args: unknown[]) {
    const proto = CanvasRenderingContext2D.prototype;
    const stroke = proto.strokeText;
    proto.strokeText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number) {
      this.lineWidth = Math.max(this.lineWidth, numberOutlineWidth(this.font));
      this.lineJoin = "round";
      if (maxWidth === undefined) stroke.call(this, text, x, y);
      else stroke.call(this, text, x, y, maxWidth);
    };
    try {
      return draw.apply(this, args);
    } finally {
      proto.strokeText = stroke;
    }
  };
  (wrapped as unknown as { [WRAPPED]: true })[WRAPPED] = true;
  factory.createTextMaterial = wrapped;
}
