"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Copy,
  Music,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Undo2,
  BringToFront,
  Type,
  Square,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
  Save,
} from "lucide-react";
import {
  ASPECT_SIZES,
  AudioClip,
  AudioTrack,
  AudioTrackKind,
  audioClipEnd,
  audioClipLength,
  clipLength,
  audioEnvelope,
  projectDuration,
  DEFAULT_AUDIO_FX,
  OverlayClip,
  overlayEnd,
  PlacedClip,
  VideoTrack,
  BackgroundMode,
  DEFAULT_ADJUST,
  DEFAULT_SHAPE,
  DEFAULT_TEXT,
  isGraphic,
  DEFAULT_TRANSFORM,
  EditAspect,
  EditClip,
  EditProject,
  IMAGE_DEFAULT_DURATION,
  layoutClips,
  MediaItem,
} from "@/types/videoEdit";
import { EditRenderer, MediaSource } from "@/lib/videoEdit/renderer";
import { graphicSize } from "@/lib/videoEdit/graphics";
import { getFontFile, registerFont, subscribeFonts } from "@/lib/videoEdit/fonts";
import { loadEdit, saveEdit } from "@/lib/videoEdit/editStorage";
import { FxChain } from "@/lib/videoEdit/audioFx";
import { formatTime, isEditableFile, loadMediaFile, takePendingEdit, uid } from "@/lib/videoEdit/media";
import { desktopBridge } from "@/lib/desktopBridge";
import { ApplyAllKind, AudioInspector, EditInspector, InspectorTab } from "./EditInspector";
import { GraphicInspector, TEXT_INPUT_ID } from "./GraphicInspector";
import { DRAG_AUDIO, DRAG_VISUAL, EditTimeline, VisualTarget } from "./EditTimeline";

const PREVIEW_SCALE = 0.5;

function makeClip(m: MediaItem): EditClip {
  return {
    id: uid("clip"),
    mediaId: m.id,
    kind: m.kind === "image" ? "image" : "video",
    name: m.name,
    src: m.src,
    thumb: m.thumb,
    sourceDuration: m.duration,
    trimIn: 0,
    trimOut: m.kind === "image" ? IMAGE_DEFAULT_DURATION : m.duration,
    speed: 1,
    volume: 1,
    muted: false,
    transform: { ...DEFAULT_TRANSFORM },
    adjust: { ...DEFAULT_ADJUST },
    effect: { id: "none", intensity: 0.8 },
    animIn: { id: "none", duration: 0.6 },
    animOut: { id: "none", duration: 0.6 },
    transition: { id: "none", duration: 0.8 },
    fx: { ...DEFAULT_AUDIO_FX },
    keepPitch: true,
  };
}

/** Overlay clips start as a picture-in-picture in the bottom-right corner. */
function makeOverlayClip(m: MediaItem, start: number): OverlayClip {
  return {
    ...makeClip(m),
    id: uid("oclip"),
    start: Math.max(0, start),
    transform: { ...DEFAULT_TRANSFORM, scale: 0.4, x: 27, y: 24 },
  };
}

/** A text or fill-box layer. It sits mid-source so both ends can be stretched on the timeline. */
function makeGraphicClip(kind: "text" | "shape", start: number, aspect: EditAspect): OverlayClip {
  const base: MediaItem = { id: "", kind: "image", name: kind === "text" ? "Text" : "Fill box", src: "", duration: 7200, width: 0, height: 0 };
  return {
    ...makeClip(base),
    id: uid("oclip"),
    kind,
    start: Math.max(0, start),
    trimIn: 3600,
    trimOut: 3600 + IMAGE_DEFAULT_DURATION,
    ...(kind === "text"
      ? { text: { ...DEFAULT_TEXT, wrapWidth: Math.round(ASPECT_SIZES[aspect].w * 0.85) } }
      : { shape: { ...DEFAULT_SHAPE } }),
  };
}

function makeOverlayTrack(existing: VideoTrack[]): VideoTrack {
  return { id: uid("vtrack"), name: `Video ${existing.filter((t) => t.name.startsWith("Video")).length + 2}`, muted: false, hidden: false, clips: [] };
}

/** The moment to show at time t: at the very end of the edit, its last frame instead of nothing. */
const visibleTime = (t: number, total: number) => Math.min(t, Math.max(0, total - 0.001));

const overlayPlacement = (c: OverlayClip): PlacedClip => ({ clip: c, index: -1, start: c.start, end: overlayEnd(c), transIn: 0, transOut: 0 });

function makeAudioClip(m: MediaItem, start: number): AudioClip {
  return {
    id: uid("aclip"),
    mediaId: m.id,
    name: m.name,
    src: m.src,
    sourceDuration: m.duration,
    start: Math.max(0, start),
    trimIn: 0,
    trimOut: m.duration,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    speed: 1,
    keepPitch: true,
    fx: { ...DEFAULT_AUDIO_FX },
    peaks: m.peaks,
  };
}

function makeTrack(kind: AudioTrackKind, existing: AudioTrack[]): AudioTrack {
  const n = existing.filter((t) => t.kind === kind).length + 1;
  return { id: uid("track"), kind, name: `${kind === "music" ? "Music" : "Audio"} ${n}`, muted: false, clips: [] };
}

type ExportState =
  | { phase: "idle" }
  | { phase: "rendering" }
  | { phase: "done"; blob: Blob; url: string; ext: string; savedPath?: string; saving?: boolean; saveError?: string }
  | { phase: "error"; message: string };

const hasClips = (p: EditProject) =>
  p.clips.length > 0 || p.overlays.some((t) => t.clips.length > 0) || p.tracks.some((t) => t.clips.length > 0);

/** Same switch as "auto-save" in the dashboard settings. On unless turned off. */
const autoSaveOn = () => localStorage.getItem("fucuflow_autosave_enabled") !== "false";

type SaveState = "new" | "unsaved" | "saving" | "saved" | "error";

interface AudioRig {
  ctx: AudioContext;
  dest: MediaStreamAudioDestinationNode;
  chains: Map<string, FxChain>;
  routed: WeakSet<HTMLMediaElement>;
}

interface PanelSizes {
  media: number;
  inspector: number;
  timeline: number;
}
const PANELS_KEY = "fucuflow_vedit_panels";
const DEFAULT_PANELS: PanelSizes = { media: 240, inspector: 340, timeline: 230 };
const clampPanels = (p: PanelSizes): PanelSizes => ({
  media: Math.round(Math.min(420, Math.max(170, p.media))),
  inspector: Math.round(Math.min(560, Math.max(280, p.inspector))),
  timeline: Math.round(Math.min(480, Math.max(140, p.timeline))),
});

