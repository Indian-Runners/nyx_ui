import { describe, expect, it } from 'vitest'

import {
  escapeAttribute,
  escapeHtml,
  exportDownloadName,
  exportDownloadUrl,
  exportNotificationBody,
} from '../../src/utils/exportNotification'

const ready = {
  notif_type: 'global',
  notif_title: 'Export prêt',
  notif_message: 'Votre fichier est prêt (12000 lignes). Cliquez pour le télécharger.',
  notif_message_type: 'success',
  notif_code: 'export_ready',
  downloads: [{ extension: 'csv', name: 'export-2026.csv', url: 'https://energy.example/generated/export-2026.csv' }],
}

describe('exportNotification — the link of a finished export', () => {
  it('accepts the URL the worker wrote', () => {
    expect(exportDownloadUrl(ready)).toBe('https://energy.example/generated/export-2026.csv')
  })

  it('refuses anything that is not http(s), so a message cannot become a javascript: link', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,<script>', 'file:///etc/passwd', '']) {
      expect(exportDownloadUrl({ downloads: [{ url }] })).toBe('')
    }
    expect(exportDownloadUrl({ downloads: [] })).toBe('')
    expect(exportDownloadUrl({})).toBe('')
    expect(exportDownloadUrl(null)).toBe('')
  })

  it('falls back to the last segment of the URL when the worker sent no name', () => {
    expect(exportDownloadName({ downloads: [{ url: 'https://x/generated/a.csv?_=1' }] },
      'https://x/generated/a.csv?_=1')).toBe('a.csv')
  })

  it('builds a body with the text and a link to the file', () => {
    const body = exportNotificationBody(ready)
    expect(body.url).toBe(ready.downloads[0].url)
    expect(body.name).toBe('export-2026.csv')
    expect(body.message).toContain('Votre fichier est prêt')
    expect(body.message).toContain('href="https://energy.example/generated/export-2026.csv"')
    expect(body.message).toContain('target="_blank"')
    expect(body.message).toContain('rel="noopener noreferrer"')
  })

  it('returns nothing for a notification that carries no file', () => {
    expect(exportNotificationBody({ notif_title: 'Report ready', downloads: [] })).toBeNull()
    expect(exportNotificationBody({ notif_title: 'Report ready' })).toBeNull()
  })

  it('escapes every value it puts into HTML', () => {
    expect(escapeHtml('<img src=x onerror=1>')).toBe('&lt;img src=x onerror=1&gt;')
    expect(escapeAttribute('a"b')).toBe('a&quot;b')

    const hostile = {
      notif_message: '<script>alert(1)</script>',
      downloads: [{ name: '"><img onerror=1>.csv',
        url: 'https://x/generated/a.csv?q="><script>' }],
    }
    const body = exportNotificationBody(hostile)
    expect(body.message).not.toContain('<script>')
    expect(body.message).not.toContain('<img')
    // The label is element content, where `"` and `>` are literal and only `<` and `&` matter.
    expect(body.message).toContain('&gt;&lt;img onerror=1&gt;.csv')
    // The URL sits in an attribute, so the quote has to be escaped as well.
    expect(body.message).toContain('href="https://x/generated/a.csv?q=&quot;&gt;&lt;script&gt;"')
  })
})
