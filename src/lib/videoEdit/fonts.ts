// Fonts for text layers: the ones installed on the user's device plus font files they load.

interface LocalFontData {
  family: string;
}
type FontWindow = Window & { queryLocalFonts?: () => Promise<LocalFontData[]> };

let version = 0;
let listening = false;
const listeners = new Set<() => void>();

const bump = () => {
  version++;
  listeners.forEach((l) => l());
};

/** Changes whenever a font finishes loading, so cached text is measured and drawn again. */
export const getFontsVersion = () => version;

export function subscribeFonts(listener: () => void): () => void {
  if (!listening) {
    listening = true;
    document.fonts.addEventListener("loadingdone", bump);
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

// Checked one by one where the browser cannot list installed fonts.
const COMMON_FONTS = [
  "Arial", "Arial Black", "Avenir Next", "Bahnschrift", "Calibri", "Cambria", "Candara", "Comic Sans MS", "Consolas",
  "Constantia", "Corbel", "Courier New", "DaunPenh", "DejaVu Sans", "Didot", "Franklin Gothic Medium", "Futura", "Gabriola",
  "Georgia", "Gill Sans", "Helvetica Neue", "Impact", "Ink Free", "Khmer MN", "Khmer OS", "Khmer OS Battambang",
  "Khmer OS Muol Light", "Khmer OS Siemreap", "Khmer Sangam MN", "Khmer UI", "Leelawadee UI", "Liberation Sans",
  "Lucida Console", "Menlo", "MoolBoran", "Noto Sans", "Noto Sans Khmer", "Optima", "Palatino Linotype", "Roboto", "Segoe Print",
  "Segoe Script", "Segoe UI", "Sitka Text", "Sylfaen", "Tahoma", "Times New Roman", "Trebuchet MS", "Ubuntu", "Verdana",
];

// Shipped with the app (globals.css), so they look the same on every device.
const BUNDLED_FONTS = ["Google Sans", "Kantumruy Pro"];

const loadedFonts = new Map<string, Blob>();

const sorted = (names: Iterable<string>) => Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));

function isInstalled(family: string, ctx: CanvasRenderingContext2D): boolean {
  const sample = "mmMWli10@ កខគ";
  return ["monospace", "serif"].some((base) => {
    ctx.font = `64px ${base}`;
    const plain = ctx.measureText(sample).width;
    ctx.font = `64px "${family}", ${base}`;
    return ctx.measureText(sample).width !== plain;
  });
}

/** Common fonts that are present on this device. Needs no permission. */
export function detectCommonFonts(): string[] {
  const ctx = document.createElement("canvas").getContext("2d")!;
  return COMMON_FONTS.filter((f) => isInstalled(f, ctx));
}

export const canListDeviceFonts = () => typeof (window as FontWindow).queryLocalFonts === "function";

/** Every font family installed on the device. The browser asks the user for permission. */
export async function listDeviceFonts(): Promise<string[]> {
  const fonts = await (window as FontWindow).queryLocalFonts!();
  // An empty list is how a refused permission is reported.
  if (!fonts.length) throw new Error("Font access was not allowed.");
  return sorted(fonts.map((f) => f.family));
}

/** Fonts that work without being installed: loaded from files or shipped with the app. */
export const getLoadedFonts = () => [...Array.from(loadedFonts.keys()), ...BUNDLED_FONTS];

/** The file behind a font loaded with loadFontFile, so it can be saved with the edit. */
export const getFontFile = (family: string) => loadedFonts.get(family);

/** Loads a .ttf / .otf / .woff file from the device and returns its family name. */
export async function loadFontFile(file: File): Promise<string> {
  const family = file.name.replace(/\.[^/.]+$/, "").replace(/["\\,]/g, " ").trim() || "Custom font";
  await registerFont(family, file);
  return family;
}

export async function registerFont(family: string, file: Blob): Promise<void> {
  const face = new FontFace(family, await file.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  loadedFonts.set(family, file);
  bump();
}
