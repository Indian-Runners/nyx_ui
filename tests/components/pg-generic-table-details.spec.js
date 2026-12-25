// @vitest-environment jsdom
/**
 * `PGGenericTableDetails` — the record editor of a PostgreSQL table.
 *
 * Two things the screen has to keep: a `varchar` field is a text input whose tooltip must not eat
 * the space bar (`:trigger-keys="[]"`), and a `boolean` column is a switch rather than a field
 * the editor silently drops — `prepareFields` only kept strings and numbers before.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const get = vi.fn()
vi.mock('axios', () => ({ default: { get: (...args) => get(...args), post: vi.fn() } }))

import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import PGGenericTableDetails from '@/components/PGGenericTableDetails.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
  document.body.innerHTML = ''
})

const CONFIG = {
  rec_id: 'airport-locations',
  config: {
    index: 'airport_location',
    pkey: 'id',
    writeprivileges: 'write',
  },
}

beforeEach(() => {
  get.mockReset()
  resetStore({
    apiurl: 'api/v1/',
    creds: {
      token: 'tok',
      user: { language: 'en', privileges: ['user'], id: 'u-1', login: 'alice' },
      hasPrivilege: () => true,
    },
  })
})

async function mountEditor(props) {
  // `teleport: true` keeps the dialog inside the wrapper, where the assertions can read it.
  const result = await mountView(PGGenericTableDetails, { props, stubs: { teleport: true } })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('PGGenericTableDetails — champs', () => {
  it('lit un booléen comme une bascule et un varchar comme un champ texte', async () => {
    get.mockResolvedValue({
      data: {
        error: '',
        data: {
          id: 5,
          label: 'DEP 3',
          active: true,
          label_$type: '1043',
          active_$type: '16',
        },
      },
    })

    const { wrapper } = await mountEditor({ record: { _id: 5 }, config: CONFIG, editMode: 'edit' })

    expect(wrapper.vm.fields.flat()).toEqual([
      { key: 'label', value: 'DEP 3', type: '1043' },
      { key: 'active', value: true, type: '16' },
    ])
    expect(wrapper.find('.el-switch').exists()).toBe(true)
    expect(wrapper.find('.el-tooltip__trigger input').element.value).toBe('DEP 3')
  })

  it('la bascule garde la valeur saisie dans le champ', async () => {
    get.mockResolvedValue({
      data: { error: '', data: { id: 5, active: true, active_$type: '16' } },
    })

    const { wrapper } = await mountEditor({ record: { _id: 5 }, config: CONFIG, editMode: 'edit' })
    const field = wrapper.vm.fields[0][0]

    wrapper.vm.valueChanged(field)
    expect(field.value).toBe(true)
  })

  it('garde une colonne NULL comme champ texte vide', async () => {
    get.mockResolvedValue({
      data: {
        error: '',
        data: {
          id: 1,
          carousel_id: 'CAR10N',
          description: null,
          carousel_id_$type: '1043',
          description_$type: '1043',
        },
      },
    })

    const { wrapper } = await mountEditor({ record: { _id: 1 }, config: CONFIG, editMode: 'edit' })

    expect(wrapper.vm.fields.flat()).toEqual([
      { key: 'carousel_id', value: 'CAR10N', type: '1043' },
      { key: 'description', value: '', type: '1043' },
    ])
    // ID (disabled), carousel_id, description: the NULL column is the third field, not a missing one.
    const inputs = wrapper.findAll('.el-dialog .el-input__inner')
    expect(inputs).toHaveLength(3)
    expect(inputs[2].element.value).toBe('')
  })

  it('crée un booléen à faux et ne pose pas d\'autres types que texte, nombre et date', async () => {
    const { wrapper } = await mountEditor({
      record: {},
      config: CONFIG,
      editMode: 'add',
      tableSchema: [
        { col: 'label', type: '1043' },
        { col: 'active', type: '16' },
        { col: 'id', type: '23' },
      ],
    })

    expect(wrapper.vm.fields.flat()).toEqual([
      { key: 'label', value: '', type: '1043' },
      { key: 'active', value: false, type: '16' },
    ])
  })
})
