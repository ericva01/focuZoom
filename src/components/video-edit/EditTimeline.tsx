"use client";

import { memo, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Layers,
  Image as ImageIcon,
  Music,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import {
  AudioClip,
  AudioTrack,
  AudioTrackKind,
  audioClipEnd,
  audioClipLength,
  EditClip,
  OverlayClip,
  overlayEnd,
  PEAKS_PER_SECOND,
  PlacedClip,
  VideoTrack,
} from "@/types/videoEdit";
import { formatTime } from "@/lib/videoEdit/media";

export const DRAG_VISUAL = "application/x-vedit-media";
export const DRAG_AUDIO = "application/x-vedit-audio";

/** Where a picture clip can go: the main video line, an extra line (its id), or a new line on top. */
export type VisualTarget = "main" | "new" | (string & {});

/** The video line under a screen point. The ruler stands for "a new line on top". */
function visualTargetAt(x: number, y: number): VisualTarget | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const row = el.closest<HTMLElement>("[data-visual-target]");
    if (row) return row.dataset.visualTarget!;
  }
  return null;
}

interface Props {
  placed: PlacedClip[];
  duration: number;
  time: number;
  pxPerSec: number;
  selectedId: string | null;
  tracks: AudioTrack[];
  overlays: VideoTrack[];
  videoMuted: boolean;
  onAddOverlayTrack: () => void;
  onRemoveOverlayTrack: (id: string) => void;
  onToggleOverlay: (id: string, field: "muted" | "hidden") => void;
  onMoveOverlay: (id: string, start: number, trackId: string, key: string) => void;
  onTrimOverlay: (id: string, patch: Partial<Pick<OverlayClip, "trimIn" | "trimOut" | "start">>, key: string) => void;
  onDropOverlay: (mediaId: string, trackId: string, time: number) => void;
  onPlaceVisual: (id: string, target: VisualTarget, start: number) => void;
  onSeek: (t: number) => void;
  onSelect: (id: string | null) => void;
  onSelectTransition: (id: string) => void;
  onTrim: (id: string, patch: Partial<Pick<EditClip, "trimIn" | "trimOut">>, key: string) => void;
  onReorder: (from: number, to: number) => void;
  onDropMedia: (mediaId: string, index: number) => void;
  onDropAudio: (mediaId: string, trackId: string, time: number) => void;
  onMoveAudio: (id: string, start: number, trackId: string, key: string) => void;
  onTrimAudio: (id: string, patch: Partial<Pick<AudioClip, "trimIn" | "trimOut" | "start">>, key: string) => void;
  onAddTrack: (kind: AudioTrackKind) => void;
  onRemoveTrack: (id: string) => void;
  onToggleTrackMute: (id: string) => void;
  onToggleVideoMute: () => void;
  onAddMedia: () => void;
}

const HEADER_W = 156;
const RULER_H = 26;
const VIDEO_H = 76;
const AUDIO_H = 54;
const PAD = 16;
const SNAP_PX = 8;

const TRACK_STYLE: Record<AudioTrackKind, { bg: string; ring: string; wave: string; icon: typeof Music }> = {
  music: { bg: "#0f3b36", ring: "#2dd4bf", wave: "#5eead4", icon: Music },
  audio: { bg: "#3a2a0e", ring: "#f5b041", wave: "#fcd34d", icon: AudioLines },
};

function niceStep(pxPerSec: number) {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  return steps.find((s) => s * pxPerSec >= 70) ?? 300;
}

