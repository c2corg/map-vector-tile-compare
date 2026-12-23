/**
 * Restores the in-memory files of a saved config: local tiles from their stored handles
 * (Chromium) and local styles from their stored contents. What can't be restored is left for
 * the drawer's "pick again" card; the other side loads at once.
 */
import type { CompareConfig, LocalFileRef, SideId } from '../config/types'
import { sideKey, SIDES } from '../config/types'
import type { SideFiles } from '../map/side'
import { fileMismatch, reopenHandle, refOf, type PickedFile, type PickKind } from './files'
import { getHandle, getStyleText, putHandle, putStyleText } from './store'

export interface RestoreResult {
  files: Record<SideId, SideFiles>
  /** sides whose stored handle needs a click to be re-permitted */
  needsPermission: SideId[]
  /** sides still missing a local file */
  missing: SideId[]
  /** re-opened files that differ from the saved reference */
  mismatches: { side: SideId; what: string[] }[]
}

async function reopen(ref: LocalFileRef, interactive: boolean) {
  if (!ref.handleKey) return { missing: true as const }
  return reopenHandle(await getHandle(ref.handleKey), interactive)
}

export async function restoreFiles(config: CompareConfig, interactive: boolean): Promise<RestoreResult> {
  const out: RestoreResult = { files: { A: {}, B: {} }, needsPermission: [], missing: [], mismatches: [] }
  await Promise.all(
    SIDES.map(async (side) => {
      const s = config[sideKey(side)]
      if (s.tiles.kind === 'file') {
        const r = await reopen(s.tiles.file, interactive)
        if ('file' in r) {
          out.files[side].tiles = r.file
          const what = fileMismatch(s.tiles.file, r.file)
          if (what.length) out.mismatches.push({ side, what })
        } else if ('needsPermission' in r) out.needsPermission.push(side)
        else out.missing.push(side)
      }
      if (s.style.kind === 'file') {
        const text = s.style.file.contentKey ? await getStyleText(s.style.file.contentKey) : undefined
        if (text !== undefined) out.files[side].styleText = text
        else {
          const r = await reopen(s.style.file, interactive)
          if ('file' in r) out.files[side].styleText = await r.file.text()
          else if (!out.missing.includes(side)) out.missing.push(side)
        }
      }
    }),
  )
  return out
}

/** Stores what is needed to re-open a picked file later and returns its reference. */
export async function rememberPicked(kind: PickKind, picked: PickedFile): Promise<LocalFileRef> {
  const ref = refOf(picked.file)
  try {
    if (picked.handle) ref.handleKey = await putHandle(picked.handle)
    if (kind === 'style') {
      const key = await putStyleText(await picked.file.text())
      if (key) ref.contentKey = key
    }
  } catch {
    // storage failure: the file still works for this session
  }
  return ref
}
