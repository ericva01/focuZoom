"use client";

import { memo, ReactNode } from "react";
import {
  Sparkles,
  Wand2,
  Layers,
  Move,
  SlidersHorizontal,
  Gauge,
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Volume2,
  VolumeX,
  CopyCheck,
  MousePointerClick,
  Music,
  AudioLines,
  Trash2,
  Mic,
  Headphones,
} from "lucide-react";
import {
  ADJUST_PRESETS,
  ANIMATIONS,
  AnimationId,
  AUDIO_FX_PRESETS,
  AudioClip,
  AudioFx,
  AudioTrack,
  DEFAULT_AUDIO_FX,
  BackgroundMode,
  ClipAdjust,
  DEFAULT_ADJUST,
  DEFAULT_TRANSFORM,
  EditAspect,
  EditClip,
  EFFECTS,
  TRANSITIONS,
  TransitionId,
} from "@/types/videoEdit";

export type InspectorTab = "effects" | "animation" | "transition" | "transform" | "adjust" | "speed" | "audio";

export const INSPECTOR_TABS: { id: InspectorTab; label: string; icon: typeof Sparkles }[] = [
  { id: "effects", label: "Effects", icon: Sparkles },
  { id: "animation", label: "Animate", icon: Wand2 },
  { id: "transition", label: "Transition", icon: Layers },
  { id: "transform", label: "Transform", icon: Move },
  { id: "adjust", label: "Adjust", icon: SlidersHorizontal },
  { id: "speed", label: "Speed", icon: Gauge },
  { id: "audio", label: "Audio", icon: Headphones },
];

export type ApplyAllKind = "effect" | "animation" | "transition" | "adjust" | "audio";

interface Props {
  clip: EditClip | null;
  /** The clip sits on an extra video line (no transitions there). */
  isOverlay?: boolean;
  isFirst: boolean;
  tab: InspectorTab;
  onTab: (t: InspectorTab) => void;
  onChange: (fn: (c: EditClip) => EditClip, key: string) => void;
  onApplyAll: (kind: ApplyAllKind) => void;
  aspect: EditAspect;
  background: BackgroundMode;
  onAspect: (a: EditAspect) => void;
  onBackground: (b: BackgroundMode) => void;
}

