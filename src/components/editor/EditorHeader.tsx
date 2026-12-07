"use client";

import { useState, memo } from "react";
import Link from "next/link";
import { Logo } from "@/components/common/Logo";
import {
  ArrowLeft,
  Download,
  Save,
  Check,
  Circle,
  Square,
  Video,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
} from "lucide-react";
import { TbRobot, TbZoomScan } from "react-icons/tb";
import { AspectRatio } from "@/types/editor";
import { Button } from "@/components/ui/Button";
import { isDesktopApp } from "@/lib/desktopBridge";

interface EditorHeaderProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  aspectRatio?: AspectRatio;
  onAspectRatioChange?: (ratio: AspectRatio) => void;
  onTakeSnapshot?: () => void;
  onOpenExport: () => void;
  onSaveProject?: () => void;
  isSavedFeedback?: boolean;
  onOpenGoogleDrive?: () => void;
  isGoogleDriveConnected?: boolean;
  isReady: boolean;
  // Electron Desktop props
  isElectron?: boolean;
  onNativeOpenVideo?: () => void;
  // Screen Recording Props
  isRecording?: boolean;
  recordingDuration?: number;
  clickCount?: number;
  onStartRecording?: () => void;
  onStopRecording?: () => void;
  hideDeviceCursor?: boolean;
  onToggleHideDeviceCursor?: () => void;
  // Cursor Overlay Toggle
  showCursor?: boolean;
  onToggleCursor?: () => void;
  // Webcam Facecam Toggle & Review
  enableWebcam?: boolean;
  onToggleWebcam?: () => void;
  onOpenWebcamReview?: () => void;
  hasWebcamRecorded?: boolean;
  // Undo & Redo Controls
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  // Sidebar Toggles
  isLeftCollapsed?: boolean;
  onToggleLeftCollapse?: () => void;
  isRightCollapsed?: boolean;
  onToggleRightCollapse?: () => void;
  // Theme & Settings
  theme?: "dark" | "light" | "system";
  onToggleTheme?: () => void;
  onOpenSettings?: () => void;
  autoSaveStatus?: string | null;
  // AI Agent Integration
  onOpenAiAgent?: () => void;
  isAiAgentOpen?: boolean;
  aiBridgeStatus?: "connected" | "disconnected" | "connecting";
  // Creation Modal & Auto Effect
  onOpenCreateModal?: () => void;
  autoEffectEnabled?: boolean;
  onToggleAutoEffect?: () => void;
}

