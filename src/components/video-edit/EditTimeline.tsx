"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Diamond, Film, Image as ImageIcon, Plus, Sparkles, Wand2 } from "lucide-react";
import { EditClip, PlacedClip } from "@/types/videoEdit";
import { formatTime } from "@/lib/videoEdit/media";

interface Props {
  placed: PlacedClip[];
  duration: number;
  time: number;
  pxPerSec: number;
  selectedId: string | null;
  onSeek: (t: number) => void;
  onSelect: (id: string | null) => void;
  onSelectTransition: (id: string) => void;
  onTrim: (id: string, patch: Partial<Pick<EditClip, "trimIn" | "trimOut">>, key: string) => void;
  onReorder: (from: number, to: number) => void;
  onDropMedia: (mediaId: string, index: number) => void;
  onAddMedia: () => void;
}

const TRACK_H = 68;
const RULER_H = 26;
const PAD = 16;

function niceStep(pxPerSec: number) {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  return steps.find((s) => s * pxPerSec >= 70) ?? 300;
}

export function EditTimeline({
  placed,
  duration,
  time,
  pxPerSec,
  selectedId,
  onSeek,
  onSelect,
  onSelectTransition,
  onTrim,
  onReorder,
  onDropMedia,
  onAddMedia,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; x: number; target: number } | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const width = Math.max(duration * pxPerSec + PAD * 2 + 240, 600);
  const step = niceStep(pxPerSec);

  const xToTime = useCallback(
    (clientX: number) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      return Math.max(0, Math.min(duration, (clientX - rect.left + el.scrollLeft - PAD) / pxPerSec));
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

  // Keep the playhead in view while playing.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const x = time * pxPerSec + PAD;
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 40) {
      el.scrollLeft = Math.max(0, x - el.clientWidth / 3);
    }
  }, [time, pxPerSec]);

  // ---- scrubbing ----
  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    onSeek(xToTime(e.clientX));
    const move = (ev: PointerEvent) => onSeek(xToTime(ev.clientX));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ---- trimming ----
  const startTrim = (e: React.PointerEvent, pc: PlacedClip, edge: "in" | "out") => {
    e.stopPropagation();
    e.preventDefault();
    onSelect(pc.clip.id);
    const x0 = e.clientX;
    const { trimIn, trimOut, speed, sourceDuration } = pc.clip;
    const key = `trim-${edge}-${Date.now()}`;
    const move = (ev: PointerEvent) => {
      const dt = ((ev.clientX - x0) / pxPerSec) * speed;
      if (edge === "in") {
        onTrim(pc.clip.id, { trimIn: Math.max(0, Math.min(trimOut - 0.2, trimIn + dt)) }, key);
      } else {
        onTrim(pc.clip.id, { trimOut: Math.min(sourceDuration, Math.max(trimIn + 0.2, trimOut + dt)) }, key);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // ---- reordering ----
  const startMove = (e: React.PointerEvent, pc: PlacedClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(pc.clip.id);
    const x0 = e.clientX;
    let moved = false;
    let target = pc.index;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 6) return;
      moved = true;
      const t = xToTime(ev.clientX);
      target = indexAt(t);
      setDrag({ from: pc.index, x: ev.clientX - x0, target });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (moved) {
        const to = target > pc.index ? target - 1 : target;
        if (to !== pc.index) onReorder(pc.index, to);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const ticks = useMemo(() => {
    const out: number[] = [];
    const end = width / pxPerSec;
    for (let t = 0; t <= end; t += step) out.push(t);
    return out;
  }, [width, pxPerSec, step]);

  const markerX = (i: number) =>
    i >= placed.length ? (placed.length ? placed[placed.length - 1].end : 0) * pxPerSec + PAD : placed[i].start * pxPerSec + PAD;

  return (
    <div
      ref={scrollRef}
      className="relative h-full overflow-x-auto overflow-y-hidden select-none"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("application/x-vedit-media")) return;
        e.preventDefault();
        setDropIndex(indexAt(xToTime(e.clientX)));
      }}
      onDragLeave={() => setDropIndex(null)}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("application/x-vedit-media");
        if (!id) return;
        e.preventDefault();
        onDropMedia(id, indexAt(xToTime(e.clientX)));
        setDropIndex(null);
      }}
    >
      <div className="relative" style={{ width, height: RULER_H + TRACK_H + 36 }}>
        {/* Ruler */}
        <div
          className="absolute top-0 left-0 right-0 border-b border-white/[0.06] cursor-pointer"
          style={{ height: RULER_H }}
          onPointerDown={startScrub}
        >
          {ticks.map((t) => (
            <div key={t} className="absolute top-0 h-full" style={{ left: t * pxPerSec + PAD }}>
              <div className="w-px h-2 bg-white/25" />
              <span className="absolute top-2 left-1 text-[10px] text-slate-500 tabular-nums whitespace-nowrap">
                {t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${t}s`}
              </span>
            </div>
          ))}
        </div>

        {/* Track background (click empty space to seek/deselect) */}
        <div
          className="absolute left-0 right-0"
          style={{ top: RULER_H + 14, height: TRACK_H }}
          onPointerDown={(e) => {
            onSelect(null);
            startScrub(e);
          }}
        />

        {placed.length === 0 && (
          <button
            type="button"
            onClick={onAddMedia}
            className="absolute flex items-center gap-2 px-4 rounded-xl border-2 border-dashed border-white/15 text-slate-400 hover:text-white hover:border-white/35 text-xs font-medium transition-colors"
            style={{ top: RULER_H + 14, left: PAD, height: TRACK_H, width: 320 }}
          >
            <Plus className="w-4 h-4" /> Add videos or photos — or drag them here
          </button>
        )}

        {/* Clips */}
        {placed.map((pc) => {
          const { clip } = pc;
          const left = pc.start * pxPerSec + PAD;
          const w = Math.max(14, (pc.end - pc.start) * pxPerSec);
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
                left,
                width: w,
                top: RULER_H + 14,
                height: TRACK_H,
                transform: dragging ? `translateX(${drag!.x}px) translateY(-4px)` : undefined,
                backgroundColor: "#1c2733",
                backgroundImage: clip.thumb ? `url(${clip.thumb})` : undefined,
                backgroundSize: "auto 100%",
                backgroundRepeat: "repeat-x",
              }}
            >
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/30" />
              <div className="absolute top-1 left-2 right-2 flex items-center gap-1 text-[10px] font-semibold text-white/95 pointer-events-none">
                {clip.kind === "image" ? <ImageIcon className="w-3 h-3 flex-shrink-0" /> : <Film className="w-3 h-3 flex-shrink-0" />}
                <span className="truncate">{clip.name}</span>
              </div>
              <div className="absolute bottom-1 left-2 right-2 flex items-center gap-1.5 text-[10px] text-white/80 pointer-events-none">
                <span className="tabular-nums">{(pc.end - pc.start).toFixed(1)}s</span>
                {clip.speed !== 1 && <span className="px-1 rounded bg-white/20">{clip.speed}×</span>}
                {clip.effect.id !== "none" && <Sparkles className="w-3 h-3 text-[#FF9A5C]" />}
                {(clip.animIn.id !== "none" || clip.animOut.id !== "none") && <Wand2 className="w-3 h-3 text-sky-300" />}
              </div>
              {/* trim handles */}
              <div
                onPointerDown={(e) => startTrim(e, pc, "in")}
                className={`absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center ${
                  selected ? "bg-[#F26A21]" : "bg-white/0 hover:bg-white/40"
                }`}
              >
                <div className="w-0.5 h-5 rounded bg-white/80" />
              </div>
              <div
                onPointerDown={(e) => startTrim(e, pc, "out")}
                className={`absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center ${
                  selected ? "bg-[#F26A21]" : "bg-white/0 hover:bg-white/40"
                }`}
              >
                <div className="w-0.5 h-5 rounded bg-white/80" />
              </div>
            </div>
          );
        })}

        {/* Transition markers between clips */}
        {placed.slice(1).map((pc) => {
          const x = (pc.start + pc.transIn / 2) * pxPerSec + PAD;
          const has = pc.clip.transition.id !== "none";
          return (
            <button
              key={`tr-${pc.clip.id}`}
              type="button"
              title={has ? `Transition: ${pc.clip.transition.id}` : "Add transition"}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelectTransition(pc.clip.id)}
              className={`absolute z-40 -translate-x-1/2 w-6 h-6 rounded-md flex items-center justify-center border shadow-lg transition-transform hover:scale-110 ${
                has ? "bg-[#F26A21] border-[#ffb07a] text-white" : "bg-slate-800 border-white/25 text-slate-300"
              }`}
              style={{ left: x, top: RULER_H + 14 + TRACK_H / 2 - 12 }}
            >
              <Diamond className="w-3 h-3" />
            </button>
          );
        })}

        {/* Drop / reorder indicator */}
        {(drag || dropIndex !== null) && (
          <div
            className="absolute w-0.5 bg-sky-400 rounded z-50 pointer-events-none"
            style={{ left: markerX(drag ? drag.target : dropIndex!) - 1, top: RULER_H + 8, height: TRACK_H + 12 }}
          />
        )}

        {/* Playhead */}
        <div className="absolute top-0 z-50 pointer-events-none" style={{ left: time * pxPerSec + PAD, height: RULER_H + TRACK_H + 28 }}>
          <div className="absolute -left-[5px] top-0 w-[11px] h-3 bg-[#F26A21] rounded-b-sm" style={{ clipPath: "polygon(0 0,100% 0,100% 60%,50% 100%,0 60%)" }} />
          <div className="absolute left-0 top-0 bottom-0 w-px bg-[#F26A21]" />
        </div>

        <div className="absolute right-3 bottom-1 text-[10px] text-slate-500 tabular-nums">{formatTime(duration)}</div>
      </div>
    </div>
  );
}
