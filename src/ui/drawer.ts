/**
 * Config drawer (D12): slides down under the bar, one column per side. Non-modal dialog:
 * focus moves into it, Esc closes it and returns focus to the chip that opened it.
 * Edits go to a draft; nothing is applied (or written to the URL) before Apply.
 */
import { checkUrl, ConfigError } from '../config/parse'
import type { CompareConfig, LocalFileRef, SideConfig, SideId, StyleConfig, TileSourceConfig } from '../config/types'
import { sideKey } from '../config/types'
import { t } from '../i18n'
import type { SideFiles, SideState } from '../map/side'
import {
  fileMismatch,
  hasFileSystemAccess,
  inputAccept,
  pickWithFsa,
  refOf,
  type PickedFile,
  type PickKind,
} from '../persist/files'
import { messageOf, UserError } from '../sources/errors'
import { describeTiles } from '../sources/resolve-tiles'
import { listExamples, type ExampleInfo } from '../style/examples'
import { resolveAutoSource } from '../style/swap'
import { byId, clear, formatBytes, h } from './dom'

export interface DrawerHost {
  config: CompareConfig
  sides: Record<SideId, SideState>
  files: Record<SideId, SideFiles>
  applySide(side: SideId, cfg: SideConfig, files: SideFiles, opts?: { force?: boolean }): Promise<void>
  applyBoth(cfg: Record<SideId, SideConfig>, files: Record<SideId, SideFiles>): Promise<void>
  swap(): void
  copyAtoB(): void
  /** stores a picked file (handle in IDB on Chromium, style text) and returns its reference */
  rememberFile(side: SideId, kind: PickKind, picked: PickedFile): Promise<LocalFileRef>
  /** re-reads a local style from its stored handle */
  reloadStyleFromDisk?(side: SideId): Promise<void>
  /** asks again for permission on stored file handles (Chromium), then applies the side */
  repermit?(side: SideId): Promise<void>
}

type Draft = Record<SideId, SideConfig>

export class Drawer {
  private el = byId('drawer')
  private draft!: Draft
  private draftFiles!: Record<SideId, SideFiles>
  private inlineErrors: Partial<Record<SideId, string>> = {}
  private mismatch: Partial<Record<SideId, string>> = {}
  private examples: ExampleInfo[] = []
  private returnFocus?: HTMLElement

