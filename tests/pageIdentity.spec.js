// @vitest-environment jsdom
/**
 * Tab identity (`src/utils/pageIdentity.js`): the title and favicon of the browser tab follow the
 * instance configuration (`welcome` and `icon` of `api/v1/config`). The defaults baked into
 * `index.html` must survive every failure — an empty field, an icon name FontAwesome no longer
 * knows, a document without a `<link rel="icon">`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { library } from '@fortawesome/fontawesome-svg-core'

import {
  applyPageIdentity,
  faviconHref,
  faviconSvg,
  pageTitle,
  setFavicon,
  FAVICON_FILL,
} from '@/utils/pageIdentity'

const PATH = [512, 512, [], 'f121', 'M1 2 L3 4']
const code = { icon: PATH }

// The title lives in a <title> element: wiping document.head takes document.title with it.
const resetHead = () => {
  document.head.innerHTML = '<title>Welcome to Nyx</title><link rel="icon" href="favicon.ico">'
}

beforeEach(resetHead)

describe('pageTitle', () => {
  it('takes the configured welcome message', () => {
    expect(pageTitle({ welcome: 'NYX Airport42 (test)' })).toBe('NYX Airport42 (test)')
  })

  it('trims what surrounds it', () => {
    expect(pageTitle({ welcome: '  NYX  ' })).toBe('NYX')
  })

  it('returns null when there is nothing to show', () => {
    expect(pageTitle({})).toBe(null)
    expect(pageTitle({ welcome: '' })).toBe(null)
    expect(pageTitle({ welcome: '   ' })).toBe(null)
    expect(pageTitle(null)).toBe(null)
    expect(pageTitle(undefined)).toBe(null)
  })
})

describe('faviconSvg', () => {
  it('builds an svg carrying the viewBox and the path', () => {
    const svg = faviconSvg(code)
    expect(svg).toContain('viewBox="0 0 512 512"')
    expect(svg).toContain('<path d="M1 2 L3 4"/>')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
  })

  it('fills the glyph so it stays visible on a dark tab bar', () => {
    // an SVG path defaults to black: invisible on a dark browser tab bar
    const svg = faviconSvg(code)
    expect(FAVICON_FILL).toBe('#409eff')
    expect(svg).toContain('fill="#409eff"')
  })

  it('accepts what the FontAwesome library holds (the bare icon array)', () => {
    expect(faviconSvg(PATH)).toContain('<path d="M1 2 L3 4"/>')
  })

  it('joins the multi-path icons', () => {
    expect(faviconSvg({ icon: [512, 512, [], null, ['M1 2', 'M3 4']] })).toContain('d="M1 2 M3 4"')
  })

  it('returns null for a definition it cannot draw', () => {
    expect(faviconSvg(null)).toBe(null)
    expect(faviconSvg({})).toBe(null)
    expect(faviconSvg([512, 512, [], null, ''])).toBe(null)
    expect(faviconSvg({ icon: [512, 512, [], null, ''] })).toBe(null)
  })
})

describe('faviconHref', () => {
  const resolve = vi.fn(async (name) => ['fas', name])
  const definitions = { fas: { 'plane-departure': PATH } }

  it('turns a configured icon name into a data URL', async () => {
    const href = await faviconHref('plane-departure', resolve, definitions)
    expect(href.startsWith('data:image/svg+xml,')).toBe(true)
    expect(decodeURIComponent(href)).toContain('<path d="M1 2 L3 4"/>')
    expect(resolve).toHaveBeenCalledWith('plane-departure')
  })

  it('trims the stored name', async () => {
    await faviconHref('  plane-departure  ', resolve, definitions)
    expect(resolve).toHaveBeenLastCalledWith('plane-departure')
  })

  it('returns null without a name', async () => {
    expect(await faviconHref('', resolve, definitions)).toBe(null)
    expect(await faviconHref(null, resolve, definitions)).toBe(null)
    expect(resolve).not.toHaveBeenCalled()
  })

  it('returns null when the name resolves to nothing', async () => {
    expect(await faviconHref('unknown-icon', resolve, definitions)).toBe(null)
    expect(await faviconHref('plane-departure', resolve, null)).toBe(null)
    expect(await faviconHref('plane-departure', resolve, { fas: {} })).toBe(null)
  })

  it('uses the real FontAwesome set by default', async () => {
    const href = await faviconHref('plane-departure')
    expect(href.startsWith('data:image/svg+xml,')).toBe(true)
  })
})

describe('setFavicon', () => {
  it('updates the link the page already carries', () => {
    setFavicon('data:image/svg+xml,x')
    const links = document.querySelectorAll('link[rel="icon"]')
    expect(links.length).toBe(1)
    expect(links[0].getAttribute('href')).toBe('data:image/svg+xml,x')
    expect(links[0].getAttribute('type')).toBe('image/svg+xml')
  })

  it('creates the link when the document has none', () => {
    document.head.innerHTML = '<title>Welcome to Nyx</title>'
    setFavicon('data:image/svg+xml,y')
    const link = document.querySelector('link[rel="icon"]')
    expect(link.getAttribute('href')).toBe('data:image/svg+xml,y')
  })

  it('replaces the icon link so the browser repaints the tab', () => {
    document.head.innerHTML =
      '<title>Welcome to Nyx</title><link rel="shortcut icon" href="favicon.ico"><link rel="icon" href="favicon.ico">'
    const before = document.querySelector('link[rel="icon"]')
    setFavicon('data:image/svg+xml,z')
    const links = document.querySelectorAll('link[rel*="icon"]')
    expect(links.length).toBe(1)
    // a new node, not the previous one with a rewritten href
    expect(links[0]).not.toBe(before)
    expect(links[0].getAttribute('href')).toBe('data:image/svg+xml,z')
    expect(links[0].getAttribute('rel')).toBe('icon')
  })

  it('does nothing without an href', () => {
    setFavicon('')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('favicon.ico')
  })
})

describe('applyPageIdentity', () => {
  // Same move as the console's own loader: the icon is registered into the FontAwesome library,
  // then resolved — faviconHref reads its definition back from there.
  const resolve = async () => {
    library.add({ prefix: 'fas', iconName: 'test-plane', icon: [512, 512, [], 'f000', 'M1 2 L3 4'] })
    return ['fas', 'test-plane']
  }

  it('applies the title and the favicon', async () => {
    const result = await applyPageIdentity(
      { welcome: 'NYX Airport42 (test)', icon: 'test-plane' },
      document,
      resolve
    )
    expect(document.title).toBe('NYX Airport42 (test)')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toContain('data:image/svg+xml,')
    expect(result.title).toBe('NYX Airport42 (test)')
    expect(result.favicon).toContain('data:image/svg+xml,')
  })

  it('leaves the defaults alone when the configuration is empty', async () => {
    const result = await applyPageIdentity({}, document, resolve)
    expect(document.title).toBe('Welcome to Nyx')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('favicon.ico')
    expect(result).toEqual({ title: null, favicon: null })
  })

  it('keeps the title when only the icon is configured, and the other way round', async () => {
    await applyPageIdentity({ icon: 'test-plane' }, document, resolve)
    expect(document.title).toBe('Welcome to Nyx')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toContain('data:image/svg+xml,')

    resetHead()
    const result = await applyPageIdentity({ welcome: 'NYX' }, document, resolve)
    expect(document.title).toBe('NYX')
    expect(document.querySelector('link[rel="icon"]').getAttribute('href')).toBe('favicon.ico')
    expect(result.favicon).toBe(null)
  })

  it('tolerates a null configuration', async () => {
    const result = await applyPageIdentity(null, document, resolve)
    expect(document.title).toBe('Welcome to Nyx')
    expect(result).toEqual({ title: null, favicon: null })
  })
})
