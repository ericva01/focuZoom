/** Joins the sound of several streams (microphone, computer sound) into one track. */
export function mixAudio(streams: (MediaStream | null)[]): { track: MediaStreamTrack | null; close: () => void } {
  const withSound = streams.filter((s): s is MediaStream => !!s && s.getAudioTracks().length > 0);
  if (withSound.length === 0) return { track: null, close: () => {} };
  // A single source needs no mixing, so it cannot be silenced by a suspended audio context.
  if (withSound.length === 1) return { track: withSound[0].getAudioTracks()[0], close: () => {} };

  const ctx = new AudioContext();
  const out = ctx.createMediaStreamDestination();
  withSound.forEach((s) => ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(out));
  ctx.resume().catch(() => {});
  return { track: out.stream.getAudioTracks()[0], close: () => void ctx.close().catch(() => {}) };
}

interface ElementAudio {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
}
// The browser allows only one source node per element, so it is kept and reused.
const elementAudio = new WeakMap<HTMLMediaElement, ElementAudio>();

/**
 * Sends a player's sound to a recordable track instead of the speakers.
 * The element's own mute state still applies. `release` gives the sound back to the speakers.
 */
export function captureElementAudio(el: HTMLMediaElement): { track: MediaStreamTrack; release: () => void } {
  let audio = elementAudio.get(el);
  if (!audio) {
    const ctx = new AudioContext();
    audio = { ctx, source: ctx.createMediaElementSource(el) };
    elementAudio.set(el, audio);
  }
  const { ctx, source } = audio;
  const out = ctx.createMediaStreamDestination();
  source.disconnect();
  source.connect(out);
  ctx.resume().catch(() => {});
  return {
    track: out.stream.getAudioTracks()[0],
    release: () => {
      source.disconnect();
      source.connect(ctx.destination);
    },
  };
}
