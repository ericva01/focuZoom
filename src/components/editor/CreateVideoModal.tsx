"use client";

import { useState, useEffect, useRef } from "react";
import {
  X,
  Video,
  Key,
  Monitor,
  Smartphone,
  Square,
  Camera,
  Mic,
  Upload,
  Plus,
  CheckCircle2,
  ExternalLink,
  Zap,
  Check,
  AlertCircle,
  Loader2,
  Sliders,
  Scissors,
  ArrowLeft,
  ChevronRight,
  Sparkles,
  Wand2,
  Layers,
  SlidersHorizontal,
  Film,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { isEditableFile, setPendingEdit } from "@/lib/videoEdit/media";
import { EditAspect } from "@/types/videoEdit";
import { TbVideoPlus } from "react-icons/tb";
import { Button } from "@/components/ui/Button";
import { AspectRatio } from "@/types/editor";
import { aiAgentService } from "@/lib/aiAgentService";

export interface CreateVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartRecordWithAutoEffect: (options: {
    aspectRatio: AspectRatio;
    autoEffect: boolean;
    enableWebcam: boolean;
    recordMic: boolean;
  }) => void;
  onOpenAiSettings: () => void;
  onStartBlankProject?: (aspectRatio: AspectRatio) => void;
  onUploadVideo?: (file: File) => void;
  initialAspectRatio?: AspectRatio;
  /** Which page to open on. */
  initialStep?: "choose" | "record";
  /** Preselects animation (true) or normal (false) recording. */
  initialAutoEffect?: boolean;
  initialRecordMic?: boolean;
}

