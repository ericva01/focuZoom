// Data model for the clip-based video editor ("Edit" mode of Create).

export type EditAspect = "16:9" | "9:16" | "1:1" | "4:5";

export const ASPECT_SIZES: Record<EditAspect, { w: number; h: number }> = {
  "16:9": { w: 1920, h: 1080 },
  "9:16": { w: 1080, h: 1920 },
  "1:1": { w: 1080, h: 1080 },
  "4:5": { w: 1080, h: 1350 },
};

export type BackgroundMode = "black" | "blur" | "white";

export type EffectId =
  | "none"
  | "bw"
  | "vintage"
  | "cinematic"
  | "glow"
  | "vhs"
  | "glitch"
  | "grain"
  | "pixelate"
  | "rgbSplit"
  | "shake"
  | "pulse"
  | "lightLeak"
  | "mirror"
  | "invert"
  | "duotone";

export type AnimationId =
  | "none"
  | "fade"
  | "zoomIn"
  | "zoomOut"
  | "slideLeft"
  | "slideRight"
  | "slideUp"
  | "slideDown"
  | "pop"
  | "spin"
  | "blur"
  | "drop";

export type TransitionId =
  | "none"
  | "crossfade"
  | "dipBlack"
  | "dipWhite"
  | "slideLeft"
  | "slideRight"
  | "pushUp"
  | "wipeLeft"
  | "wipeRight"
  | "circle"
  | "zoom"
  | "blur"
  | "spin";

export interface ClipTransform {
  x: number; // -100..100, percent of canvas width
  y: number; // -100..100, percent of canvas height
  scale: number; // 0.1..4
  rotation: number; // degrees
  flipH: boolean;
  flipV: boolean;
  opacity: number; // 0..1
  fit: "contain" | "cover";
}

export interface ClipAdjust {
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  exposure: number; // -100..100
  temperature: number; // -100..100 (cool..warm)
  tint: number; // -100..100 (green..magenta)
  hue: number; // -180..180
  blur: number; // 0..20 px
  vignette: number; // 0..100
  fade: number; // 0..100 (lifted blacks)
}

export interface EditClip {
  id: string;
  mediaId: string;
  kind: "video" | "image";
  name: string;
  src: string;
  thumb?: string;
  sourceDuration: number; // seconds (images: Infinity-like, we use 600)
  trimIn: number; // seconds in source
  trimOut: number; // seconds in source
  speed: number; // 0.25..4
  volume: number; // 0..1
  muted: boolean;
  transform: ClipTransform;
  adjust: ClipAdjust;
  effect: { id: EffectId; intensity: number }; // intensity 0..1
  animIn: { id: AnimationId; duration: number };
  animOut: { id: AnimationId; duration: number };
  // Transition that plays from the previous clip into this one.
  transition: { id: TransitionId; duration: number };
}

export interface MediaItem {
  id: string;
  kind: "video" | "image";
  name: string;
  src: string;
  duration: number;
  width: number;
  height: number;
  thumb?: string;
}

export interface EditProject {
  aspect: EditAspect;
  background: BackgroundMode;
  clips: EditClip[];
}

export const DEFAULT_TRANSFORM: ClipTransform = {
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  flipH: false,
  flipV: false,
  opacity: 1,
  fit: "contain",
};

export const DEFAULT_ADJUST: ClipAdjust = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  exposure: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  blur: 0,
  vignette: 0,
  fade: 0,
};

export const IMAGE_DEFAULT_DURATION = 4;

/** Length of a clip on the timeline, in seconds. */
export function clipLength(c: EditClip): number {
  return Math.max(0.1, (c.trimOut - c.trimIn) / c.speed);
}

/** Transition length actually usable between two clips (never more than half of either). */
export function effectiveTransition(prev: EditClip | undefined, clip: EditClip): number {
  if (!prev || clip.transition.id === "none") return 0;
  return Math.max(0, Math.min(clip.transition.duration, clipLength(prev) / 2, clipLength(clip) / 2));
}

export interface PlacedClip {
  clip: EditClip;
  index: number;
  start: number;
  end: number;
  transIn: number; // overlap with previous clip at start
  transOut: number; // overlap with next clip at end
}

