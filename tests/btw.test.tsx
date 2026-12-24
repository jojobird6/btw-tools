import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'btw-tools', component: 'Pane', requestId: 'btw', surface: 'terminal',
  props: { title: 'btw', isFocused: true, bodyColumns: 80, placement: 'inline',
    scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const RUN = { command: 'btw', args: 'what branch?', origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 120 } } as const

test('a question forks at once, shows its work, and stays out of the chat', async ($, on) => {
  const spawned: unknown[] = []
  let builtin = 0
  let isOver = false
  const fills: unknown[] = []
  on('ui.open', (_, e) => { fills.push(e.backgroundColor); return { value: { isPlaced: true } } })
  on('agent.spawn', (_, e) => { spawned.push(e); return { model: 'm', agentId: 'a1' } })
  on('command.run', () => { builtin++; return {} })
  // The test host gives a stubbed spawn no agentId, so the stored run gets it here.
  on('state.set', (_, e, next) => {
    if (e.key !== 'runs') return next(e)
    const kept = e.value as unknown as { shape: string; value: object[] }
    const status = isOver ? 'done' : 'running'
    const value = kept.value.map(run => ({ ...run, agentId: 'a1', status }))
    return next({ ...e, value: { ...kept, value } } as never)
  })
  on('tool.call', () => ({ result: {} }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('agent.report', (_, e) => ({ text: e.text }))

  await $.command.run(RUN)
  expect(fills[0]).toBe('transparent')
  expect(builtin).toBe(0)
  expect(spawned.length).toBe(1)
  expect(JSON.stringify(spawned[0]).includes('"subagent_type":"fork"')).toBe(true)

  await $.tool.call({ tool: 'Bash', command: 'git branch', agentId: 'a1' } as never)
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Text', text: /git branch/ })).toBeDefined()
  expect(await ui.find({ key: 'stop' })).toBeDefined()

  const report = { subagentType: 'fork', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'On main.' }
  isOver = true
  const kept = await $.agent.report({ ...report, agentId: 'a1' } as never)
  expect((kept as { consumed?: string }).consumed).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /On main/ })).toBeDefined()

  const other = await $.agent.report({ ...report, agentId: 'zz' } as never)
  expect((other as { text?: string }).text).toBe('On main.')
  await ui.unmount()
})

test('bare /btw with no history is the built-in', async ($, on) => {
  let builtin = 0
  on('command.run', () => { builtin++; return {} })
  await $.command.run({ ...RUN, args: '' })
  expect(builtin).toBe(1)
})
