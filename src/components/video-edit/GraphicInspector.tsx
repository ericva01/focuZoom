"use client";

import { useMemo, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, FileText, Italic, MonitorSmartphone, RotateCcw, Upload } from "lucide-react";
import { ASPECT_SIZES, DEFAULT_TRANSFORM, EditAspect, EditClip, ShapeStyle, TextStyle } from "@/types/videoEdit";
import { canListDeviceFonts, detectCommonFonts, getLoadedFonts, listDeviceFonts, loadFontFile } from "@/lib/videoEdit/fonts";
import { AnimationGrid, Chip, PREVIEW_CSS, Section, Slider, SmallButton, Toggle } from "./EditInspector";

export const TEXT_INPUT_ID = "vedit-text-content";
const MAX_TEXT_FILE = 100_000; // bytes

type Change = (fn: (c: EditClip) => EditClip, key: string) => void;
type Tab = "style" | "animate" | "transform";

const SWATCHES = ["#ffffff", "#000000", "#F26A21", "#facc15", "#22c55e", "#0ea5e9", "#6366f1", "#ec4899", "#ef4444"];

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
          className="w-9 h-7 rounded-md bg-transparent border border-white/15 cursor-pointer"
        />
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            aria-label={`${label} ${c}`}
            onClick={() => onChange(c)}
            className={`w-5 h-5 rounded-full border ${value.toLowerCase() === c.toLowerCase() ? "border-white ring-2 ring-[#F26A21]" : "border-white/25"}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}

// Kept between selections so the permission is only asked for once per visit.
let deviceFonts: string[] | null = null;

function FontPicker({ value, onPick }: { value: string; onPick: (family: string) => void }) {
  const [query, setQuery] = useState("");
  const [device, setDevice] = useState(deviceFonts);
  const [loaded, setLoaded] = useState(getLoadedFonts);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const common = useMemo(() => (device ? [] : detectCommonFonts()), [device]);
  const q = query.trim().toLowerCase();
  const fonts = Array.from(new Set([...loaded, ...(device ?? common)])).filter((f) => f.toLowerCase().includes(q));

  const showDeviceFonts = async () => {
    setMessage(null);
    try {
      deviceFonts = await listDeviceFonts();
      setDevice(deviceFonts);
    } catch {
      setMessage("Font access was not allowed. Allow it in the site settings, or load a font file instead.");
    }
  };

  return (
    <div className="space-y-2">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search fonts (${value})`}
        aria-label="Search fonts"
        className="w-full h-8 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 text-xs outline-none focus:border-[#F26A21]"
      />
      <div className="h-40 overflow-y-auto rounded-lg border border-white/10 bg-black/20" role="listbox" aria-label="Fonts">
        {fonts.map((f) => (
          <button
            key={f}
            type="button"
            role="option"
            aria-selected={f === value}
            onClick={() => onPick(f)}
            className={`block w-full h-8 px-2.5 text-left text-sm truncate ${f === value ? "bg-[#F26A21] text-white" : "text-slate-200 hover:bg-white/10"}`}
            style={{ fontFamily: `"${f}", sans-serif`, contentVisibility: "auto", containIntrinsicSize: "auto 32px" }}
          >
            {f}
          </button>
        ))}
        {!fonts.length && <p className="p-3 text-xs text-slate-500">No font matches.</p>}
      </div>
      <div className="flex flex-wrap gap-1">
        {!device && canListDeviceFonts() && (
          <SmallButton onClick={showDeviceFonts} title="List every font installed on this device">
            <MonitorSmartphone className="w-3.5 h-3.5" /> All device fonts
          </SmallButton>
        )}
        <SmallButton onClick={() => fileRef.current?.click()} title="Use a .ttf, .otf or .woff file">
          <Upload className="w-3.5 h-3.5" /> Load font file
        </SmallButton>
      </div>
      {message && <p className="text-[11px] text-amber-300 leading-relaxed">{message}</p>}
      <input
        ref={fileRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setMessage(null);
          try {
            const family = await loadFontFile(file);
            setLoaded(getLoadedFonts());
            onPick(family);
          } catch {
            setMessage(`${file.name} is not a font this app can read.`);
          }
        }}
      />
    </div>
  );
}

