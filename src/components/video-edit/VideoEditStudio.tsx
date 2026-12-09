"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Copy,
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
  Upload,
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  CheckCircle2,
  AlertCircle,
  FolderOpen,
} from "lucide-react";
import {
  ASPECT_SIZES,
  BackgroundMode,
  DEFAULT_ADJUST,
  DEFAULT_TRANSFORM,
  EditAspect,
  EditClip,
  EditProject,
  IMAGE_DEFAULT_DURATION,
  layoutClips,
  MediaItem,
} from "@/types/videoEdit";
import { EditRenderer, MediaSource } from "@/lib/videoEdit/renderer";
import { formatTime, loadMediaFile, takePendingEdit, uid } from "@/lib/videoEdit/media";
import { desktopBridge } from "@/lib/desktopBridge";
import { ApplyAllKind, EditInspector, InspectorTab } from "./EditInspector";
import { EditTimeline } from "./EditTimeline";

const PREVIEW_SCALE = 0.5;

function makeClip(m: MediaItem): EditClip {
  return {
    id: uid("clip"),
    mediaId: m.id,
    kind: m.kind,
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
  };
}

type ExportState =
  | { phase: "idle" }
  | { phase: "rendering" }
  | { phase: "done"; blob: Blob; url: string; ext: string; savedPath?: string; saving?: boolean }
  | { phase: "error"; message: string };

interface AudioRig {
  ctx: AudioContext;
  dest: MediaStreamAudioDestinationNode;
  gains: Map<string, GainNode>;
  routed: WeakSet<HTMLMediaElement>;
}

