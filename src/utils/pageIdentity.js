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

/** Point the page's `<link rel="icon">` at `href`, creating the link when the document has none. */
export function setFavicon(href, doc = document) {
  if (!href) return
  let link = doc.querySelector('link[rel="icon"]')
  if (!link) {
    link = doc.createElement('link')
    link.setAttribute('rel', 'icon')
    doc.head.appendChild(link)
  }
  link.setAttribute('type', 'image/svg+xml')
  link.setAttribute('href', href)
}

/** Apply the configured welcome message and icon to `document.title` and the favicon. */
export async function applyPageIdentity(config, doc = document, resolve = resolveIconAsync) {
  const title = pageTitle(config)
  if (title) doc.title = title
  const href = await faviconHref(config && config.icon, resolve)
  if (href) setFavicon(href, doc)
  return { title, favicon: href }
}