  constructor(private host: DrawerHost) {
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        this.close()
      }
    })
    void listExamples().then((ex) => {
      this.examples = ex
      if (this.isOpen) this.render()
    })
  }

  get isOpen(): boolean {
    return !this.el.hidden
  }

  /** Opens the drawer (focus on `side`'s column). */
  open(side: SideId = 'A', returnFocus?: HTMLElement): void {
    this.returnFocus = returnFocus ?? (document.activeElement as HTMLElement | undefined)
    this.draft = structuredClone({ A: this.host.config.a, B: this.host.config.b })
    this.draftFiles = { A: { ...this.host.files.A }, B: { ...this.host.files.B } }
    this.inlineErrors = {}
    this.mismatch = {}
    this.el.hidden = false
    this.render()
    const first = this.el.querySelector<HTMLElement>(`[data-side="${side}"] input:checked, [data-side="${side}"] input`)
    first?.focus()
  }

  close(): void {
    if (!this.isOpen) return
    this.el.hidden = true
    this.returnFocus?.focus()
  }

  toggle(side: SideId, from?: HTMLElement): void {
    if (this.isOpen) this.close()
    else this.open(side, from)
  }

  /** Re-renders after an apply (detected info, warnings) when open. */
  refresh(): void {
    if (this.isOpen) this.render()
  }

  /** Re-syncs the draft with the applied config (after swap, B = A, preset load). */
  resync(): void {
    if (!this.isOpen) return
    this.draft = structuredClone({ A: this.host.config.a, B: this.host.config.b })
    this.draftFiles = { A: { ...this.host.files.A }, B: { ...this.host.files.B } }
    this.render()
  }

  render(): void {
    clear(this.el)
    const global = h(
      'div',
      { class: 'drawer-global' },
      h(
        'button',
        { type: 'button', id: 'apply-both', on: { click: () => void this.applyBoth() } },
        t('drawer.applyBoth'),
      ),
      h(
        'button',
        { type: 'button', id: 'drawer-swap', on: { click: () => this.host.swap() } },
        '⇄ ' + t('drawer.swap'),
      ),
      h(
        'button',
        { type: 'button', id: 'drawer-copy', on: { click: () => this.host.copyAtoB() } },
        '⧉ ' + t('drawer.copyAtoB'),
      ),
      h('button', { type: 'button', id: 'drawer-close', on: { click: () => this.close() } }, '✕ ' + t('common.close')),
    )
    this.el.appendChild(h('div', { class: 'drawer-cols' }, this.column('A'), this.column('B'), global))
  }

  private column(side: SideId): HTMLElement {
    const k = sideKey(side)
    const cfg = this.draft[side]
    const state = this.host.sides[side]
    const col = h('fieldset', { class: 'side-col', dataset: { side } }, h('legend', null, t('drawer.side', { side })))
    this.setupDrop(col, side)

    // ---- Tiles
    const tilesKind = cfg.tiles.kind
    const radio = (name: string, value: string, checked: boolean, label: string, onChange: () => void) =>
      h(
        'label',
        null,
        h('input', { type: 'radio', name, value, checked, id: `${name}-${value}`, on: { change: onChange } }),
        ' ' + label + ' ',
      )
    const setTiles = (tiles: TileSourceConfig) => {
      cfg.tiles = tiles
      if (tiles.kind === 'none') cfg.replace = { mode: 'none' }
      else if (cfg.replace.mode === 'none' && cfg.style.kind !== 'generic') cfg.replace = { mode: 'auto' }
      this.render()
    }
    const tilesField = h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, t('drawer.tiles')),
      radio(`${k}-tiles`, 'url', tilesKind === 'url', t('drawer.tiles.url'), () => setTiles({ kind: 'url', url: '' })),
      radio(`${k}-tiles`, 'file', tilesKind === 'file', t('drawer.tiles.file'), () =>
        setTiles(
          this.draftFiles[side].tiles
            ? { kind: 'file', file: refOf(this.draftFiles[side].tiles!) }
            : { kind: 'file', file: { name: '', size: 0, lastModified: 0 } },
        ),
      ),
      radio(`${k}-tiles`, 'none', tilesKind === 'none', t('drawer.tiles.none'), () => setTiles({ kind: 'none' })),
    )
    if (cfg.tiles.kind === 'url') {
      const tiles = cfg.tiles
      const input = h('input', {
        type: 'url',
        id: `${k}-tiles-url-input`,
        value: tiles.url,
        placeholder: t('drawer.tilesUrlPlaceholder'),
        spellcheck: false,
        'aria-label': `${t('drawer.tiles')} ${side} URL`,
      })
      input.addEventListener('input', () => {
        tiles.url = input.value
      })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void this.applySide(side)
      })
      tilesField.appendChild(input)
      const fmt = h('select', { id: `${k}-tiles-format`, 'aria-label': t('drawer.format') })
      for (const v of ['', 'pmtiles', 'tilejson', 'xyz'])
        fmt.appendChild(h('option', { value: v, selected: (tiles.format ?? '') === v }, v || t('drawer.format.auto')))
      fmt.addEventListener('change', () => {
        if (fmt.value) tiles.format = fmt.value as 'pmtiles' | 'tilejson' | 'xyz'
        else delete tiles.format
      })
      const enc = h('select', { id: `${k}-tiles-enc`, 'aria-label': t('drawer.encoding') })
      for (const v of ['', 'mvt', 'mlt'])
        enc.appendChild(
          h(
            'option',
            { value: v, selected: (tiles.encoding ?? '') === v },
            v ? v.toUpperCase() : t('drawer.format.auto'),
          ),
        )
      enc.addEventListener('change', () => {
        if (enc.value) tiles.encoding = enc.value as 'mvt' | 'mlt'
        else delete tiles.encoding
      })
      tilesField.appendChild(
        h('div', { class: 'sub' }, t('drawer.format') + ' ', fmt, ' ' + t('drawer.encoding') + ' ', enc),
      )
    } else if (cfg.tiles.kind === 'file') {
      tilesField.appendChild(this.fileRow(side, 'tiles', cfg.tiles.file.name ? cfg.tiles.file : undefined))
    }
    if (state.info && state.status === 'ok') {
      tilesField.appendChild(
        h('div', { class: 'detected', id: `${k}-detected` }, t('drawer.detected', { what: describeTiles(state.info) })),
      )
    }
    col.appendChild(tilesField)

    // ---- Style
    const sk = cfg.style.kind
    const setStyle = (style: StyleConfig) => {
      cfg.style = style
      if (style.kind !== 'generic' && cfg.tiles.kind !== 'none' && cfg.replace.mode === 'none')
        cfg.replace = { mode: 'auto' }
      this.render()
    }
    const styleField = h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, t('drawer.style')),
      radio(`${k}-style`, 'generic', sk === 'generic', t('drawer.style.generic'), () => setStyle({ kind: 'generic' })),
      radio(`${k}-style`, 'example', sk === 'example', t('drawer.style.example'), () =>
        setStyle({ kind: 'example', id: this.examples[0]?.id ?? 'cartes-app-outdoors' }),
      ),
      radio(`${k}-style`, 'url', sk === 'url', t('drawer.style.url'), () => setStyle({ kind: 'url', url: '' })),
      radio(`${k}-style`, 'file', sk === 'file', t('drawer.style.file'), () =>
        setStyle({ kind: 'file', file: { name: '', size: 0, lastModified: 0 } }),
      ),
    )
    if (cfg.style.kind === 'example') {
      const style = cfg.style
      const sel = h('select', { id: `${k}-style-example`, 'aria-label': t('drawer.style.example') })
      const examples = this.examples.length ? this.examples : [{ id: style.id, name: style.id }]
      for (const ex of examples) sel.appendChild(h('option', { value: ex.id, selected: ex.id === style.id }, ex.name))
      sel.addEventListener('change', () => {
        style.id = sel.value
      })
      styleField.appendChild(h('div', { class: 'sub' }, sel))
    } else if (cfg.style.kind === 'url') {
      const style = cfg.style
      const input = h('input', {
        type: 'url',
        id: `${k}-style-url-input`,
        value: style.url,
        placeholder: t('drawer.styleUrlPlaceholder'),
        spellcheck: false,
        'aria-label': `${t('drawer.style')} ${side} URL`,
      })
      input.addEventListener('input', () => {
        style.url = input.value
      })
      styleField.appendChild(input)
    } else if (cfg.style.kind === 'file') {
      styleField.appendChild(this.fileRow(side, 'style', cfg.style.file.name ? cfg.style.file : undefined))
    }
    col.appendChild(styleField)

    // ---- Replace source
    if (cfg.style.kind !== 'generic') {
      const sel = h('select', { id: `${k}-replace`, disabled: cfg.tiles.kind === 'none' })
      const auto = state.rawStyle ? resolveAutoSource(state.rawStyle) : undefined
      sel.appendChild(
        h(
          'option',
          { value: '__auto', selected: cfg.replace.mode === 'auto' },
          auto ? t('drawer.replace.autoResolved', { id: auto }) : t('drawer.replace.auto'),
        ),
      )
      sel.appendChild(h('option', { value: '__none', selected: cfg.replace.mode === 'none' }, t('drawer.replace.none')))
      const ids = new Set<string>()
      for (const vs of state.vectorSources) {
        ids.add(vs.id)
        sel.appendChild(
          h(
            'option',
            { value: vs.id, selected: cfg.replace.mode === 'source' && cfg.replace.sourceId === vs.id },
            `${vs.id} (${vs.host})`,
          ),
        )
      }
      if (cfg.replace.mode === 'source' && !ids.has(cfg.replace.sourceId)) {
        sel.appendChild(h('option', { value: cfg.replace.sourceId, selected: true }, cfg.replace.sourceId))
      }
      sel.addEventListener('change', () => {
        cfg.replace =
          sel.value === '__auto'
            ? { mode: 'auto' }
            : sel.value === '__none'
              ? { mode: 'none' }
              : { mode: 'source', sourceId: sel.value }
        this.render()
      })
      const field = h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', htmlFor: `${k}-replace` }, t('drawer.replace')),
        ' ',
        sel,
      )
      if (cfg.replace.mode === 'none' && cfg.tiles.kind !== 'none')
        field.appendChild(h('div', { class: 'detected' }, t('drawer.tilesIgnored')))
      col.appendChild(field)
    }

    // ---- Label
    const label = h('input', {
      type: 'text',
      id: `${k}-label`,
      value: cfg.label ?? '',
      placeholder: t('drawer.label'),
      'aria-label': t('drawer.label'),
    })
    label.addEventListener('input', () => {
      if (label.value.trim()) cfg.label = label.value.trim()
      else delete cfg.label
    })
    col.appendChild(h('div', { class: 'field' }, label))

    // ---- Messages
    const msgs = h('ul', { class: 'messages', id: `${k}-messages` })
    const inline = this.inlineErrors[side]
    if (inline) msgs.appendChild(h('li', { class: 'msg-error' }, inline))
    if (this.mismatch[side]) msgs.appendChild(h('li', { class: 'msg-warn' }, this.mismatch[side]))
    if (!inline && state.status === 'error' && state.error)
      msgs.appendChild(h('li', { class: 'msg-error' }, messageOf(state.error)))
    for (const w of state.warnings) msgs.appendChild(h('li', { class: `msg-${w.level}` }, t(w.key, w.vars)))
    if (msgs.childElementCount) col.appendChild(msgs)

    const actions = h('div', { class: 'side-actions' })
    if (state.status === 'error' && state.error instanceof UserError && state.error.extra === 'can-force') {
      actions.appendChild(
        h(
          'button',
          { type: 'button', id: `${k}-load-anyway`, on: { click: () => void this.applySide(side, true) } },
          t('drawer.loadAnyway'),
        ),
      )
    }
    actions.appendChild(
      h(
        'button',
        { type: 'button', id: `${k}-apply`, class: 'primary', on: { click: () => void this.applySide(side) } },
        t('drawer.apply', { side }),
      ),
    )
    col.appendChild(actions)
    return col
  }

  /** "Choose file…" button + hidden input + file info (or the "pick again" card). */
  private fileRow(side: SideId, kind: PickKind, ref?: LocalFileRef): HTMLElement {
    const k = sideKey(side)
    const current = kind === 'tiles' ? this.draftFiles[side].tiles : this.draftFiles[side].style
    const hasContent = kind === 'style' && this.draftFiles[side].styleText !== undefined
    const input = h('input', { type: 'file', id: `${k}-${kind}-file-input`, accept: inputAccept(kind), hidden: true })
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (file) void this.filePicked(side, kind, { file })
    })
    const btn = h('button', { type: 'button', id: `${k}-${kind}-file-btn` }, t('drawer.chooseFile'))
    btn.addEventListener('click', async () => {
      if (hasFileSystemAccess()) {
        try {
          const picked = await pickWithFsa(kind)
          if (picked) await this.filePicked(side, kind, picked)
        } catch (e) {
          this.inlineErrors[side] = messageOf(e)
          this.render()
        }
      } else input.click()
    })
    const row = h('div', { class: 'sub file-row' }, btn, input, ' ')
    if (current || hasContent) {
      row.appendChild(
        h(
          'span',
          { class: 'file-info', id: `${k}-${kind}-file-name` },
          `${ref?.name ?? current?.name ?? ''} ${current ? formatBytes(current.size) : ''}`,
        ),
      )
      if (kind === 'style' && this.host.reloadStyleFromDisk && ref?.handleKey) {
        row.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: 'icon-button',
              title: t('drawer.reloadFromDisk'),
              id: `${k}-style-reload`,
              on: { click: () => void this.host.reloadStyleFromDisk?.(side).then(() => this.resync()) },
            },
            '⟳',
          ),
        )
      }
    } else if (ref?.name) {
      const info = ref.size
        ? t('drawer.pickAgain', {
            name: ref.name,
            size: formatBytes(ref.size),
            date: new Date(ref.lastModified).toLocaleString(),
          })
        : t('drawer.pickAgainNoInfo', { name: ref.name })
      const card = h('div', { class: 'pick-again', id: `${k}-${kind}-pick-again` }, info)
      if (ref.handleKey && hasFileSystemAccess() && this.host.repermit) {
        card.append(
          ' ',
          h(
            'button',
            {
              type: 'button',
              id: `${k}-${kind}-repermit`,
              on: { click: () => void this.host.repermit?.(side).then(() => this.resync()) },
            },
            t('drawer.allowAccess'),
          ),
        )
      }
      row.appendChild(card)
    }
    row.appendChild(h('div', { class: 'detected' }, t('drawer.dropHint')))
    return row
  }

  private async filePicked(side: SideId, kind: PickKind, picked: PickedFile): Promise<void> {
    const cfg = this.draft[side]
    const previous =
      kind === 'tiles'
        ? cfg.tiles.kind === 'file'
          ? cfg.tiles.file
          : undefined
        : cfg.style.kind === 'file'
          ? cfg.style.file
          : undefined
    const diff = previous && previous.name ? fileMismatch(previous, picked.file) : []
    this.mismatch[side] =
      diff.length && previous?.size ? t('drawer.fileMismatch', { what: diff.join(', ') }) : undefined
    if (kind === 'tiles') {
      this.draftFiles[side].tiles = picked.file
    } else {
      this.draftFiles[side].style = picked.file
      this.draftFiles[side].styleText = undefined
    }
    let ref = refOf(picked.file)
    try {
      ref = await this.host.rememberFile(side, kind, picked)
      if (kind === 'style') this.draftFiles[side].styleText = await picked.file.text()
    } catch (e) {
      this.inlineErrors[side] = messageOf(e)
    }
    if (kind === 'tiles') cfg.tiles = { kind: 'file', file: ref }
    else {
      cfg.style = { kind: 'file', file: ref }
      if (cfg.tiles.kind !== 'none' && cfg.replace.mode === 'none') cfg.replace = { mode: 'auto' }
    }
    this.render()
  }

  private setupDrop(col: HTMLElement, side: SideId): void {
    col.addEventListener('dragover', (e) => {
      e.preventDefault()
      col.classList.add('drop-target')
    })
    col.addEventListener('dragleave', () => col.classList.remove('drop-target'))
    col.addEventListener('drop', (e) => {
      e.preventDefault()
      col.classList.remove('drop-target')
      const item = e.dataTransfer?.items?.[0]
      const file = e.dataTransfer?.files?.[0]
      if (!file) return
      const kind: PickKind = /\.json$/i.test(file.name) ? 'style' : 'tiles'
      const withHandle = item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }
      void (async () => {
        let handle: FileSystemFileHandle | undefined
        try {
          const hdl = await withHandle?.getAsFileSystemHandle?.()
          if (hdl && hdl.kind === 'file') handle = hdl as FileSystemFileHandle
        } catch {
          // no handle: the file is still usable for this session
        }
        await this.filePicked(side, kind, handle ? { file, handle } : { file })
      })()
    })
  }

  /** Normalises typed URLs; returns false (with an inline error) when invalid. */
  private validate(side: SideId): boolean {
    const cfg = this.draft[side]
    try {
      if (cfg.tiles.kind === 'url') cfg.tiles.url = checkUrl(cfg.tiles.url, t('drawer.tiles'), document.baseURI)
      if (cfg.style.kind === 'url') cfg.style.url = checkUrl(cfg.style.url, t('drawer.style'), document.baseURI)
      if (cfg.tiles.kind === 'file' && !cfg.tiles.file.name) throw new ConfigError(t('drawer.chooseFile'))
      if (cfg.style.kind === 'file' && !cfg.style.file.name) throw new ConfigError(t('drawer.chooseFile'))
      if (cfg.tiles.kind === 'none') cfg.replace = { mode: 'none' }
      delete this.inlineErrors[side]
      return true
    } catch (e) {
      this.inlineErrors[side] = messageOf(e)
      this.render()
      return false
    }
  }

  async applySide(side: SideId, force = false): Promise<void> {
    if (!this.validate(side)) return
    await this.host.applySide(side, structuredClone(this.draft[side]), { ...this.draftFiles[side] }, { force })
    this.render()
  }

  async applyBoth(): Promise<void> {
    if (!this.validate('A') || !this.validate('B')) return
    await this.host.applyBoth(structuredClone(this.draft), {
      A: { ...this.draftFiles.A },
      B: { ...this.draftFiles.B },
    })
    this.render()
  }
}