// ---------- small building blocks ----------

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SmallButton({ onClick, children, title }: { onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
    >
      {children}
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const zero = Math.min(100, Math.max(0, pct(Math.min(max, Math.max(min, defaultValue)))));
  const cur = pct(value);
  const left = Math.min(zero, cur);
  const width = Math.abs(cur - zero);
  const changed = Math.abs(value - defaultValue) > 1e-6;
  return (
    <div className="group" onDoubleClick={() => onChange(defaultValue)} title="Double-click to reset">
      <div className="flex items-center justify-between mb-1.5">
        <span className={`text-xs ${changed ? "text-slate-100" : "text-slate-400"}`}>{label}</span>
        <span className="text-[11px] tabular-nums text-slate-400">{format ? format(value) : Math.round(value)}</span>
      </div>
      <div className="relative h-5 flex items-center">
        <div className="absolute inset-x-0 h-1 rounded-full bg-white/10" />
        <div className="absolute h-1 rounded-full bg-[#F26A21]" style={{ left: `${left}%`, width: `${width}%` }} />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="vedit-range absolute inset-0 w-full appearance-none bg-transparent cursor-pointer"
        />
      </div>
    </div>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all border ${
        active
          ? "bg-white text-slate-900 border-white"
          : "bg-white/[0.04] text-slate-300 border-white/10 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function PreviewCard({
  active,
  onClick,
  label,
  children,
  className = "",
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button type="button" onClick={onClick} className={`group text-left ${className}`}>
      <div
        className={`relative aspect-video rounded-lg overflow-hidden border-2 transition-all ${
          active ? "border-[#F26A21] shadow-[0_0_0_3px_rgba(242,106,33,0.18)]" : "border-transparent group-hover:border-white/30"
        }`}
      >
        {children}
      </div>
      <div className={`mt-1 text-[11px] truncate ${active ? "text-white font-semibold" : "text-slate-400 group-hover:text-slate-200"}`}>
        {label}
      </div>
    </button>
  );
}

const fallbackThumb =
  "linear-gradient(135deg, #3b5b7a 0%, #7a4b8c 45%, #f26a21 100%)";

function Thumb({ clip, filter }: { clip: EditClip; filter?: string }) {
  return clip.thumb ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={clip.thumb} alt="" className="w-full h-full object-cover" style={{ filter: filter === "none" ? undefined : filter }} />
  ) : (
    <div className="w-full h-full" style={{ background: fallbackThumb, filter: filter === "none" ? undefined : filter }} />
  );
}

// Animated previews for animation and transition cards (played on hover).
export const PREVIEW_CSS = `
.vedit-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;border-radius:9999px;background:#fff;box-shadow:0 0 0 3px rgba(242,106,33,.35),0 2px 6px rgba(0,0,0,.4);cursor:grab}
.vedit-range::-moz-range-thumb{width:14px;height:14px;border-radius:9999px;background:#fff;border:none;box-shadow:0 0 0 3px rgba(242,106,33,.35)}
.vedit-range:active::-webkit-slider-thumb{cursor:grabbing;transform:scale(1.1)}
@keyframes va-fade{from{opacity:0}to{opacity:1}}
@keyframes va-zoomIn{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes va-zoomOut{from{transform:scale(1.8);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes va-slideLeft{from{transform:translateX(120%)}to{transform:none}}
@keyframes va-slideRight{from{transform:translateX(-120%)}to{transform:none}}
@keyframes va-slideUp{from{transform:translateY(140%)}to{transform:none}}
@keyframes va-slideDown{from{transform:translateY(-140%)}to{transform:none}}
@keyframes va-pop{0%{transform:scale(0)}70%{transform:scale(1.2)}100%{transform:scale(1)}}
@keyframes va-spin{from{transform:rotate(-180deg) scale(.4);opacity:0}to{transform:none;opacity:1}}
@keyframes va-blur{from{filter:blur(8px);opacity:0}to{filter:none;opacity:1}}
@keyframes va-drop{0%{transform:translateY(-160%)}60%{transform:translateY(0)}75%{transform:translateY(-25%)}100%{transform:translateY(0)}}
.va-card .va-obj{animation-duration:.9s;animation-timing-function:cubic-bezier(.2,.8,.2,1);animation-fill-mode:both}
.va-card:hover .va-obj{animation-iteration-count:infinite}
.va-card:not(:hover) .va-obj{animation:none!important}
@keyframes vt-fadeB{from{opacity:0}to{opacity:1}}
@keyframes vt-slideL{from{transform:translateX(100%)}to{transform:none}}
@keyframes vt-slideR{from{transform:translateX(-100%)}to{transform:none}}
@keyframes vt-pushU{from{transform:translateY(100%)}to{transform:none}}
@keyframes vt-wipeL{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0 0 0 0)}}
@keyframes vt-wipeR{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes vt-circle{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
@keyframes vt-zoom{from{transform:scale(.5);opacity:0}to{transform:none;opacity:1}}
@keyframes vt-blur{from{filter:blur(6px);opacity:0}to{filter:none;opacity:1}}
@keyframes vt-spin{from{transform:rotate(-200deg) scale(.2);opacity:0}to{transform:none;opacity:1}}
@keyframes vt-dip{0%,45%{opacity:0}100%{opacity:1}}
@keyframes vt-dipA{0%{opacity:0}50%{opacity:1}100%{opacity:0}}
.vt-card .vt-b{animation-duration:1.1s;animation-timing-function:ease-in-out;animation-fill-mode:both;animation-iteration-count:infinite;animation-direction:alternate}
.vt-card:not(:hover) .vt-b, .vt-card:not(:hover) .vt-flash{animation:none!important}
.vt-card:not(:hover) .vt-b{opacity:1;transform:none;clip-path:none;filter:none}
`;

const ANIM_KEY: Record<AnimationId, string> = {
  none: "",
  fade: "va-fade",
  zoomIn: "va-zoomIn",
  zoomOut: "va-zoomOut",
  slideLeft: "va-slideLeft",
  slideRight: "va-slideRight",
  slideUp: "va-slideUp",
  slideDown: "va-slideDown",
  pop: "va-pop",
  spin: "va-spin",
  blur: "va-blur",
  drop: "va-drop",
};

const TRANS_KEY: Record<TransitionId, string> = {
  none: "",
  crossfade: "vt-fadeB",
  dipBlack: "vt-dip",
  dipWhite: "vt-dip",
  slideLeft: "vt-slideL",
  slideRight: "vt-slideR",
  pushUp: "vt-pushU",
  wipeLeft: "vt-wipeL",
  wipeRight: "vt-wipeR",
  circle: "vt-circle",
  zoom: "vt-zoom",
  blur: "vt-blur",
  spin: "vt-spin",
};

export function AnimationGrid({
  value,
  onPick,
  out,
}: {
  value: AnimationId;
  onPick: (id: AnimationId) => void;
  out?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {ANIMATIONS.map((a) => (
        <PreviewCard key={a.id} active={value === a.id} onClick={() => onPick(a.id)} label={a.name} className="va-card">
          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center overflow-hidden">
            <div
              className="va-obj w-7 h-5 rounded bg-gradient-to-br from-[#F26A21] to-[#ffb07a]"
              style={{
                animationName: ANIM_KEY[a.id] || undefined,
                animationDirection: out ? "reverse" : undefined,
                opacity: a.id === "none" ? 0.6 : undefined,
              }}
            />
          </div>
        </PreviewCard>
      ))}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4">
      <div className="w-12 h-12 rounded-full bg-white/[0.05] flex items-center justify-center mb-3">
        <MousePointerClick className="w-5 h-5 text-slate-400" />
      </div>
      <p className="text-sm font-semibold text-slate-200">Select a clip</p>
      <p className="text-xs text-slate-400 mt-1 leading-relaxed">
        Click a clip on the timeline to add effects, animations, transitions and color adjustments.
      </p>
    </div>
  );
}

// ---------- main inspector ----------

function EditInspectorInner({
  clip,
  isOverlay,
  isFirst,
  tab,
  onTab,
  onChange,
  onApplyAll,
  aspect,
  background,
  onAspect,
  onBackground,
}: Props) {
  const setAdjust = (key: keyof ClipAdjust, v: number) =>
    onChange((c) => ({ ...c, adjust: { ...c.adjust, [key]: v } }), `adjust.${key}`);

  return (
    <div className="h-full flex flex-col">
      <style>{PREVIEW_CSS}</style>

      {/* Tabs */}
      <div className="grid grid-cols-7 gap-0.5 p-1.5 border-b border-white/[0.06]">
        {INSPECTOR_TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onTab(id)}
            className={`flex flex-col items-center gap-1 py-2 rounded-lg text-[9.5px] font-semibold transition-colors ${
              tab === id ? "bg-white/[0.08] text-white" : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
            }`}
          >
            <Icon className={`w-4 h-4 ${tab === id ? "text-[#F26A21]" : ""}`} />
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {!clip ? (
          <>
            <EmptyState />
            <Section title="Project">
              <div className="space-y-3">
                <div>
                  <div className="text-xs text-slate-400 mb-1.5">Canvas</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(["16:9", "9:16", "1:1", "4:5"] as EditAspect[]).map((a) => (
                      <Chip key={a} active={aspect === a} onClick={() => onAspect(a)}>
                        {a}
                      </Chip>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400 mb-1.5">Background</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(["black", "blur", "white"] as BackgroundMode[]).map((b) => (
                      <Chip key={b} active={background === b} onClick={() => onBackground(b)}>
                        {b === "blur" ? "Blurred" : b[0].toUpperCase() + b.slice(1)}
                      </Chip>
                    ))}
                  </div>
                </div>
              </div>
            </Section>
          </>
        ) : (
          <>
            {tab === "effects" && (
              <>
                <Section
                  title="Effects"
                  action={
                    <SmallButton onClick={() => onApplyAll("effect")} title="Use this effect on every clip">
                      <CopyCheck className="w-3.5 h-3.5" /> Apply to all
                    </SmallButton>
                  }
                >
                  <div className="grid grid-cols-3 gap-2">
                    {EFFECTS.map((e) => (
                      <PreviewCard
                        key={e.id}
                        active={clip.effect.id === e.id}
                        label={e.name}
                        onClick={() =>
                          onChange(
                            (c) => ({ ...c, effect: { id: e.id, intensity: c.effect.id === "none" ? 0.8 : c.effect.intensity } }),
                            "effect.id"
                          )
                        }
                      >
                        <Thumb clip={clip} filter={e.css} />
                      </PreviewCard>
                    ))}
                  </div>
                </Section>
                {clip.effect.id !== "none" && (
                  <Slider
                    label="Intensity"
                    value={Math.round(clip.effect.intensity * 100)}
                    min={0}
                    max={100}
                    defaultValue={80}
                    format={(v) => `${v}%`}
                    onChange={(v) => onChange((c) => ({ ...c, effect: { ...c.effect, intensity: v / 100 } }), "effect.intensity")}
                  />
                )}
              </>
            )}

            {tab === "animation" && (
              <>
                <Section
                  title="In animation"
                  action={
                    <SmallButton onClick={() => onApplyAll("animation")} title="Use these animations on every clip">
                      <CopyCheck className="w-3.5 h-3.5" /> Apply to all
                    </SmallButton>
                  }
                >
                  <AnimationGrid
                    value={clip.animIn.id}
                    onPick={(id) => onChange((c) => ({ ...c, animIn: { ...c.animIn, id } }), "animIn.id")}
                  />
                  {clip.animIn.id !== "none" && (
                    <Slider
                      label="Duration"
                      value={clip.animIn.duration}
                      min={0.1}
                      max={3}
                      step={0.05}
                      defaultValue={0.6}
                      format={(v) => `${v.toFixed(2)}s`}
                      onChange={(v) => onChange((c) => ({ ...c, animIn: { ...c.animIn, duration: v } }), "animIn.dur")}
                    />
                  )}
                </Section>
                <Section title="Out animation">
                  <AnimationGrid
                    out
                    value={clip.animOut.id}
                    onPick={(id) => onChange((c) => ({ ...c, animOut: { ...c.animOut, id } }), "animOut.id")}
                  />
                  {clip.animOut.id !== "none" && (
                    <Slider
                      label="Duration"
                      value={clip.animOut.duration}
                      min={0.1}
                      max={3}
                      step={0.05}
                      defaultValue={0.6}
                      format={(v) => `${v.toFixed(2)}s`}
                      onChange={(v) => onChange((c) => ({ ...c, animOut: { ...c.animOut, duration: v } }), "animOut.dur")}
                    />
                  )}
                </Section>
              </>
            )}

            {tab === "transition" && (
              <>
                {isOverlay ? (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400 leading-relaxed">
                    Clips on extra video lines float above the main video, so they don&apos;t use transitions. Use{" "}
                    <span className="text-slate-200">Animate</span> to fade, slide or zoom them in and out.
                  </div>
                ) : isFirst ? (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400 leading-relaxed">
                    Transitions play <strong className="text-slate-200">between</strong> two clips. Select the second clip
                    (or later), or click the ◆ marker between clips on the timeline.
                  </div>
                ) : (
                  <>
                    <Section
                      title="Transition from previous clip"
                      action={
                        <SmallButton onClick={() => onApplyAll("transition")} title="Use this transition between every clip">
                          <CopyCheck className="w-3.5 h-3.5" /> Apply to all
                        </SmallButton>
                      }
                    >
                      <div className="grid grid-cols-3 gap-2">
                        {TRANSITIONS.map((tr) => (
                          <PreviewCard
                            key={tr.id}
                            active={clip.transition.id === tr.id}
                            label={tr.name}
                            className="vt-card"
                            onClick={() => onChange((c) => ({ ...c, transition: { ...c.transition, id: tr.id } }), "transition.id")}
                          >
                            <div className="absolute inset-0 bg-gradient-to-br from-sky-700 to-indigo-900" />
                            {(tr.id === "dipBlack" || tr.id === "dipWhite") && (
                              <div
                                className="vt-flash vt-b absolute inset-0"
                                style={{
                                  background: tr.id === "dipBlack" ? "#000" : "#fff",
                                  animationName: "vt-dipA",
                                  opacity: 0,
                                }}
                              />
                            )}
                            {tr.id !== "none" && (
                              <div
                                className="vt-b absolute inset-0 bg-gradient-to-br from-[#F26A21] to-rose-500"
                                style={{ animationName: TRANS_KEY[tr.id] }}
                              />
                            )}
                            {tr.id === "none" && (
                              <div className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-br from-[#F26A21] to-rose-500" />
                            )}
                          </PreviewCard>
                        ))}
                      </div>
                    </Section>
                    {clip.transition.id !== "none" && (
                      <Slider
                        label="Duration"
                        value={clip.transition.duration}
                        min={0.2}
                        max={2.5}
                        step={0.05}
                        defaultValue={0.8}
                        format={(v) => `${v.toFixed(2)}s`}
                        onChange={(v) => onChange((c) => ({ ...c, transition: { ...c.transition, duration: v } }), "transition.dur")}
                      />
                    )}
                  </>
                )}
              </>
            )}

            {tab === "transform" && (
              <>
                <Section
                  title="Position & size"
                  action={
                    <SmallButton onClick={() => onChange((c) => ({ ...c, transform: { ...DEFAULT_TRANSFORM } }), "transform.reset")}>
                      <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </SmallButton>
                  }
                >
                  <p className="text-[11px] text-slate-500 -mt-1">Tip: drag the clip directly in the preview to move it.</p>
                  <div className="flex gap-1.5">
                    <Chip
                      active={clip.transform.fit === "contain"}
                      onClick={() => onChange((c) => ({ ...c, transform: { ...c.transform, fit: "contain" } }), "transform.fit")}
                    >
                      Fit
                    </Chip>
                    <Chip
                      active={clip.transform.fit === "cover"}
                      onClick={() => onChange((c) => ({ ...c, transform: { ...c.transform, fit: "cover" } }), "transform.fit")}
                    >
                      Fill
                    </Chip>
                  </div>
                  <Slider
                    label="Scale"
                    value={Math.round(clip.transform.scale * 100)}
                    min={10}
                    max={400}
                    defaultValue={100}
                    format={(v) => `${v}%`}
                    onChange={(v) => onChange((c) => ({ ...c, transform: { ...c.transform, scale: v / 100 } }), "transform.scale")}
                  />
                  <Slider
                    label="Position X"
                    value={clip.transform.x}
                    min={-100}
                    max={100}
                    step={0.5}
                    defaultValue={0}
                    onChange={(v) => onChange((c) => ({ ...c, transform: { ...c.transform, x: v } }), "transform.x")}
                  />
                  <Slider
                    label="Position Y"
                    value={clip.transform.y}
                    min={-100}
                    max={100}
                    step={0.5}
                    defaultValue={0}
                    onChange={(v) => onChange((c) => ({ ...c, transform: { ...c.transform, y: v } }), "transform.y")}
                  />
                </Section>
                <Section title="Rotate & flip">
                  <Slider
                    label="Rotation"
                    value={clip.transform.rotation}
                    min={-180}
                    max={180}
                    defaultValue={0}
                    format={(v) => `${Math.round(v)}°`}
                    onChange={(v) => onChange((c) => ({ ...c, transform: { ...c.transform, rotation: v } }), "transform.rot")}
                  />
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      {
                        icon: RotateCcw,
                        label: "−90°",
                        fn: (c: EditClip) => ({ ...c, transform: { ...c.transform, rotation: ((c.transform.rotation - 90 + 540) % 360) - 180 } }),
                      },
                      {
                        icon: RotateCw,
                        label: "+90°",
                        fn: (c: EditClip) => ({ ...c, transform: { ...c.transform, rotation: ((c.transform.rotation + 90 + 540) % 360) - 180 } }),
                      },
                      { icon: FlipHorizontal2, label: "Flip H", fn: (c: EditClip) => ({ ...c, transform: { ...c.transform, flipH: !c.transform.flipH } }) },
                      { icon: FlipVertical2, label: "Flip V", fn: (c: EditClip) => ({ ...c, transform: { ...c.transform, flipV: !c.transform.flipV } }) },
                    ].map(({ icon: Icon, label, fn }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => onChange(fn, `transform.${label}`)}
                        className="flex flex-col items-center gap-1 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                      >
                        <Icon className="w-4 h-4" />
                        {label}
                      </button>
                    ))}
                  </div>
                </Section>
                <Section title="Blend">
                  <Slider
                    label="Opacity"
                    value={Math.round(clip.transform.opacity * 100)}
                    min={0}
                    max={100}
                    defaultValue={100}
                    format={(v) => `${v}%`}
                    onChange={(v) => onChange((c) => ({ ...c, transform: { ...c.transform, opacity: v / 100 } }), "transform.opacity")}
                  />
                </Section>
              </>
            )}

            {tab === "adjust" && (
              <>
                <Section
                  title="Looks"
                  action={
                    <SmallButton onClick={() => onApplyAll("adjust")} title="Copy these adjustments to every clip">
                      <CopyCheck className="w-3.5 h-3.5" /> Apply to all
                    </SmallButton>
                  }
                >
                  <div className="grid grid-cols-4 gap-2">
                    {ADJUST_PRESETS.map((p) => {
                      const next = { ...DEFAULT_ADJUST, ...p.adjust };
                      const active = (Object.keys(DEFAULT_ADJUST) as (keyof ClipAdjust)[]).every((k) => clip.adjust[k] === next[k]);
                      const css = [
                        `brightness(${(1 + next.brightness / 200) * Math.pow(2, next.exposure / 100)})`,
                        `contrast(${1 + next.contrast / 100})`,
                        `saturate(${1 + next.saturation / 100})`,
                        next.temperature > 0 ? `sepia(${next.temperature / 250})` : "",
                        next.temperature < 0 ? `hue-rotate(${next.temperature / 6}deg)` : "",
                        `hue-rotate(${next.hue}deg)`,
                      ].join(" ");
                      return (
                        <PreviewCard
                          key={p.name}
                          active={active}
                          label={p.name}
                          onClick={() => onChange((c) => ({ ...c, adjust: next }), "adjust.preset")}
                        >
                          <Thumb clip={clip} filter={css} />
                        </PreviewCard>
                      );
                    })}
                  </div>
                </Section>
                <Section
                  title="Light"
                  action={
                    <SmallButton onClick={() => onChange((c) => ({ ...c, adjust: { ...DEFAULT_ADJUST } }), "adjust.reset")}>
                      <RotateCcw className="w-3.5 h-3.5" /> Reset all
                    </SmallButton>
                  }
                >
                  <Slider label="Exposure" value={clip.adjust.exposure} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("exposure", v)} />
                  <Slider label="Brightness" value={clip.adjust.brightness} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("brightness", v)} />
                  <Slider label="Contrast" value={clip.adjust.contrast} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("contrast", v)} />
                  <Slider label="Fade" value={clip.adjust.fade} min={0} max={100} defaultValue={0} onChange={(v) => setAdjust("fade", v)} />
                </Section>
                <Section title="Color">
                  <Slider label="Saturation" value={clip.adjust.saturation} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("saturation", v)} />
                  <Slider label="Temperature" value={clip.adjust.temperature} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("temperature", v)} />
                  <Slider label="Tint" value={clip.adjust.tint} min={-100} max={100} defaultValue={0} onChange={(v) => setAdjust("tint", v)} />
                  <Slider label="Hue" value={clip.adjust.hue} min={-180} max={180} defaultValue={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => setAdjust("hue", v)} />
                </Section>
                <Section title="Detail">
                  <Slider label="Vignette" value={clip.adjust.vignette} min={0} max={100} defaultValue={0} onChange={(v) => setAdjust("vignette", v)} />
                  <Slider label="Blur" value={clip.adjust.blur} min={0} max={20} step={0.5} defaultValue={0} format={(v) => `${v}px`} onChange={(v) => setAdjust("blur", v)} />
                </Section>
              </>
            )}

            {tab === "speed" && (
              <>
                {clip.kind === "video" ? (
                  <Section title="Speed">
                    <div className="flex flex-wrap gap-1.5">
                      {[0.25, 0.5, 1, 1.5, 2, 3].map((s) => (
                        <Chip key={s} active={clip.speed === s} onClick={() => onChange((c) => ({ ...c, speed: s }), "speed")}>
                          {s}×
                        </Chip>
                      ))}
                    </div>
                    <Slider
                      label="Custom speed"
                      value={clip.speed}
                      min={0.25}
                      max={4}
                      step={0.05}
                      defaultValue={1}
                      format={(v) => `${v.toFixed(2)}×`}
                      onChange={(v) => onChange((c) => ({ ...c, speed: v }), "speed")}
                    />
                  </Section>
                ) : (
                  <Section title="Photo duration">
                    <Slider
                      label="Duration"
                      value={clip.trimOut - clip.trimIn}
                      min={0.5}
                      max={20}
                      step={0.1}
                      defaultValue={4}
                      format={(v) => `${v.toFixed(1)}s`}
                      onChange={(v) => onChange((c) => ({ ...c, trimOut: c.trimIn + v }), "photo.dur")}
                    />
                  </Section>
                )}
              </>
            )}

            {tab === "audio" &&
              (clip.kind === "image" ? (
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400 leading-relaxed">
                  Photos have no sound. Add music or a voice-over on a Music or Audio line in the timeline.
                </div>
              ) : (
                <>
                  <VolumeSection
                    muted={clip.muted}
                    volume={clip.volume}
                    onMute={() => onChange((c) => ({ ...c, muted: !c.muted }), "muted")}
                    onVolume={(v) => onChange((c) => ({ ...c, volume: v, muted: false }), "volume")}
                  />
                  <AudioFxPanel
                    fx={clip.fx}
                    onFx={(fn, key) => onChange((c) => ({ ...c, fx: fn(c.fx) }), key)}
                    onApplyAll={() => onApplyAll("audio")}
                  />
                  {clip.speed !== 1 && (
                    <Section title="Speed">
                      <PitchToggle value={clip.keepPitch} onChange={(v) => onChange((c) => ({ ...c, keepPitch: v }), "pitch")} />
                    </Section>
                  )}
                </>
              ))}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- shared audio controls ----------

