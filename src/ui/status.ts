/**
 * Status line + message log (legacy `log()`, design §9). The line shows the last message and a
 * ⚠N counter; clicking it opens the log panel (last 100 entries, copy button).
 */
import type { SideId } from '../config/types'
import { t } from '../i18n'
import { byId, clear, h } from './dom'

export type Level = 'info' | 'warn' | 'error'
export interface LogEntry {
  level: Level
  msg: string
  side?: SideId
  detail?: string
  time: number
}
export interface LogOptions {
  side?: SideId
  detail?: string
}

const MAX_ENTRIES = 100
const entries: LogEntry[] = []
const listeners = new Set<(e: LogEntry) => void>()
let warnCount = 0

export function getLog(): readonly LogEntry[] {
  return entries
}

export function onLog(fn: (e: LogEntry) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function log(level: Level, msg: string, opts: LogOptions = {}): LogEntry {
  const entry: LogEntry = { level, msg: opts.side ? `[${opts.side}] ${msg}` : msg, time: Date.now(), ...opts }
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.shift()
  if (level !== 'info') warnCount++
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
  fn(entry.msg, opts.detail ?? '')
  render()
  for (const l of listeners) l(entry)
  return entry
}

/** Rewrites an entry in place (grouped runtime errors update their count). */
export function updateLogEntry(entry: LogEntry, msg: string): void {
  entry.msg = msg
  render()
}

function render(): void {
  const line = document.getElementById('status-text')
  const counter = document.getElementById('status-count')
  if (!line || !counter) return
  const last = entries[entries.length - 1]
  line.textContent = last?.msg ?? ''
  line.dataset.level = last?.level ?? 'info'
  counter.textContent = warnCount ? `⚠${warnCount}` : ''
  counter.hidden = !warnCount
  const panel = document.getElementById('log-panel')
  if (panel && !panel.hidden) renderPanel()
}

function renderPanel(): void {
  const list = byId('log-list')
  clear(list)
  for (const e of [...entries].reverse()) {
    list.appendChild(
      h(
        'li',
        { class: `log-${e.level}` },
        h('time', null, new Date(e.time).toLocaleTimeString()),
        ' ',
        e.msg,
        e.detail ? h('div', { class: 'log-detail' }, e.detail) : null,
      ),
    )
  }
}

/** Wires the status bar (click → log panel). Called once at startup. */
export function setupStatus(): void {
  const panel = byId('log-panel')
  const toggle = () => {
    panel.hidden = !panel.hidden
    byId('status').setAttribute('aria-expanded', String(!panel.hidden))
    if (!panel.hidden) renderPanel()
  }
  byId('status').addEventListener('click', toggle)
  byId('status').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggle()
    }
  })
  byId('log-copy').addEventListener('click', () => {
    const text = entries.map(
      (e) => `${new Date(e.time).toISOString()} ${e.level} ${e.msg}${e.detail ? ' — ' + e.detail : ''}`,
    )
    void navigator.clipboard?.writeText(text.join('\n'))
  })
  byId('log-clear').addEventListener('click', () => {
    entries.length = 0
    warnCount = 0
    render()
    renderPanel()
  })
  byId('log-close').addEventListener('click', () => {
    panel.hidden = true
  })
  byId('log-copy').textContent = t('status.copyLog')
  render()
}