function TextPanel({ text, aspect, onChange }: { text: TextStyle; aspect: EditAspect; onChange: Change }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const set = (patch: Partial<TextStyle>, key: string) => onChange((c) => (c.text ? { ...c, text: { ...c.text, ...patch } } : c), `text.${key}`);
  const setBox = (patch: Partial<TextStyle["box"]>, key: string) =>
    onChange((c) => (c.text ? { ...c, text: { ...c.text, box: { ...c.text.box, ...patch } } } : c), `text.box.${key}`);

  return (
    <>
      <Section
        title="Text"
        action={
          <SmallButton onClick={() => fileRef.current?.click()} title="Fill in the text from a .txt file">
            <FileText className="w-3.5 h-3.5" /> From file
          </SmallButton>
        }
      >
        <textarea
          id={TEXT_INPUT_ID}
          value={text.content}
          onChange={(e) => set({ content: e.target.value }, "content")}
          rows={3}
          aria-label="Text"
          placeholder="Type your text"
          className="w-full px-2.5 py-2 rounded-lg bg-white/[0.05] border border-white/10 text-sm outline-none focus:border-[#F26A21] resize-y"
        />
        {fileError && <p className="text-[11px] text-amber-300">{fileError}</p>}
        <input
          ref={fileRef}
          type="file"
          accept=".txt,text/plain"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > MAX_TEXT_FILE) {
              setFileError("That file is too long for one text layer (limit 100 KB).");
              return;
            }
            setFileError(null);
            set({ content: (await file.text()).trim() }, "file");
          }}
        />
      </Section>
      <Section title="Font">
        <FontPicker value={text.fontFamily} onPick={(fontFamily) => set({ fontFamily }, "font")} />
        <div className="flex flex-wrap gap-1.5">
          {([[400, "Regular"], [600, "Semibold"], [700, "Bold"], [900, "Black"]] as const).map(([w, name]) => (
            <Chip key={w} active={text.weight === w} onClick={() => set({ weight: w }, "weight")}>
              {name}
            </Chip>
          ))}
          <Chip active={text.italic} onClick={() => set({ italic: !text.italic }, "italic")}>
            <Italic className="w-3.5 h-3.5" aria-label="Italic" />
          </Chip>
        </div>
        <div className="flex gap-1.5">
          {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]] as const).map(([a, Icon]) => (
            <Chip key={a} active={text.align === a} onClick={() => set({ align: a }, "align")}>
              <Icon className="w-3.5 h-3.5" aria-label={`Align ${a}`} />
            </Chip>
          ))}
        </div>
        <Slider label="Size" value={text.size} min={16} max={400} defaultValue={96} onChange={(v) => set({ size: v }, "size")} />
        <Slider label="Line height" value={text.lineHeight} min={0.8} max={2.5} step={0.05} defaultValue={1.25} format={(v) => v.toFixed(2)} onChange={(v) => set({ lineHeight: v }, "lineHeight")} />
        <Slider label="Letter spacing" value={text.letterSpacing} min={-10} max={60} defaultValue={0} onChange={(v) => set({ letterSpacing: v }, "spacing")} />
        <Slider label="Wrap width" value={text.wrapWidth} min={100} max={ASPECT_SIZES[aspect].w} defaultValue={Math.round(ASPECT_SIZES[aspect].w * 0.85)} onChange={(v) => set({ wrapWidth: v }, "wrap")} />
      </Section>
      <Section title="Color">
        <ColorField label="Text color" value={text.color} onChange={(color) => set({ color }, "color")} />
        <Toggle label="Shadow" hint="Keeps text readable over bright video" value={text.shadow} onChange={(shadow) => set({ shadow }, "shadow")} />
        <Slider label="Outline" value={text.strokeWidth} min={0} max={30} defaultValue={0} onChange={(v) => set({ strokeWidth: v }, "stroke")} />
        {text.strokeWidth > 0 && <ColorField label="Outline color" value={text.strokeColor} onChange={(strokeColor) => set({ strokeColor }, "strokeColor")} />}
      </Section>
      <Section title="Box behind text">
        <Toggle label="Fill box" hint="Grows with the text" value={text.box.enabled} onChange={(enabled) => setBox({ enabled }, "on")} />
        {text.box.enabled && (
          <>
            <ColorField label="Box color" value={text.box.color} onChange={(color) => setBox({ color }, "color")} />
            <Slider label="Box opacity" value={Math.round(text.box.opacity * 100)} min={0} max={100} defaultValue={70} format={(v) => `${v}%`} onChange={(v) => setBox({ opacity: v / 100 }, "opacity")} />
            <Slider label="Padding" value={text.box.padding} min={0} max={150} defaultValue={32} onChange={(v) => setBox({ padding: v }, "padding")} />
            <Slider label="Rounded corners" value={text.box.radius} min={0} max={150} defaultValue={16} onChange={(v) => setBox({ radius: v }, "radius")} />
          </>
        )}
      </Section>
    </>
  );
}