/** Drag bar between panels. Double-click restores the default size. */
function ResizeHandle({ axis, onDelta }: { axis: "x" | "y"; onDelta: (d: number | null) => void }) {
  const [active, setActive] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      title="Drag to resize · double-click to reset"
      onDoubleClick={() => onDelta(null)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        let last = axis === "x" ? e.clientX : e.clientY;
        setActive(true);
        document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
        const move = (ev: PointerEvent) => {
          const cur = axis === "x" ? ev.clientX : ev.clientY;
          onDelta(cur - last);
          last = cur;
        };
        const up = () => {
          setActive(false);
          document.body.style.cursor = "";
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      className={`group relative z-30 flex-shrink-0 ${axis === "x" ? "w-px cursor-col-resize" : "h-px cursor-row-resize"} ${
        active ? "bg-[#F26A21]" : "bg-white/[0.06]"
      }`}
    >
      <div className={`absolute ${axis === "x" ? "inset-y-0 -left-[3px] -right-[3px]" : "inset-x-0 -top-[3px] -bottom-[3px]"} group-hover:bg-[#F26A21]/40 transition-colors`} />
    </div>
  );
}

export function VideoEditStudio() {
  const router = useRouter();

  // ---------- project state + history ----------
  const [project, setProject] = useState<EditProject>(() => ({
    aspect: "16:9",
    background: "blur",
    clips: [],
    videoMuted: false,
    // Fixed id so server and client render the same markup.
    overlays: [],
    tracks: [{ ...makeTrack("music", []), id: "track-music-1" }],
  }));
  const projectRef = useRef(project);
  const pastRef = useRef<EditProject[]>([]);
  const futureRef = useRef<EditProject[]>([]);
  const lastEditRef = useRef<{ key?: string; at: number }>({ at: 0 });
  const [, setHistoryTick] = useState(0);

  const update = useCallback((fn: (p: EditProject) => EditProject, key?: string) => {
    const prev = projectRef.current;
    const next = fn(prev);
    if (next === prev) return;
    const now = Date.now();
    const last = lastEditRef.current;
    if (!(key && last.key === key && now - last.at < 900)) {
      pastRef.current.push(prev);
      if (pastRef.current.length > 150) pastRef.current.shift();
      futureRef.current = [];
    }
    lastEditRef.current = { key, at: now };
    projectRef.current = next;
    setProject(next);
    setHistoryTick((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(projectRef.current);
    projectRef.current = prev;
    lastEditRef.current = { at: 0 };
    setProject(prev);
    setHistoryTick((n) => n + 1);
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(projectRef.current);
    projectRef.current = next;
    lastEditRef.current = { at: 0 };
    setProject(next);
    setHistoryTick((n) => n + 1);
  }, []);

  /** Updates a visual clip wherever it lives: the main line or an overlay line. */
  const updateClip = useCallback(
    (id: string, fn: (c: EditClip) => EditClip, key: string) =>
      update(
        (p) => ({
          ...p,
          clips: p.clips.some((c) => c.id === id) ? p.clips.map((c) => (c.id === id ? fn(c) : c)) : p.clips,
          overlays: p.overlays.map((t) =>
            t.clips.some((c) => c.id === id) ? { ...t, clips: t.clips.map((c) => (c.id === id ? ({ ...fn(c), start: c.start } as OverlayClip) : c)) } : t
          ),
        }),
        `${key}:${id}`
      ),
    [update]
  );

  const updateAudioClip = useCallback(
    (id: string, fn: (c: AudioClip) => AudioClip, key: string) =>
      update(
        (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === id ? fn(c) : c)) })) }),
        `${key}:${id}`
      ),
    [update]
  );

  const layout = useMemo(() => layoutClips(project.clips), [project.clips]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const totalDuration = useMemo(
    () => projectDuration(layout.duration, project.tracks, project.overlays),
    [layout.duration, project.tracks, project.overlays]
  );
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;

  // ---------- UI state ----------
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [importing, setImporting] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<InspectorTab>("effects");
  const [pxPerSec, setPxPerSec] = useState(60);
  const [projectName, setProjectName] = useState("My Video");
  const [exportState, setExportState] = useState<ExportState>({ phase: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const nameRef = useRef(projectName);
  nameRef.current = projectName;

  const selectedIndex = project.clips.findIndex((c) => c.id === selectedId);
  const selectedClip = selectedIndex >= 0 ? project.clips[selectedIndex] : null;
  const selectedOverlay = useMemo(() => {
    for (const t of project.overlays) {
      const c = t.clips.find((x) => x.id === selectedId);
      if (c) return { clip: c, track: t };
    }
    return null;
  }, [project.overlays, selectedId]);
  /** The selected picture clip on any video line. */
  const selectedVisual: EditClip | null = selectedClip ?? selectedOverlay?.clip ?? null;
  const selectedAudio = useMemo(() => {
    for (const t of project.tracks) {
      const c = t.clips.find((x) => x.id === selectedId);
      if (c) return { clip: c, track: t };
    }
    return null;
  }, [project.tracks, selectedId]);

  // ---------- playback ----------
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const playStartRef = useRef({ wall: 0, t: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 640, h: 360 });
  const [panels, setPanels] = useState<PanelSizes>(DEFAULT_PANELS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PANELS_KEY) || "null");
      if (saved) setPanels(clampPanels({ ...DEFAULT_PANELS, ...saved }));
    } catch {}
  }, []);
  const resizePanel = useCallback((key: keyof PanelSizes, delta: number | null) => {
    setPanels((prev) => {
      const next = clampPanels({ ...prev, [key]: delta === null ? DEFAULT_PANELS[key] : prev[key] + delta });
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const sourcesRef = useRef(new Map<string, MediaSource>());
  const audioElsRef = useRef(new Map<string, HTMLAudioElement>());
  const rendererRef = useRef<EditRenderer | null>(null);
  const audioRef = useRef<AudioRig | null>(null);
  const renderScaleRef = useRef(PREVIEW_SCALE);
  const exportRef = useRef<{ recorder: MediaRecorder; cancelled: boolean } | null>(null);

  const routeAudio = useCallback((clipId: string, el: HTMLMediaElement) => {
    const rig = audioRef.current;
    if (!rig || rig.routed.has(el)) return;
    try {
      const node = rig.ctx.createMediaElementSource(el);
      const chain = new FxChain(rig.ctx, [rig.ctx.destination, rig.dest]);
      node.connect(chain.input);
      rig.chains.set(clipId, chain);
      rig.routed.add(el);
      el.volume = 1;
      el.muted = false;
    } catch (err) {
      console.warn("Audio routing failed", err);
    }
  }, []);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      try {
        const ctx = new AudioContext();
        audioRef.current = { ctx, dest: ctx.createMediaStreamDestination(), chains: new Map(), routed: new WeakSet() };
      } catch {
        return;
      }
    }
    if (audioRef.current.ctx.state === "suspended") audioRef.current.ctx.resume().catch(() => {});
    sourcesRef.current.forEach((el, id) => {
      if (el instanceof HTMLVideoElement) routeAudio(id, el);
    });
    audioElsRef.current.forEach((el, id) => routeAudio(id, el));
  }, [routeAudio]);

  // One <audio> element per audio clip.
  useEffect(() => {
    const map = audioElsRef.current;
    const ids = new Set<string>();
    project.tracks.forEach((t) =>
      t.clips.forEach((c) => {
        ids.add(c.id);
        if (map.has(c.id)) return;
        const a = new Audio();
        a.preload = "auto";
        a.src = c.src;
        a.currentTime = c.trimIn;
        map.set(c.id, a);
        if (audioRef.current) routeAudio(c.id, a);
      })
    );
    map.forEach((el, id) => {
      if (ids.has(id)) return;
      el.pause();
      el.removeAttribute("src");
      el.load();
      audioRef.current?.chains.get(id)?.disconnect();
      audioRef.current?.chains.delete(id);
      map.delete(id);
    });
  }, [project.tracks, routeAudio]);

  // Create / dispose one media element per clip.
  useEffect(() => {
    const map = sourcesRef.current;
    const visualClips: EditClip[] = [...project.clips, ...project.overlays.flatMap((t) => t.clips)];
    const ids = new Set(visualClips.map((c) => c.id));
    visualClips.forEach((c) => {
      if (map.has(c.id) || isGraphic(c)) return;
      if (c.kind === "image") {
        const img = new Image();
        img.src = c.src;
        map.set(c.id, img);
      } else {
        const v = document.createElement("video");
        v.preload = "auto";
        v.playsInline = true;
        v.src = c.src;
        v.currentTime = c.trimIn;
        map.set(c.id, v);
        if (audioRef.current) routeAudio(c.id, v);
      }
    });
    map.forEach((el, id) => {
      if (ids.has(id)) return;
      if (el instanceof HTMLVideoElement) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      audioRef.current?.chains.get(id)?.disconnect();
      audioRef.current?.chains.delete(id);
      map.delete(id);
    });
  }, [project.clips, project.overlays, routeAudio]);

  const seek = useCallback((t: number) => {
    const d = totalDurationRef.current;
    const v = Math.max(0, Math.min(d, t));
    timeRef.current = v;
    playStartRef.current = { wall: performance.now(), t: v };
    setTime(v);
  }, []);

  const pause = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    sourcesRef.current.forEach((el) => {
      if (el instanceof HTMLVideoElement && !el.paused) el.pause();
    });
    audioElsRef.current.forEach((el) => !el.paused && el.pause());
  }, []);

  const play = useCallback(() => {
    if (totalDurationRef.current <= 0) return;
    ensureAudio();
    if (timeRef.current >= totalDurationRef.current - 0.05) timeRef.current = 0;
    playStartRef.current = { wall: performance.now(), t: timeRef.current };
    playingRef.current = true;
    setPlaying(true);
  }, [ensureAudio]);

  const finishExport = useCallback(() => {
    const ex = exportRef.current;
    if (ex && ex.recorder.state !== "inactive") ex.recorder.stop();
  }, []);

  // Main render loop: advance clock, keep media in sync, draw the frame.
  useEffect(() => {
    rendererRef.current = new EditRenderer();
    let raf = 0;
    let lastUiUpdate = 0;
    const loop = (now: number) => {
      const { placed, duration } = layoutRef.current;
      const total = totalDurationRef.current;
      const proj = projectRef.current;
      if (playingRef.current) {
        let t = playStartRef.current.t + (now - playStartRef.current.wall) / 1000;
        if (t >= total) {
          t = total;
          playingRef.current = false;
          setPlaying(false);
          if (exportRef.current) finishExport();
        }
        timeRef.current = t;
        if (now - lastUiUpdate > 33 || !playingRef.current) {
          lastUiUpdate = now;
          setTime(t);
        }
      }
      const t = timeRef.current;
      const isPlaying = playingRef.current;

      // Media sync
      const rig = audioRef.current;
      const setGain = (id: string, el: HTMLMediaElement, value: number) => {
        const chain = rig?.chains.get(id);
        if (chain) chain.setGain(value);
        else {
          el.volume = Math.min(1, Math.max(0, value));
          el.muted = value <= 0;
        }
      };
      const syncEl = (el: HTMLMediaElement, active: boolean, target: number, rate: number, prerollAt: number | null, rest: number) => {
        if (active) {
          if (isPlaying) {
            if (el.playbackRate !== rate) el.playbackRate = rate;
            if (el.paused) {
              if (Math.abs(el.currentTime - target) > 0.06) el.currentTime = target;
              el.play().catch(() => {});
            } else if (Math.abs(el.currentTime - target) > 0.35) {
              el.currentTime = target;
            }
          } else {
            if (!el.paused) el.pause();
            if (!el.seeking && Math.abs(el.currentTime - target) > 0.03) el.currentTime = target;
          }
        } else {
          if (!el.paused) el.pause();
          if (prerollAt !== null && t < prerollAt && prerollAt - t < 1.5 && !el.seeking && Math.abs(el.currentTime - rest) > 0.06) {
            el.currentTime = rest;
          }
        }
      };
      const applyFx = (id: string, el: HTMLMediaElement, fx: EditClip["fx"], keepPitch: boolean) => {
        rig?.chains.get(id)?.apply(fx);
        if (el.preservesPitch !== keepPitch) el.preservesPitch = keepPitch;
      };
      placed.forEach((pc) => {
        const el = sourcesRef.current.get(pc.clip.id);
        if (!(el instanceof HTMLVideoElement)) return;
        const c = pc.clip;
        applyFx(c.id, el, c.fx, c.keepPitch);
        setGain(c.id, el, proj.videoMuted || c.muted ? 0 : c.volume);
        const target = Math.max(c.trimIn, Math.min(c.trimOut - 0.02, c.trimIn + (t - pc.start) * c.speed));
        syncEl(el, t >= pc.start && t < pc.end, target, c.speed, pc.start, c.trimIn);
      });
      proj.overlays.forEach((track) =>
        track.clips.forEach((c) => {
          const el = sourcesRef.current.get(c.id);
          if (!(el instanceof HTMLVideoElement)) return;
          applyFx(c.id, el, c.fx, c.keepPitch);
          setGain(c.id, el, track.muted || track.hidden || c.muted ? 0 : c.volume);
          const target = Math.max(c.trimIn, Math.min(c.trimOut - 0.02, c.trimIn + (t - c.start) * c.speed));
          syncEl(el, t >= c.start && t < overlayEnd(c), target, c.speed, c.start, c.trimIn);
        })
      );
      proj.tracks.forEach((track) =>
        track.clips.forEach((c) => {
          const el = audioElsRef.current.get(c.id);
          if (!el) return;
          const end = audioClipEnd(c);
          const active = t >= c.start && t < end;
          applyFx(c.id, el, c.fx, c.keepPitch);
          setGain(c.id, el, track.muted || c.muted ? 0 : c.volume * audioEnvelope(c, t));
          const target = Math.max(c.trimIn, Math.min(c.trimOut - 0.02, c.trimIn + (t - c.start) * c.speed));
          syncEl(el, active, target, c.speed, c.start, c.trimIn);
        })
      );

      // Draw
      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (canvas && renderer) {
        const size = ASPECT_SIZES[proj.aspect];
        const w = Math.round(size.w * renderScaleRef.current);
        const h = Math.round(size.h * renderScaleRef.current);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext("2d");
        const overlayPlaced = proj.overlays.filter((tr) => !tr.hidden).flatMap((tr) => tr.clips.map(overlayPlacement));
        if (ctx) renderer.render(ctx, w, h, placed, visibleTime(t, total), proj.background, sourcesRef.current, duration, overlayPlaced);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [finishExport]);

  // Fit preview canvas into the stage.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const { w, h } = ASPECT_SIZES[projectRef.current.aspect];
      const maxW = el.clientWidth - 32;
      const maxH = el.clientHeight - 32;
      const k = Math.min(maxW / w, maxH / h);
      setStageSize({ w: Math.max(10, w * k), h: Math.max(10, h * k) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.aspect]);

  // ---------- saving ----------
  const [saveState, setSaveState] = useState<SaveState>("new");
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const editRef = useRef<{ id: string; createdAt: number } | null>(null);
  const unsavedFilesRef = useRef(new Map<string, Blob>());
  const savedFontsRef = useRef(new Set<string>());
  const savedRef = useRef<{ project: EditProject; media: MediaItem[]; name: string } | null>(null);
  const thumbRef = useRef<string | undefined>(undefined);
  const saveQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));

  /** Whether there is work that is not stored yet. */
  const isDirty = useCallback(() => {
    if (openingRef.current) return false;
    const last = savedRef.current;
    if (!last) return hasClips(projectRef.current) || mediaRef.current.length > 0;
    return last.project !== projectRef.current || last.media !== mediaRef.current || last.name !== nameRef.current;
  }, []);

  /** Stores the edit on this device. Resolves to false when that failed. */
  const saveNow = useCallback((): Promise<boolean> => {
    const run = async () => {
      if (!isDirty()) return true;
      const snap = { project: projectRef.current, media: mediaRef.current, name: nameRef.current };
      const target = editRef.current ?? { id: uid("edit"), createdAt: Date.now() };
      const files = new Map(unsavedFilesRef.current);
      const fonts = new Map<string, Blob>();
      snap.project.overlays.forEach((t) =>
        t.clips.forEach((c) => {
          const file = c.text && !savedFontsRef.current.has(c.text.fontFamily) ? getFontFile(c.text.fontFamily) : undefined;
          if (file) fonts.set(c.text!.fontFamily, file);
        })
      );
      const canvas = canvasRef.current;
      if (canvas?.width) {
        try {
          const small = document.createElement("canvas");
          small.width = 320;
          small.height = Math.round((320 * canvas.height) / canvas.width);
          small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
          thumbRef.current = small.toDataURL("image/jpeg", 0.7);
        } catch {}
      }
      setSaveState("saving");
      try {
        await saveEdit(
          {
            ...target,
            name: snap.name.trim() || "My Video",
            updatedAt: Date.now(),
            duration: projectDuration(layoutClips(snap.project.clips).duration, snap.project.tracks, snap.project.overlays),
            clipCount: [snap.project.clips, ...snap.project.overlays.map((t) => t.clips), ...snap.project.tracks.map((t) => t.clips)].flat().length,
            thumbnail: thumbRef.current,
            project: snap.project,
            media: snap.media,
          },
          files,
          fonts
        );
      } catch (err) {
        console.error("Could not save the edit:", err);
        setSaveState("error");
        return false;
      }
      files.forEach((_, id) => unsavedFilesRef.current.delete(id));
      fonts.forEach((_, family) => savedFontsRef.current.add(family));
      savedRef.current = snap;
      if (!editRef.current) {
        editRef.current = target;
        // So a reload opens this edit again. Skipped if the user has already left the page.
        if (window.location.pathname.includes("/video-edit")) window.history.replaceState(null, "", `?id=${target.id}`);
        // Ask the browser not to clear it when disk space runs low
        navigator.storage?.persist?.().catch(() => {});
      }
      setSaveState(isDirty() ? "unsaved" : "saved");
      return true;
    };
    saveQueueRef.current = saveQueueRef.current.then(run, run);
    return saveQueueRef.current;
  }, [isDirty]);

  // Auto-save shortly after each change.
  useEffect(() => {
    if (!isDirty()) return;
    setSaveState((s) => (s === "error" ? s : "unsaved"));
    if (!autoSaveOn()) return;
    const timer = setTimeout(saveNow, 800);
    return () => clearTimeout(timer);
  }, [project, media, projectName, isDirty, saveNow]);

  // Leaving with the browser's back button.
  useEffect(
    () => () => {
      if (autoSaveOn()) saveNow();
    },
    [saveNow]
  );

  // ---------- media import ----------
  /** Puts audio media on a track (the given one, else the first music track, else a new one). */
  const addAudioToTrack = useCallback(
    (items: MediaItem[], at: number, trackId?: string) => {
      if (!items.length) return null;
      let firstId: string | null = null;
      update((p) => {
        let tracks = p.tracks;
        let target = tracks.find((t) => t.id === trackId) ?? tracks.find((t) => t.kind === "music") ?? tracks[0];
        if (!target) {
          target = makeTrack("music", tracks);
          tracks = [...tracks, target];
        }
        let cursor = at;
        const newClips = items.map((m) => {
          const c = makeAudioClip(m, cursor);
          cursor = audioClipEnd(c);
          return c;
        });
        firstId = newClips[0].id;
        const tid = target.id;
        return { ...p, tracks: tracks.map((t) => (t.id === tid ? { ...t, clips: [...t.clips, ...newClips] } : t)) };
      });
      return firstId;
    },
    [update]
  );

  const importFiles = useCallback(
    async (files: File[], insertAt?: number) => {
      const usable = files.filter(isEditableFile);
      if (!usable.length) return;
      setImporting((n) => n + usable.length);
      const items: MediaItem[] = [];
      for (const f of usable) {
        try {
          const item = await loadMediaFile(f);
          unsavedFilesRef.current.set(item.id, f);
          items.push(item);
        } catch (err) {
          console.error(err);
        } finally {
          setImporting((n) => n - 1);
        }
      }
      if (!items.length) return;
      setMedia((prev) => [...prev, ...items]);
      const visual = items.filter((m) => m.kind !== "audio");
      const audio = items.filter((m) => m.kind === "audio");
      if (visual.length) {
        const newClips = visual.map(makeClip);
        update((p) => {
          const clips = [...p.clips];
          clips.splice(insertAt ?? clips.length, 0, ...newClips);
          return { ...p, clips };
        });
        setSelectedId((cur) => cur ?? newClips[0].id);
      }
      if (audio.length) {
        // Music starts at the playhead (0 for a fresh project).
        const first = addAudioToTrack(audio, timeRef.current);
        if (!visual.length && first) setSelectedId(first);
      }
    },
    [update, addAudioToTrack]
  );

  /** Adds a media item from the bin: visuals go to the video track, audio to a track at the playhead. */
  const addMediaItem = useCallback(
    (m: MediaItem) => {
      if (m.kind === "audio") {
        const id = addAudioToTrack([m], timeRef.current);
        if (id) setSelectedId(id);
        return;
      }
      const c = makeClip(m);
      update((p) => ({ ...p, clips: [...p.clips, c] }));
      setSelectedId(c.id);
    },
    [addAudioToTrack, update]
  );

  // ---------- audio tracks ----------
  const addTrack = useCallback(
    (kind: AudioTrackKind) => update((p) => ({ ...p, tracks: [...p.tracks, makeTrack(kind, p.tracks)] })),
    [update]
  );
  const removeTrack = useCallback(
    (id: string) => update((p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id) })),
    [update]
  );
  const toggleTrackMute = useCallback(
    (id: string) => update((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)) })),
    [update]
  );
  const toggleVideoMute = useCallback(() => update((p) => ({ ...p, videoMuted: !p.videoMuted })), [update]);

  // ---------- extra video lines ----------
  const addOverlayTrack = useCallback(() => update((p) => ({ ...p, overlays: [...p.overlays, makeOverlayTrack(p.overlays)] })), [update]);
  const removeOverlayTrack = useCallback(
    (id: string) => update((p) => ({ ...p, overlays: p.overlays.filter((t) => t.id !== id) })),
    [update]
  );
  const toggleOverlay = useCallback(
    (id: string, field: "muted" | "hidden") =>
      update((p) => ({ ...p, overlays: p.overlays.map((t) => (t.id === id ? { ...t, [field]: !t[field] } : t)) })),
    [update]
  );
  const moveOverlayClip = useCallback(
    (id: string, start: number, trackId: string, key: string) =>
      update((p) => {
        let moving: OverlayClip | undefined;
        p.overlays.forEach((t) => (moving = moving ?? t.clips.find((c) => c.id === id)));
        if (!moving) return p;
        const moved = { ...moving, start: Math.max(0, start) };
        return {
          ...p,
          overlays: p.overlays.map((t) => {
            const clips = t.clips.filter((c) => c.id !== id);
            return t.id === trackId ? { ...t, clips: [...clips, moved] } : clips.length === t.clips.length ? t : { ...t, clips };
          }),
        };
      }, `omove:${key}`),
    [update]
  );
  const trimOverlayClip = useCallback(
    (id: string, patch: Partial<Pick<OverlayClip, "trimIn" | "trimOut" | "start">>, key: string) =>
      update(
        (p) => ({ ...p, overlays: p.overlays.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) })) }),
        `otrim:${key}`
      ),
    [update]
  );
  /** Moves a picture clip to another line: the main video, an existing line, or a new line on top of everything. */
  const placeVisual = useCallback(
    (id: string, target: VisualTarget, start: number) =>
      update((p) => {
        const main = p.clips.find((c) => c.id === id);
        const from = p.overlays.find((t) => t.clips.some((c) => c.id === id));
        const clip = main ?? from?.clips.find((c) => c.id === id);
        if (!clip) return p;
        if (target === "main") {
          if (main || isGraphic(clip)) return p;
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { start: _start, ...rest } = clip as OverlayClip;
          const at = layoutClips(p.clips).placed.findIndex((pc) => start < (pc.start + pc.end) / 2);
          const clips = [...p.clips];
          clips.splice(at < 0 ? clips.length : at, 0, rest);
          return { ...p, clips, overlays: p.overlays.map((t) => (t === from ? { ...t, clips: t.clips.filter((c) => c.id !== id) } : t)) };
        }
        const moved: OverlayClip = { ...clip, start: Math.max(0, start), transition: { ...clip.transition, id: "none" } };
        const clips = main ? p.clips.filter((c) => c.id !== id) : p.clips;
        let overlays = p.overlays.map((t) => (t === from ? { ...t, clips: t.clips.filter((c) => c.id !== id) } : t));
        if (target === "new") {
          // A line this leaves empty would only be clutter.
          overlays = overlays.filter((t) => t.id !== from?.id || t.clips.length);
          const name = moved.kind === "text" ? "Text" : moved.kind === "shape" ? "Fill box" : null;
          const track = makeOverlayTrack(overlays);
          overlays = [...overlays, { ...track, name: name ?? track.name, clips: [moved] }];
        } else {
          overlays = overlays.map((t) => (t.id === target ? { ...t, clips: [...t.clips, moved] } : t));
        }
        return { ...p, clips, overlays };
      }),
    [update]
  );
  const dropOnOverlay = useCallback(
    (mediaId: string, trackId: string, at: number) => {
      const m = media.find((x) => x.id === mediaId);
      if (!m || m.kind === "audio") return;
      const c = makeOverlayClip(m, at);
      update((p) => ({ ...p, overlays: p.overlays.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, c] } : t)) }));
      setSelectedId(c.id);
    },
    [media, update]
  );
  /** Adds text or a fill box at the playhead, on the top line if it is free there, else on a new line above. */
  const addGraphic = useCallback(
    (kind: "text" | "shape") => {
      pause();
      const c = makeGraphicClip(kind, timeRef.current, projectRef.current.aspect);
      update((p) => {
        const top = p.overlays[p.overlays.length - 1];
        const free = top && !top.hidden && top.clips.every((x) => overlayEnd(x) <= c.start || x.start >= overlayEnd(c));
        if (free) return { ...p, overlays: p.overlays.map((t) => (t === top ? { ...t, clips: [...t.clips, c] } : t)) };
        const track = { ...makeOverlayTrack(p.overlays), name: kind === "text" ? "Text" : "Fill box", clips: [c] };
        return { ...p, overlays: [...p.overlays, track] };
      });
      setSelectedId(c.id);
    },
    [pause, update]
  );
  /** Moves an audio clip in time and, optionally, to another track. */
  const moveAudioClip = useCallback(
    (id: string, start: number, trackId: string, key: string) =>
      update((p) => {
        let moving: AudioClip | undefined;
        p.tracks.forEach((t) => (moving = moving ?? t.clips.find((c) => c.id === id)));
        if (!moving) return p;
        const moved = { ...moving, start: Math.max(0, start) };
        return {
          ...p,
          tracks: p.tracks.map((t) => {
            const clips = t.clips.filter((c) => c.id !== id);
            return t.id === trackId ? { ...t, clips: [...clips, moved] } : clips.length === t.clips.length ? t : { ...t, clips };
          }),
        };
      }, `amove:${key}`),
    [update]
  );

  // Files chosen in the Create dialog, or a saved edit from the dashboard.
  useEffect(() => {
    const pending = takePendingEdit();
    if (!pending) {
      const id = new URLSearchParams(window.location.search).get("id");
      if (!id || openingRef.current || editRef.current) return;
      openingRef.current = true;
      setOpening(true);
      loadEdit(id)
        .then(async (found) => {
          if (!found) {
            window.history.replaceState(null, "", window.location.pathname);
            alert("This edit could not be found. It may have been deleted.");
            return;
          }
          const { edit, fonts } = found;
          await Promise.all(
            Array.from(fonts, ([family, file]) =>
              registerFont(family, file).then(
                () => savedFontsRef.current.add(family),
                (err) => console.warn("Could not load font", family, err)
              )
            )
          );
          editRef.current = { id: edit.id, createdAt: edit.createdAt };
          thumbRef.current = edit.thumbnail;
          savedRef.current = { project: edit.project, media: edit.media, name: edit.name };
          projectRef.current = edit.project;
          setProject(edit.project);
          setMedia(edit.media);
          setProjectName(edit.name);
          setSaveState("saved");
        })
        .catch((err) => {
          console.error("Could not open the edit:", err);
          alert("This edit could not be opened.");
        })
        .finally(() => {
          openingRef.current = false;
          setOpening(false);
        });
      return;
    }
    const p = projectRef.current;
    projectRef.current = { ...p, aspect: pending.aspect };
    setProject(projectRef.current);
    if (pending.files.length) importFiles(pending.files);
  }, [importFiles]);

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      if (autoSaveOn()) saveNow();
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty, saveNow]);

  // ---------- clip operations ----------
  const clipAtPlayhead = useCallback(() => {
    const t = visibleTime(timeRef.current, totalDurationRef.current);
    const overlays = projectRef.current.overlays;
    for (let i = overlays.length - 1; i >= 0; i--) {
      if (overlays[i].hidden) continue;
      const c = [...overlays[i].clips].reverse().find((x) => t >= x.start && t < overlayEnd(x));
      if (c) return c.id;
    }
    const hit = [...layoutRef.current.placed].reverse().find((pc) => t >= pc.start && t < pc.end);
    return hit?.clip.id ?? null;
  }, []);

  const splitAtPlayhead = useCallback(() => {
    if (selectedAudio) {
      const c = selectedAudio.clip;
      const local = timeRef.current - c.start;
      if (local < 0.05 || audioClipLength(c) - local < 0.05) return;
      const at = c.trimIn + local * c.speed;
      const a: AudioClip = { ...c, trimOut: at, fadeOut: 0 };
      const b: AudioClip = { ...c, id: uid("aclip"), start: timeRef.current, trimIn: at, fadeIn: 0 };
      update((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === selectedAudio.track.id ? { ...t, clips: t.clips.flatMap((x) => (x.id === c.id ? [a, b] : [x])) } : t)),
      }));
      setSelectedId(b.id);
      return;
    }
    if (selectedOverlay) {
      const c = selectedOverlay.clip;
      const local = timeRef.current - c.start;
      if (local < 0.1 || overlayEnd(c) - timeRef.current < 0.1) return;
      const at = c.trimIn + local * c.speed;
      const a: OverlayClip = { ...c, trimOut: at, animOut: { ...c.animOut, id: "none" } };
      const b: OverlayClip = { ...c, id: uid("oclip"), start: timeRef.current, trimIn: at, animIn: { ...c.animIn, id: "none" } };
      update((p) => ({
        ...p,
        overlays: p.overlays.map((t) => (t.id === selectedOverlay.track.id ? { ...t, clips: t.clips.flatMap((x) => (x.id === c.id ? [a, b] : [x])) } : t)),
      }));
      setSelectedId(b.id);
      return;
    }
    const id = selectedId ?? clipAtPlayhead();
    const pc = layoutRef.current.placed.find((p) => p.clip.id === id);
    if (!pc) return;
    const local = timeRef.current - pc.start;
    if (local < 0.1 || pc.end - pc.start - local < 0.1) return;
    const c = pc.clip;
    const at = c.trimIn + local * c.speed;
    const a: EditClip = { ...c, trimOut: at, animOut: { ...c.animOut, id: "none" } };
    const b: EditClip = { ...c, id: uid("clip"), trimIn: at, animIn: { ...c.animIn, id: "none" }, transition: { ...c.transition, id: "none" } };
    update((p) => {
      const clips = [...p.clips];
      clips.splice(pc.index, 1, a, b);
      return { ...p, clips };
    });
    setSelectedId(b.id);
  }, [selectedId, selectedAudio, selectedOverlay, clipAtPlayhead, update]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    if (selectedAudio) {
      update((p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== selectedId) })) }));
      setSelectedId(null);
      return;
    }
    if (selectedOverlay) {
      update((p) => ({ ...p, overlays: p.overlays.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== selectedId) })) }));
      setSelectedId(null);
      return;
    }
    const idx = projectRef.current.clips.findIndex((c) => c.id === selectedId);
    update((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== selectedId) }));
    const remaining = projectRef.current.clips;
    setSelectedId(remaining[Math.min(idx, remaining.length - 1)]?.id ?? null);
    if (timeRef.current > layoutClips(remaining).duration) seek(layoutClips(remaining).duration);
  }, [selectedId, selectedAudio, selectedOverlay, update, seek]);

  const duplicateSelected = useCallback(() => {
    if (selectedAudio) {
      const c = selectedAudio.clip;
      const copy: AudioClip = { ...c, id: uid("aclip"), start: audioClipEnd(c) };
      update((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === selectedAudio.track.id ? { ...t, clips: [...t.clips, copy] } : t)) }));
      setSelectedId(copy.id);
      return;
    }
    if (selectedOverlay) {
      const c = selectedOverlay.clip;
      const copy: OverlayClip = { ...c, id: uid("oclip"), start: overlayEnd(c) };
      update((p) => ({ ...p, overlays: p.overlays.map((t) => (t.id === selectedOverlay.track.id ? { ...t, clips: [...t.clips, copy] } : t)) }));
      setSelectedId(copy.id);
      return;
    }
    if (!selectedClip) return;
    const copy = { ...selectedClip, id: uid("clip") };
    update((p) => {
      const clips = [...p.clips];
      clips.splice(selectedIndex + 1, 0, copy);
      return { ...p, clips };
    });
    setSelectedId(copy.id);
  }, [selectedClip, selectedIndex, selectedAudio, selectedOverlay, update]);

  const topTrack = project.overlays[project.overlays.length - 1];
  const canBringToFront = !!selectedVisual && !(selectedOverlay && selectedOverlay.track.id === topTrack?.id);
  /** Puts the selected clip above every other layer, at the same time and place. */
  const bringToFront = () => {
    if (!selectedVisual || !canBringToFront) return;
    const start = selectedOverlay?.clip.start ?? layout.placed.find((pc) => pc.clip.id === selectedVisual.id)?.start ?? 0;
    const end = start + clipLength(selectedVisual);
    const free = topTrack && !topTrack.hidden && topTrack.clips.every((c) => overlayEnd(c) <= start || c.start >= end);
    placeVisual(selectedVisual.id, free ? topTrack.id : "new", start);
  };

  const applyAll = useCallback(
    (kind: ApplyAllKind) => {
      const src = selectedVisual;
      if (!src) return;
      const copyTo = <T extends EditClip>(c: T, i: number, main: boolean): T => {
        if (isGraphic(c) && kind !== "animation") return c; // text and boxes have no picture effects or sound
        switch (kind) {
          case "effect":
            return { ...c, effect: { ...src.effect } };
          case "adjust":
            return { ...c, adjust: { ...src.adjust } };
          case "animation":
            return { ...c, animIn: { ...src.animIn }, animOut: { ...src.animOut } };
          case "transition":
            return !main || i === 0 ? c : { ...c, transition: { ...src.transition } };
          case "audio":
            return { ...c, fx: { ...src.fx } };
        }
      };
      update((p) => ({
        ...p,
        clips: p.clips.map((c, i) => copyTo(c, i, true)),
        overlays: p.overlays.map((t) => ({ ...t, clips: t.clips.map((c, i) => copyTo(c, i, false)) })),
      }));
    },
    [selectedVisual, update]
  );

  const onInspectorChange = useCallback(
    (fn: (c: EditClip) => EditClip, key: string) => {
      if (selectedId) updateClip(selectedId, fn, key);
    },
    [selectedId, updateClip]
  );

  const setAspect = useCallback((a: EditAspect) => update((p) => ({ ...p, aspect: a })), [update]);
  const setBackground = useCallback((b: BackgroundMode) => update((p) => ({ ...p, background: b })), [update]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNow();
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" && (e.target as HTMLInputElement).type !== "range") return;
      if (tag === "TEXTAREA") return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === "Space") {
        e.preventDefault();
        if (playingRef.current) pause();
        else play();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
      } else if (!mod && e.key.toLowerCase() === "s") {
        splitAtPlayhead();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (tag === "INPUT") return;
        deleteSelected();
      } else if (e.key === "ArrowLeft") {
        seek(timeRef.current - (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === "ArrowRight") {
        seek(timeRef.current + (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === "Home") {
        seek(0);
      } else if (e.key === "End") {
        seek(totalDurationRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, pause, undo, redo, splitAtPlayhead, deleteSelected, duplicateSelected, seek, saveNow]);

  // ---------- direct manipulation in the preview (move / scale / rotate) ----------
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const [gesture, setGesture] = useState<"move" | "scale" | "rotate" | null>(null);

  /** Untransformed size of a clip on the stage, in display pixels (before user scale). */
  const baseBoxSize = useCallback(
    (clip: EditClip) => {
      if (isGraphic(clip)) {
        const size = graphicSize(clip);
        const unit = stageSize.w / ASPECT_SIZES[projectRef.current.aspect].w;
        return size && { w: size.w * unit, h: size.h * unit };
      }
      const m = media.find((x) => x.id === clip.mediaId);
      const el = sourcesRef.current.get(clip.id);
      let sw = m?.width ?? 0;
      let sh = m?.height ?? 0;
      if ((!sw || !sh) && el) {
        sw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
        sh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
      }
      if (!sw || !sh) return null;
      const { w: W, h: H } = ASPECT_SIZES[projectRef.current.aspect];
      const fit = clip.transform.fit === "cover" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
      const k = stageSize.w / W;
      return { w: sw * fit * k, h: sh * fit * k };
    },
    [media, stageSize.w]
  );

  // Text boxes change size when their font finishes loading.
  const [, setFontsTick] = useState(0);
  useEffect(() => subscribeFonts(() => setFontsTick((n) => n + 1)), []);

  const trackPointer = (onMove: (ev: PointerEvent) => void, kind: "move" | "scale" | "rotate", onUp?: () => void) => {
    setGesture(kind);
    const up = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      setGesture(null);
      onUp?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
  };

  const startMove = (e: React.PointerEvent, clip: EditClip) => {
    e.stopPropagation();
    let moved = false;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const { x, y } = clip.transform;
    const key = `drag-${Date.now()}`;
    trackPointer((ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      moved = true;
      let nx = x + ((ev.clientX - x0) / stageSize.w) * 100;
      let ny = y + ((ev.clientY - y0) / stageSize.h) * 100;
      if (Math.abs(nx) < 1.5) nx = 0; // snap to centre
      if (Math.abs(ny) < 1.5) ny = 0;
      updateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, x: +nx.toFixed(2), y: +ny.toFixed(2) } }), key);
    }, "move", () => {
      // A plain click picks whatever is on top there, even through the selected layer.
      if (!moved) setSelectedId(clipAtPoint(x0, y0)?.id ?? clip.id);
    });
  };

  const boxCenterOnScreen = (clip: EditClip) => {
    const r = stageBoxRef.current!.getBoundingClientRect();
    return {
      cx: r.left + r.width / 2 + (clip.transform.x / 100) * r.width,
      cy: r.top + r.height / 2 + (clip.transform.y / 100) * r.height,
    };
  };

  /** Topmost visible clip under a screen point at the playhead. */
  const clipAtPoint = (px: number, py: number): EditClip | null => {
    const t = visibleTime(timeRef.current, totalDurationRef.current);
    const p = projectRef.current;
    const candidates: EditClip[] = [
      ...[...p.overlays].reverse().flatMap((tr) => (tr.hidden ? [] : [...tr.clips].reverse().filter((c) => t >= c.start && t < overlayEnd(c)))),
      ...[...layoutRef.current.placed].reverse().filter((pc) => t >= pc.start && t < pc.end).map((pc) => pc.clip),
    ];
    return (
      candidates.find((c) => {
        const base = baseBoxSize(c);
        if (!base) return false;
        const { cx, cy } = boxCenterOnScreen(c);
        const a = (-c.transform.rotation * Math.PI) / 180;
        const dx = (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a);
        const dy = (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a);
        return Math.abs(dx) <= (base.w * c.transform.scale) / 2 && Math.abs(dy) <= (base.h * c.transform.scale) / 2;
      }) ?? null
    );
  };

  /** Stretches a fill box from one side; the opposite side stays where it is. */
  const startResize = (e: React.PointerEvent, clip: EditClip, axis: "w" | "h", dir: 1 | -1) => {
    e.stopPropagation();
    if (!clip.shape) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const size0 = clip.shape[axis];
    const { x, y, scale, rotation } = clip.transform;
    const canvas = ASPECT_SIZES[projectRef.current.aspect];
    const px = (stageSize.w / canvas.w) * scale; // screen px per box px
    const a = (rotation * Math.PI) / 180;
    const ux = (axis === "w" ? Math.cos(a) : -Math.sin(a)) * dir;
    const uy = (axis === "w" ? Math.sin(a) : Math.cos(a)) * dir;
    const key = `resize-${Date.now()}`;
    trackPointer((ev) => {
      const d = (ev.clientX - x0) * ux + (ev.clientY - y0) * uy;
      const size = Math.max(10, Math.min(4000, Math.round(size0 + d / px)));
      const shift = ((size - size0) * scale) / 2;
      updateClip(
        clip.id,
        (c) => ({
          ...c,
          shape: c.shape && { ...c.shape, [axis]: size },
          transform: { ...c.transform, x: +(x + ((shift * ux) / canvas.w) * 100).toFixed(2), y: +(y + ((shift * uy) / canvas.h) * 100).toFixed(2) },
        }),
        key
      );
    }, "move");
  };

  const startScale = (e: React.PointerEvent, clip: EditClip) => {
    e.stopPropagation();
    const { cx, cy } = boxCenterOnScreen(clip);
    const d0 = Math.max(4, Math.hypot(e.clientX - cx, e.clientY - cy));
    const s0 = clip.transform.scale;
    const key = `scale-${Date.now()}`;
    trackPointer((ev) => {
      let s = (s0 * Math.hypot(ev.clientX - cx, ev.clientY - cy)) / d0;
      s = Math.max(0.1, Math.min(4, s));
      if (!ev.shiftKey && Math.abs(s - 1) < 0.03) s = 1; // snap to 100%
      updateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, scale: +s.toFixed(3) } }), key);
    }, "scale");
  };

  const startRotate = (e: React.PointerEvent, clip: EditClip) => {
    e.stopPropagation();
    const { cx, cy } = boxCenterOnScreen(clip);
    const a0 = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    const r0 = clip.transform.rotation;
    const key = `rotate-${Date.now()}`;
    trackPointer((ev) => {
      const a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
      let r = r0 + (a - a0);
      r = ((((r + 180) % 360) + 360) % 360) - 180;
      if (ev.shiftKey) r = Math.round(r / 15) * 15;
      else {
        const nearest = Math.round(r / 90) * 90;
        if (Math.abs(r - nearest) < 3) r = nearest; // snap to 0 / 90 / 180
      }
      if (r === 180) r = -180;
      updateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, rotation: Math.round(r * 10) / 10 } }), key);
    }, "rotate");
  };

  // Clicking the stage outside the selection box picks the clip under the playhead.
  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const clip = clipAtPoint(e.clientX, e.clientY);
    if (!clip) {
      setSelectedId(null);
      return;
    }
    setSelectedId(clip.id);
    startMove(e, clip);
  };

  const onStageWheel = (e: React.WheelEvent) => {
    if (!selectedVisual) return;
    const overBox = (e.target as HTMLElement).closest("[data-selection-box]");
    if (!overBox && !e.altKey) return;
    const s = Math.max(0.1, Math.min(4, selectedVisual.transform.scale * (e.deltaY < 0 ? 1.05 : 0.95)));
    updateClip(selectedVisual.id, (c) => ({ ...c, transform: { ...c.transform, scale: +s.toFixed(3) } }), "wheel-scale");
  };

  // Selection box geometry (display pixels, relative to the stage box centre).
  const selectionBox = (() => {
    if (!selectedVisual || playing) return null;
    if (selectedOverlay?.track.hidden) return null;
    const pc = selectedOverlay ? overlayPlacement(selectedOverlay.clip) : layout.placed.find((p) => p.clip.id === selectedVisual.id);
    const shown = visibleTime(time, totalDuration);
    if (!pc || shown < pc.start || shown >= pc.end) return null;
    const base = baseBoxSize(selectedVisual);
    if (!base) return null;
    const tf = selectedVisual.transform;
    return {
      w: base.w * tf.scale,
      h: base.h * tf.scale,
      cx: stageSize.w / 2 + (tf.x / 100) * stageSize.w,
      cy: stageSize.h / 2 + (tf.y / 100) * stageSize.h,
      rot: tf.rotation,
    };
  })();

  // ---------- export ----------
  const startExport = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || totalDurationRef.current <= 0) return;
    pause();
    ensureAudio();
    setExportState({ phase: "rendering" });
    renderScaleRef.current = 1;
    seek(0);
    await new Promise((r) => setTimeout(r, 500));

    const stream = canvas.captureStream(30);
    audioRef.current?.dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    const candidates = [
      "video/mp4;codecs=avc1.640028,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";
    const ext = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
    } catch (err) {
      renderScaleRef.current = PREVIEW_SCALE;
      setExportState({ phase: "error", message: err instanceof Error ? err.message : "Recording is not supported here." });
      return;
    }
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const cancelled = exportRef.current?.cancelled;
      exportRef.current = null;
      renderScaleRef.current = PREVIEW_SCALE;
      stream.getVideoTracks().forEach((t) => t.stop());
      pause();
      if (cancelled) {
        setExportState({ phase: "idle" });
        return;
      }
      const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
      setExportState({ phase: "done", blob, url: URL.createObjectURL(blob), ext });
    };
    exportRef.current = { recorder, cancelled: false };
    recorder.start(250);
    seek(0);
    play();
  }, [ensureAudio, pause, play, seek]);

  const cancelExport = () => {
    const ex = exportRef.current;
    if (!ex) return;
    ex.cancelled = true;
    pause();
    if (ex.recorder.state !== "inactive") ex.recorder.stop();
  };

  const saveExport = async () => {
    if (exportState.phase !== "done") return;
    setExportState({ ...exportState, saving: true, saveError: undefined });
    const name = `${projectName.trim().replace(/\s+/g, "-").toLowerCase() || "video"}.${exportState.ext}`;
    const result = await desktopBridge.saveExportedVideo(name, await exportState.blob.arrayBuffer());
    setExportState({ ...exportState, saving: false, savedPath: result.canceled ? undefined : result.filePath ?? name, saveError: result.error });
  };

  const closeExport = () => {
    if (exportState.phase === "done") URL.revokeObjectURL(exportState.url);
    setExportState({ phase: "idle" });
  };

  const goBack = async () => {
    if (autoSaveOn()) {
      if (!(await saveNow()) && !confirm("Your edit could not be saved. Leave anyway and lose the changes?")) return;
    } else if (isDirty() && !confirm("Leave without saving your changes?")) return;
    if (window.history.length > 1) router.back();
    else router.push("/desktop");
  };

  const { placed } = layout;
  const duration = totalDuration;
  const exporting = exportState.phase === "rendering";

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0A0F15] text-slate-100 font-sans">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          importFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      {opening && (
        <div className="absolute inset-0 z-50 flex items-center justify-center gap-2 bg-[#0A0F15]/90 text-sm text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin" /> Opening your edit…
        </div>
      )}

      {/* Header */}
      <header className="h-14 flex items-center gap-3 px-3 border-b border-white/[0.06] bg-[#0D131B]">
        <button
          onClick={goBack}
          className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          title="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#F26A21] to-[#FF9A5C] flex items-center justify-center">
            <Scissors className="w-3.5 h-3.5 text-white" />
          </div>
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            className="bg-transparent text-sm font-semibold outline-none rounded px-1.5 py-1 hover:bg-white/[0.05] focus:bg-white/[0.08] w-48"
          />
        </div>
        <div className="flex items-center gap-0.5 ml-2">
          <button
            onClick={undo}
            disabled={!pastRef.current.length}
            title="Undo (Ctrl+Z)"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={redo}
            disabled={!futureRef.current.length}
            title="Redo (Ctrl+Shift+Z)"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1" />
        <div className="hidden md:flex items-center gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/[0.06]">
          {(["16:9", "9:16", "1:1", "4:5"] as EditAspect[]).map((a) => (
            <button
              key={a}
              onClick={() => setAspect(a)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                project.aspect === a ? "bg-white text-slate-900" : "text-slate-400 hover:text-white"
              }`}
            >
              {a}
            </button>
          ))}
        </div>
        <button
          onClick={saveNow}
          disabled={saveState === "new" || saveState === "saving" || saveState === "saved"}
          title={saveState === "error" ? "Could not save. This device may be out of space. Click to try again." : "Save on this device (Ctrl+S)"}
          aria-live="polite"
          className={`ml-2 inline-flex items-center gap-2 h-9 px-3 rounded-lg border text-[13px] font-semibold transition-colors ${
            saveState === "error"
              ? "border-rose-400/50 text-rose-300 hover:bg-rose-500/10"
              : "border-white/15 text-slate-200 enabled:hover:bg-white/10 disabled:text-slate-400"
          }`}
        >
          {saveState === "saving" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : saveState === "saved" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : saveState === "error" ? (
            <AlertCircle className="w-4 h-4" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : "Save"}
        </button>
        <button
          onClick={startExport}
          disabled={duration <= 0 || exporting}
          className="ml-2 inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-gradient-to-r from-[#F26A21] to-[#FF8A4C] text-white text-[13px] font-semibold shadow-lg shadow-orange-500/20 hover:brightness-110 disabled:opacity-40 disabled:shadow-none transition-all"
        >
          <Download className="w-4 h-4" /> Export
        </button>
      </header>

      <div className="flex-1 min-h-0 flex">
        {/* Media bin */}
        <aside className="flex-shrink-0 bg-[#0D131B] flex flex-col" style={{ width: panels.media }}>
          <div className="p-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Media</span>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> Import
            </button>
          </div>
          <div
            className="flex-1 overflow-y-auto px-3 pb-3"
            onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              importFiles(Array.from(e.dataTransfer.files));
            }}
          >
            {media.length === 0 && importing === 0 ? (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-white/10 hover:border-white/30 flex flex-col items-center justify-center gap-2 text-slate-400 hover:text-slate-200 transition-colors"
              >
                <Upload className="w-5 h-5" />
                <span className="text-xs font-medium">Import videos, photos & music</span>
                <span className="text-[10px] text-slate-500">or drop files here</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {media.map((m) => (
                  <div
                    key={m.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData(m.kind === "audio" ? DRAG_AUDIO : DRAG_VISUAL, m.id)}
                    onDoubleClick={() => addMediaItem(m)}
                    className="group relative aspect-video rounded-lg overflow-hidden bg-slate-800 ring-1 ring-white/10 hover:ring-white/40 cursor-grab"
                    title="Drag to the timeline or double-click to add"
                  >
                    {m.thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.thumb} alt="" className="w-full h-full object-cover" draggable={false} />
                    )}
                    {m.kind === "audio" && (
                      <div className="absolute inset-0 bg-gradient-to-br from-[#0f3b36] to-[#123a4a] flex items-center justify-center">
                        <Music className="w-6 h-6 text-[#5eead4] opacity-80 -mt-3" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                    <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center gap-1 text-[10px] text-white/90">
                      {m.kind === "image" ? <ImageIcon className="w-3 h-3" /> : m.kind === "audio" ? <Music className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                      <span className="truncate flex-1">{m.name}</span>
                      {m.kind !== "image" && <span className="tabular-nums">{formatTime(m.duration).split(".")[0]}</span>}
                    </div>
                    <button
                      onClick={() => addMediaItem(m)}
                      className="absolute top-1 right-1 w-6 h-6 rounded-md bg-black/60 hover:bg-[#F26A21] text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all"
                      title="Add to timeline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {Array.from({ length: importing }).map((_, i) => (
                  <div key={`l${i}`} className="aspect-video rounded-lg bg-white/[0.04] flex items-center justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="p-3 border-t border-white/[0.06] text-[10px] text-slate-500 leading-relaxed">
            <kbd className="px-1 rounded bg-white/10 text-slate-300">Space</kbd> play ·{" "}
            <kbd className="px-1 rounded bg-white/10 text-slate-300">S</kbd> split ·{" "}
            <kbd className="px-1 rounded bg-white/10 text-slate-300">Del</kbd> delete ·{" "}
            drag corners to scale
          </div>
        </aside>
        <ResizeHandle axis="x" onDelta={(d) => resizePanel("media", d)} />

        {/* Preview */}
        <main className="flex-1 min-w-0 flex flex-col">
          <div ref={stageRef} className="flex-1 min-h-0 flex items-center justify-center relative bg-[radial-gradient(ellipse_at_center,#131B24_0%,#0A0F15_70%)]">
            <div
              ref={stageBoxRef}
              className="relative"
              style={{ width: stageSize.w, height: stageSize.h }}
              onPointerDown={onStagePointerDown}
              onWheel={onStageWheel}
            >
              <canvas
                ref={canvasRef}
                className={`block rounded-md shadow-2xl shadow-black/60 ring-1 ring-white/10 ${placed.length ? "cursor-move" : ""}`}
                style={{ width: stageSize.w, height: stageSize.h }}
              />
              {selectionBox && selectedVisual && (
                <div className="absolute inset-0 pointer-events-none overflow-visible">
                  <div
                    data-selection-box
                    onPointerDown={(e) => e.button === 0 && startMove(e, selectedVisual)}
                    onDoubleClick={() => {
                      const input = document.getElementById(TEXT_INPUT_ID) as HTMLTextAreaElement | null;
                      input?.focus();
                      input?.select();
                    }}
                    className="absolute pointer-events-auto cursor-move outline outline-1 outline-[#F26A21] shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
                    style={{
                      left: selectionBox.cx,
                      top: selectionBox.cy,
                      width: selectionBox.w,
                      height: selectionBox.h,
                      transform: `translate(-50%, -50%) rotate(${selectionBox.rot}deg)`,
                    }}
                  >
                    {/* rotate handle */}
                    <div className="absolute left-1/2 -top-7 w-px h-7 bg-[#F26A21] -translate-x-1/2" />
                    <div
                      onPointerDown={(e) => e.button === 0 && startRotate(e, selectedVisual)}
                      title="Drag to rotate (Shift snaps to 15°)"
                      className="absolute left-1/2 -top-10 w-5 h-5 -translate-x-1/2 rounded-full bg-white border-2 border-[#F26A21] shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center"
                    >
                      <RotateCw className="w-2.5 h-2.5 text-[#F26A21]" />
                    </div>
                    {/* corner scale handles */}
                    {(
                      [
                        ["-left-[6px] -top-[6px]", "nwse-resize"],
                        ["-right-[6px] -top-[6px]", "nesw-resize"],
                        ["-left-[6px] -bottom-[6px]", "nesw-resize"],
                        ["-right-[6px] -bottom-[6px]", "nwse-resize"],
                      ] as const
                    ).map(([pos, cursor]) => (
                      <div
                        key={pos}
                        onPointerDown={(e) => e.button === 0 && startScale(e, selectedVisual)}
                        title="Drag to scale"
                        className={`absolute ${pos} w-3 h-3 rounded-sm bg-white border-2 border-[#F26A21] shadow-md hover:scale-125 transition-transform`}
                        style={{ cursor }}
                      />
                    ))}
                    {/* side handles stretch a fill box */}
                    {selectedVisual.shape &&
                      (
                        [
                          ["w", 1, "-right-[5px] top-1/2 -translate-y-1/2 w-2 h-5 cursor-ew-resize"],
                          ["w", -1, "-left-[5px] top-1/2 -translate-y-1/2 w-2 h-5 cursor-ew-resize"],
                          ["h", 1, "-bottom-[5px] left-1/2 -translate-x-1/2 w-5 h-2 cursor-ns-resize"],
                          ["h", -1, "-top-[5px] left-1/2 -translate-x-1/2 w-5 h-2 cursor-ns-resize"],
                        ] as const
                      ).map(([axis, dir, cls]) => (
                        <div
                          key={`${axis}${dir}`}
                          onPointerDown={(e) => e.button === 0 && startResize(e, selectedVisual, axis, dir)}
                          title="Drag to stretch"
                          className={`absolute ${cls} rounded-full bg-white border-2 border-[#F26A21] shadow-md`}
                        />
                      ))}
                  </div>
                  {gesture && gesture !== "move" && (
                    <div
                      className="absolute px-2 py-1 rounded-md bg-black/80 text-white text-[11px] font-semibold tabular-nums -translate-x-1/2 whitespace-nowrap"
                      style={{ left: selectionBox.cx, top: Math.max(4, selectionBox.cy - selectionBox.h / 2 - 64) }}
                    >
                      {gesture === "scale" ? `${Math.round(selectedVisual.transform.scale * 100)}%` : `${Math.round(selectedVisual.transform.rotation)}°`}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!placed.length && !project.overlays.some((t) => t.clips.length) && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center pointer-events-auto">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="w-16 h-16 mx-auto rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center transition-colors"
                  >
                    <Upload className="w-6 h-6 text-slate-300" />
                  </button>
                  <p className="mt-3 text-sm font-semibold">Import media to start editing</p>
                  <p className="text-xs text-slate-500 mt-1">Videos and photos are added to the timeline in order</p>
                </div>
              </div>
            )}
          </div>

          {/* Transport */}
          <div className="h-12 flex items-center justify-center gap-2 border-t border-white/[0.06] bg-[#0D131B] relative">
            <span className="absolute left-4 text-xs tabular-nums text-slate-300">
              {formatTime(time)} <span className="text-slate-600">/ {formatTime(duration)}</span>
            </span>
            <button onClick={() => seek(0)} className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10" title="Go to start (Home)">
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => (playing ? pause() : play())}
              disabled={duration <= 0}
              className="w-9 h-9 rounded-full bg-white text-slate-900 flex items-center justify-center hover:scale-105 disabled:opacity-40 transition-transform"
              title="Play / Pause (Space)"
            >
              {playing ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4 ml-0.5" fill="currentColor" />}
            </button>
            <button onClick={() => seek(duration)} className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10" title="Go to end (End)">
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </main>

        <ResizeHandle axis="x" onDelta={(d) => resizePanel("inspector", d === null ? null : -d)} />
        {/* Inspector */}
        <aside className="flex-shrink-0 bg-[#0D131B]" style={{ width: panels.inspector }}>
          {selectedAudio ? (
            <AudioInspector
              clip={selectedAudio.clip}
              track={selectedAudio.track}
              onChange={(fn, key) => updateAudioClip(selectedAudio.clip.id, fn, key)}
              onDelete={deleteSelected}
            />
          ) : selectedVisual && isGraphic(selectedVisual) ? (
            <GraphicInspector key={selectedVisual.id} clip={selectedVisual} aspect={project.aspect} onChange={onInspectorChange} />
          ) : (
          <EditInspector
            clip={selectedVisual}
            isOverlay={!!selectedOverlay}
            isFirst={selectedIndex === 0}
            tab={tab}
            onTab={setTab}
            onChange={onInspectorChange}
            onApplyAll={applyAll}
            aspect={project.aspect}
            background={project.background}
            onAspect={setAspect}
            onBackground={setBackground}
          />
          )}
        </aside>
      </div>

      {/* Timeline */}
      <ResizeHandle axis="y" onDelta={(d) => resizePanel("timeline", d === null ? null : -d)} />
      <section className="flex-shrink-0 bg-[#0B1118] flex flex-col" style={{ height: panels.timeline }}>
        <div className="h-10 flex items-center gap-1 px-3 border-b border-white/[0.06]">
          <ToolButton onClick={splitAtPlayhead} disabled={!placed.length && !selectedAudio && !selectedOverlay} title="Split at playhead (S)">
            <Scissors className="w-4 h-4" /> Split
          </ToolButton>
          <ToolButton onClick={duplicateSelected} disabled={!selectedVisual && !selectedAudio} title="Duplicate (Ctrl+D)">
            <Copy className="w-4 h-4" /> Duplicate
          </ToolButton>
          <ToolButton onClick={deleteSelected} disabled={!selectedVisual && !selectedAudio} title="Delete (Del)">
            <Trash2 className="w-4 h-4" /> Delete
          </ToolButton>
          <ToolButton onClick={bringToFront} disabled={!canBringToFront} title="Put the selected clip on top of every other layer">
            <BringToFront className="w-4 h-4" /> To front
          </ToolButton>
          <div className="w-px h-5 bg-white/10 mx-1" />
          <ToolButton onClick={() => fileInputRef.current?.click()} title="Add media">
            <Plus className="w-4 h-4" /> Add
          </ToolButton>
          <ToolButton onClick={() => addGraphic("text")} title="Add text at the playhead">
            <Type className="w-4 h-4" /> Text
          </ToolButton>
          <ToolButton onClick={() => addGraphic("shape")} title="Add a filled box at the playhead">
            <Square className="w-4 h-4" fill="currentColor" /> Fill box
          </ToolButton>
          <div className="flex-1" />
          <button onClick={() => setPxPerSec((v) => Math.max(10, v / 1.4))} className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10" title="Zoom out">
            <ZoomOut className="w-4 h-4" />
          </button>
          <input
            type="range"
            min={10}
            max={300}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(+e.target.value)}
            className="w-28 accent-[#F26A21]"
            aria-label="Timeline zoom"
          />
          <button onClick={() => setPxPerSec((v) => Math.min(300, v * 1.4))} className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10" title="Zoom in">
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <EditTimeline
            placed={placed}
            duration={duration}
            time={time}
            pxPerSec={pxPerSec}
            selectedId={selectedId}
            tracks={project.tracks}
            overlays={project.overlays}
            videoMuted={project.videoMuted}
            onAddOverlayTrack={addOverlayTrack}
            onRemoveOverlayTrack={removeOverlayTrack}
            onToggleOverlay={toggleOverlay}
            onMoveOverlay={moveOverlayClip}
            onTrimOverlay={trimOverlayClip}
            onDropOverlay={dropOnOverlay}
            onPlaceVisual={placeVisual}
            onDropAudio={(mediaId, trackId, t) => {
              const m = media.find((x) => x.id === mediaId);
              if (!m) return;
              const id = addAudioToTrack([m], t, trackId);
              if (id) setSelectedId(id);
            }}
            onMoveAudio={moveAudioClip}
            onTrimAudio={(id, patch, key) => updateAudioClip(id, (c) => ({ ...c, ...patch }), key)}
            onAddTrack={addTrack}
            onRemoveTrack={removeTrack}
            onToggleTrackMute={toggleTrackMute}
            onToggleVideoMute={toggleVideoMute}
            onSeek={seek}
            onSelect={setSelectedId}
            onSelectTransition={(id) => {
              setSelectedId(id);
              setTab("transition");
            }}
            onTrim={(id, patch, key) => updateClip(id, (c) => ({ ...c, ...patch }), key)}
            onReorder={(from, to) =>
              update((p) => {
                const clips = [...p.clips];
                const [m] = clips.splice(from, 1);
                clips.splice(to, 0, m);
                return { ...p, clips };
              })
            }
            onDropMedia={(mediaId, index) => {
              const m = media.find((x) => x.id === mediaId);
              if (!m) return;
              const c = makeClip(m);
              update((p) => {
                const clips = [...p.clips];
                clips.splice(index, 0, c);
                return { ...p, clips };
              });
              setSelectedId(c.id);
            }}
            onAddMedia={() => fileInputRef.current?.click()}
          />
        </div>
      </section>

      {/* Export overlay */}
      {exportState.phase !== "idle" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#131B24] border border-white/10 shadow-2xl p-6">
            {exportState.phase === "rendering" && (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <Loader2 className="w-5 h-5 animate-spin text-[#F26A21]" />
                  <h3 className="text-sm font-bold">Exporting your video…</h3>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#F26A21] to-[#FF9A5C] transition-[width] duration-200"
                    style={{ width: `${duration ? Math.min(100, (time / duration) * 100) : 0}%` }}
                  />
                </div>
                <div className="flex justify-between mt-2 text-[11px] text-slate-400 tabular-nums">
                  <span>{formatTime(time)} / {formatTime(duration)}</span>
                  <span>{duration ? Math.round((time / duration) * 100) : 0}%</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-3">Export runs in real time — keep this window open and visible.</p>
                <button onClick={cancelExport} className="mt-4 w-full h-9 rounded-lg border border-white/15 text-sm text-slate-300 hover:bg-white/10">
                  Cancel
                </button>
              </>
            )}
            {exportState.phase === "done" && (
              <>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <h3 className="text-sm font-bold">Your video is ready</h3>
                  </div>
                  <button onClick={closeExport} className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <video src={exportState.url} controls className="w-full rounded-lg bg-black max-h-64" />
                <div className="text-[11px] text-slate-500 mt-2">
                  {exportState.ext.toUpperCase()} · {(exportState.blob.size / 1024 / 1024).toFixed(1)} MB
                </div>
                {exportState.savedPath && (
                  <div className="mt-3 flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 rounded-lg px-3 py-2">
                    <FolderOpen className="w-3.5 h-3.5" /> Saved: <span className="truncate">{exportState.savedPath}</span>
                  </div>
                )}
                {exportState.saveError && (
                  <div className="mt-3 flex items-start gap-2 text-xs text-rose-300 bg-rose-500/10 rounded-lg px-3 py-2">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                    <span>The video could not be saved: {exportState.saveError}</span>
                  </div>
                )}
                <button
                  onClick={saveExport}
                  disabled={exportState.saving}
                  className="mt-4 w-full h-10 rounded-lg bg-gradient-to-r from-[#F26A21] to-[#FF8A4C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-50"
                >
                  {exportState.saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  Save video
                </button>
              </>
            )}
            {exportState.phase === "error" && (
              <>
                <div className="flex items-center gap-2 mb-3">
                  <AlertCircle className="w-5 h-5 text-rose-400" />
                  <h3 className="text-sm font-bold">Export failed</h3>
                </div>
                <p className="text-xs text-slate-400">{exportState.message}</p>
                <button onClick={closeExport} className="mt-4 w-full h-9 rounded-lg border border-white/15 text-sm text-slate-300 hover:bg-white/10">
                  Close
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ToolButton({
  onClick,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
    >
      {children}
    </button>
  );
}
