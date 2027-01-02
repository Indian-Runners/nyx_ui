/**
 * Console tab identity — page title and favicon.
 *
 * `index.html` bakes a fixed `<title>` ("Welcome to Nyx") and `favicon.ico` into the build, so
 * every instance shows the same tab whatever its name. The instance configuration already carries
 * the operator's own values: `welcome` (the name shown on the sign-in screen) and `icon` (the
 * FontAwesome name picked for the platform). Applied at boot they make the tab follow the
 * instance.
 *
 * Both values are optional and both failures stay silent: an empty `welcome`, or an icon name that
 * resolves to nothing (removed from FontAwesome, style chunk unreachable), leaves the defaults of
 * `index.html` in place — the console opens before the API answers, and must still open when it
 * never does.
 */

import { library } from '@fortawesome/fontawesome-svg-core'

import { resolveIconAsync } from './fontAwesome'

// The glyph is filled explicitly: an SVG path defaults to black, which disappears on a dark
// browser tab bar (and only shows on a light one). The console's accent blue reads on both.
export const FAVICON_FILL = '#409eff'

/** Title for the browser tab: the configured welcome message, or null to keep the page's own. */
export function pageTitle(config) {
  const welcome = String((config && config.welcome) || '').trim()
  return welcome || null
}

/**
 * SVG document for one FontAwesome icon. Accepts what the library holds (`[width, height,
 * ligatures, unicode, path]`) and an icon definition (`{ icon: [...] }`): the 5th entry is the path
 * (a list of paths for the few multi-path icons), the first two are the viewBox size — without them
 * the glyph is cropped.
 */
export function faviconSvg(icon) {
  const data = Array.isArray(icon) ? icon : icon && icon.icon
  if (!Array.isArray(data)) return null
  const path = data[4]
  const d = Array.isArray(path) ? path.join(' ') : path
  if (!d) return null
  const width = data[0]
  const height = data[1]
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '" fill="' +
    FAVICON_FILL +
    '"><path d="' +
    d +
    '"/></svg>'
  )
}

/**
 * `data:` URL of the favicon for one configured icon name (e.g. `plane-departure`, `brands/docker`),
 * or null when the name resolves to nothing. The style chunk is loaded by `resolveIconAsync`, the
 * same way `<v-icon>` does it.
 */
export async function faviconHref(iconName, resolve = resolveIconAsync, definitions = library.definitions) {
  const name = String(iconName || '').trim()
  if (!name) return null
  const [prefix, icon] = await resolve(name)
  const set = definitions && definitions[prefix]
  const svg = faviconSvg(set && set[icon])
  return svg ? 'data:image/svg+xml,' + encodeURIComponent(svg) : null
}

/**
 * Point the page's `<link rel="icon">` at `href`, replacing any icon link the document carries.
 *
 * The node is swapped rather than its `href` rewritten: browsers keep showing the icon they
 * loaded with the document (here the baked `favicon.ico`) when the attribute of the existing
 * link changes, while a new node repaints the tab.
 */
export function setFavicon(href, doc = document) {
  if (!href) return
  doc.querySelectorAll('link[rel*="icon"]').forEach(link => {
    if (link.parentNode) link.parentNode.removeChild(link)
  })
  const link = doc.createElement('link')
  link.setAttribute('rel', 'icon')
  link.setAttribute('type', 'image/svg+xml')
  link.setAttribute('href', href)
  doc.head.appendChild(link)
}

/** Apply the configured welcome message and icon to `document.title` and the favicon. */
export async function applyPageIdentity(config, doc = document, resolve = resolveIconAsync) {
  const title = pageTitle(config)
  if (title) doc.title = title
  const href = await faviconHref(config && config.icon, resolve)
  if (href) setFavicon(href, doc)
  return { title, favicon: href }
}