function EditorHeaderBase({
  projectName,
  onProjectNameChange,
  onOpenExport,
  onSaveProject,
  isSavedFeedback = false,
  isReady,
  isElectron = false,
  isRecording = false,
  recordingDuration = 0,
  clickCount = 0,
  onStartRecording,
  onStopRecording,
  isLeftCollapsed = false,
  onToggleLeftCollapse,
  onOpenAiAgent,
  isAiAgentOpen = false,
  aiBridgeStatus = "disconnected",
  onOpenCreateModal,
  autoEffectEnabled = true,
}: EditorHeaderProps) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  const formatRecTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = Math.floor(sec % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const isDesktop = isDesktopApp() || isElectron;
  const homeHref = isDesktop ? "/desktop" : "/";

  return (
    <header className="h-14 border-b border-slate-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#131B24]/80 backdrop-blur-xl px-4 flex items-center justify-between z-30 select-none text-slate-800 dark:text-slate-100">
      {/* Left: Brand, Back & Sidebar Toggle */}
      <div className="flex items-center gap-2">
        {onToggleLeftCollapse && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onToggleLeftCollapse}
            title={isLeftCollapsed ? "Expand Left Panel" : "Collapse Left Panel"}
          >
            {isLeftCollapsed ? (
              <PanelLeftOpen className="w-4 h-4 text-select" />
            ) : (
              <PanelLeftClose className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            )}
          </Button>
        )}

        <Link href={homeHref}>
          <Button
            variant="ghost"
            size="icon-sm"
            title={isDesktop ? "Return to Desktop Dashboard" : "Return to Landing Page"}
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>

        <div className="flex items-center gap-2.5 ml-1">
          <Link href={homeHref} title={isDesktop ? "Return to Desktop Dashboard" : "FucuFlow Home"}>
            <Logo size="sm" showText={false} />
          </Link>

          {/* Project Title inline editor */}
          <div className="flex items-center gap-1.5">
            {isEditingTitle ? (
              <input
                type="text"
                value={projectName}
                onChange={(e) => onProjectNameChange(e.target.value)}
                onBlur={() => setIsEditingTitle(false)}
                onKeyDown={(e) => e.key === "Enter" && setIsEditingTitle(false)}
                autoFocus
                className="bg-white dark:bg-black/50 border border-slate-300 dark:border-white/15 text-slate-900 dark:text-white text-xs font-semibold px-2.5 py-1 rounded-lg outline-none w-48 shadow-xs focus:border-select"
              />
            ) : (
              <button
                onClick={() => setIsEditingTitle(true)}
                className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/50 dark:hover:bg-white/[0.06] px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1.5 group border border-transparent hover:border-slate-300 dark:hover:border-white/[0.08]"
              >
                <span>{projectName}</span>
                <Pencil className="w-3 h-3 text-slate-400 dark:text-slate-500 group-hover:text-select" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right: AI Agent, recordscreen (icon), save (icon), and export */}
      <div className="flex items-center gap-2">
        {/* Create Video Option Button */}
        {onOpenCreateModal && (
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenCreateModal}
            title="Create Video (Record with auto effect or connect AI API key)"
            className="font-bold shadow-xs"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
          >
            <span>Create</span>
          </Button>
        )}

        {/* AI Agent Copilot & MCP Bridge Button */}
        {onOpenAiAgent && (
          <Button
            variant={isAiAgentOpen ? "active" : "secondary"}
            size="sm"
            onClick={onOpenAiAgent}
            title="Open AI Studio Copilot & Agent Bridge"
            className="group"
            leftIcon={
              <TbRobot className="w-3.5 h-3.5" />
            }
          >
            <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              Ask the agent
              {aiBridgeStatus === "connected" && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]" />
              )}
            </span>
          </Button>
        )}

        {/* Screen Recording Button (Red Icon + Text) */}
        {isRecording ? (
          <Button
            variant="danger"
            size="sm"
            onClick={onStopRecording}
            className="border-red-500/60 bg-red-600/20 text-red-500 hover:bg-red-600/30 shadow-[0_0_12px_rgba(239,68,68,0.4)] font-semibold"
            title={`Recording in progress (${formatRecTime(recordingDuration)})${clickCount > 0 ? ` - ${clickCount} clicks logged` : ""}. Click to stop & import with auto effects.`}
            leftIcon={
              <span className="relative flex items-center justify-center mr-0.5">
                <span className="absolute inline-flex h-3.5 w-3.5 rounded-full bg-red-500 opacity-75 animate-ping" />
                <Circle className="relative w-2.5 h-2.5 fill-red-500 text-red-500 animate-pulse" />
              </span>
            }
          >
            <span>Stop ({formatRecTime(recordingDuration)})</span>
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            onClick={onStartRecording}
            title={`Record Screen with click logging & ${autoEffectEnabled ? "Auto Effects" : "standard capture"}`}
            className="group"
            leftIcon={
              <Circle className="w-2.5 h-2.5 fill-[#F26A21] text-[#F26A21]" />
            }
          >
            <span className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              Record
              {autoEffectEnabled && (
                <span
                  className="text-[10px] font-bold text-select bg-select/15 px-1 py-0.5 rounded flex items-center gap-0.5"
                  title="Auto 3D Zooms enabled"
                >
                  <TbZoomScan className="w-2.5 h-2.5" /> FX
                </span>
              )}
            </span>
          </Button>
        )}

        {/* Save Project Button (Icon only) */}
        {onSaveProject && (
          <Button
            variant={isSavedFeedback ? "active" : "secondary"}
            size="icon-sm"
            onClick={onSaveProject}
            disabled={!isReady}
            title={isSavedFeedback ? "Project saved successfully!" : "Save project to local offline storage (Ctrl+S)"}
            className={isSavedFeedback ? "border-emerald-500/50 text-emerald-500 bg-emerald-500/10" : ""}
          >
            {isSavedFeedback ? (
              <Check className="w-4 h-4 text-emerald-500 animate-in zoom-in-75 duration-200" />
            ) : (
              <Save className="w-4 h-4" />
            )}
          </Button>
        )}

        {/* Export Video Button */}
        <Button
          variant="primary"
          size="sm"
          onClick={onOpenExport}
          disabled={!isReady}
          leftIcon={<Download className="w-3.5 h-3.5" />}
          title="Export Video (MP4 / WebM)"
        >
          <span>Export video</span>
        </Button>
      </div>
    </header>
  );
}

export const EditorHeader = memo(EditorHeaderBase);
