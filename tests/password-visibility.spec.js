/**
 * A masked password input must offer the eye toggle (`show-password` on `el-input`, Element Plus's
 * own button that switches the field between `password` and `text`).
 *
 * The type-changed inputs of the login form, the forced password change and the reset dialogs had
 * it; the main sign-in password field, the federated return page and the Jasper `jdbc_password`
 * of the report editor did not. Checked statically, the same way the `el-radio` and `type="text"`
 * deprecations are: it is a missing attribute, nothing else reports it.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const SRC = new URL('../src/', import.meta.url).pathname
const INPUT = /<el-input\b[^>]*>/g

function walk(dir) {
  return readdirSync(dir).flatMap(entry => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

const files = walk(SRC).filter(f => f.endsWith('.vue'))

describe('password inputs', () => {
  it('carry show-password whenever they are of type password', () => {
    const offenders = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(INPUT)) {
        const tag = match[0]
        if (/type="password"/.test(tag) && !/\bshow-password\b/.test(tag)) {
          offenders.push(`${file.replace(SRC, 'src/')}:${text.slice(0, match.index).split('\n').length}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })

  it('finds the password fields it is meant to guard', () => {
    const masked = files.flatMap(file =>
      [...readFileSync(file, 'utf8').matchAll(INPUT)].filter(m => /type="password"/.test(m[0])).length
    )

    expect(masked.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(8)
  })
})
