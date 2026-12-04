import { ClickEvent, CursorPoint } from "@/types/editor";
import { clusterNearbyClicks } from "@/utils/clickClusterer";

export interface AutoEffectOptions {
  defaultZoomScale?: number;
  duration: number;
  cursorTrail?: CursorPoint[];
  recordedClicks?: ClickEvent[];
  tryAi?: boolean;
}

export interface AutoEffectResult {
  events: ClickEvent[];
  isAiGenerated: boolean;
  count: number;
  message: string;
}

/**
 * Analyzes cursor trail to find points where user paused or hovered,
 * indicating areas of focal attention.
 */
function findCursorAttentionPoints(trail: CursorPoint[], maxPoints: number = 6): { timestamp: number; x: number; y: number }[] {
  if (!trail || trail.length < 10) return [];

  const attentionPoints: { timestamp: number; x: number; y: number }[] = [];
  const windowSize = 5;

  for (let i = windowSize; i < trail.length - windowSize; i += windowSize) {
    const p1 = trail[i - windowSize];
    const p2 = trail[i];
    const dt = p2.timestamp - p1.timestamp;
    if (dt <= 0.05) continue;

    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const speed = dist / dt;

    // Slower movement indicates hovering/reading/interacting
    if (speed < 0.25 && p2.timestamp > 1.0) {
      const alreadyHasNear = attentionPoints.some(
        (ap) => Math.abs(ap.timestamp - p2.timestamp) < 3.0 || Math.hypot(ap.x - p2.x, ap.y - p2.y) < 0.15
      );
      if (!alreadyHasNear) {
        attentionPoints.push({
          timestamp: Math.round(p2.timestamp * 100) / 100,
          x: Math.max(0.1, Math.min(0.9, Math.round(p2.x * 1000) / 1000)),
          y: Math.max(0.1, Math.min(0.9, Math.round(p2.y * 1000) / 1000)),
        });
      }
    }

    if (attentionPoints.length >= maxPoints) break;
  }

  return attentionPoints;
}

/**
 * Algorithmic smart generator that creates cinematic 3D zoom keyframes
 * dynamically distributed across the video recording timeline.
 */
