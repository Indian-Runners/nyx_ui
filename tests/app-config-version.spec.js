// @vitest-environment jsdom
/**
 * `App.loadConfig` — the boot call to `/api/v1/config`.
 *
 * The API version was committed only by the sign-in screen, so a page reload (session restored
 * from `localStorage`, no sign-in) left the "API Version" field of the information dialog empty.
 * `App.vue` asks `/config` on every mount and that answer carries `version`: the boot call is
 * what restores it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import axios from 'axios'

vi.mock('axios')

import App from '@/App.vue'

function loadingSelf(response) {
  axios.get.mockResolvedValueOnce(response)
  const commit = vi.fn()
  const self = {
    $store: { getters: { apiurl: 'api/v1/' }, commit },
  }
  return { self, commit, load: App.methods.loadConfig.bind(self) }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('App.loadConfig', () => {
  it('commits the API version answered by the configuration', async () => {
    const { commit, load } = loadingSelf({
      data: { error: '', version: '3.23.9', elastic_version: 9 },
    })

    await load()

    expect(commit).toHaveBeenCalledWith({ type: 'version', data: '3.23.9' })
    expect(commit).toHaveBeenCalledWith({ type: 'elasticVersion', data: 9 })
  })

  it('commits nothing for a missing version and does not throw on an unreachable API', async () => {
    const { commit, load } = loadingSelf({ data: { error: '' } })

    await load()

    expect(commit).not.toHaveBeenCalled()

    axios.get.mockRejectedValueOnce(new Error('Network Error'))
    await expect(load()).resolves.toBeUndefined()
  })
})
