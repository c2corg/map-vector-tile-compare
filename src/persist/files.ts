/**
 * Local file picking (design §5). Chromium: File System Access API (`showOpenFilePicker`), whose
 * handles can be stored in IndexedDB and re-permitted later. Other browsers: a hidden
 * `<input type=file>`; re-opening then asks to pick the file again.
 */
import type { LocalFileRef } from '../config/types'

export interface PickedFile {
  file: File
  handle?: FileSystemFileHandle
}

export type PickKind = 'tiles' | 'style'

const ACCEPT: Record<PickKind, { description: string; accept: Record<string, string[]>; input: string }> = {
  tiles: { description: 'PMTiles', accept: { 'application/octet-stream': ['.pmtiles'] }, input: '.pmtiles' },
  style: { description: 'MapLibre style', accept: { 'application/json': ['.json'] }, input: 'application/json,.json' },
}

export function inputAccept(kind: PickKind): string {
  return ACCEPT[kind].input
}

interface FsaWindow {
  showOpenFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle[]>
}

export function hasFileSystemAccess(): boolean {
  return typeof (window as unknown as FsaWindow).showOpenFilePicker === 'function'
}

/** Opens the FSA picker; returns undefined when the user cancels. Only call if hasFileSystemAccess(). */
export async function pickWithFsa(kind: PickKind): Promise<PickedFile | undefined> {
  const w = window as unknown as FsaWindow
  try {
    const [handle] = await w.showOpenFilePicker!({
      types: [{ description: ACCEPT[kind].description, accept: ACCEPT[kind].accept }],
      excludeAcceptAllOption: false,
      multiple: false,
    })
    if (!handle) return undefined
    return { file: await handle.getFile(), handle }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return undefined
    throw e
  }
}

export function refOf(file: File): LocalFileRef {
  return { name: file.name, size: file.size, lastModified: file.lastModified }
}

/** Compares a re-picked file with the saved reference; returns what differs (empty = same). */
export function fileMismatch(ref: LocalFileRef, file: File): ('name' | 'size' | 'date')[] {
  const out: ('name' | 'size' | 'date')[] = []
  if (ref.name !== file.name) out.push('name')
  if (ref.size && ref.size !== file.size) out.push('size')
  if (ref.lastModified && ref.lastModified !== file.lastModified) out.push('date')
  return out
}

/** The permission part of the File System Access API (not in every TS DOM lib yet). */
interface PermissionedHandle {
  queryPermission?: (d: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (d: { mode: 'read' }) => Promise<PermissionState>
  getFile(): Promise<File>
}

export type RestoreOutcome = { file: File } | { needsPermission: true } | { missing: true }

/**
 * Re-opens a stored handle (design §5): granted → read; `prompt` → requestPermission() when
 * `interactive` (the click on a recent/preset is the user gesture), otherwise report it.
 * Denied or gone (NotFoundError) → missing: the drawer shows the "pick again" card.
 */
export async function reopenHandle(handle: unknown, interactive: boolean): Promise<RestoreOutcome> {
  const h = handle as PermissionedHandle | undefined
  if (!h || typeof h.getFile !== 'function') return { missing: true }
  try {
    let perm: PermissionState = h.queryPermission ? await h.queryPermission({ mode: 'read' }) : 'granted'
    if (perm === 'prompt') {
      if (!interactive || !h.requestPermission) return { needsPermission: true }
      perm = await h.requestPermission({ mode: 'read' })
    }
    if (perm !== 'granted') return { missing: true }
    return { file: await h.getFile() }
  } catch {
    return { missing: true }
  }
}