function VolumeSection({
  muted,
  volume,
  onMute,
  onVolume,
}: {
  muted: boolean;
  volume: number;
  onMute: () => void;
  onVolume: (v: number) => void;
}) {
  return (
    <Section title="Volume">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMute}
          className={`p-2 rounded-lg border transition-colors ${
            muted ? "bg-rose-500/15 border-rose-500/40 text-rose-300" : "bg-white/[0.04] border-white/10 text-slate-200 hover:bg-white/10"
          }`}
          title={muted ? "Unmute" : "Mute"}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <div className="flex-1">
          <Slider
            label="Volume"
            value={Math.round(volume * 100)}
            min={0}
            max={200}
            defaultValue={100}
            format={(v) => `${v}%`}
            onChange={(v) => onVolume(v / 100)}
          />
        </div>
      </div>
    </Section>
  );
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!value)} className="w-full flex items-center gap-3 text-left group">
      <div className="flex-1 min-w-0">
        <div className={`text-xs ${value ? "text-slate-100" : "text-slate-400"}`}>{label}</div>
        <div className="text-[10.5px] text-slate-500 leading-snug">{hint}</div>
      </div>
      <span className={`relative w-8 h-[18px] rounded-full transition-colors flex-shrink-0 ${value ? "bg-[#F26A21]" : "bg-white/15"}`}>
        <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all ${value ? "left-[16px]" : "left-[2px]"}`} />
      </span>
    </button>
  );
}

function PitchToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return <Toggle label="Keep voice pitch" hint="Off gives the chipmunk / slow-motion sound" value={value} onChange={onChange} />;
}

const dB = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;

/** Voice tools, EQ and space for any clip that has sound. */
function AudioFxPanel({
  fx,
  onFx,
  onApplyAll,
}: {
  fx: AudioFx;
  onFx: (fn: (fx: AudioFx) => AudioFx, key: string) => void;
  onApplyAll?: () => void;
}) {
  const set = <K extends keyof AudioFx>(k: K, v: AudioFx[K]) => onFx((f) => ({ ...f, [k]: v }), `fx.${k}`);
  const presetActive = (p: Partial<AudioFx>) => {
    const full = { ...DEFAULT_AUDIO_FX, ...p };
    return (Object.keys(full) as (keyof AudioFx)[]).every((k) => full[k] === fx[k]);
  };
  return (
    <>
      <Section
        title="Sound presets"
        action={
          onApplyAll && (
            <SmallButton onClick={onApplyAll} title="Use these sound settings on every clip">
              <CopyCheck className="w-3.5 h-3.5" /> Apply to all
            </SmallButton>
          )
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {AUDIO_FX_PRESETS.map((p) => (
            <Chip key={p.name} active={presetActive(p.fx)} onClick={() => onFx(() => ({ ...DEFAULT_AUDIO_FX, ...p.fx }), "fx.preset")}>
              {p.name}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Voice">
        <div className="flex items-start gap-2 rounded-lg bg-white/[0.03] border border-white/[0.06] px-3 py-2">
          <Mic className="w-3.5 h-3.5 text-[#F26A21] mt-0.5 flex-shrink-0" />
          <p className="text-[10.5px] text-slate-400 leading-snug">
            <span className="text-slate-200">Enhance</span> makes speech clearer and fuller.{" "}
            <span className="text-slate-200">Isolate</span> keeps the voice range and cuts rumble, hum, wind and hiss.
          </p>
        </div>
        <Slider label="Enhance voice" value={fx.enhance} min={0} max={100} defaultValue={0} format={(v) => `${v}%`} onChange={(v) => set("enhance", v)} />
        <Slider label="Isolate voice" value={fx.isolate} min={0} max={100} defaultValue={0} format={(v) => `${v}%`} onChange={(v) => set("isolate", v)} />
        <Toggle label="Auto level" hint="Evens out loud and quiet parts" value={fx.autoLevel} onChange={(v) => set("autoLevel", v)} />
      </Section>

      <Section
        title="Equalizer"
        action={
          <SmallButton onClick={() => onFx((f) => ({ ...f, bass: 0, mid: 0, treble: 0 }), "fx.eq.reset")}>
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </SmallButton>
        }
      >
        <Slider label="Bass" value={fx.bass} min={-12} max={12} defaultValue={0} format={dB} onChange={(v) => set("bass", v)} />
        <Slider label="Mid" value={fx.mid} min={-12} max={12} defaultValue={0} format={dB} onChange={(v) => set("mid", v)} />
        <Slider label="Treble" value={fx.treble} min={-12} max={12} defaultValue={0} format={dB} onChange={(v) => set("treble", v)} />
      </Section>

      <Section title="Space">
        <Slider label="Reverb" value={fx.reverb} min={0} max={100} defaultValue={0} format={(v) => `${v}%`} onChange={(v) => set("reverb", v)} />
        <Slider
          label="Pan"
          value={fx.pan}
          min={-100}
          max={100}
          defaultValue={0}
          format={(v) => (v === 0 ? "Center" : v < 0 ? `L ${-v}` : `R ${v}`)}
          onChange={(v) => set("pan", v)}
        />
      </Section>
    </>
  );
}

export const EditInspector = memo(EditInspectorInner);

// ---------- audio clip inspector ----------

function AudioInspectorInner({
  clip,
  track,
  onChange,
  onDelete,
}: {
  clip: AudioClip;
  track: AudioTrack;
  onChange: (fn: (c: AudioClip) => AudioClip, key: string) => void;
  onDelete: () => void;
}) {
  const len = (clip.trimOut - clip.trimIn) / clip.speed;
  const maxFade = Math.max(0.1, Math.min(10, len / 2));
  return (
    <div className="h-full flex flex-col">
      <style>{PREVIEW_CSS}</style>
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center gap-2.5">
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
            track.kind === "music" ? "bg-[#0f3b36] text-[#5eead4]" : "bg-[#3a2a0e] text-[#fcd34d]"
          }`}
        >
          {track.kind === "music" ? <Music className="w-4 h-4" /> : <AudioLines className="w-4 h-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-slate-100 truncate">{clip.name}</div>
          <div className="text-[11px] text-slate-500">
            {track.name} · {len.toFixed(1)}s
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        <VolumeSection
          muted={clip.muted}
          volume={clip.volume}
          onMute={() => onChange((c) => ({ ...c, muted: !c.muted }), "amute")}
          onVolume={(v) => onChange((c) => ({ ...c, volume: v, muted: false }), "avolume")}
        />
        <Section
          title="Fade"
          action={
            <SmallButton onClick={() => onChange((c) => ({ ...c, fadeIn: 0, fadeOut: 0 }), "afade.reset")}>
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </SmallButton>
          }
        >
          <Slider
            label="Fade in"
            value={Math.min(clip.fadeIn, maxFade)}
            min={0}
            max={maxFade}
            step={0.1}
            defaultValue={0}
            format={(v) => `${v.toFixed(1)}s`}
            onChange={(v) => onChange((c) => ({ ...c, fadeIn: v }), "afadein")}
          />
          <Slider
            label="Fade out"
            value={Math.min(clip.fadeOut, maxFade)}
            min={0}
            max={maxFade}
            step={0.1}
            defaultValue={0}
            format={(v) => `${v.toFixed(1)}s`}
            onChange={(v) => onChange((c) => ({ ...c, fadeOut: v }), "afadeout")}
          />
          <div className="flex flex-wrap gap-1.5">
            {[0.5, 1, 2, 3].map((s) => (
              <Chip
                key={s}
                active={clip.fadeIn === s && clip.fadeOut === s}
                onClick={() => onChange((c) => ({ ...c, fadeIn: Math.min(s, maxFade), fadeOut: Math.min(s, maxFade) }), "afade.preset")}
              >
                {s}s in & out
              </Chip>
            ))}
          </div>
        </Section>
        <AudioFxPanel fx={clip.fx} onFx={(fn, key) => onChange((c) => ({ ...c, fx: fn(c.fx) }), `a${key}`)} />
        <Section title="Speed">
          <div className="flex flex-wrap gap-1.5">
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
              <Chip key={v} active={clip.speed === v} onClick={() => onChange((c) => ({ ...c, speed: v }), "aspeed")}>
                {v}×
              </Chip>
            ))}
          </div>
          <PitchToggle value={clip.keepPitch} onChange={(v) => onChange((c) => ({ ...c, keepPitch: v }), "apitch")} />
        </Section>
        <Section title="Clip">
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Drag the clip to move it in time or onto another track. Drag its edges to trim. Press{" "}
            <kbd className="px-1 rounded bg-white/10 text-slate-300">S</kbd> to split at the playhead. Hold{" "}
            <kbd className="px-1 rounded bg-white/10 text-slate-300">Alt</kbd> while dragging to turn off snapping.
          </p>
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete clip
          </button>
        </Section>
      </div>
    </div>
  );
}

export const AudioInspector = memo(AudioInspectorInner);