/** Bar waveform for the visible (trimmed) part of an audio clip. */
const Waveform = memo(function Waveform({
  peaks,
  trimIn,
  trimOut,
  width,
  color,
}: {
  peaks?: number[];
  trimIn: number;
  trimOut: number;
  width: number;
  color: string;
}) {
  const d = useMemo(() => {
    if (!peaks?.length) return "";
    const n = Math.max(1, Math.min(2000, Math.floor(width / 3)));
    const len = trimOut - trimIn;
    let path = "";
    for (let i = 0; i < n; i++) {
      const from = Math.floor((trimIn + (i / n) * len) * PEAKS_PER_SECOND);
      const to = Math.max(from + 1, Math.floor((trimIn + ((i + 1) / n) * len) * PEAKS_PER_SECOND));
      let v = 0;
      for (let k = from; k < to && k < peaks.length; k++) if (peaks[k] > v) v = peaks[k];
      const h = Math.max(1.5, v * 46);
      path += `M${i} ${50 - h}h0.65v${h * 2}h-0.65z`;
    }
    return path;
  }, [peaks, trimIn, trimOut, width]);
  if (!d) {
    return <div className="absolute inset-x-0 top-1/2 h-px opacity-60" style={{ background: color }} />;
  }
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${Math.max(1, Math.min(2000, Math.floor(width / 3)))} 100`} preserveAspectRatio="none">
      <path d={d} fill={color} opacity={0.85} />
    </svg>
  );
});

const CLIP_ICONS: Record<EditClip["kind"], typeof Film> = { video: Film, image: ImageIcon, text: Type, shape: Square };

function ClipIcon({ kind }: { kind: EditClip["kind"] }) {
  const Icon = CLIP_ICONS[kind];
  return <Icon className="w-3 h-3 flex-shrink-0" />;
}

function TrackHeader({
  icon: Icon,
  name,
  muted,
  onMute,
  onRemove,
  accent,
  height,
  hidden,
  onHide,
}: {
  icon: typeof Music;
  name: string;
  muted: boolean;
  onMute: () => void;
  onRemove?: () => void;
  accent: string;
  height: number;
  hidden?: boolean;
  onHide?: () => void;
}) {
  return (
    <div
      className="sticky left-0 z-[35] flex-shrink-0 flex items-center gap-1.5 pl-2.5 pr-1.5 bg-[#0D131B] border-r border-b border-white/[0.06]"
      style={{ width: HEADER_W, height }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: accent }} />
      <span className={`flex-1 truncate text-[11px] font-semibold ${hidden ? "text-slate-500" : "text-slate-200"}`}>{name}</span>
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          title={hidden ? "Show track" : "Hide track"}
          className={`p-1 rounded-md transition-colors ${hidden ? "text-amber-300 bg-amber-500/15" : "text-slate-400 hover:text-white hover:bg-white/10"}`}
        >
          {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      )}
      <button
        type="button"
        onClick={onMute}
        title={muted ? "Unmute track" : "Mute track"}
        className={`p-1 rounded-md transition-colors ${muted ? "text-rose-300 bg-rose-500/15" : "text-slate-400 hover:text-white hover:bg-white/10"}`}
      >
        {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Delete track"
          className="p-1 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

function Row({
  height,
  header,
  children,
  trackId,
  overlayId,
}: {
  height: number;
  header: ReactNode;
  children: ReactNode;
  trackId?: string;
  overlayId?: string;
}) {
  return (
    <div className="flex" style={{ height }} data-audio-track={trackId} data-overlay-track={overlayId} data-visual-target={overlayId ?? (trackId ? undefined : "main")}>
      {header}
      <div className="relative flex-1 border-b border-white/[0.04]">{children}</div>
    </div>
  );
}

export function EditTimeline({
  placed,
  duration,
  time,
  pxPerSec,
  selectedId,
  tracks,
  overlays,
  videoMuted,
  onAddOverlayTrack,
  onRemoveOverlayTrack,
  onToggleOverlay,
  onMoveOverlay,
  onTrimOverlay,
  onDropOverlay,
  onPlaceVisual,
  onSeek,
  onSelect,
  onSelectTransition,
  onTrim,
  onReorder,
  onDropMedia,
  onDropAudio,
  onMoveAudio,
  onTrimAudio,
  onAddTrack,
  onRemoveTrack,
  onToggleTrackMute,
  onToggleVideoMute,
  onAddMedia,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; x: number; target: number } | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [audioDrop, setAudioDrop] = useState<{ trackId: string; time: number } | null>(null);
  const [overlayDrop, setOverlayDrop] = useState<{ trackId: string; time: number } | null>(null);

  // Set while a picture clip is dragged to another line.
  const [lift, setLift] = useState<{ target: VisualTarget; start: number } | null>(null);
  const [draggingVisual, setDraggingVisual] = useState(false);

  const laneW = Math.max(duration * pxPerSec + PAD * 2 + 240, 600);
  const step = niceStep(pxPerSec);

  const xToTime = useCallback(
    (clientX: number, clampToDuration = true) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const t = Math.max(0, (clientX - rect.left + el.scrollLeft - HEADER_W - PAD) / pxPerSec);
      return clampToDuration ? Math.min(duration, t) : t;
    },
    [duration, pxPerSec]
  );

  const indexAt = useCallback(
    (t: number) => {
      let idx = placed.length;
      for (let i = 0; i < placed.length; i++) {
        if (t < (placed[i].start + placed[i].end) / 2) {
          idx = i;
          break;
        }
      }
      return idx;
    },
    [placed]
  );

  /** Edges an audio clip snaps to: 0, the playhead, and every clip boundary. */
  const snapPoints = useCallback(
    (excludeId: string) => {
      const pts = [0, time];
      placed.forEach((p) => pts.push(p.start, p.end));
      tracks.forEach((t) => t.clips.forEach((c) => c.id !== excludeId && pts.push(c.start, audioClipEnd(c))));
      overlays.forEach((t) => t.clips.forEach((c) => c.id !== excludeId && pts.push(c.start, overlayEnd(c))));
      return pts;
    },
    [placed, tracks, overlays, time]
  );

  // Keep the playhead in view while playing.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const x = time * pxPerSec + PAD;
    const visible = el.clientWidth - HEADER_W;
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + visible - 40) {
      el.scrollLeft = Math.max(0, x - visible / 3);
    }
  }, [time, pxPerSec]);

  const track = (onMove: (ev: PointerEvent) => void, onUp?: () => void) => {
    const up = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      onUp?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
  };

  // ---- scrubbing ----
  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    onSeek(xToTime(e.clientX));
    track((ev) => onSeek(xToTime(ev.clientX)));
  };

  const onLanePointerDown = (e: React.PointerEvent) => {
    onSelect(null);
    startScrub(e);
  };

  // ---- video clip trimming ----
  const startTrim = (e: React.PointerEvent, pc: PlacedClip, edge: "in" | "out") => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(pc.clip.id);
    const x0 = e.clientX;
    const { trimIn, trimOut, speed, sourceDuration } = pc.clip;
    const key = `trim-${edge}-${Date.now()}`;
    track((ev) => {
      const dt = ((ev.clientX - x0) / pxPerSec) * speed;
      if (edge === "in") onTrim(pc.clip.id, { trimIn: Math.max(0, Math.min(trimOut - 0.2, trimIn + dt)) }, key);
      else onTrim(pc.clip.id, { trimOut: Math.min(sourceDuration, Math.max(trimIn + 0.2, trimOut + dt)) }, key);
    });
  };

  // ---- video clip reordering ----
  const startMove = (e: React.PointerEvent, pc: PlacedClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(pc.clip.id);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let lifted: { target: VisualTarget; start: number } | null = null;
    let target = pc.index;
    track(
      (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 6 && Math.abs(ev.clientY - y0) < 6) return;
        moved = true;
        setDraggingVisual(true);
        const line = visualTargetAt(ev.clientX, ev.clientY);
        const start = Math.max(0, pc.start + (ev.clientX - x0) / pxPerSec);
        lifted = line && line !== "main" ? { target: line, start } : null;
        setLift(lifted);
        target = lifted ? pc.index : indexAt(xToTime(ev.clientX));
        setDrag({ from: pc.index, x: ev.clientX - x0, target });
      },
      () => {
        setDrag(null);
        setLift(null);
        setDraggingVisual(false);
        if (lifted) onPlaceVisual(pc.clip.id, lifted.target, lifted.start);
        else if (moved) {
          const to = target > pc.index ? target - 1 : target;
          if (to !== pc.index) onReorder(pc.index, to);
        }
      }
    );
  };

  // ---- free clips (audio and extra video lines): move in time and between lines of the same kind ----
  const startFreeMove = (
    e: React.PointerEvent,
    clip: { id: string; start: number; kind?: EditClip["kind"] },
    len: number,
    trackId: string,
    rowAttr: "audioTrack" | "overlayTrack",
    onMove: (id: string, start: number, trackId: string, key: string) => void
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(clip.id);
    const x0 = e.clientX;
    const y0 = e.clientY;
    const start0 = clip.start;
    const pts = snapPoints(clip.id);
    const snapT = SNAP_PX / pxPerSec;
    const key = `${clip.id}-${Date.now()}`;
    const selector = rowAttr === "audioTrack" ? "[data-audio-track]" : "[data-overlay-track]";
    let moved = false;
    let lifted: { target: VisualTarget; start: number } | null = null;
    track((ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
      moved = true;
      let start = Math.max(0, start0 + (ev.clientX - x0) / pxPerSec);
      if (!ev.altKey) {
        let best = snapT;
        for (const p of pts) {
          if (Math.abs(p - start) < best) {
            best = Math.abs(p - start);
            start = p;
          }
          if (Math.abs(p - (start + len)) < best) {
            best = Math.abs(p - (start + len));
            start = p - len;
          }
        }
      }
      const row = document
        .elementsFromPoint(ev.clientX, ev.clientY)
        .map((el) => (el as HTMLElement).closest?.(selector) as HTMLElement | null)
        .find(Boolean);
      if (rowAttr === "overlayTrack") {
        setDraggingVisual(true);
        // Other lines follow the pointer live; a new line or the main video is only used on release.
        const line = visualTargetAt(ev.clientX, ev.clientY);
        const canLift = line === "new" || (line === "main" && (clip.kind === "video" || clip.kind === "image"));
        lifted = canLift ? { target: line, start: Math.max(0, start) } : null;
        setLift(lifted);
      }
      onMove(clip.id, Math.max(0, start), row?.dataset[rowAttr] ?? trackId, key);
    }, () => {
      setLift(null);
      setDraggingVisual(false);
      if (lifted) onPlaceVisual(clip.id, lifted.target, lifted.start);
    });
  };

  const startFreeTrim = (
    e: React.PointerEvent,
    c: { id: string; trimIn: number; trimOut: number; start: number; sourceDuration: number; speed: number },
    edge: "in" | "out",
    onTrimFree: (id: string, patch: { trimIn?: number; trimOut?: number; start?: number }, key: string) => void
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(c.id);
    const x0 = e.clientX;
    const { trimIn, trimOut, start, sourceDuration, speed } = c;
    const key = `ftrim-${edge}-${Date.now()}`;
    track((ev) => {
      const dt = (ev.clientX - x0) / pxPerSec; // timeline seconds
      if (edge === "in") {
        // Keep the right edge in place: moving the in-point also moves the start.
        const d = Math.max(Math.max(-trimIn / speed, -start), Math.min((trimOut - 0.1 - trimIn) / speed, dt));
        onTrimFree(c.id, { trimIn: trimIn + d * speed, start: start + d }, key);
      } else {
        onTrimFree(c.id, { trimOut: Math.min(sourceDuration, Math.max(trimIn + 0.1, trimOut + dt * speed)) }, key);
      }
    });
  };

  const startAudioMove = (e: React.PointerEvent, c: AudioClip, trackId: string) =>
    startFreeMove(e, c, audioClipLength(c), trackId, "audioTrack", onMoveAudio);
  const startAudioTrim = (e: React.PointerEvent, c: AudioClip, edge: "in" | "out") => startFreeTrim(e, c, edge, onTrimAudio);

  const ticks = useMemo(() => {
    const out: number[] = [];
    const end = laneW / pxPerSec;
    for (let t = 0; t <= end; t += step) out.push(t);
    return out;
  }, [laneW, pxPerSec, step]);

  const markerX = (i: number) =>
    i >= placed.length ? (placed.length ? placed[placed.length - 1].end : 0) * pxPerSec + PAD : placed[i].start * pxPerSec + PAD;

  const totalH = RULER_H + (overlays.length + 1) * VIDEO_H + tracks.length * AUDIO_H + 40;

  return (
    <div ref={scrollRef} className="relative h-full overflow-auto select-none">
      <div className="relative" style={{ width: HEADER_W + laneW, minHeight: totalH }}>
        {/* Ruler */}
        <div className="sticky top-0 z-40 flex" style={{ height: RULER_H }}>
          <div
            className="sticky left-0 z-10 flex-shrink-0 bg-[#0B1118] border-r border-b border-white/[0.06] flex items-center px-2.5 text-[10px] text-slate-500 tabular-nums"
            style={{ width: HEADER_W }}
          >
            {formatTime(time)}
          </div>
          <div className="relative flex-1 bg-[#0B1118] border-b border-white/[0.06] cursor-pointer" data-visual-target="new" onPointerDown={startScrub}>
            {draggingVisual && (
              <div
                className={`absolute inset-0 z-10 flex items-center gap-1.5 pl-4 text-[11px] font-semibold pointer-events-none border border-dashed ${
                  lift?.target === "new" ? "bg-[#a78bfa] border-white text-slate-900" : "bg-[#241d3d] border-[#a78bfa] text-[#d6c9ff]"
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Drop here to put it on top of everything
              </div>
            )}
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full" style={{ left: t * pxPerSec + PAD }}>
                <div className="w-px h-2 bg-white/25" />
                <span className="absolute top-2 left-1 text-[10px] text-slate-500 tabular-nums whitespace-nowrap">
                  {t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${t}s`}
                </span>
              </div>
            ))}
            <div
              className="absolute bottom-0 -ml-[5px] w-[11px] h-3 bg-[#F26A21] rounded-b-sm pointer-events-none"
              style={{ left: time * pxPerSec + PAD, clipPath: "polygon(0 0,100% 0,100% 60%,50% 100%,0 60%)" }}
            />
          </div>
        </div>

        {/* Extra video lines, top line drawn on top */}
        {[...overlays].reverse().map((t) => (
          <Row
            key={t.id}
            overlayId={t.id}
            height={VIDEO_H}
            header={
              <TrackHeader
                icon={Layers}
                name={t.name}
                muted={t.muted}
                hidden={t.hidden}
                onHide={() => onToggleOverlay(t.id, "hidden")}
                onMute={() => onToggleOverlay(t.id, "muted")}
                onRemove={() => onRemoveOverlayTrack(t.id)}
                accent="#a78bfa"
                height={VIDEO_H}
              />
            }
          >
            <div
              className="absolute inset-0"
              onPointerDown={onLanePointerDown}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(DRAG_VISUAL)) return;
                e.preventDefault();
                setOverlayDrop({ trackId: t.id, time: xToTime(e.clientX, false) });
              }}
              onDragLeave={() => setOverlayDrop(null)}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(DRAG_VISUAL);
                setOverlayDrop(null);
                if (!id) return;
                e.preventDefault();
                onDropOverlay(id, t.id, xToTime(e.clientX, false));
              }}
            />
            {t.clips.length === 0 && (
              <div className="absolute flex items-center gap-1.5 text-[11px] text-slate-500 pointer-events-none" style={{ left: PAD + 6, top: VIDEO_H / 2 - 8 }}>
                <Layers className="w-3.5 h-3.5" /> Drag a video or photo here to layer it on top
              </div>
            )}
            {overlayDrop?.trackId === t.id && (
              <div
                className="absolute w-0.5 bg-sky-400 rounded z-[33] pointer-events-none"
                style={{ left: overlayDrop.time * pxPerSec + PAD, top: 3, height: VIDEO_H - 6 }}
              />
            )}
            {lift?.target === t.id && <div className="absolute inset-0 bg-[#a78bfa]/20 ring-1 ring-inset ring-[#a78bfa] pointer-events-none" />}
            {t.clips.map((c) => {
              const selected = c.id === selectedId;
              const len = overlayEnd(c) - c.start;
              return (
                <div
                  key={c.id}
                  onPointerDown={(e) => startFreeMove(e, c, len, t.id, "overlayTrack", onMoveOverlay)}
                  className={`absolute rounded-lg overflow-hidden cursor-grab active:cursor-grabbing ${selected ? "z-20" : "z-10"} ${
                    t.hidden ? "opacity-40" : ""
                  }`}
                  style={{
                    left: c.start * pxPerSec + PAD,
                    width: Math.max(14, len * pxPerSec),
                    top: 6,
                    height: VIDEO_H - 12,
                    backgroundColor: c.shape?.color ?? (c.text ? "#1e3a5f" : "#241d3d"),
                    backgroundImage: c.thumb ? `url(${c.thumb})` : undefined,
                    backgroundSize: "auto 100%",
                    backgroundRepeat: "repeat-x",
                    boxShadow: selected ? "0 0 0 2px #a78bfa, 0 0 18px #a78bfa55" : "inset 0 0 0 1px #a78bfa66",
                  }}
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/30" />
                  <div className="absolute top-1 left-3 right-3 flex items-center gap-1 text-[10px] font-semibold text-white/95 pointer-events-none">
                    <ClipIcon kind={c.kind} />
                    <span className="truncate">{c.text ? c.text.content.trim() || "Empty text" : c.name}</span>
                  </div>
                  <div className="absolute bottom-1 left-3 right-3 flex items-center gap-1.5 text-[10px] text-white/80 pointer-events-none">
                    <span className="tabular-nums">{len.toFixed(1)}s</span>
                    {c.effect.id !== "none" && <Sparkles className="w-3 h-3 text-[#FF9A5C]" />}
                    {(c.animIn.id !== "none" || c.animOut.id !== "none") && <Wand2 className="w-3 h-3 text-sky-300" />}
                  </div>
                  {(["in", "out"] as const).map((edge) => (
                    <div
                      key={edge}
                      onPointerDown={(e) => startFreeTrim(e, c, edge, onTrimOverlay)}
                      className={`absolute ${edge === "in" ? "left-0" : "right-0"} top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center`}
                      style={{ background: selected ? "#a78bfa" : undefined }}
                    >
                      <div className="w-0.5 h-5 rounded bg-white/80" />
                    </div>
                  ))}
                </div>
              );
            })}
          </Row>
        ))}

        {/* Main video line */}
        <Row
          height={VIDEO_H}
          header={
            <TrackHeader icon={Film} name="Video 1" muted={videoMuted} onMute={onToggleVideoMute} accent="#F26A21" height={VIDEO_H} />
          }
        >
          <div
            className="absolute inset-0"
            onPointerDown={onLanePointerDown}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_VISUAL)) return;
              e.preventDefault();
              setDropIndex(indexAt(xToTime(e.clientX)));
            }}
            onDragLeave={() => setDropIndex(null)}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(DRAG_VISUAL);
              setDropIndex(null);
              if (!id) return;
              e.preventDefault();
              onDropMedia(id, indexAt(xToTime(e.clientX)));
            }}
          />
          {placed.length === 0 && (
            <button
              type="button"
              onClick={onAddMedia}
              className="absolute flex items-center gap-2 px-4 rounded-xl border-2 border-dashed border-white/15 text-slate-400 hover:text-white hover:border-white/35 text-xs font-medium transition-colors"
              style={{ top: 6, left: PAD, height: VIDEO_H - 12, width: 320 }}
            >
              <Plus className="w-4 h-4" /> Add videos or photos — or drag them here
            </button>
          )}
          {placed.map((pc) => {
            const { clip } = pc;
            const selected = clip.id === selectedId;
            const dragging = drag?.from === pc.index;
            return (
              <div
                key={clip.id}
                onPointerDown={(e) => startMove(e, pc)}
                className={`absolute rounded-lg overflow-hidden cursor-grab active:cursor-grabbing transition-shadow ${
                  selected ? "ring-2 ring-[#F26A21] shadow-[0_0_24px_rgba(242,106,33,0.25)] z-20" : "ring-1 ring-white/15 hover:ring-white/40 z-10"
                } ${dragging ? "opacity-80 z-30" : ""}`}
                style={{
                  left: pc.start * pxPerSec + PAD,
                  width: Math.max(14, (pc.end - pc.start) * pxPerSec),
                  top: 6,
                  height: VIDEO_H - 12,
                  transform: dragging ? `translateX(${drag!.x}px) translateY(-4px)` : undefined,
                  backgroundColor: "#1c2733",
                  backgroundImage: clip.thumb ? `url(${clip.thumb})` : undefined,
                  backgroundSize: "auto 100%",
                  backgroundRepeat: "repeat-x",
                }}
              >
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/30" />
                <div className="absolute top-1 left-3 right-3 flex items-center gap-1 text-[10px] font-semibold text-white/95 pointer-events-none">
                  {clip.kind === "image" ? <ImageIcon className="w-3 h-3 flex-shrink-0" /> : <Film className="w-3 h-3 flex-shrink-0" />}
                  <span className="truncate">{clip.name}</span>
                </div>
                <div className="absolute bottom-1 left-3 right-3 flex items-center gap-1.5 text-[10px] text-white/80 pointer-events-none">
                  <span className="tabular-nums">{(pc.end - pc.start).toFixed(1)}s</span>
                  {clip.speed !== 1 && <span className="px-1 rounded bg-white/20">{clip.speed}×</span>}
                  {clip.effect.id !== "none" && <Sparkles className="w-3 h-3 text-[#FF9A5C]" />}
                  {(clip.animIn.id !== "none" || clip.animOut.id !== "none") && <Wand2 className="w-3 h-3 text-sky-300" />}
                  {(clip.muted || videoMuted) && clip.kind === "video" && <VolumeX className="w-3 h-3 text-rose-300" />}
                </div>
                {(["in", "out"] as const).map((edge) => (
                  <div
                    key={edge}
                    onPointerDown={(e) => startTrim(e, pc, edge)}
                    className={`absolute ${edge === "in" ? "left-0" : "right-0"} top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center ${
                      selected ? "bg-[#F26A21]" : "bg-white/0 hover:bg-white/40"
                    }`}
                  >
                    <div className="w-0.5 h-5 rounded bg-white/80" />
                  </div>
                ))}
              </div>
            );
          })}
          {placed.slice(1).map((pc) => {
            const has = pc.clip.transition.id !== "none";
            return (
              <button
                key={`tr-${pc.clip.id}`}
                type="button"
                title={has ? `Transition: ${pc.clip.transition.id}` : "Add transition"}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onSelectTransition(pc.clip.id)}
                className={`absolute z-[32] -translate-x-1/2 w-6 h-6 rounded-md flex items-center justify-center border shadow-lg transition-transform hover:scale-110 ${
                  has ? "bg-[#F26A21] border-[#ffb07a] text-white" : "bg-slate-800 border-white/25 text-slate-300"
                }`}
                style={{ left: (pc.start + pc.transIn / 2) * pxPerSec + PAD, top: VIDEO_H / 2 - 12 }}
              >
                <Diamond className="w-3 h-3" />
              </button>
            );
          })}
          {lift?.target === "main" && <div className="absolute inset-0 bg-[#F26A21]/15 ring-1 ring-inset ring-[#F26A21] pointer-events-none" />}
          {((drag && !lift) || dropIndex !== null) && (
            <div
              className="absolute w-0.5 bg-sky-400 rounded z-[33] pointer-events-none"
              style={{ left: markerX(drag ? drag.target : dropIndex!) - 1, top: 2, height: VIDEO_H - 4 }}
            />
          )}
        </Row>

        {/* Audio tracks */}
        {tracks.map((t) => {
          const style = TRACK_STYLE[t.kind];
          return (
            <Row
              key={t.id}
              trackId={t.id}
              height={AUDIO_H}
              header={
                <TrackHeader
                  icon={style.icon}
                  name={t.name}
                  muted={t.muted}
                  accent={style.ring}
                  onMute={() => onToggleTrackMute(t.id)}
                  onRemove={() => onRemoveTrack(t.id)}
                  height={AUDIO_H}
                />
              }
            >
              <div
                className="absolute inset-0"
                onPointerDown={onLanePointerDown}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG_AUDIO)) return;
                  e.preventDefault();
                  setAudioDrop({ trackId: t.id, time: xToTime(e.clientX, false) });
                }}
                onDragLeave={() => setAudioDrop(null)}
                onDrop={(e) => {
                  const id = e.dataTransfer.getData(DRAG_AUDIO);
                  setAudioDrop(null);
                  if (!id) return;
                  e.preventDefault();
                  onDropAudio(id, t.id, xToTime(e.clientX, false));
                }}
              />
              {t.clips.length === 0 && (
                <div
                  className="absolute flex items-center gap-1.5 text-[11px] text-slate-500 pointer-events-none"
                  style={{ left: PAD + 6, top: AUDIO_H / 2 - 8 }}
                >
                  <style.icon className="w-3.5 h-3.5" /> Drag {t.kind === "music" ? "music" : "audio"} here from Media
                </div>
              )}
              {audioDrop?.trackId === t.id && (
                <div
                  className="absolute w-0.5 bg-sky-400 rounded z-[33] pointer-events-none"
                  style={{ left: audioDrop.time * pxPerSec + PAD, top: 3, height: AUDIO_H - 6 }}
                />
              )}
              {t.clips.map((c) => {
                const selected = c.id === selectedId;
                const w = Math.max(10, audioClipLength(c) * pxPerSec);
                const h = AUDIO_H - 10;
                const fi = Math.min(w, c.fadeIn * pxPerSec);
                const fo = Math.min(w, c.fadeOut * pxPerSec);
                return (
                  <div
                    key={c.id}
                    onPointerDown={(e) => startAudioMove(e, c, t.id)}
                    className={`absolute rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${selected ? "z-20" : "z-10"} ${
                      t.muted || c.muted ? "opacity-50" : ""
                    }`}
                    style={{
                      left: c.start * pxPerSec + PAD,
                      width: w,
                      top: 5,
                      height: h,
                      background: style.bg,
                      boxShadow: selected ? `0 0 0 2px ${style.ring}, 0 0 18px ${style.ring}55` : `inset 0 0 0 1px ${style.ring}55`,
                    }}
                  >
                    <Waveform peaks={c.peaks} trimIn={c.trimIn} trimOut={c.trimOut} width={w} color={style.wave} />
                    {(fi > 0 || fo > 0) && (
                      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
                        {fi > 0 && <polygon points={`0,0 ${fi},0 0,${h}`} fill="rgba(0,0,0,0.45)" />}
                        {fo > 0 && <polygon points={`${w - fo},0 ${w},0 ${w},${h}`} fill="rgba(0,0,0,0.45)" />}
                        {fi > 0 && <line x1={0} y1={h} x2={fi} y2={0} stroke="#fff" strokeOpacity={0.7} strokeWidth={1} />}
                        {fo > 0 && <line x1={w - fo} y1={0} x2={w} y2={h} stroke="#fff" strokeOpacity={0.7} strokeWidth={1} />}
                      </svg>
                    )}
                    <div className="absolute top-0.5 left-2.5 right-2.5 flex items-center gap-1 text-[10px] font-semibold text-white/95 pointer-events-none drop-shadow">
                      <style.icon className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">{c.name}</span>
                      {c.muted && <VolumeX className="w-3 h-3 text-rose-300 flex-shrink-0" />}
                    </div>
                    {(["in", "out"] as const).map((edge) => (
                      <div
                        key={edge}
                        onPointerDown={(e) => startAudioTrim(e, c, edge)}
                        className={`absolute ${edge === "in" ? "left-0" : "right-0"} top-0 bottom-0 w-2 cursor-ew-resize`}
                        style={{ background: selected ? style.ring : undefined }}
                      />
                    ))}
                  </div>
                );
              })}
            </Row>
          );
        })}

        {/* Add track */}
        <div className="flex" style={{ height: 40 }}>
          <div className="sticky left-0 z-[35] flex-shrink-0 flex items-center gap-1 px-2 bg-[#0D131B] border-r border-white/[0.06]" style={{ width: HEADER_W }}>
            <button
              type="button"
              onClick={onAddOverlayTrack}
              className="flex-1 inline-flex items-center justify-center gap-1 h-7 rounded-md text-[11px] font-semibold text-slate-300 bg-white/[0.04] hover:bg-white/[0.1] hover:text-white transition-colors"
              title="Add a video line (layer videos or photos on top)"
            >
              <Plus className="w-3 h-3" />
              <Layers className="w-3 h-3 text-[#a78bfa]" />
            </button>
            <button
              type="button"
              onClick={() => onAddTrack("music")}
              className="flex-1 inline-flex items-center justify-center gap-1 h-7 rounded-md text-[11px] font-semibold text-slate-300 bg-white/[0.04] hover:bg-white/[0.1] hover:text-white transition-colors"
              title="Add a music track"
            >
              <Plus className="w-3 h-3" />
              <Music className="w-3 h-3 text-[#2dd4bf]" />
            </button>
            <button
              type="button"
              onClick={() => onAddTrack("audio")}
              className="flex-1 inline-flex items-center justify-center gap-1 h-7 rounded-md text-[11px] font-semibold text-slate-300 bg-white/[0.04] hover:bg-white/[0.1] hover:text-white transition-colors"
              title="Add an audio track (voice-over, sound effects)"
            >
              <Plus className="w-3 h-3" />
              <AudioLines className="w-3 h-3 text-[#f5b041]" />
            </button>
          </div>
          <div className="flex-1 flex items-center pl-4 text-[10px] text-slate-600">
            Add a video line, music line or audio line
          </div>
        </div>

        {/* Playhead line */}
        <div
          className="absolute top-0 bottom-0 z-30 w-px bg-[#F26A21] pointer-events-none"
          style={{ left: HEADER_W + time * pxPerSec + PAD }}
        />
      </div>
    </div>
  );
}
