"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import type { StudioStageHandle } from "@/lib/studioStage";
import { StudioStage } from "@/components/site/StudioStage";
import { TbClick, TbCube, TbZoomIn } from "react-icons/tb";
import { useSiteCopy } from "@/components/site/ui";

const DURATION = 12;
const KEYFRAMES = [0.25, 0.5, 0.75];
const MARKS = [0, 0.25, 0.5, 0.75, 1];

function prefersCalm() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clock(seconds: number) {
  return `0:${seconds < 10 ? "0" : ""}${seconds}`;
}

/** Hero: the given text beside the 3D scene, with a scrubbable timeline ruler underneath. */
export function CameraDemo({ children }: { children: ReactNode }) {
  const copy = useSiteCopy().home;
  const stageRef = useRef<StudioStageHandle | null>(null);
  const scrubRef = useRef<HTMLInputElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const handleReady = useCallback((stage: StudioStageHandle) => {
    stageRef.current = stage;
    stage.onUpdate((progress, isPlaying) => {
      if (scrubRef.current) scrubRef.current.value = String(Math.round(progress * 1000));
      setSeconds(Math.floor(progress * DURATION + 0.001));
      setPlaying(isPlaying);
    });
    // One orchestrated move on load, then the visitor is in control.
    if (prefersCalm()) stage.setProgress(0.25);
    else stage.play();
  }, []);

  const toggle = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (stage.isPlaying()) stage.pause();
    else stage.play();
  };

  const goTo = (progress: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    if (prefersCalm()) stage.setProgress(progress);
    else stage.animateTo(progress, 1.6);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-12 gap-y-10">
        <div className="min-w-0 flex-[1.1_1_400px]">{children}</div>
        <div className="relative min-w-0 flex-[1.5_1_480px]">
          <div aria-hidden="true" className="absolute -inset-6 -z-10 rounded-[40px] bg-gradient-to-br from-brand-bright/40 via-transparent to-blue-400/40 blur-2xl" />
          <span className="site-badge -left-4 top-[18%] hidden sm:inline-flex" aria-hidden="true">
            <span className="site-badge__icon"><TbClick size={16} /></span>
            <span className="font-display tabular-nums">0:03</span>
          </span>
          <span className="site-badge -right-3 top-[46%] hidden sm:inline-flex [animation-delay:-1.6s]" aria-hidden="true">
            <span className="site-badge__icon"><TbZoomIn size={16} /></span>
            <span className="font-display tabular-nums">2.0×</span>
          </span>
          <span className="site-badge bottom-[-14px] left-[22%] hidden sm:inline-flex [animation-delay:-3.2s]" aria-hidden="true">
            <span className="site-badge__icon"><TbCube size={16} /></span>
            <span className="font-display">3D</span>
          </span>
          <div className="site-glass-strong site-glow-border animate-float p-3">
            <div className="mb-2 flex items-center gap-1.5 px-2 pt-1" aria-hidden="true">
              <span className="h-3 w-3 rounded-full bg-[#FF5F57]" />
              <span className="h-3 w-3 rounded-full bg-[#FEBC2E]" />
              <span className="h-3 w-3 rounded-full bg-[#28C840]" />
            </div>
            <div className="overflow-hidden rounded-2xl">
              <StudioStage label={copy.stageLabel} fallback={copy.noGl} onReady={handleReady} />
            </div>
          </div>
        </div>
      </div>

      <div className="site-glass mt-10 p-5 font-display sm:p-6">
        <div className="flex justify-between text-sm tabular-nums text-studio-slate" aria-hidden="true">
          {MARKS.map((m) => (
            <span key={m}>{clock(m * DURATION)}</span>
          ))}
        </div>
        <div className="studio-ruler relative mt-2 h-16 overflow-hidden">
          {KEYFRAMES.map((k) => (
            <span
              key={k}
              aria-hidden="true"
              className="absolute top-[34px] -ml-1.5 h-3 w-3 rotate-45 bg-studio-key"
              style={{ left: `${k * 100}%` }}
            />
          ))}
          <input
            ref={scrubRef}
            type="range"
            min={0}
            max={1000}
            step={1}
            defaultValue={0}
            aria-label={copy.scrubLabel}
            onChange={(e) => stageRef.current?.setProgress(Number(e.target.value) / 1000)}
            className="studio-scrub absolute left-0 top-0 h-16 w-full"
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3.5 text-base">
          <button
            type="button"
            onClick={toggle}
            className="min-h-[44px] min-w-[92px] rounded-full bg-gradient-to-b from-brand-bright to-studio-key px-5 font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(242,106,33,0.7)] transition-transform hover:-translate-y-0.5"
          >
            {playing ? copy.pause : copy.play}
          </button>
          <span className="min-w-[5.5em] tabular-nums text-studio-slate">
            {clock(seconds)} {copy.of} {clock(DURATION)}
          </span>
          <div className="ml-auto flex flex-wrap gap-x-1.5 gap-y-1">
            {copy.marks.map((label, i) => (
              <button
                key={label}
                type="button"
                onClick={() => goTo(MARKS[i])}
                className="min-h-[44px] rounded-full border border-white/[0.12] bg-white/[0.05] px-4 transition-colors hover:bg-white/[0.1] hover:text-studio-keydeep"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1.5 font-serif text-base text-studio-slate">{copy.scrubHint}</p>
      </div>
    </>
  );
}
