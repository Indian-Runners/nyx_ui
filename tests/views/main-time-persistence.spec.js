// @vitest-environment jsdom
/**
 * Le sélecteur global de temps survit à un rechargement de page.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

import Main from '@/views/Main.vue'
import { globalBus } from '@/utils/bus'
import { resetStore, mountView } from '../helpers/mount-view'
import store from '@/store/store.js'
import {
  TIME_SELECTION_STORAGE_KEY,
  readStoredTimeSelection,
  storeTimeSelection,
} from '@/utils/timeSelection'

const stubs = {
  Apps: { name: 'Apps', template: '<div class="apps-stub" />' },
  Logout: { name: 'Logout', template: '<div class="logout-stub" />' },
  ChangePassword: { name: 'ChangePassword', template: '<div class="changepassword-stub" />' },
}

function seedState() {
  const subCategory = {
    title: 'Sales',
    loc_title: 'Sales',
    fulltitle: 'reports/sales',
    apps: [{ rec_id: 'rec-1', title: 'Sales', loc_title: 'Sales' }],
  }
  return {
    maintitle: 'Sales',
    currentSubCategory: subCategory,
    activeApp: {
      rec_id: 'rec-1',
      title: 'Sales',
      loc_title: 'Sales',
      timeSelectorChecked: true,
      timeSelectorType: 'classic',
    },
    filteredmenus: [{ category: 'Reports', submenus: [subCategory] }],
    creds: { user: { firstname: 'Alice', login: 'alice' }, token: 'token-abc' },
    containerSize: { height: 800, width: 1200 },
  }
}

async function mountMain() {
  resetStore(seedState())
  return mountView(Main, { stubs, at: '/main/rec-1' })
}

beforeEach(() => {
  vi.useFakeTimers()
  globalBus.all.clear()
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Main.vue — persistance de la période globale', () => {
  it('restaure une plage absolue personnalisée après rechargement', async () => {
    const first = await mountMain()
    await flushPromises()
    const range = [new Date(2026, 0, 1, 8, 0, 0), new Date(2026, 0, 31, 18, 0, 0)]
    first.wrapper.vm.timeRangeChanged(range)
    expect(readStoredTimeSelection()).toMatchObject({
      type: 'absolute',
      subtype: 'classic',
    })
    first.wrapper.unmount()
    globalBus.all.clear()

    const second = await mountMain()
    await flushPromises()

    expect(store.state.lastTimeRangeEvent.type).toBe('absolute')
    expect(store.state.lastTimeRangeEvent.subtype).toBe('classic')
    expect(store.state.timeRange[0].getTime()).toBe(range[0].getTime())
    expect(store.state.timeRange[1].getTime()).toBe(range[1].getTime())
    expect(second.wrapper.vm.timeType).toBe('absolute')
    expect(second.wrapper.vm.timerange[0].getTime()).toBe(range[0].getTime())
    second.wrapper.unmount()
  })

  it('restaure le mode relatif et ses paramètres', async () => {
    const first = await mountMain()
    await flushPromises()
    first.wrapper.vm.relativeTimeType = 'd'
    first.wrapper.vm.relativeTimeValue = 2
    first.wrapper.vm.timeModeChanged('relative')
    await vi.advanceTimersByTimeAsync(600)
    expect(readStoredTimeSelection()).toEqual({
      type: 'relative',
      subtype: 'classic',
      relativeType: 'd',
      relativeValue: 2,
    })
    first.wrapper.unmount()
    globalBus.all.clear()

    const second = await mountMain()
    await flushPromises()

    expect(second.wrapper.vm.timeType).toBe('relative')
    expect(second.wrapper.vm.relativeTimeType).toBe('d')
    expect(second.wrapper.vm.relativeTimeValue).toBe(2)
    expect(store.state.lastTimeRangeEvent.type).toBe('relative')
    expect(store.state.lastTimeRangeEvent.relativeValue).toBe(2)
    expect(store.state.timeRange[1].getTime() - store.state.timeRange[0].getTime()).toBe(
      2 * 24 * 3600 * 1000
    )
    second.wrapper.unmount()
  })

  it('restaure les sélecteurs jour, semaine, mois et année', async () => {
    for (const subtype of ['day', 'week', 'month', 'year']) {
      localStorage.clear()
      globalBus.all.clear()
      const start = new Date(2026, 2, 10, 0, 0, 0)
      const end = new Date(2026, 2, 10, 23, 59, 59)
      storeTimeSelection({
        type: 'absolute',
        subtype,
        range: [start, end],
      })
      const mounted = await mountMain()
      await flushPromises()

      expect(store.state.lastTimeRangeEvent.subtype).toBe(subtype)
      expect(mounted.wrapper.vm.timeType).toBe('absolute')
      expect(mounted.wrapper.vm.timerange).toHaveLength(2)
      if (subtype === 'day') {
        expect(mounted.wrapper.vm.dayPicker.format('YYYY-MM-DD')).toBe('2026-03-10')
      } else if (subtype === 'week') {
        expect(mounted.wrapper.vm.weekPicker.format('YYYY-MM-DD')).toBe('2026-03-10')
      } else if (subtype === 'month') {
        expect(mounted.wrapper.vm.monthPicker.format('YYYY-MM')).toBe('2026-03')
      } else {
        expect(mounted.wrapper.vm.yearPicker.format('YYYY')).toBe('2026')
      }
      mounted.wrapper.unmount()
    }
  })

  it('retombe sur les sept derniers jours si la sélection stockée est invalide', async () => {
    localStorage.setItem(TIME_SELECTION_STORAGE_KEY, '{"type":"relative","relativeValue":"bad"}')
    const { wrapper } = await mountMain()
    await flushPromises()

    expect(store.state.lastTimeRangeEvent.type).toBe('absolute')
    expect(store.state.lastTimeRangeEvent.subtype).toBe('classic')
    const [start, end] = store.state.timeRange
    expect(Math.round((end.getTime() - start.getTime()) / (24 * 3600 * 1000))).toBe(7)
    wrapper.unmount()
  })
})
