// Media helpers for the clip editor: probing files and handing files picked in the
// Create dialog over to the editor page (client-side navigation keeps module state).

import { EditAspect, MediaItem } from "@/types/videoEdit";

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

/** Loads a video or image file and returns its metadata plus a thumbnail. */
export async function loadMediaFile(file: File): Promise<MediaItem> {
  const src = URL.createObjectURL(file);
  const name = file.name.replace(/\.[^/.]+$/, "");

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
