// @vitest-environment jsdom
/**
 * `GenericTableDetails` — confirm as soon as a field changes.
 *
 * The dialog only allows a save when the working copy differs from the record it opened. That
 * copy was synced on `blur`, so the confirm button stayed disabled while the operator typed and
 * lit up only once they moved to the next field: an edit that did happen looked ignored, and a
 * click on the button went nowhere.
 *
 * The field now syncs on `input`. This spec types and asserts the button without ever leaving
 * the field.
 */

import { describe, it, expect, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

import GenericTableDetails from '@/components/GenericTableDetails.vue'
import { resetStore, mountView } from '../helpers/mount-view'

function row() {
  return {
    _id: '1',
    _index: 'airport_alert-2026.11',
    _seq_no: 3,
    _primary_term: 1,
    _source: { site: 'A', flights: 2 },
  }
}

async function mountDetails(record = row()) {
  resetStore({
    apiurl: 'https://api.test/api/v1/',
    creds: { token: 'tok', hasPrivilege: () => true },
  })
  const { wrapper } = await mountView(GenericTableDetails, {
    at: '/main/rec-table',
    attachTo: document.body,
    props: { record, config: { config: { writeprivileges: ['YUL'] } } },
    mocks: { $notify: vi.fn() },
    stubs: { editor: true },
  })
  await flushPromises()
  return wrapper
}

/** The dialog's primary button — "confirm". */
function confirmButton(wrapper) {
  const buttons = wrapper.findAll('.el-dialog__footer button')
  return buttons[buttons.length - 1]
}

describe('GenericTableDetails — confirm button', () => {
  it('is disabled while nothing has changed', async () => {
    const wrapper = await mountDetails()
    expect(confirmButton(wrapper).attributes('disabled')).toBeDefined()
  })

  it('enables on the first keystroke, without leaving the field', async () => {
    const wrapper = await mountDetails()
    const input = wrapper.find('.el-dialog .el-input__inner')
    expect(input.exists()).toBe(true)

    await input.setValue('B')
    await flushPromises()

    expect(confirmButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.vm.newRec._source.site).toBe('B')
  })

  it('goes back to disabled when the record is reloaded', async () => {
    const wrapper = await mountDetails()
    await wrapper.find('.el-dialog .el-input__inner').setValue('B')
    await flushPromises()
    expect(confirmButton(wrapper).attributes('disabled')).toBeUndefined()

    wrapper.vm.openRecord(row())
    await flushPromises()
    expect(confirmButton(wrapper).attributes('disabled')).toBeDefined()
  })

  it('shows a null field as an empty input and stores what is typed there', async () => {
    const wrapper = await mountDetails({
      _id: '2',
      _index: 'airport_carousel',
      _seq_no: 1,
      _primary_term: 1,
      _source: { site: 'A', description: null },
    })

    const inputs = wrapper.findAll('.el-dialog .el-input__inner')
    expect(inputs).toHaveLength(2)

    await inputs[1].setValue('carrousel 10')
    await flushPromises()

    expect(wrapper.vm.newRec._source.description).toBe('carrousel 10')
  })
})
