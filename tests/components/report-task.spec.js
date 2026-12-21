// @vitest-environment jsdom
/**
 * ReportTask — the history of generated reports.
 *
 * A report finishes in a fraction of a second to a few seconds, while the task screen polls
 * `nyx_reporttask-*` and only refreshes once Elasticsearch has indexed the job. The screen
 * therefore shows the submitted job at once with the Waiting spinner, keeps that row until the
 * indexed document arrives, and replaces it with the real status when it does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import axios from 'axios'

import ReportTask from '@/components/ReportTask.vue'
import { resetStore, mountView } from '../helpers/mount-view'

vi.mock('axios')

vi.mock('xlsx', () => ({ read: vi.fn(), utils: { sheet_to_json: vi.fn() } }))

const record = {
  title: 'Monthly energy',
  reportType: 'jasper',
  icon: 'file-pdf',
  output: ['pdf'],
  parameters: [{ name: 'site', title: 'Site', type: 'text', value: 'all' }],
}

const creds = {
  token: 'token-42',
  user: { login: 'alice', id: 'alice@example.com', user: 'alice', language: 'en', privileges: ['reporteditor'] },
}
creds.hasPrivilege = (privilege) => privilege === 'reporteditor'

async function mountTasks(props = {}) {
  resetStore({ creds, apiurl: 'https://api.test/api/v1/' })
  axios.post.mockResolvedValue({ data: { error: '', records: [] } })
  const mounted = await mountView(ReportTask, {
    at: '/main/rec-tasks',
    props: { config: {}, ...props },
    stubs: { LogViewer: { template: '<div />' } },
  })
  await flushPromises()
  return mounted
}

let logSpy
beforeEach(() => {
  vi.clearAllMocks()
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  logSpy.mockRestore()
})

describe('ReportTask — running report', () => {

  it('shows a submitted report as Waiting before the index answers', async () => {
    const { wrapper } = await mountTasks({ pendingReport: { id: 'id_new', report: record } })

    expect(wrapper.vm.tableData).toHaveLength(1)
    expect(wrapper.vm.tableData[0]._id).toBe('id_new')
    expect(wrapper.vm.tableData[0]._source.treatment.status).toBe('Waiting')
    expect(wrapper.vm.tableData[0]._source.report.title).toBe('Monthly energy')
    expect(wrapper.vm.tableData[0].__pending).toBe(true)

    wrapper.unmount()
  })

  it('replaces the optimistic row with the indexed task once it is visible', async () => {
    const { wrapper } = await mountTasks()
    wrapper.vm.addPendingReport({ id: 'id_new', report: record })

    axios.post.mockResolvedValue({
      data: {
        error: '',
        records: [{
          _id: 'id_new',
          _index: 'nyx_reporttask-2026.12',
          _source: {
            id: 'id_new',
            creds: { user: { id: 'alice@example.com', login: 'alice' } },
            report: JSON.stringify(record),
            treatment: { status: 'Finished', creation: new Date().toISOString(), duration: 0.1 },
            downloads: [{ extension: 'pdf', url: '/generatedreports/report.pdf' }],
          },
        }],
      },
    })

    // loadData is throttled for 1.5 seconds: wait past it, like the in-flight poll would.
    await new Promise((resolve) => setTimeout(resolve, 1600))
    wrapper.vm.loadData()
    await flushPromises()

    expect(wrapper.vm.tableData).toHaveLength(1)
    expect(wrapper.vm.tableData[0]._source.treatment.status).toBe('Finished')
    expect(wrapper.vm.tableData[0]._source.downloads).toHaveLength(1)

    wrapper.unmount()
  })
})
