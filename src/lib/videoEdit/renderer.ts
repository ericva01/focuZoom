// Canvas compositor for the clip editor: draws one frame of the edit at time t.
// Each clip is first rendered into its own "frame" canvas (adjustments + effects), then
// placed on the stage with its transform, in/out animation and transition.

import {
  AnimationId,
  BackgroundMode,
  ClipAdjust,
  EditClip,
  EFFECTS,
  isGraphic,
  PlacedClip,
  TransitionId,
} from "@/types/videoEdit";
import { PROJECT_SHORT_SIDE, rasterizeGraphic } from "./graphics";

export type MediaSource = HTMLVideoElement | HTMLImageElement;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const easeOutBounce = (x: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
};
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function sourceSize(el: MediaSource): { w: number; h: number } {
  if (el instanceof HTMLVideoElement) return { w: el.videoWidth, h: el.videoHeight };
  return { w: el.naturalWidth, h: el.naturalHeight };
}

function sourceReady(el: MediaSource): boolean {
  if (el instanceof HTMLVideoElement) return el.readyState >= 2 && el.videoWidth > 0;
  return el.complete && el.naturalWidth > 0;
}

/** Placement modifiers produced by animations, transitions and motion effects. */
interface Motion {
  dx: number; // px
  dy: number; // px
  scale: number;
  rotate: number; // deg
  alpha: number;
  blur: number; // px
}

const identity = (): Motion => ({ dx: 0, dy: 0, scale: 1, rotate: 0, alpha: 1, blur: 0 });

function combine(a: Motion, b: Partial<Motion>): Motion {
  return {
    dx: a.dx + (b.dx ?? 0),
    dy: a.dy + (b.dy ?? 0),
    scale: a.scale * (b.scale ?? 1),
    rotate: a.rotate + (b.rotate ?? 0),
    alpha: a.alpha * (b.alpha ?? 1),
    blur: a.blur + (b.blur ?? 0),
  };
}

/** q = 0 → fully hidden, q = 1 → at rest. dir = 1 for "in", -1 for "out". */
function animationMotion(id: AnimationId, q: number, dir: 1 | -1, W: number, H: number): Partial<Motion> {
  const eo = easeOutCubic(q);
  switch (id) {
    case "fade":
      return { alpha: q };
    case "zoomIn":
      return { scale: 0.6 + 0.4 * eo, alpha: clamp(q * 1.5) };
    case "zoomOut":
      return { scale: 1.4 - 0.4 * eo, alpha: clamp(q * 1.5) };
    case "slideLeft":
      return { dx: dir * (1 - eo) * W * 0.6, alpha: clamp(q * 2) };
    case "slideRight":
      return { dx: -dir * (1 - eo) * W * 0.6, alpha: clamp(q * 2) };
    case "slideUp":
      return { dy: dir * (1 - eo) * H * 0.6, alpha: clamp(q * 2) };
    case "slideDown":
      return { dy: -dir * (1 - eo) * H * 0.6, alpha: clamp(q * 2) };
    case "pop":
      return { scale: Math.max(0.001, easeOutBack(q)), alpha: clamp(q * 3) };
    case "spin":
      return { rotate: -dir * (1 - eo) * 180, scale: 0.4 + 0.6 * eo, alpha: clamp(q * 2) };
    case "blur":
      return { blur: (1 - q) * 30, alpha: clamp(q * 1.4) };
    case "drop":
      return dir === 1
        ? { dy: -(1 - easeOutBounce(q)) * H * 0.7, alpha: clamp(q * 4) }
        : { dy: (1 - eo) * H * 0.7, alpha: q };
    default:
      return {};
  }
}

interface TransitionDraw {
  motion: Partial<Motion>;
  clip?: (ctx: CanvasRenderingContext2D) => void;
  visible: boolean;
}