export function CreateVideoModal({
  isOpen,
  onClose,
  onStartRecordWithAutoEffect,
  onOpenAiSettings,
  onStartBlankProject,
  onUploadVideo,
  initialAspectRatio = "16:9",
  initialStep = "choose",
  initialAutoEffect = true,
  initialRecordMic = true,
}: CreateVideoModalProps) {
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(initialAspectRatio);
  const [autoEffect, setAutoEffect] = useState<boolean>(initialAutoEffect);
  const [enableWebcam, setEnableWebcam] = useState<boolean>(false);
  const [recordMic, setRecordMic] = useState<boolean>(initialRecordMic);

  // Quick API Key setup state
  const [aiConfig, setAiConfig] = useState(aiAgentService.getConfig());
  const [quickApiKey, setQuickApiKey] = useState("");
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{ success: boolean; message: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();
  const [step, setStep] = useState<"choose" | "edit" | "record">("choose");
  const [editAspect, setEditAspect] = useState<EditAspect>("16:9");
  const [editFiles, setEditFiles] = useState<File[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep(initialStep);
      setAutoEffect(initialAutoEffect);
      setRecordMic(initialRecordMic);
      setEditFiles([]);
      setAiConfig(aiAgentService.loadConfig());
      setKeyFeedback(null);
      setQuickApiKey("");
    }
  }, [isOpen, initialStep, initialAutoEffect, initialRecordMic]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isAiConnected = Boolean(aiConfig.apiKey?.trim()) || aiConfig.provider === "ollama";

  const handleQuickSaveKey = async () => {
    const trimmed = quickApiKey.trim();
    if (!trimmed) return;
    setIsSavingKey(true);
    setKeyFeedback(null);
    try {
      const updated = aiAgentService.saveConfig({
        provider: "gemini",
        apiKey: trimmed,
        model: "gemini-3.8-flash",
      });
      const test = await aiAgentService.testConnection(updated);
      setAiConfig(aiAgentService.getConfig());
      setKeyFeedback(test);
      if (test.success) {
        setQuickApiKey("");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to verify API key.";
      setKeyFeedback({ success: false, message: msg });
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleRecordSubmit = () => {
    onStartRecordWithAutoEffect({
      aspectRatio,
      autoEffect,
      enableWebcam,
      recordMic,
    });
    onClose();
  };

  const addEditFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).filter(isEditableFile);
    setEditFiles((prev) => [...prev, ...picked]);
  };

  const handleOpenEditor = () => {
    setPendingEdit(editFiles, editAspect);
    onClose();
    router.push("/video-edit");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUploadVideo) {
      onUploadVideo(file);
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-video-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div
        className="relative w-full max-w-2xl bg-white dark:bg-[#131B24] border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200 text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.02]">
          <div className="flex items-center gap-3">
            {step !== "choose" && (
              <button
                onClick={() => setStep("choose")}
                aria-label="Back"
                className="p-1.5 -ml-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-select/10 border border-select/25 flex items-center justify-center text-select shadow-xs">
              <TbVideoPlus className="w-5 h-5 text-select" />
            </div>
            <div>
              <h2 id="create-video-title" className="text-base font-bold text-slate-900 dark:text-white">
                {step === "edit" ? "Edit a Video" : step === "record" ? "Record Your Screen" : "Create New Video"}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {step === "edit"
                  ? "Import clips, then add effects, animations, transitions and adjustments"
                  : step === "record"
                  ? "Choose a normal recording or one with animation"
                  : "What would you like to do?"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: choose Edit or Record */}
        {step === "choose" && (
          <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setStep("edit")}
              className="group text-left rounded-2xl border border-slate-200 dark:border-white/10 bg-gradient-to-br from-orange-500/[0.08] via-transparent to-transparent hover:border-orange-400/60 dark:hover:border-orange-400/50 p-5 transition-all hover:-translate-y-0.5 hover:shadow-xl"
            >
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#F26A21] to-[#FF9A5C] flex items-center justify-center text-white shadow-lg shadow-orange-500/20 mb-4">
                <Scissors className="w-5 h-5" />
              </div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Edit Video</h3>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                Cut and arrange your clips with effects, animations, transitions, transform and color adjustments.
              </p>
              <div className="flex flex-wrap gap-1.5 mt-4">
                {[
                  { icon: Sparkles, label: "Effects" },
                  { icon: Wand2, label: "Animation" },
                  { icon: Layers, label: "Transitions" },
                  { icon: SlidersHorizontal, label: "Adjust" },
                ].map(({ icon: Icon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300">
                    <Icon className="w-3 h-3" /> {label}
                  </span>
                ))}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStep("record")}
              className="group text-left rounded-2xl border border-slate-200 dark:border-white/10 bg-gradient-to-br from-rose-500/[0.07] via-transparent to-transparent hover:border-rose-400/60 dark:hover:border-rose-400/50 p-5 transition-all hover:-translate-y-0.5 hover:shadow-xl"
            >
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-rose-500 to-rose-400 flex items-center justify-center text-white shadow-lg shadow-rose-500/20 mb-4">
                <Video className="w-5 h-5" />
              </div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Record</h3>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                Record your full screen as it is, or with automatic 3D camera zooms and effects.
              </p>
              <div className="flex flex-wrap gap-1.5 mt-4">
                {[
                  { icon: Monitor, label: "Screen" },
                  { icon: Camera, label: "Webcam" },
                  { icon: Zap, label: "Auto FX" },
                ].map(({ icon: Icon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300">
                    <Icon className="w-3 h-3" /> {label}
                  </span>
                ))}
              </div>
            </button>
          </div>
        )}

        {/* STEP 2a: Edit setup */}
        {step === "edit" && (
          <div className="p-6 overflow-y-auto space-y-5">
            <div>
              <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">Canvas size</label>
              <div className="grid grid-cols-4 gap-1.5 bg-slate-100 dark:bg-black/30 p-1 rounded-lg border border-slate-200 dark:border-white/10">
                {(["16:9", "9:16", "1:1", "4:5"] as EditAspect[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setEditAspect(r)}
                    className={`py-1.5 rounded-md text-[11px] font-semibold transition-all ${
                      editAspect === r ? "bg-select text-onselect shadow-xs" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <input
              ref={editInputRef}
              type="file"
              accept="video/*,image/*,audio/*"
              multiple
              className="hidden"
              onChange={(e) => {
                addEditFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <div
              onClick={() => editInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                addEditFiles(e.dataTransfer.files);
              }}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 flex flex-col items-center justify-center text-center transition-colors ${
                isDraggingFiles
                  ? "border-orange-400 bg-orange-500/[0.06]"
                  : "border-slate-300 dark:border-white/15 hover:border-slate-400 dark:hover:border-white/30 bg-slate-50/50 dark:bg-white/[0.02]"
              }`}
            >
              <div className="w-12 h-12 rounded-full bg-slate-200/70 dark:bg-white/[0.06] flex items-center justify-center mb-3">
                <Upload className="w-5 h-5 text-slate-500 dark:text-slate-300" />
              </div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Drop videos, photos or music here</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">or click to browse — you can add more inside the editor</p>
            </div>

            {editFiles.length > 0 && (
              <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                {editFiles.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-white/[0.04] text-xs">
                    <Film className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="flex-1 truncate text-slate-700 dark:text-slate-200">{f.name}</span>
                    <span className="text-slate-400 tabular-nums">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                    <button
                      onClick={() => setEditFiles((prev) => prev.filter((_, j) => j !== i))}
                      aria-label={`Remove ${f.name}`}
                      className="p-0.5 rounded text-slate-400 hover:text-rose-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <Button
              variant="primary"
              size="md"
              className="w-full font-bold"
              onClick={handleOpenEditor}
              leftIcon={<Scissors className="w-4 h-4" />}
            >
              {editFiles.length ? `Open Editor with ${editFiles.length} file${editFiles.length > 1 ? "s" : ""}` : "Open Empty Editor"}
            </Button>
          </div>
        )}

        {/* STEP 2b: Record (existing options) */}
        {step === "record" && (
        <div className="p-6 overflow-y-auto space-y-5">
          {/* OPTION 1: NORMAL OR ANIMATION RECORDING */}
          <div className="relative rounded-2xl border-2 border-select/60 bg-gradient-to-b from-select/[0.04] to-transparent p-5 space-y-4 shadow-sm">
            <div role="radiogroup" aria-label="Recording type" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  animated: false,
                  icon: Monitor,
                  title: "Normal record",
                  text: "Your full screen exactly as it is, with your real cursor. No zooms, no frame.",
                },
                {
                  animated: true,
                  icon: Wand2,
                  title: "Animation record",
                  text: "3D camera zooms follow your clicks, in a studio frame. Added when you stop.",
                },
              ].map(({ animated, icon: Icon, title, text }) => {
                const active = autoEffect === animated;
                return (
                  <button
                    key={title}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setAutoEffect(animated)}
                    className={`text-left rounded-xl border-2 p-4 transition-colors ${
                      active
                        ? "border-select bg-select/10"
                        : "border-slate-200 dark:border-white/10 hover:border-slate-400 dark:hover:border-white/30"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                          active ? "bg-select text-onselect" : "bg-slate-200/70 dark:bg-white/[0.06] text-slate-500 dark:text-slate-300"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      {active && <CheckCircle2 className="w-4 h-4 text-select" />}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{text}</p>
                  </button>
                );
              })}
            </div>

            {/* Config Controls */}
            <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200/80 dark:border-white/[0.06]">
              {/* Aspect Ratio Selector */}
              <div>
                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Aspect Ratio
                </label>
                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-black/30 p-1 rounded-lg border border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setAspectRatio("16:9")}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                      aspectRatio === "16:9"
                        ? "bg-select text-onselect shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Monitor className="w-3 h-3" /> 16:9
                  </button>
                  <button
                    type="button"
                    onClick={() => setAspectRatio("9:16")}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                      aspectRatio === "9:16"
                        ? "bg-select text-onselect shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Smartphone className="w-3 h-3" /> 9:16
                  </button>
                  <button
                    type="button"
                    onClick={() => setAspectRatio("1:1")}
                    className={`py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                      aspectRatio === "1:1"
                        ? "bg-select text-onselect shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Square className="w-3 h-3" /> 1:1
                  </button>
                </div>
              </div>

              {/* Microphone and webcam toggles */}
              <div className="space-y-2 flex flex-col justify-end">
                <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={recordMic}
                    onChange={(e) => setRecordMic(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-white/20 text-select focus:ring-select"
                  />
                  <span className="font-medium flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-slate-400" />
                    Record my voice (microphone)
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={enableWebcam}
                    onChange={(e) => setEnableWebcam(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-white/20 text-select focus:ring-select"
                  />
                  <span className="font-medium flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-slate-400" />
                    Include Webcam Facecam PiP
                  </span>
                </label>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              To record computer sound too, turn on the share audio option in the window that asks what to share.
            </p>

            {/* Launch Record Action */}
            <Button
              variant="primary"
              size="md"
              className="w-full h-11 font-bold shadow-md hover:shadow-lg transition-all"
              onClick={handleRecordSubmit}
              leftIcon={<Video className="w-4 h-4" />}
            >
              {autoEffect ? "Start Animation Recording" : "Start Normal Recording"}
            </Button>
          </div>

          {/* OPTION 2: CONNECT WITH AI API KEY (only helps animation recordings) */}
          {autoEffect && (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-white/[0.02] p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-500 flex-shrink-0">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Connect with AI API Key
                    </h3>
                    {isAiConnected ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" /> Connected ({aiConfig.provider.toUpperCase()})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400">
                        Not Connected
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Connect Google Gemini or OpenAI to unlock AI Copilot editing, intelligent scene-aware camera choreography, and smart zoom detection.
                  </p>
                </div>
              </div>
            </div>

            {/* Inline Quick Key Input if not connected */}
            {!isAiConnected ? (
              <div className="p-3.5 rounded-xl bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Quick Connect Google Gemini API Key
                  </span>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-select hover:underline inline-flex items-center gap-1 font-medium"
                  >
                    Get Free Gemini Key <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    placeholder="AIzaSy..."
                    value={quickApiKey}
                    onChange={(e) => setQuickApiKey(e.target.value)}
                    className="flex-1 bg-slate-50 dark:bg-black/60 border border-slate-300 dark:border-white/15 px-3 py-1.5 rounded-lg text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-select"
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleQuickSaveKey}
                    disabled={isSavingKey || !quickApiKey.trim()}
                    leftIcon={isSavingKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  >
                    Save & Test
                  </Button>
                </div>

                {keyFeedback && (
                  <div
                    className={`flex items-center gap-1.5 text-xs p-2 rounded-lg ${
                      keyFeedback.success
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-red-500/10 text-red-600 dark:text-red-400"
                    }`}
                  >
                    {keyFeedback.success ? (
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                    )}
                    <span>{keyFeedback.message}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs">
                <span className="text-slate-700 dark:text-slate-300">
                  Using <strong>{aiConfig.model}</strong> with active API key.
                </span>
                <Button variant="secondary" size="sm" onClick={onOpenAiSettings}>
                  Configure AI Settings
                </Button>
              </div>
            )}

            {!isAiConnected && (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onOpenAiSettings}
                  leftIcon={<Sliders className="w-3.5 h-3.5" />}
                >
                  Open Full AI Settings (OpenAI / Claude / Ollama)
                </Button>
              </div>
            )}
          </div>

          )}

          {/* OPTION 3: IMPORT VIDEO OR START BLANK */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-slate-200 dark:border-white/[0.08]">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              Other ways to start:
            </span>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={handleFileChange}
              />
              {onUploadVideo && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={<Upload className="w-3.5 h-3.5" />}
                >
                  Import Local Video
                </Button>
              )}
              {onStartBlankProject && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onStartBlankProject(aspectRatio);
                    onClose();
                  }}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Blank Project
                </Button>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
