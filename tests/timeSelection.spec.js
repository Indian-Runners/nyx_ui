import { describe, it, expect } from 'vitest'
import {
  TIME_SELECTION_STORAGE_KEY,
  normalizeTimeSelection,
  readStoredTimeSelection,
  storeTimeSelection,
} from '@/utils/timeSelection'

function memoryStorage() {
  const values = new Map()
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
}

describe('timeSelection — normalisation', () => {
  it('normalise une plage absolue et ses dates', () => {
    const start = new Date('2026-01-01T08:00:00Z')
    const end = new Date('2026-01-31T18:00:00Z')
    const result = normalizeTimeSelection({
      type: 'absolute',
      subtype: 'classic',
      range: [start, end],
    })
    expect(result.type).toBe('absolute')
    expect(result.subtype).toBe('classic')
    expect(result.range[0]).toBeInstanceOf(Date)
    expect(result.range[0].getTime()).toBe(start.getTime())
    expect(result.range[1].getTime()).toBe(end.getTime())
  })

  it('normalise une sélection relative et retombe sur les heures', () => {
    expect(normalizeTimeSelection({
      type: 'relative',
      relativeType: 'x',
      relativeValue: '3',
    })).toEqual({ type: 'relative', subtype: 'classic', relativeType: 'h', relativeValue: 3 })
    expect(normalizeTimeSelection({ type: 'relative', relativeType: 'd', relativeValue: 2 }).relativeType).toBe('d')
  })

  it('rejette les formes invalides', () => {
    expect(normalizeTimeSelection(null)).toBeNull()
    expect(normalizeTimeSelection({ type: 'other' })).toBeNull()
    expect(normalizeTimeSelection({ type: 'relative', relativeValue: 0 })).toBeNull()
    expect(normalizeTimeSelection({ type: 'relative', relativeValue: 'bad' })).toBeNull()
    expect(normalizeTimeSelection({ type: 'absolute', range: null })).toBeNull()
    expect(normalizeTimeSelection({ type: 'absolute', range: [1] })).toBeNull()
    expect(normalizeTimeSelection({ type: 'absolute', range: ['bad', 1] })).toBeNull()
    expect(normalizeTimeSelection({ type: 'absolute', range: [2, 1] })).toBeNull()
  })

  it('force le sous-type classique quand il est inconnu', () => {
    expect(normalizeTimeSelection({
      type: 'absolute',
      subtype: 'semester',
      range: [1, 2],
    }).subtype).toBe('classic')
  })
})

describe('timeSelection — stockage', () => {
  it('relit une plage absolue stockée en millisecondes', () => {
    const storage = memoryStorage()
    const start = new Date('2026-02-01T00:00:00Z')
    const end = new Date('2026-02-02T00:00:00Z')
    storeTimeSelection({ type: 'absolute', subtype: 'day', range: [start, end] }, storage)
    const raw = JSON.parse(storage.values.get(TIME_SELECTION_STORAGE_KEY))
    expect(raw).toEqual({ type: 'absolute', subtype: 'day', range: [start.getTime(), end.getTime()] })
    const restored = readStoredTimeSelection(storage)
    expect(restored.type).toBe('absolute')
    expect(restored.subtype).toBe('day')
    expect(restored.range[0].getTime()).toBe(start.getTime())
  })

  it('mémorise et relit une sélection relative', () => {
    const storage = memoryStorage()
    storeTimeSelection({ type: 'relative', relativeType: 'd', relativeValue: 2 }, storage)
    expect(readStoredTimeSelection(storage)).toEqual({
      type: 'relative',
      subtype: 'classic',
      relativeType: 'd',
      relativeValue: 2,
    })
  })

  it('ignore un stockage absent, illisible ou refusé', () => {
    expect(readStoredTimeSelection(null)).toBeNull()
    expect(readStoredTimeSelection({ getItem: () => '{bad json' })).toBeNull()
    expect(readStoredTimeSelection({ getItem: () => null })).toBeNull()
    const refused = {
      getItem: () => { throw new Error('refused') },
      setItem: () => { throw new Error('refused') },
    }
    expect(readStoredTimeSelection(refused)).toBeNull()
    expect(() => storeTimeSelection({ type: 'relative', relativeValue: 1 }, refused)).not.toThrow()
    expect(() => storeTimeSelection({ type: 'absolute', range: [1] }, memoryStorage())).not.toThrow()
  })
})