function ShapePanel({ clip, shape, aspect, onChange }: { clip: EditClip; shape: ShapeStyle; aspect: EditAspect; onChange: Change }) {
  const { w: W, h: H } = ASPECT_SIZES[aspect];
  const set = (patch: Partial<ShapeStyle>, key: string) => onChange((c) => (c.shape ? { ...c, shape: { ...c.shape, ...patch } } : c), `shape.${key}`);
  const place = (w: number, h: number, y: number) =>
    onChange(
      (c) => (c.shape ? { ...c, shape: { ...c.shape, w: Math.round(w), h: Math.round(h) }, transform: { ...c.transform, x: 0, y, scale: 1, rotation: 0 } } : c),
      "shape.preset"
    );
  return (
    <>
      <Section title="Fill">
        <ColorField label="Box color" value={shape.color} onChange={(color) => set({ color }, "color")} />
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
      <Section title="Size">
        <div className="flex flex-wrap gap-1.5">
          <Chip active={false} onClick={() => place(W, H, 0)}>Full frame</Chip>
          <Chip active={false} onClick={() => place(W, H * 0.2, 40)}>Bottom bar</Chip>
          <Chip active={false} onClick={() => place(W, H * 0.2, -40)}>Top bar</Chip>
          <Chip active={false} onClick={() => place(500, 500, 0)}>Square</Chip>
        </div>
        <Slider label="Width" value={shape.w} min={10} max={Math.max(W, shape.w)} defaultValue={700} onChange={(v) => set({ w: v }, "w")} />
        <Slider label="Height" value={shape.h} min={10} max={Math.max(H, shape.h)} defaultValue={300} onChange={(v) => set({ h: v }, "h")} />
        <Slider label="Rounded corners" value={shape.radius} min={0} max={500} defaultValue={0} onChange={(v) => set({ radius: v }, "radius")} />
      </Section>
      <Section title="Outline">
        <Slider label="Outline" value={shape.strokeWidth} min={0} max={60} defaultValue={0} onChange={(v) => set({ strokeWidth: v }, "stroke")} />
        {shape.strokeWidth > 0 && <ColorField label="Outline color" value={shape.strokeColor} onChange={(strokeColor) => set({ strokeColor }, "strokeColor")} />}
      </Section>
    </>
  );
}

/** Inspector for text and fill-box layers. */
export function GraphicInspector({ clip, aspect, onChange }: { clip: EditClip; aspect: EditAspect; onChange: Change }) {
  const [tab, setTab] = useState<Tab>("style");
  const tf = clip.transform;
  const setTf = (patch: Partial<EditClip["transform"]>, key: string) =>
    onChange((c) => ({ ...c, transform: { ...c.transform, ...patch } }), `transform.${key}`);
  const seconds = (v: number) => `${v.toFixed(2)}s`;

  return (
    <div className="h-full flex flex-col">
      <style>{PREVIEW_CSS}</style>
      <div className="grid grid-cols-3 gap-0.5 p-1.5 border-b border-white/[0.06]">
        {([["style", clip.text ? "Text" : "Fill box"], ["animate", "Animate"], ["transform", "Transform"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2 rounded-lg text-[11px] font-semibold transition-colors ${
              tab === id ? "bg-white/[0.08] text-white" : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {tab === "style" && clip.text && <TextPanel text={clip.text} aspect={aspect} onChange={onChange} />}
        {tab === "style" && clip.shape && <ShapePanel clip={clip} shape={clip.shape} aspect={aspect} onChange={onChange} />}
        {tab === "animate" &&
          (["animIn", "animOut"] as const).map((k) => (
            <Section key={k} title={k === "animIn" ? "In animation" : "Out animation"}>
              <AnimationGrid out={k === "animOut"} value={clip[k].id} onPick={(id) => onChange((c) => ({ ...c, [k]: { ...c[k], id } }), `${k}.id`)} />
              {clip[k].id !== "none" && (
                <Slider label="Duration" value={clip[k].duration} min={0.1} max={3} step={0.05} defaultValue={0.6} format={seconds} onChange={(v) => onChange((c) => ({ ...c, [k]: { ...c[k], duration: v } }), `${k}.dur`)} />
              )}
            </Section>
          ))}
        {tab === "transform" && (
          <Section
            title="Position & size"
            action={
              <SmallButton onClick={() => onChange((c) => ({ ...c, transform: { ...DEFAULT_TRANSFORM } }), "transform.reset")}>
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </SmallButton>
            }
          >
            <Slider label="Scale" value={Math.round(tf.scale * 100)} min={10} max={400} defaultValue={100} format={(v) => `${v}%`} onChange={(v) => setTf({ scale: v / 100 }, "scale")} />
            <Slider label="Position X" value={tf.x} min={-100} max={100} step={0.5} defaultValue={0} onChange={(v) => setTf({ x: v }, "x")} />
            <Slider label="Position Y" value={tf.y} min={-100} max={100} step={0.5} defaultValue={0} onChange={(v) => setTf({ y: v }, "y")} />
            <Slider label="Rotation" value={tf.rotation} min={-180} max={180} defaultValue={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => setTf({ rotation: v }, "rot")} />
            <Slider label="Opacity" value={Math.round(tf.opacity * 100)} min={0} max={100} defaultValue={100} format={(v) => `${v}%`} onChange={(v) => setTf({ opacity: v / 100 }, "opacity")} />
          </Section>
        )}
      </div>
    </div>
  );
}
