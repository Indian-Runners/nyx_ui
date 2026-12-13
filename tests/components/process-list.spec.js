// @vitest-environment jsdom
/**
 * `ProcessList` — the running modules, one card per life-sign.
 *
 * What is asserted here is the link added on top of the details dialog: a Camel module is named
 * `CamelWorker2` in its life-sign while the designer lists the directories of `camels/`, so the
 * row of the dialog has to translate one into the other, and only a Camel module has a route file
 * to open at all. The rest of the screen (aggregation, cards, timers) is not re-tested here.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import axios from 'axios'

import ProcessList from '@/components/ProcessList.vue'
import { resetStore, mountView } from '../helpers/mount-view'

vi.mock('axios')

const bucket = (name, version) => ({
  key: name,
  doc_count: 5,
  lifesigntime: { value: Date.now() },
  messages: { value: 3 },
  starttime: { value: Date.now() / 1000 },
  version: { hits: { hits: [{ _source: { version } }] } },
  // the screen reads `fields.icon.keyword` / `fields.color.keyword` out of the top hits
  icon: { hits: { hits: [{ fields: { 'icon.keyword': ['exchange-alt'] } }] } },
  color: { hits: { hits: [{ fields: {} }] } },
})

const answer = (buckets = [bucket('CamelWorker2', 'v1.6'), bucket('ReportRunner', 'v2.0')]) => ({
  status: 200,
  data: { took: 2, error: '', aggs: { module: { buckets } } },
})

async function mountProcesses({ privileges = () => true } = {}) {
  resetStore({
    creds: { token: 'tok', hasPrivilege: privileges, user: { id: 'u-1', login: 'alice', language: 'en' } },
    currentSubCategory: { apps: [{}, {}], loc_title: 'Processes' },
  })
  axios.post.mockImplementation(() => Promise.resolve(answer()))
  const mounted = await mountView(ProcessList, {
    at: '/main/rec-processes',
    props: { config: { rec_id: 'rec-processes', config: { index: 'nyx_module_info-*' } } },
  })
  await flushPromises()
  return mounted
}

beforeEach(() => {
  axios.post.mockReset()
  vi.restoreAllMocks()
})

describe('ProcessList — lien Kaoto', () => {
  it('traduit le module d un signe de vie en repertoire de worker', async () => {
    const { wrapper } = await mountProcesses()

    wrapper.vm.detailsName = 'CamelWorker2'
    expect(wrapper.vm.kaotoWorker).toBe('camelworker2')

    wrapper.vm.detailsName = 'ReportRunner'
    expect(wrapper.vm.kaotoWorker).toBe('')
  })

  it('ouvre le fichier de routes du worker dans Kaoto', async () => {
    const { wrapper } = await mountProcesses()
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)

    wrapper.vm.detailsName = 'CamelWorker2'
    wrapper.vm.openKaoto()

    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened.mock.calls[0][0]).toBe('/kaoto/files/?worker=camelworker2&file=camelworker2.camel.yaml')
  })

  it('n ouvre rien pour un processus qui n est pas Camel', async () => {
    const { wrapper } = await mountProcesses()
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)

    wrapper.vm.detailsName = 'ReportRunner'
    wrapper.vm.openKaoto()

    expect(opened).not.toHaveBeenCalled()
  })

  it('cache le bouton aux comptes sans le privilege kaoto', async () => {
    const { wrapper } = await mountProcesses({ privileges: () => false })

    wrapper.vm.detailsName = 'CamelWorker2'
    wrapper.vm.dialogVisible = true
    await flushPromises()

    expect(wrapper.vm.canKaoto).toBe(false)
    expect(wrapper.text()).not.toContain('Open in Kaoto')
  })

  it('montre le bouton dans le dialogue pour un compte qui porte le privilege', async () => {
    const { wrapper } = await mountProcesses({ privileges: (p) => p === 'kaoto' })

    wrapper.vm.detailsName = 'CamelWorker2'
    wrapper.vm.dialogVisible = true
    await flushPromises()

    expect(wrapper.vm.canKaoto).toBe(true)
    expect(wrapper.text()).toContain('Open in Kaoto')
  })
})
