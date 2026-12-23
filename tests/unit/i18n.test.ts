import { describe, expect, it } from 'vitest'
import { detectLang, en, fr, setLang, t } from '../../src/i18n'

describe('i18n', () => {
  it('every en key exists in fr, with the same placeholders', () => {
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(fr[k], k).toBeTypeOf('string')
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      expect(vars(fr[k]), k).toEqual(vars(en[k]))
    }
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort())
  })
  it('keeps the legacy French strings', () => {
    expect(fr['layers.title']).toBe('Couches (source-layer)')
    expect(fr['inspector.empty']).toBe('(aucun élément ici)')
    expect(fr['inspector.noProps']).toBe('(aucune propriété)')
    expect(fr['status.ready']).toBe('prêt.')
  })
  it('detects the language: explicit, stored, navigator, then en', () => {
    expect(detectLang('fr', 'en', ['en'])).toBe('fr')
    expect(detectLang(null, 'fr', ['en'])).toBe('fr')
    expect(detectLang(null, null, ['de-DE', 'fr-FR'])).toBe('fr')
    expect(detectLang('xx', null, ['de'])).toBe('en')
  })
  it('t() fills variables and leaves unknown tokens', () => {
    setLang('en')
    expect(t('drawer.apply', { side: 'A' })).toBe('Apply A')
    expect(t('drawer.tilesUrlPlaceholder')).toContain('{z}/{x}/{y}')
    setLang('fr')
    expect(t('drawer.apply', { side: 'B' })).toBe('Appliquer B')
    setLang('en')
  })
})