function transitionFor(
  id: TransitionId,
  role: "in" | "out",
  p: number,
  W: number,
  H: number
): TransitionDraw {
  const e = easeInOutCubic(p);
  const isIn = role === "in";
  switch (id) {
    case "crossfade":
      return { motion: isIn ? { alpha: e } : {}, visible: true };
    case "dipBlack":
    case "dipWhite":
      // Each side is shown for its half; the colour flash is drawn on top by the renderer.
      return { motion: {}, visible: isIn ? p >= 0.5 : p < 0.5 };
    case "slideLeft":
      return { motion: { dx: isIn ? (1 - e) * W : -e * W }, visible: true };
    case "slideRight":
      return { motion: { dx: isIn ? -(1 - e) * W : e * W }, visible: true };
    case "pushUp":
      return { motion: { dy: isIn ? (1 - e) * H : -e * H }, visible: true };
    case "wipeLeft":
      return {
        motion: {},
        visible: true,
        clip: isIn
          ? (ctx) => {
              ctx.beginPath();
              ctx.rect(W * (1 - e), 0, W * e + 1, H);
              ctx.clip();
            }
          : undefined,
      };
    case "wipeRight":
      return {
        motion: {},
        visible: true,
        clip: isIn
          ? (ctx) => {
              ctx.beginPath();
              ctx.rect(0, 0, W * e, H);
              ctx.clip();
            }
          : undefined,
      };
    case "circle":
      return {
        motion: {},
        visible: true,
        clip: isIn
          ? (ctx) => {
              ctx.beginPath();
              ctx.arc(W / 2, H / 2, Math.max(0.1, (e * Math.hypot(W, H)) / 2), 0, Math.PI * 2);
              ctx.clip();
            }
          : undefined,
      };
    case "zoom":
      return {
        motion: isIn ? { scale: 0.6 + 0.4 * e, alpha: e } : { scale: 1 + e * 1.6, alpha: 1 - e },
        visible: true,
      };
    case "blur":
      return {
        motion: isIn ? { blur: (1 - e) * 26, alpha: e } : { blur: e * 26 },
        visible: true,
      };
    case "spin":
      return {
        motion: isIn
          ? { rotate: -(1 - e) * 200, scale: 0.3 + 0.7 * e, alpha: clamp(e * 2) }
          : { rotate: e * 200, scale: 1 - 0.7 * e, alpha: 1 - e },
        visible: true,
      };
    default:
      return { motion: {}, visible: isIn ? true : p < 1 };
  }
}

function adjustFilter(a: ClipAdjust): string {
  const parts: string[] = [];
  const bright = (1 + a.brightness / 200) * Math.pow(2, a.exposure / 100);
  if (Math.abs(bright - 1) > 0.001) parts.push(`brightness(${bright.toFixed(3)})`);
  if (a.contrast) parts.push(`contrast(${(1 + a.contrast / 100).toFixed(3)})`);
  if (a.saturation) parts.push(`saturate(${(1 + a.saturation / 100).toFixed(3)})`);
  if (a.hue) parts.push(`hue-rotate(${a.hue}deg)`);
  if (a.blur > 0) parts.push(`blur(${a.blur}px)`);
  return parts.length ? parts.join(" ") : "none";
}