/** Lay clips out back-to-back; a transition makes a clip start before the previous one ends. */
export function layoutClips(clips: EditClip[]): { placed: PlacedClip[]; duration: number } {
  const placed: PlacedClip[] = [];
  let cursor = 0;
  clips.forEach((clip, index) => {
    const transIn = effectiveTransition(clips[index - 1], clip);
    const start = Math.max(0, cursor - transIn);
    const end = start + clipLength(clip);
    placed.push({ clip, index, start, end, transIn, transOut: 0 });
    if (index > 0) placed[index - 1].transOut = transIn;
    cursor = end;
  });
  return { placed, duration: cursor };
}

// ---------- Preset catalogues (shown in the inspector) ----------

export const EFFECTS: { id: EffectId; name: string; css: string }[] = [
  { id: "none", name: "None", css: "none" },
  { id: "bw", name: "Noir", css: "grayscale(1) contrast(1.2)" },
  { id: "vintage", name: "Vintage", css: "sepia(0.6) contrast(0.9) saturate(1.2)" },
  { id: "cinematic", name: "Cinematic", css: "contrast(1.15) saturate(0.85) hue-rotate(-8deg)" },
  { id: "glow", name: "Dreamy Glow", css: "brightness(1.15) saturate(1.2) blur(0.6px)" },
  { id: "vhs", name: "VHS", css: "saturate(1.4) contrast(1.1) hue-rotate(8deg)" },
  { id: "glitch", name: "Glitch", css: "saturate(1.6) hue-rotate(40deg)" },
  { id: "grain", name: "Film Grain", css: "contrast(1.1) saturate(0.9)" },
  { id: "pixelate", name: "Pixelate", css: "contrast(1.05)" },
  { id: "rgbSplit", name: "RGB Split", css: "saturate(1.5)" },
  { id: "shake", name: "Camera Shake", css: "none" },
  { id: "pulse", name: "Zoom Pulse", css: "none" },
  { id: "lightLeak", name: "Light Leak", css: "sepia(0.2) brightness(1.1) saturate(1.3)" },
  { id: "mirror", name: "Mirror", css: "none" },
  { id: "invert", name: "Invert", css: "invert(1)" },
  { id: "duotone", name: "Duotone", css: "grayscale(1) sepia(1) hue-rotate(180deg) saturate(2.5)" },
];

export const ANIMATIONS: { id: AnimationId; name: string }[] = [
  { id: "none", name: "None" },
  { id: "fade", name: "Fade" },
  { id: "zoomIn", name: "Zoom In" },
  { id: "zoomOut", name: "Zoom Out" },
  { id: "slideLeft", name: "Slide Left" },
  { id: "slideRight", name: "Slide Right" },
  { id: "slideUp", name: "Slide Up" },
  { id: "slideDown", name: "Slide Down" },
  { id: "pop", name: "Pop" },
  { id: "spin", name: "Spin" },
  { id: "blur", name: "Blur" },
  { id: "drop", name: "Drop" },
];

export const TRANSITIONS: { id: TransitionId; name: string }[] = [
  { id: "none", name: "Cut" },
  { id: "crossfade", name: "Crossfade" },
  { id: "dipBlack", name: "Dip to Black" },
  { id: "dipWhite", name: "Flash White" },
  { id: "slideLeft", name: "Slide Left" },
  { id: "slideRight", name: "Slide Right" },
  { id: "pushUp", name: "Push Up" },
  { id: "wipeLeft", name: "Wipe Left" },
  { id: "wipeRight", name: "Wipe Right" },
  { id: "circle", name: "Circle Reveal" },
  { id: "zoom", name: "Zoom Through" },
  { id: "blur", name: "Blur Dissolve" },
  { id: "spin", name: "Spin" },
];

export const ADJUST_PRESETS: { name: string; adjust: Partial<ClipAdjust> }[] = [
  { name: "Original", adjust: {} },
  { name: "Vivid", adjust: { saturation: 35, contrast: 15, brightness: 4 } },
  { name: "Warm", adjust: { temperature: 40, saturation: 10, exposure: 5 } },
  { name: "Cool", adjust: { temperature: -40, tint: -5, contrast: 8 } },
  { name: "Moody", adjust: { contrast: 25, saturation: -25, exposure: -12, vignette: 45 } },
  { name: "Faded", adjust: { fade: 40, contrast: -15, saturation: -10 } },
  { name: "Bright", adjust: { exposure: 22, brightness: 8, saturation: 8 } },
  { name: "Teal & Orange", adjust: { temperature: 20, tint: -12, contrast: 18, saturation: 15, hue: -6 } },
];
