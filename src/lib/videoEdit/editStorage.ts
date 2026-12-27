// Saves video edits on this device, together with the files they use.

import { EditProject, MediaItem } from "@/types/videoEdit";

const DB_NAME = "fucuflow_video_edits";
const EDITS = "edits";
const FILES = "files";

export interface EditSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  duration: number;
  clipCount: number;
  thumbnail?: string;
}

export interface SavedEdit extends EditSummary {
  /** File addresses (`src`) only work until the page closes, so they are saved empty. */
  project: EditProject;
  media: MediaItem[];
}

/** One row per file, keyed "<edit id>/<name>" so all files of an edit sit together. */
interface FileRow {
  id: string;
  name: string; // media id, or font family
  kind: "media" | "font";
  blob: Blob;
}

const filesOf = (editId: string) => IDBKeyRange.bound(`${editId}/`, `${editId}/\uffff`);

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(EDITS, { keyPath: "id" });
      req.result.createObjectStore(FILES, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs one all-or-nothing transaction and closes the database after it. */
async function transact<T>(mode: IDBTransactionMode, work: (edits: IDBObjectStore, files: IDBObjectStore) => () => T): Promise<T> {
  const db = await openDB();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction([EDITS, FILES], mode);
      const result = work(tx.objectStore(EDITS), tx.objectStore(FILES));
      tx.oncomplete = () => resolve(result());
      tx.onabort = () => reject(tx.error ?? new Error("Saving was interrupted."));
    });
  } finally {
    db.close();
  }
}

function withSources(project: EditProject, src: (mediaId: string) => string): EditProject {
  const fix = <C extends { mediaId: string; src: string }>(c: C): C => ({ ...c, src: src(c.mediaId) });
  return {
    ...project,
    clips: project.clips.map(fix),
    overlays: project.overlays.map((t) => ({ ...t, clips: t.clips.map(fix) })),
    tracks: project.tracks.map((t) => ({ ...t, clips: t.clips.map(fix) })),
  };
}

/** Saves an edit. `media` and `fonts` hold only the files that are not stored yet. */
export async function saveEdit(edit: SavedEdit, media: Map<string, Blob>, fonts: Map<string, Blob>): Promise<void> {
  await transact("readwrite", (edits, files) => {
    edits.put({ ...edit, project: withSources(edit.project, () => ""), media: edit.media.map((m) => ({ ...m, src: "" })) });
    media.forEach((blob, name) => files.put({ id: `${edit.id}/${name}`, name, kind: "media", blob } satisfies FileRow));
    fonts.forEach((blob, name) => files.put({ id: `${edit.id}/font/${name}`, name, kind: "font", blob } satisfies FileRow));
    return () => {};
  });
}

/** Opens an edit with working file addresses, plus the font files it needs. */
export async function loadEdit(id: string): Promise<{ edit: SavedEdit; fonts: Map<string, Blob> } | null> {
  const { edit, rows } = await transact("readonly", (edits, files) => {
    const edit = edits.get(id) as IDBRequest<SavedEdit | undefined>;
    const rows = files.getAll(filesOf(id)) as IDBRequest<FileRow[]>;
    return () => ({ edit: edit.result, rows: rows.result });
  });
  if (!edit) return null;
  const urls = new Map(rows.filter((r) => r.kind === "media").map((r) => [r.name, URL.createObjectURL(r.blob)]));
  const src = (mediaId: string) => urls.get(mediaId) ?? "";
  return {
    edit: { ...edit, project: withSources(edit.project, src), media: edit.media.map((m) => ({ ...m, src: src(m.id) })) },
    fonts: new Map(rows.filter((r) => r.kind === "font").map((r) => [r.name, r.blob])),
  };
}

export async function listEdits(): Promise<SavedEdit[]> {
  return transact("readonly", (edits) => {
    const all = edits.getAll() as IDBRequest<SavedEdit[]>;
    return () => all.result;
  });
}

export async function deleteEdit(id: string): Promise<void> {
  await transact("readwrite", (edits, files) => {
    edits.delete(id);
    files.delete(filesOf(id));
    return () => {};
  });
}
