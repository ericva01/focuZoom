// Text and fill-box layers: measuring, wrapping and rasterising.
// All sizes are in project pixels (short side of the canvas = 1080).

import { ShapeStyle, TextStyle } from "@/types/videoEdit";
import { getFontsVersion } from "./fonts";

type Graphic = { text?: TextStyle; shape?: ShapeStyle };

interface TextLayout {
  lines: { text: string; width: number }[];
  w: number;
  h: number;
  lineH: number;
  baseline: number; // from the top of a line
}

export const PROJECT_SHORT_SIDE = 1080;
const MAX_RASTER = 4096;

let measureCtx: CanvasRenderingContext2D | null = null;
const measurer = () => (measureCtx ??= document.createElement("canvas").getContext("2d")!);

function applyFont(ctx: CanvasRenderingContext2D, s: TextStyle) {
  const family = s.fontFamily.replace(/["\\]/g, "");
  ctx.font = `${s.italic ? "italic " : ""}${s.weight} ${s.size}px "${family}", sans-serif`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${s.letterSpacing}px`;
}

/** Splits text into pieces a line may break between (also for scripts without spaces, like Khmer). */
function segments(text: string, granularity: "word" | "grapheme"): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity }).segment(text), (s) => s.segment);
  }
  return granularity === "word" ? text.split(/(\s+)/).filter(Boolean) : Array.from(text);
}

function wrapLine(ctx: CanvasRenderingContext2D, raw: string, max: number): string[] {
  const fits = (s: string) => ctx.measureText(s.trimEnd()).width <= max;
  if (fits(raw)) return [raw];
  const out: string[] = [];
  let line = "";
  const push = (piece: string) => {
    if (!line || fits(line + piece)) {
      line += piece;
      return;
    }
    out.push(line.trimEnd());
    line = piece.trimStart();
  };
  // Keep punctuation attached to the word before it.
  const words: string[] = [];
  for (const s of segments(raw, "word")) {
    if (words.length && /^[\p{P}]+$/u.test(s) && !/\s$/.test(words[words.length - 1])) words[words.length - 1] += s;
    else words.push(s);
  }
  for (const word of words) {
    if (fits(word)) push(word);
    else segments(word, "grapheme").forEach(push);
  }
  out.push(line.trimEnd());
  return out;
}

const layoutCache = new WeakMap<TextStyle, { version: number; layout: TextLayout }>();

function layoutText(s: TextStyle): TextLayout {
  const version = getFontsVersion();
  const hit = layoutCache.get(s);
  if (hit && hit.version === version) return hit.layout;
  const ctx = measurer();
  applyFont(ctx, s);
  const lines = s.content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((raw) => wrapLine(ctx, raw, s.wrapWidth))
    .map((text) => ({ text, width: ctx.measureText(text).width }));
  const m = ctx.measureText("Mg");
  const asc = m.fontBoundingBoxAscent ?? s.size * 0.8;
  const desc = m.fontBoundingBoxDescent ?? s.size * 0.2;
  const lineH = s.size * s.lineHeight;
  const pad = s.box.enabled ? s.box.padding : 0;
  const layout: TextLayout = {
    lines,
    lineH,
    baseline: (lineH - (asc + desc)) / 2 + asc,
    w: Math.max(s.size * 0.5, ...lines.map((l) => l.width)) + pad * 2,
    h: lines.length * lineH + pad * 2,
  };
  layoutCache.set(s, { version, layout });
  return layout;
}

/** Size of a text or fill-box layer in project pixels, before the user's scale. */
export function graphicSize(g: Graphic): { w: number; h: number } | null {
  if (g.text) {
    const { w, h } = layoutText(g.text);
    return { w, h };
  }
  if (g.shape) return { w: g.shape.w, h: g.shape.h };
  return null;
}

function roundedRect(ctx: CanvasRenderingContext2D, w: number, h: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, Math.max(0, Math.min(radius, w / 2, h / 2)));
}

function paintText(ctx: CanvasRenderingContext2D, s: TextStyle) {
  const l = layoutText(s);
  const pad = s.box.enabled ? s.box.padding : 0;
  if (s.box.enabled) {
    ctx.save();
    ctx.globalAlpha = s.box.opacity;
    ctx.fillStyle = s.box.color;
    roundedRect(ctx, l.w, l.h, s.box.radius);
    ctx.fill();
    ctx.restore();
  }
  applyFont(ctx, s);
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  const inner = l.w - pad * 2;
  const each = (fn: (text: string, x: number, y: number) => void) =>
    l.lines.forEach((line, i) => {
      const free = inner - line.width;
      const x = pad + (s.align === "left" ? 0 : s.align === "right" ? free : free / 2);
      fn(line.text, x, pad + i * l.lineH + l.baseline);
    });
  const shadowOn = () => {
    // Canvas shadows ignore the transform, so scale them by hand.
    const k = ctx.getTransform().a;
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = s.size * 0.14 * k;
    ctx.shadowOffsetY = s.size * 0.05 * k;
  };
  const shadowOff = () => (ctx.shadowColor = "transparent");
  if (s.shadow) shadowOn();
  if (s.strokeWidth > 0) {
    ctx.strokeStyle = s.strokeColor;
    ctx.lineWidth = s.strokeWidth * 2; // half of it is covered by the fill
    each((t, x, y) => ctx.strokeText(t, x, y));
    shadowOff();
  }
  ctx.fillStyle = s.color;
  each((t, x, y) => ctx.fillText(t, x, y));
  shadowOff();
}

function paintShape(ctx: CanvasRenderingContext2D, s: ShapeStyle) {
  roundedRect(ctx, s.w, s.h, s.radius);
  ctx.fillStyle = s.color;
  ctx.fill();
  if (s.strokeWidth > 0) {
    ctx.strokeStyle = s.strokeColor;
    ctx.lineWidth = s.strokeWidth;
    ctx.stroke();
  }
}

export interface GraphicRaster {
  canvas: HTMLCanvasElement;
  /** Size of the whole canvas in project pixels, including the margin around the layer. */
  w: number;
  h: number;
}

const rasterCache = new WeakMap<object, { version: number; scale: number; raster: GraphicRaster }>();

/** The layer as a bitmap at `scale` device pixels per project pixel. Redrawn only when it changes. */
export function rasterizeGraphic(g: Graphic, scale: number): GraphicRaster | null {
  const style = g.text ?? g.shape;
  const size = graphicSize(g);
  if (!style || !size) return null;
  // Room for outlines, shadows and glyphs that reach outside their line.
  const bleed = g.text ? g.text.size * 0.6 + g.text.strokeWidth : g.shape!.strokeWidth;
  const w = size.w + bleed * 2;
  const h = size.h + bleed * 2;
  const k = Math.min(scale, MAX_RASTER / Math.max(w, h));
  const version = getFontsVersion();
  const hit = rasterCache.get(style);
  if (hit && hit.version === version && hit.scale === k) return hit.raster;
  const canvas = hit?.raster.canvas ?? document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(w * k)); // also clears it
  canvas.height = Math.max(1, Math.ceil(h * k));
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  ctx.translate(bleed, bleed);
  if (g.text) paintText(ctx, g.text);
  else paintShape(ctx, g.shape!);
  const raster = { canvas, w, h };
  rasterCache.set(style, { version, scale: k, raster });
  return raster;
}
