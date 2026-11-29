// @vitest-environment jsdom
/**
 * GenericTable / PGGenericTable — la suppression en masse.
 *
 * Le bouton n'existe que si l'application le demande (`config.config.massdelete`), la case à
 * cocher n'apparaît qu'alors, et le bouton lui-même n'apparaît qu'à partir de **deux** lignes
 * cochées : une suppression groupée d'une seule ligne n'a pas de raison d'être, l'action par
 * ligne existe déjà. Ce qui est vérifié ici est le contrat avec l'API : l'index et l'identifiant
 * de chaque ligne partent ensemble, y compris sur un écran en joker où chaque document vit dans
 * son index daté.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import axios from 'axios'

import GenericTable from '@/components/GenericTable.vue'
import { resetStore, mountView } from '../helpers/mount-view'

vi.mock('axios')

const config = (payload = {}) => ({
  rec_id: 'rec-1',
  type: 'generic-table',
  timeSelectorType: 'classic',
  queryBarChecked: false,
  queryFilterChecked: false,
  mapChecked: false,
  graphicChecked: false,
  config: {
    index: 'nyx_apicalls-*',
    timefield: '@timestamp',
    headercolumns: [{ title: 'URL', field: 'url', type: 'text' }],
    writeprivileges: 'write',
    ...payload,
  },
})

const row = (id, index) => ({ _id: id, _index: index, _source: { url: '/' + id } })

let notify

beforeEach(() => {
  vi.clearAllMocks()
  notify = vi.fn()
  resetStore({
    apiurl: 'api/v1/',
    creds: {
      token: 'tok',
      user: { language: 'en', privileges: ['user'], id: 'u-1', login: 'alice' },
      hasPrivilege: () => true,
    },
  })
})

async function mountTable(cfg) {
  const mounted = await mountView(GenericTable, {
    at: '/main/rec-1',
    props: { config: cfg },
    stubs: { QueryBar: true, QueryFilter: true, Map: true, BarChart: true, GenericTableDetails: true },
    mocks: { $notify: notify },
  })
  await flushPromises()
  return mounted.wrapper
}

describe('suppression en masse — le drapeau', () => {
  it('sans le drapeau : ni case à cocher, ni bouton', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const wrapper = await mountTable(config())
    expect(wrapper.vm.massDeleteEnabled()).toBe(false)
    expect(wrapper.findAll('.el-table__cell .el-checkbox').length).toBe(0)
  })

  it('lit le drapeau de l\'application (l\'interrupteur de l\'éditeur)', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const cfg = config()
    cfg.massdelete = true
    const wrapper = await mountTable(cfg)
    expect(wrapper.vm.massDeleteEnabled()).toBe(true)
    wrapper.vm.onSelectionChange([row('a', 'x'), row('b', 'x')])
    await flushPromises()
    expect(wrapper.text()).toContain('Delete selected (2)')
  })

  it('avec le drapeau en texte ("true"), il est actif aussi', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const wrapper = await mountTable(config({ massdelete: 'true' }))
    expect(wrapper.vm.massDeleteEnabled()).toBe(true)
  })
})

describe('suppression en masse — le bouton', () => {
  it('n\'apparaît pas pour une seule ligne cochée', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const wrapper = await mountTable(config({ massdelete: true }))
    wrapper.vm.onSelectionChange([row('a', 'nyx_apicalls-2026.11.29')])
    await flushPromises()
    expect(wrapper.text()).not.toContain('Delete selected')
  })

  it('apparaît à partir de deux lignes, avec le compte', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const wrapper = await mountTable(config({ massdelete: true }))
    wrapper.vm.onSelectionChange([row('a', 'nyx_apicalls-2026.11.28'), row('b', 'nyx_apicalls-2026.11.29')])
    await flushPromises()
    expect(wrapper.text()).toContain('Delete selected (2)')
  })

  it('envoie l\'index de chaque ligne, pas le joker de l\'écran', async () => {
    axios.post.mockResolvedValue({ data: { records: [], total: 0 } })
    const wrapper = await mountTable(config({ massdelete: true }))
    const confirm = vi.spyOn(wrapper.vm, '$confirm').mockResolvedValue('confirm')
    axios.post.mockResolvedValueOnce({ data: { error: '', deleted: 2, failed: [] } })

    wrapper.vm.onSelectionChange([row('a', 'nyx_apicalls-2026.11.28'), row('b', 'nyx_apicalls-2026.11.29')])
    await wrapper.vm.askMassDelete()
    await flushPromises()

    expect(confirm).toHaveBeenCalled()
    // Le composant recharge le tableau après coup : on cible l'appel de suppression.
    const call = axios.post.mock.calls.find(args => String(args[0]).includes('mass_delete'))
    expect(call).toBeTruthy()
    const [url, body] = call
    expect(url).toBe('api/v1/mass_delete/nyx_apicalls-*?token=tok')
    expect(body.records).toEqual([
      { _index: 'nyx_apicalls-2026.11.28', _id: 'a' },
      { _index: 'nyx_apicalls-2026.11.29', _id: 'b' },
    ])
    expect(wrapper.vm.selection).toEqual([])
  })
})
