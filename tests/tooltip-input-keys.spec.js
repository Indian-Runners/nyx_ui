/**
 * An `el-tooltip` wrapping an `el-input` must carry `:trigger-keys="[]"`.
 *
 * `ElTooltipTrigger` binds `@keydown` on its trigger and calls `preventDefault()` for its default
 * trigger keys (Enter, NumpadEnter, Space): a field rendered inside a tooltip loses the space bar,
 * the character never reaches the input and nothing reports it. Both record editors wrapped their
 * text field that way, which is why no space could be typed in a record of a SQL table. Checked
 * statically, like the `show-password` rule: it is a missing attribute, nothing else shows it.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = new URL('../src/', import.meta.url).pathname

function walk(dir) {
  return readdirSync(dir).flatMap(entry => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

const files = walk(SRC).filter(f => f.endsWith('.vue'))

/** Opening `<el-tooltip …>` tags, cut at the `>` that sits outside their attributes. */
function tooltipTags(text) {
  const tags = []
  const start = /<el-tooltip\b/g
  let match
  while ((match = start.exec(text))) {
    let i = match.index + match[0].length
    let quote = null
    for (; i < text.length; i++) {
      const ch = text[i]
      if (quote) {
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
    }
    tags.push({ index: match.index, attrs: text.slice(match.index, i + 1), end: i + 1 })
  }
  return tags
}

/** The tags whose default slot holds an `el-input`. */
function wrappingInputs(text) {
  return tooltipTags(text).filter(tag => {
    const close = text.indexOf('</el-tooltip>', tag.end)
    return close > 0 && /<el-input\b/.test(text.slice(tag.end, close))
  })
}

describe('tooltips around inputs', () => {
  it('leave the space bar to the field', () => {
    const offenders = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const tag of wrappingInputs(text)) {
        if (!/trigger-keys/.test(tag.attrs)) {
          offenders.push(`${file.replace(SRC, 'src/')}:${text.slice(0, tag.index).split('\n').length}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })

  it('finds the tooltip-wrapped inputs it is meant to guard', () => {
    const wrapped = files.reduce((total, file) => total + wrappingInputs(readFileSync(file, 'utf8')).length, 0)

    expect(wrapped).toBeGreaterThanOrEqual(2)
  })
})
