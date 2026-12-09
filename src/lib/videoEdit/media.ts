// Media helpers for the clip editor: probing files and handing files picked in the
// Create dialog over to the editor page (client-side navigation keeps module state).

import { EditAspect, MediaItem, PEAKS_PER_SECOND } from "@/types/videoEdit";

let pending: { files: File[]; aspect: EditAspect } | null = null;

export function setPendingEdit(files: File[], aspect: EditAspect) {
  pending = { files, aspect };
}

export function takePendingEdit(): { files: File[]; aspect: EditAspect } | null {
  const p = pending;
  pending = null;
  return p;
}

export const uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function snapshot(el: HTMLVideoElement | HTMLImageElement, w: number, h: number): string | undefined {
  try {
    const tw = 240;
    const th = Math.max(1, Math.round((tw * h) / Math.max(1, w)));
    const c = document.createElement("canvas");
    c.width = tw;
    c.height = th;
    c.getContext("2d")!.drawImage(el, 0, 0, tw, th);
    return c.toDataURL("image/jpeg", 0.7);
  } catch {
    return undefined;
  }
}

export const isAudioFile = (f: File) => f.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(f.name);
export const isEditableFile = (f: File) => f.type.startsWith("video/") || f.type.startsWith("image/") || isAudioFile(f);

/** Max absolute sample per bucket, normalised so the loudest bucket is 1. */
function computePeaks(buffer: AudioBuffer): number[] {
  const perBucket = Math.max(1, Math.floor(buffer.sampleRate / PEAKS_PER_SECOND));
  const buckets = Math.ceil(buffer.length / perBucket);
  const out = new Array<number>(buckets).fill(0);
  for (let ch = 0; ch < Math.min(2, buffer.numberOfChannels); ch++) {
    const data = buffer.getChannelData(ch);
    for (let b = 0; b < buckets; b++) {
      let max = out[b];
      const end = Math.min(data.length, (b + 1) * perBucket);
      // Sampling every 4th value is plenty for a display waveform.
      for (let i = b * perBucket; i < end; i += 4) {
        const v = Math.abs(data[i]);
        if (v > max) max = v;
      }
      out[b] = max;
    }
  }
  let top = 0.0001;
  for (const v of out) if (v > top) top = v;
  return out.map((v) => +(v / top).toFixed(3));
}

async function loadAudioFile(file: File, src: string, name: string): Promise<MediaItem> {
  let duration = 0;
  let peaks: number[] | undefined;
  try {
    const ctx = new AudioContext();
    try {
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      duration = buffer.duration;
      peaks = computePeaks(buffer);
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    // Fall back to the media element for duration only.
    const a = new Audio();
    a.preload = "metadata";
    a.src = src;
    await new Promise<void>((resolve, reject) => {
      a.onloadedmetadata = () => resolve();
      a.onerror = () => reject(new Error(`Could not read ${file.name}`));
    });
    duration = a.duration;
  }
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Could not read ${file.name}`);
  return { id: uid("media"), kind: "audio", name, src, duration, width: 0, height: 0, peaks };
}

/** Loads a video, image or audio file and returns its metadata plus a thumbnail. */
export async function loadMediaFile(file: File): Promise<MediaItem> {
  const src = URL.createObjectURL(file);
  const name = file.name.replace(/\.[^/.]+$/, "");

  if (isAudioFile(file)) return loadAudioFile(file, src, name);

  if (file.type.startsWith("image/")) {
    const img = new Image();
    img.src = src;
    await img.decode();
    return {
      id: uid("media"),
      kind: "image",
      name,
      src,
      duration: 600,
      width: img.naturalWidth,
      height: img.naturalHeight,
      thumb: snapshot(img, img.naturalWidth, img.naturalHeight),
    };
  }

  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = src;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error(`Could not read ${file.name}`));
  });
  let duration = video.duration;
  // Some recorded WebM files report Infinity until fully scanned.
  if (!Number.isFinite(duration)) {
    video.currentTime = 1e9;
    await new Promise<void>((r) => (video.onseeked = () => r()));
    duration = video.duration;
  }
  const target = Math.min(1, (Number.isFinite(duration) ? duration : 1) / 3);
  video.currentTime = target;
  await new Promise<void>((r) => {
    video.onseeked = () => r();
    setTimeout(r, 1500);
  });
  const item: MediaItem = {
    id: uid("media"),
    kind: "video",
    name,
    src,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 5,
    width: video.videoWidth,
    height: video.videoHeight,
    thumb: snapshot(video, video.videoWidth, video.videoHeight),
  };
  video.removeAttribute("src");
  video.load();
  return item;
}

export function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  return `${m}:${sec.toString().padStart(2, "0")}.${cs.toString().padStart(2, "0")}`;
}