export function generateSmartAutoEffects({
  duration,
  cursorTrail = [],
  recordedClicks = [],
  defaultZoomScale = 2.2,
}: Omit<AutoEffectOptions, "tryAi">): ClickEvent[] {
  const safeDuration = Math.max(2.0, duration);
  const zoomIn = 0.85;
  const hold = 1.6;
  const zoomOut = 0.85;
  const singleEventSpan = zoomIn + hold + zoomOut; // ~3.3s total cycle

  // 1. If we have multiple real clicks recorded (e.g. >= 3), cluster and use them
  if (recordedClicks && recordedClicks.length >= 3) {
    const clustered = clusterNearbyClicks(recordedClicks, 0.8, defaultZoomScale, cursorTrail);
    if (clustered.length >= 2) {
      return clustered;
    }
  }

  // 2. Look for cursor dwell/attention points from trajectory
  const attentionPoints = findCursorAttentionPoints(cursorTrail);

  // 3. Determine optimal keyframe count based on duration
  let targetCount = 3;
  if (safeDuration < 6) {
    targetCount = 1;
  } else if (safeDuration < 12) {
    targetCount = 2;
  } else if (safeDuration < 20) {
    targetCount = 3;
  } else if (safeDuration < 35) {
    targetCount = 4;
  } else if (safeDuration < 60) {
    targetCount = 6;
  } else {
    targetCount = Math.min(10, Math.floor(safeDuration / 8));
  }

  // Preset cinematic focal choreography coordinates
  const choreography = [
    { x: 0.50, y: 0.45, label: "Center Action Focus", zoomDelta: 0 },
    { x: 0.28, y: 0.35, label: "Top-Left Ribbon Focus", zoomDelta: 0.2 },
    { x: 0.72, y: 0.42, label: "Right Detail Panel Focus", zoomDelta: 0.1 },
    { x: 0.50, y: 0.68, label: "Bottom Controls Focus", zoomDelta: -0.1 },
    { x: 0.35, y: 0.50, label: "Content Deep Dolly", zoomDelta: 0.25 },
    { x: 0.65, y: 0.32, label: "Action Inspection Focus", zoomDelta: 0.05 },
    { x: 0.45, y: 0.40, label: "Overview Stage Push", zoomDelta: 0.15 },
  ];

  const generatedEvents: ClickEvent[] = [];
  const startOffset = Math.min(2.0, safeDuration * 0.2);
  const endBuffer = Math.min(2.0, safeDuration * 0.1);
  const usableSpan = Math.max(1.0, safeDuration - startOffset - endBuffer);
  const step = usableSpan / Math.max(1, targetCount);

  for (let i = 0; i < targetCount; i++) {
    const rawTime = startOffset + i * step;
    const timestamp = Number(Math.min(safeDuration - singleEventSpan * 0.5, Math.max(0.5, rawTime)).toFixed(2));

    // Try to match with an attention point near this timestamp
    const matchingAttention = attentionPoints.find(
      (ap) => Math.abs(ap.timestamp - timestamp) < step * 0.6
    );

    const preset = choreography[i % choreography.length];
    const targetX = matchingAttention ? matchingAttention.x : preset.x;
    const targetY = matchingAttention ? matchingAttention.y : preset.y;
    const targetLabel = matchingAttention
      ? `Attention Focus (${Math.round(targetX * 100)}%, ${Math.round(targetY * 100)}%)`
      : preset.label;
    const zoomVal = Math.round((defaultZoomScale + preset.zoomDelta) * 10) / 10;

    generatedEvents.push({
      id: `auto-fx-${Date.now()}-${i + 1}`,
      timestamp,
      x: targetX,
      y: targetY,
      zoom: Math.max(1.5, Math.min(3.5, zoomVal)),
      zoomInDuration: zoomIn,
      holdDuration: hold,
      zoomOutDuration: zoomOut,
      label: targetLabel,
      enabled: true,
      framingStyle: "focus-click",
    });
  }

  // Full on-screen span of a zoom (in + hold + out), plus a small gap
  const spanOf = (ev: ClickEvent) =>
    (ev.zoomInDuration ?? zoomIn) + (ev.holdDuration ?? hold) + (ev.zoomOutDuration ?? zoomOut);
  const overlaps = (a: ClickEvent, b: ClickEvent) =>
    a.timestamp < b.timestamp + spanOf(b) + 0.15 && b.timestamp < a.timestamp + spanOf(a) + 0.15;

  // Real recorded clicks take priority; synthetic zooms only fill the gaps between them.
  // (Previously anything >= 2s apart was kept, but each zoom lasts ~3.3s, so they overlapped.)
  const accepted: ClickEvent[] = (recordedClicks || []).map((realClick) => ({
    ...realClick,
    zoom: realClick.zoom || defaultZoomScale,
    zoomInDuration: realClick.zoomInDuration || zoomIn,
    holdDuration: realClick.holdDuration || hold,
    zoomOutDuration: realClick.zoomOutDuration || zoomOut,
  }));

  for (const ev of generatedEvents) {
    if (!accepted.some((a) => overlaps(a, ev))) {
      accepted.push(ev);
    }
  }

  accepted.sort((a, b) => a.timestamp - b.timestamp);
  return accepted;
}

/**
 * High-level auto effect handler: runs the local smart choreography engine.
 *
 * Note: this used to send a prompt to the configured AI provider, wait up to 4.5s,
 * ignore the reply and return the same local result labelled "AI". That replaced the
 * timeline while the user might already be editing it, so the round-trip was removed.
 * `tryAi` is accepted for API compatibility and currently ignored.
 */
export async function generateAutoEffects(
  options: AutoEffectOptions
): Promise<AutoEffectResult> {
  const events = generateSmartAutoEffects(options);
  return {
    events,
    isAiGenerated: false,
    count: events.length,
    message: `✨ Auto-Effects Applied: ${events.length} dynamic 3D zoom keyframes generated across recording!`,
  };
}