interface PanelSizes {
  media: number;
  inspector: number;
  timeline: number;
}
const PANELS_KEY = "fucuflow_vedit_panels";
const DEFAULT_PANELS: PanelSizes = { media: 240, inspector: 340, timeline: 180 };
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
  const [project, setProject] = useState<EditProject>({ aspect: "16:9", background: "blur", clips: [] });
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

  const updateClip = useCallback(
    (id: string, fn: (c: EditClip) => EditClip, key: string) =>
      update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? fn(c) : c)) }), `${key}:${id}`),
    [update]
  );

  const layout = useMemo(() => layoutClips(project.clips), [project.clips]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // ---------- UI state ----------
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [importing, setImporting] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<InspectorTab>("effects");
  const [pxPerSec, setPxPerSec] = useState(60);
  const [projectName, setProjectName] = useState("My Video");
  const [exportState, setExportState] = useState<ExportState>({ phase: "idle" });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedIndex = project.clips.findIndex((c) => c.id === selectedId);
  const selectedClip = selectedIndex >= 0 ? project.clips[selectedIndex] : null;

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
  const rendererRef = useRef<EditRenderer | null>(null);
  const audioRef = useRef<AudioRig | null>(null);
  const renderScaleRef = useRef(PREVIEW_SCALE);
  const exportRef = useRef<{ recorder: MediaRecorder; cancelled: boolean } | null>(null);

  const routeAudio = useCallback((clipId: string, el: HTMLVideoElement) => {
    const rig = audioRef.current;
    if (!rig || rig.routed.has(el)) return;
    try {
      const node = rig.ctx.createMediaElementSource(el);
      const gain = rig.ctx.createGain();
      node.connect(gain);
      gain.connect(rig.ctx.destination);
      gain.connect(rig.dest);
      rig.gains.set(clipId, gain);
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
        audioRef.current = { ctx, dest: ctx.createMediaStreamDestination(), gains: new Map(), routed: new WeakSet() };
      } catch {
        return;
      }
    }
    if (audioRef.current.ctx.state === "suspended") audioRef.current.ctx.resume().catch(() => {});
    sourcesRef.current.forEach((el, id) => {
      if (el instanceof HTMLVideoElement) routeAudio(id, el);
    });
  }, [routeAudio]);

  // Create / dispose one media element per clip.
  useEffect(() => {
    const map = sourcesRef.current;
    const ids = new Set(project.clips.map((c) => c.id));
    project.clips.forEach((c) => {
      if (map.has(c.id)) return;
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
      audioRef.current?.gains.get(id)?.disconnect();
      audioRef.current?.gains.delete(id);
      map.delete(id);
    });
  }, [project.clips, routeAudio]);

  const seek = useCallback((t: number) => {
    const d = layoutRef.current.duration;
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
  }, []);

  const play = useCallback(() => {
    if (!layoutRef.current.placed.length) return;
    ensureAudio();
    if (timeRef.current >= layoutRef.current.duration - 0.05) timeRef.current = 0;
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
      const proj = projectRef.current;
      if (playingRef.current) {
        let t = playStartRef.current.t + (now - playStartRef.current.wall) / 1000;
        if (t >= duration) {
          t = duration;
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
      placed.forEach((pc) => {
        const el = sourcesRef.current.get(pc.clip.id);
        if (!(el instanceof HTMLVideoElement)) return;
        const c = pc.clip;
        const gainValue = c.muted ? 0 : c.volume;
        const gain = rig?.gains.get(c.id);
        if (gain) gain.gain.value = gainValue;
        else {
          el.volume = Math.min(1, gainValue);
          el.muted = c.muted;
        }
        const active = t >= pc.start && t < pc.end;
        const target = Math.max(c.trimIn, Math.min(c.trimOut - 0.02, c.trimIn + (t - pc.start) * c.speed));
        if (active) {
          if (isPlaying) {
            if (el.playbackRate !== c.speed) el.playbackRate = c.speed;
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
          if (t < pc.start && pc.start - t < 1.5 && !el.seeking && Math.abs(el.currentTime - c.trimIn) > 0.06) {
            el.currentTime = c.trimIn;
          }
        }
      });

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
        if (ctx) renderer.render(ctx, w, h, placed, t, proj.background, sourcesRef.current, duration);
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

  // ---------- media import ----------
  const importFiles = useCallback(
    async (files: File[], insertAt?: number) => {
      const usable = files.filter((f) => f.type.startsWith("video/") || f.type.startsWith("image/"));
      if (!usable.length) return;
      setImporting((n) => n + usable.length);
      const items: MediaItem[] = [];
      for (const f of usable) {
        try {
          items.push(await loadMediaFile(f));
        } catch (err) {
          console.error(err);
        } finally {
          setImporting((n) => n - 1);
        }
      }
      if (!items.length) return;
      setMedia((prev) => [...prev, ...items]);
      const newClips = items.map(makeClip);
      update((p) => {
        const clips = [...p.clips];
        clips.splice(insertAt ?? clips.length, 0, ...newClips);
        return { ...p, clips };
      });
      setSelectedId((cur) => cur ?? newClips[0].id);
    },
    [update]
  );

  // Files chosen in the Create dialog.
  useEffect(() => {
    const pending = takePendingEdit();
    if (!pending) return;
    const p = projectRef.current;
    projectRef.current = { ...p, aspect: pending.aspect };
    setProject(projectRef.current);
    if (pending.files.length) importFiles(pending.files);
  }, [importFiles]);

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (projectRef.current.clips.length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // ---------- clip operations ----------
  const clipAtPlayhead = useCallback(() => {
    const t = timeRef.current;
    const hit = [...layoutRef.current.placed].reverse().find((pc) => t >= pc.start && t < pc.end);
    return hit?.clip.id ?? null;
  }, []);

  const splitAtPlayhead = useCallback(() => {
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
  }, [selectedId, clipAtPlayhead, update]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const idx = projectRef.current.clips.findIndex((c) => c.id === selectedId);
    update((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== selectedId) }));
    const remaining = projectRef.current.clips;
    setSelectedId(remaining[Math.min(idx, remaining.length - 1)]?.id ?? null);
    if (timeRef.current > layoutClips(remaining).duration) seek(layoutClips(remaining).duration);
  }, [selectedId, update, seek]);

  const duplicateSelected = useCallback(() => {
    if (!selectedClip) return;
    const copy = { ...selectedClip, id: uid("clip") };
    update((p) => {
      const clips = [...p.clips];
      clips.splice(selectedIndex + 1, 0, copy);
      return { ...p, clips };
    });
    setSelectedId(copy.id);
  }, [selectedClip, selectedIndex, update]);

  const applyAll = useCallback(
    (kind: ApplyAllKind) => {
      if (!selectedClip) return;
      update((p) => ({
        ...p,
        clips: p.clips.map((c, i) => {
          switch (kind) {
            case "effect":
              return { ...c, effect: { ...selectedClip.effect } };
            case "adjust":
              return { ...c, adjust: { ...selectedClip.adjust } };
            case "animation":
              return { ...c, animIn: { ...selectedClip.animIn }, animOut: { ...selectedClip.animOut } };
            case "transition":
              return i === 0 ? c : { ...c, transition: { ...selectedClip.transition } };
          }
        }),
      }));
    },
    [selectedClip, update]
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
        seek(layoutRef.current.duration);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [play, pause, undo, redo, splitAtPlayhead, deleteSelected, duplicateSelected, seek]);

  // ---------- direct manipulation in the preview (move / scale / rotate) ----------
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const [gesture, setGesture] = useState<"move" | "scale" | "rotate" | null>(null);

  /** Untransformed size of a clip on the stage, in display pixels (before user scale). */
  const baseBoxSize = useCallback(
    (clip: EditClip) => {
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

  const trackPointer = (onMove: (ev: PointerEvent) => void, kind: "move" | "scale" | "rotate") => {
    setGesture(kind);
    const up = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      setGesture(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
  };

  const startMove = (e: React.PointerEvent, clip: EditClip) => {
    e.stopPropagation();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const { x, y } = clip.transform;
    const key = `drag-${Date.now()}`;
    trackPointer((ev) => {
      let nx = x + ((ev.clientX - x0) / stageSize.w) * 100;
      let ny = y + ((ev.clientY - y0) / stageSize.h) * 100;
      if (Math.abs(nx) < 1.5) nx = 0; // snap to centre
      if (Math.abs(ny) < 1.5) ny = 0;
      updateClip(clip.id, (c) => ({ ...c, transform: { ...c.transform, x: +nx.toFixed(2), y: +ny.toFixed(2) } }), key);
    }, "move");
  };

  const boxCenterOnScreen = (clip: EditClip) => {
    const r = stageBoxRef.current!.getBoundingClientRect();
    return {
      cx: r.left + r.width / 2 + (clip.transform.x / 100) * r.width,
      cy: r.top + r.height / 2 + (clip.transform.y / 100) * r.height,
    };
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
    const id = clipAtPlayhead();
    const clip = projectRef.current.clips.find((c) => c.id === id);
    if (!clip) {
      setSelectedId(null);
      return;
    }
    setSelectedId(clip.id);
    startMove(e, clip);
  };

  const onStageWheel = (e: React.WheelEvent) => {
    if (!selectedClip) return;
    const overBox = (e.target as HTMLElement).closest("[data-selection-box]");
    if (!overBox && !e.altKey) return;
    const s = Math.max(0.1, Math.min(4, selectedClip.transform.scale * (e.deltaY < 0 ? 1.05 : 0.95)));
    updateClip(selectedClip.id, (c) => ({ ...c, transform: { ...c.transform, scale: +s.toFixed(3) } }), "wheel-scale");
  };

  // Selection box geometry (display pixels, relative to the stage box centre).
  const selectionBox = (() => {
    if (!selectedClip || playing) return null;
    const pc = layout.placed.find((p) => p.clip.id === selectedClip.id);
    if (!pc || time < pc.start || time >= pc.end) return null;
    const base = baseBoxSize(selectedClip);
    if (!base) return null;
    const tf = selectedClip.transform;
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
    if (!canvas || !layoutRef.current.placed.length) return;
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
    setExportState({ ...exportState, saving: true });
    const name = `${projectName.trim().replace(/\s+/g, "-").toLowerCase() || "video"}.${exportState.ext}`;
    const result = await desktopBridge.saveExportedVideo(name, await exportState.blob.arrayBuffer());
    setExportState({ ...exportState, saving: false, savedPath: result.canceled ? undefined : result.filePath ?? name });
  };

  const closeExport = () => {
    if (exportState.phase === "done") URL.revokeObjectURL(exportState.url);
    setExportState({ phase: "idle" });
  };

  const goBack = () => {
    if (projectRef.current.clips.length && !confirm("Leave the editor? Your edit will be lost.")) return;
    if (window.history.length > 1) router.back();
    else router.push("/desktop");
  };

  const { duration, placed } = layout;
  const exporting = exportState.phase === "rendering";

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0A0F15] text-slate-100 font-sans">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          importFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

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
          onClick={startExport}
          disabled={!placed.length || exporting}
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
                <span className="text-xs font-medium">Import videos & photos</span>
                <span className="text-[10px] text-slate-500">or drop files here</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {media.map((m) => (
                  <div
                    key={m.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("application/x-vedit-media", m.id)}
                    onDoubleClick={() => {
                      const c = makeClip(m);
                      update((p) => ({ ...p, clips: [...p.clips, c] }));
                      setSelectedId(c.id);
                    }}
                    className="group relative aspect-video rounded-lg overflow-hidden bg-slate-800 ring-1 ring-white/10 hover:ring-white/40 cursor-grab"
                    title="Drag to the timeline or double-click to add"
                  >
                    {m.thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.thumb} alt="" className="w-full h-full object-cover" draggable={false} />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                    <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center gap-1 text-[10px] text-white/90">
                      {m.kind === "image" ? <ImageIcon className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                      <span className="truncate flex-1">{m.name}</span>
                      {m.kind === "video" && <span className="tabular-nums">{formatTime(m.duration).split(".")[0]}</span>}
                    </div>
                    <button
                      onClick={() => {
                        const c = makeClip(m);
                        update((p) => ({ ...p, clips: [...p.clips, c] }));
                        setSelectedId(c.id);
                      }}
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
              {selectionBox && selectedClip && (
                <div className="absolute inset-0 pointer-events-none overflow-visible">
                  <div
                    data-selection-box
                    onPointerDown={(e) => e.button === 0 && startMove(e, selectedClip)}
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
                      onPointerDown={(e) => e.button === 0 && startRotate(e, selectedClip)}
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
                        onPointerDown={(e) => e.button === 0 && startScale(e, selectedClip)}
                        title="Drag to scale"
                        className={`absolute ${pos} w-3 h-3 rounded-sm bg-white border-2 border-[#F26A21] shadow-md hover:scale-125 transition-transform`}
                        style={{ cursor }}
                      />
                    ))}
                  </div>
                  {gesture && gesture !== "move" && (
                    <div
                      className="absolute px-2 py-1 rounded-md bg-black/80 text-white text-[11px] font-semibold tabular-nums -translate-x-1/2 whitespace-nowrap"
                      style={{ left: selectionBox.cx, top: Math.max(4, selectionBox.cy - selectionBox.h / 2 - 64) }}
                    >
                      {gesture === "scale" ? `${Math.round(selectedClip.transform.scale * 100)}%` : `${Math.round(selectedClip.transform.rotation)}°`}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!placed.length && (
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
              disabled={!placed.length}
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
          <EditInspector
            clip={selectedClip}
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
        </aside>
      </div>

      {/* Timeline */}
      <ResizeHandle axis="y" onDelta={(d) => resizePanel("timeline", d === null ? null : -d)} />
      <section className="flex-shrink-0 bg-[#0B1118] flex flex-col" style={{ height: panels.timeline }}>
        <div className="h-10 flex items-center gap-1 px-3 border-b border-white/[0.06]">
          <ToolButton onClick={splitAtPlayhead} disabled={!placed.length} title="Split at playhead (S)">
            <Scissors className="w-4 h-4" /> Split
          </ToolButton>
          <ToolButton onClick={duplicateSelected} disabled={!selectedClip} title="Duplicate (Ctrl+D)">
            <Copy className="w-4 h-4" /> Duplicate
          </ToolButton>
          <ToolButton onClick={deleteSelected} disabled={!selectedClip} title="Delete (Del)">
            <Trash2 className="w-4 h-4" /> Delete
          </ToolButton>
          <div className="w-px h-5 bg-white/10 mx-1" />
          <ToolButton onClick={() => fileInputRef.current?.click()} title="Add media">
            <Plus className="w-4 h-4" /> Add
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