function makeCanvas(w = 2, h = 2) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export class EditRenderer {
  private frame = makeCanvas();
  private temp = makeCanvas();
  private temp2 = makeCanvas();
  private small = makeCanvas(160, 90);
  private grain: HTMLCanvasElement | null = null;
  private opaque = new WeakMap<HTMLImageElement, boolean>();

  private ensure(c: HTMLCanvasElement, w: number, h: number) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }

  private grainCanvas(): HTMLCanvasElement {
    if (this.grain) return this.grain;
    const g = makeCanvas(256, 256);
    const gctx = g.getContext("2d")!;
    const img = gctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    this.grain = g;
    return g;
  }

  /** Draws the whole edit at time t onto ctx (W×H). */
  render(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    placed: PlacedClip[],
    t: number,
    background: BackgroundMode,
    sources: Map<string, MediaSource>,
    totalDuration: number,
    overlays: PlacedClip[] = []
  ) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = background === "white" ? "#ffffff" : "#000000";
    ctx.fillRect(0, 0, W, H);

    // Overlay lines draw at the real time; the main line holds its last frame after it ends.
    const activeOverlays = overlays.filter((p) => t >= p.start && t < p.end);
    const tt = Math.min(t, Math.max(0, totalDuration - 0.001));
    const active = placed.filter((p) => tt >= p.start && tt < p.end);
    if (!active.length) {
      activeOverlays.forEach((pc) => this.drawClip(ctx, pc, t, W, H, sources, null));
      ctx.restore();
      return;
    }

    // Blurred fill behind letterboxed footage. Images with see-through parts (logos, stickers)
    // sit on the plain background instead of a blur of themselves.
    if (background === "blur") {
      const top = active[active.length - 1];
      const src = sources.get(top.clip.id);
      if (src && sourceReady(src) && this.isOpaque(src)) this.drawBlurFill(ctx, src, W, H);
    }

    let flash: { color: string; amount: number } | null = null;

    active.forEach((pc) => {
      const next = placed[pc.index + 1];
      let tr: TransitionDraw | null = null;
      if (pc.transIn > 0 && tt < pc.start + pc.transIn) {
        const p = (tt - pc.start) / pc.transIn;
        tr = transitionFor(pc.clip.transition.id, "in", p, W, H);
        const id = pc.clip.transition.id;
        if (id === "dipBlack" || id === "dipWhite") {
          flash = { color: id === "dipBlack" ? "#000" : "#fff", amount: 1 - Math.abs(2 * easeInOutCubic(p) - 1) };
        }
      } else if (next && pc.transOut > 0 && tt >= pc.end - pc.transOut) {
        const p = (tt - (pc.end - pc.transOut)) / pc.transOut;
        tr = transitionFor(next.clip.transition.id, "out", p, W, H);
      }
      if (tr && !tr.visible) return;
      this.drawClip(ctx, pc, tt, W, H, sources, tr);
    });

    if (flash) {
      const f = flash as { color: string; amount: number };
      ctx.globalAlpha = clamp(f.amount);
      ctx.fillStyle = f.color;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    activeOverlays.forEach((pc) => this.drawClip(ctx, pc, t, W, H, sources, null));
    ctx.restore();
  }

  private isOpaque(src: MediaSource): boolean {
    if (!(src instanceof HTMLImageElement)) return true;
    const known = this.opaque.get(src);
    if (known !== undefined) return known;
    const c = makeCanvas(32, 32).getContext("2d", { willReadFrequently: true })!;
    c.drawImage(src, 0, 0, 32, 32);
    const { data } = c.getImageData(0, 0, 32, 32);
    let result = true;
    for (let i = 3; i < data.length && result; i += 4) result = data[i] > 250;
    this.opaque.set(src, result);
    return result;
  }

  private drawBlurFill(ctx: CanvasRenderingContext2D, src: MediaSource, W: number, H: number) {
    const { w, h } = sourceSize(src);
    const sw = 96;
    const sh = Math.max(2, Math.round((sw * H) / W));
    this.ensure(this.small, sw, sh);
    const s = this.small.getContext("2d")!;
    const k = Math.max(sw / w, sh / h);
    s.clearRect(0, 0, sw, sh);
    s.filter = "blur(3px) brightness(0.55) saturate(1.3)";
    s.drawImage(src, (sw - w * k) / 2, (sh - h * k) / 2, w * k, h * k);
    s.filter = "none";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.small, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
  }

  private drawClip(
    ctx: CanvasRenderingContext2D,
    pc: PlacedClip,
    t: number,
    W: number,
    H: number,
    sources: Map<string, MediaSource>,
    tr: TransitionDraw | null
  ) {
    const clip = pc.clip;
    let picture = this.frame;
    let dw: number;
    let dh: number;
    if (isGraphic(clip)) {
      // Text and boxes are drawn at their final size, so they stay sharp when scaled up.
      const unit = Math.min(W, H) / PROJECT_SHORT_SIDE;
      const raster = rasterizeGraphic(clip, unit * clip.transform.scale);
      if (!raster) return;
      picture = raster.canvas;
      dw = raster.w * unit;
      dh = raster.h * unit;
    } else {
      const src = sources.get(clip.id);
      if (!src || !sourceReady(src)) return;
      const { w: sw, h: sh } = sourceSize(src);

      // Base size of the clip on the stage (fit), before user scale.
      const k = clip.transform.fit === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
      dw = Math.max(2, Math.round(sw * k));
      dh = Math.max(2, Math.round(sh * k));

      // Render the clip itself (adjustments + effect) into the frame canvas.
      this.renderFrame(clip, src, dw, dh, t - pc.start, Math.min(W, H) / 1080);
    }

    // Motion: in/out animation, motion effects, transition.
    let m = identity();
    const local = t - pc.start;
    const remaining = pc.end - t;
    if (clip.animIn.id !== "none" && local < clip.animIn.duration) {
      m = combine(m, animationMotion(clip.animIn.id, clamp(local / clip.animIn.duration), 1, W, H));
    }
    if (clip.animOut.id !== "none" && remaining < clip.animOut.duration) {
      m = combine(m, animationMotion(clip.animOut.id, clamp(remaining / clip.animOut.duration), -1, W, H));
    }
    const fx = clip.effect;
    if (fx.id === "shake" && fx.intensity > 0) {
      const a = fx.intensity * Math.min(W, H) * 0.012;
      m = combine(m, {
        dx: (Math.sin(t * 37) + Math.sin(t * 23.3)) * a,
        dy: (Math.cos(t * 41) + Math.sin(t * 17.7)) * a,
        rotate: Math.sin(t * 29) * fx.intensity * 0.6,
        scale: 1 + 0.03 * fx.intensity,
      });
    }
    if (fx.id === "pulse" && fx.intensity > 0) {
      const beat = Math.pow(Math.max(0, Math.sin(local * Math.PI * 2)), 6);
      m = combine(m, { scale: 1 + 0.08 * fx.intensity * beat });
    }
    if (tr) m = combine(m, tr.motion);

    const tf = clip.transform;
    const alpha = clamp(tf.opacity * m.alpha);
    if (alpha <= 0.001) return;

    ctx.save();
    if (tr?.clip) tr.clip(ctx);
    ctx.globalAlpha = alpha;
    ctx.filter = m.blur > 0.2 ? `blur(${m.blur.toFixed(1)}px)` : "none";
    ctx.translate(W / 2 + (tf.x / 100) * W + m.dx, H / 2 + (tf.y / 100) * H + m.dy);
    ctx.rotate(((tf.rotation + m.rotate) * Math.PI) / 180);
    const s = tf.scale * m.scale;
    ctx.scale(s * (tf.flipH ? -1 : 1), s * (tf.flipV ? -1 : 1));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  /** Draws src into this.frame at dw×dh with colour adjustments and the clip's effect. */
  private renderFrame(clip: EditClip, src: MediaSource, dw: number, dh: number, local: number, u: number) {
    this.ensure(this.frame, dw, dh);
    const f = this.frame.getContext("2d")!;
    f.save();
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalAlpha = 1;
    f.globalCompositeOperation = "source-over";
    f.clearRect(0, 0, dw, dh);

    const a = clip.adjust;
    const fx = clip.effect;
    const intensity = clamp(fx.intensity);
    const baseFilter = adjustFilter(a);
    f.filter = baseFilter;
    f.drawImage(src, 0, 0, dw, dh);

    // Colour part of the effect, blended in by intensity.
    const fxCss = EFFECTS.find((e) => e.id === fx.id)?.css ?? "none";
    if (fx.id !== "none" && fxCss !== "none" && intensity > 0) {
      f.globalAlpha = intensity;
      f.filter = baseFilter === "none" ? fxCss : `${baseFilter} ${fxCss}`;
      f.drawImage(src, 0, 0, dw, dh);
      f.globalAlpha = 1;
    }
    f.filter = "none";

    // Temperature / tint as soft-light colour washes.
    if (a.temperature) {
      f.globalCompositeOperation = "soft-light";
      f.globalAlpha = Math.abs(a.temperature) / 100 * 0.6;
      f.fillStyle = a.temperature > 0 ? "#ff8a00" : "#0090ff";
      f.fillRect(0, 0, dw, dh);
    }
    if (a.tint) {
      f.globalCompositeOperation = "soft-light";
      f.globalAlpha = Math.abs(a.tint) / 100 * 0.5;
      f.fillStyle = a.tint > 0 ? "#ff00c8" : "#00ff6a";
      f.fillRect(0, 0, dw, dh);
    }
    if (a.fade) {
      f.globalCompositeOperation = "lighten";
      f.globalAlpha = 1;
      const v = Math.round((a.fade / 100) * 70);
      f.fillStyle = `rgb(${v},${v},${v + 4})`;
      f.fillRect(0, 0, dw, dh);
    }
    f.globalCompositeOperation = "source-over";
    f.globalAlpha = 1;

    if (fx.id !== "none" && intensity > 0) this.applyEffect(f, fx.id, intensity, dw, dh, local, u);

    if (a.vignette > 0) {
      const g = f.createRadialGradient(dw / 2, dh / 2, Math.min(dw, dh) * 0.25, dw / 2, dh / 2, Math.hypot(dw, dh) / 2);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, `rgba(0,0,0,${(a.vignette / 100) * 0.85})`);
      f.fillStyle = g;
      f.fillRect(0, 0, dw, dh);
    }
    f.restore();
  }

  private rgbSplit(f: CanvasRenderingContext2D, dw: number, dh: number, offset: number) {
    this.ensure(this.temp, dw, dh);
    this.ensure(this.temp2, dw, dh);
    const t1 = this.temp.getContext("2d")!;
    const t2 = this.temp2.getContext("2d")!;
    t1.globalCompositeOperation = "copy";
    t1.drawImage(this.frame, 0, 0);
    t1.globalCompositeOperation = "source-over";
    f.globalCompositeOperation = "source-over";
    f.fillStyle = "#000";
    f.fillRect(0, 0, dw, dh);
    f.globalCompositeOperation = "lighter";
    const channels: [string, number][] = [
      ["#ff0000", offset],
      ["#00ff00", 0],
      ["#0000ff", -offset],
    ];
    for (const [color, dx] of channels) {
      t2.globalCompositeOperation = "copy";
      t2.drawImage(this.temp, 0, 0);
      t2.globalCompositeOperation = "multiply";
      t2.fillStyle = color;
      t2.fillRect(0, 0, dw, dh);
      f.drawImage(this.temp2, dx, 0);
    }
    f.globalCompositeOperation = "source-over";
  }

  private applyEffect(
    f: CanvasRenderingContext2D,
    id: string,
    intensity: number,
    dw: number,
    dh: number,
    local: number,
    u: number
  ) {
    switch (id) {
      case "cinematic": {
        // Teal shadows / warm highlights + letterbox bars.
        f.globalCompositeOperation = "soft-light";
        f.globalAlpha = 0.35 * intensity;
        const g = f.createLinearGradient(0, 0, dw, dh);
        g.addColorStop(0, "#008c9e");
        g.addColorStop(1, "#ff8a3d");
        f.fillStyle = g;
        f.fillRect(0, 0, dw, dh);
        f.globalCompositeOperation = "source-over";
        f.globalAlpha = 1;
        const bar = dh * 0.11 * intensity;
        f.fillStyle = "#000";
        f.fillRect(0, 0, dw, bar);
        f.fillRect(0, dh - bar, dw, bar);
        break;
      }
      case "glow": {
        this.ensure(this.temp, dw, dh);
        const t1 = this.temp.getContext("2d")!;
        t1.globalCompositeOperation = "copy";
        t1.filter = `blur(${Math.round(18 * u)}px) brightness(1.3)`;
        t1.drawImage(this.frame, 0, 0);
        t1.filter = "none";
        t1.globalCompositeOperation = "source-over";
        f.globalCompositeOperation = "screen";
        f.globalAlpha = 0.7 * intensity;
        f.drawImage(this.temp, 0, 0);
        f.globalCompositeOperation = "source-over";
        f.globalAlpha = 1;
        break;
      }
      case "vhs": {
        this.rgbSplit(f, dw, dh, Math.max(1, Math.round(4 * u * intensity)));
        // Tracking band
        const bandY = ((local * 0.35) % 1) * dh;
        const bandH = dh * 0.06;
        f.drawImage(this.frame, 0, bandY, dw, bandH, 8 * u * intensity, bandY, dw, bandH);
        // Scanlines
        f.globalAlpha = 0.18 * intensity;
        f.fillStyle = "#000";
        const step = Math.max(2, Math.round(3 * u));
        for (let y = 0; y < dh; y += step) f.fillRect(0, y, dw, Math.max(1, step / 2));
        f.globalAlpha = 1;
        this.drawGrain(f, dw, dh, 0.12 * intensity, local);
        break;
      }
      case "glitch": {
        const tick = Math.floor(local * 14);
        const active = hash(tick) < 0.55;
        if (active) {
          this.rgbSplit(f, dw, dh, Math.round((6 + hash(tick + 3) * 14) * u * intensity));
          this.ensure(this.temp, dw, dh);
          const t1 = this.temp.getContext("2d")!;
          t1.globalCompositeOperation = "copy";
          t1.drawImage(this.frame, 0, 0);
          t1.globalCompositeOperation = "source-over";
          const slices = 3 + Math.floor(hash(tick + 7) * 6);
          for (let i = 0; i < slices; i++) {
            const y = hash(tick * 13 + i) * dh;
            const h = (0.02 + hash(tick * 7 + i) * 0.08) * dh;
            const dx = (hash(tick * 5 + i) - 0.5) * dw * 0.12 * intensity;
            f.drawImage(this.temp, 0, y, dw, h, dx, y, dw, h);
          }
        }
        break;
      }
      case "rgbSplit": {
        const off = Math.round((5 + Math.sin(local * 3) * 3) * u * intensity * 2);
        this.rgbSplit(f, dw, dh, Math.max(1, off));
        break;
      }
      case "grain":
        this.drawGrain(f, dw, dh, 0.35 * intensity, local);
        break;
      case "vintage": {
        this.drawGrain(f, dw, dh, 0.15 * intensity, local);
        const g = f.createRadialGradient(dw / 2, dh / 2, Math.min(dw, dh) * 0.3, dw / 2, dh / 2, Math.hypot(dw, dh) / 2);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, `rgba(40,20,0,${0.6 * intensity})`);
        f.fillStyle = g;
        f.fillRect(0, 0, dw, dh);
        break;
      }
      case "pixelate": {
        const block = Math.max(2, Math.round((4 + 36 * intensity) * u));
        const pw = Math.max(1, Math.round(dw / block));
        const ph = Math.max(1, Math.round(dh / block));
        this.ensure(this.temp, pw, ph);
        const t1 = this.temp.getContext("2d")!;
        t1.imageSmoothingEnabled = true;
        t1.drawImage(this.frame, 0, 0, pw, ph);
        f.imageSmoothingEnabled = false;
        f.globalCompositeOperation = "copy";
        f.drawImage(this.temp, 0, 0, pw, ph, 0, 0, dw, dh);
        f.globalCompositeOperation = "source-over";
        f.imageSmoothingEnabled = true;
        break;
      }
      case "lightLeak": {
        f.globalCompositeOperation = "screen";
        const cx = dw * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(local * 0.7)));
        const cy = dh * (0.3 + 0.3 * Math.cos(local * 0.5));
        const r = Math.max(dw, dh) * 0.7;
        const g = f.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgba(255,140,60,${0.75 * intensity})`);
        g.addColorStop(0.45, `rgba(255,60,120,${0.35 * intensity})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        f.fillStyle = g;
        f.fillRect(0, 0, dw, dh);
        f.globalCompositeOperation = "source-over";
        break;
      }
      case "mirror": {
        this.ensure(this.temp, dw, dh);
        const t1 = this.temp.getContext("2d")!;
        t1.globalCompositeOperation = "copy";
        t1.drawImage(this.frame, 0, 0);
        t1.globalCompositeOperation = "source-over";
        f.save();
        f.translate(dw, 0);
        f.scale(-1, 1);
        f.globalAlpha = intensity;
        f.drawImage(this.temp, 0, 0, dw / 2, dh, 0, 0, dw / 2, dh);
        f.restore();
        break;
      }
      default:
        break;
    }
  }

  private drawGrain(f: CanvasRenderingContext2D, dw: number, dh: number, amount: number, local: number) {
    const g = this.grainCanvas();
    const pattern = f.createPattern(g, "repeat");
    if (!pattern) return;
    const ox = Math.floor(hash(Math.floor(local * 24)) * 256);
    const oy = Math.floor(hash(Math.floor(local * 24) + 1) * 256);
    f.save();
    f.globalCompositeOperation = "overlay";
    f.globalAlpha = amount;
    f.translate(-ox, -oy);
    f.fillStyle = pattern;
    f.fillRect(ox, oy, dw, dh);
    f.restore();
  }
}
