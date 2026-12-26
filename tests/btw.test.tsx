import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'btw-tools', component: 'Pane', requestId: 'btw', surface: 'terminal',
  props: { title: 'btw', isFocused: true, bodyColumns: 80, placement: 'inline',
    scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const
const RUN = { command: 'btw', args: 'what branch?', origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 120 } } as const

test('a question forks at once, shows its work, and stays out of the chat', async ($, on) => {
  const spawned: unknown[] = []
  const sent: { to: string; text: string }[] = []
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
  on('session.send', (_, e) => { sent.push(e); return { isDelivered: true } })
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
  // The chat field and the fork key are there while it works.
  expect(await ui.find({ type: 'Input' })).toBeDefined()
  expect(await ui.find({ key: 'fork' })).toBeDefined()

  const report = { subagentType: 'fork', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text: 'On main.' }
  isOver = true
  const kept = await $.agent.report({ ...report, agentId: 'a1' } as never)
  expect((kept as { consumed?: string }).consumed).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /On main/ })).toBeDefined()

  // A reply goes to the same agent, and the first answer stays above it.
  const field = await ui.find({ type: 'Input' })
  expect(field).toBeDefined()
  isOver = false
  await ui.input({ key: field!.key as string, text: 'and on origin?' })
  expect(spawned.length).toBe(1)
  expect(sent.length).toBe(1)
  expect(sent[0]!.to).toBe('a1')
  expect(sent[0]!.text.includes('and on origin?')).toBe(true)
  expect(await ui.find({ type: 'Markdown', text: /On main/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /and on origin/ })).toBeDefined()

  // One sent while it still works goes too, and what it was doing stays on show.
  await $.tool.call({ tool: 'Bash', command: 'git remote', agentId: 'a1' } as never)
  await ui.input({ key: field!.key as string, text: 'and upstream?' })
  expect(sent.length).toBe(2)
  expect(await ui.find({ type: 'Text', text: /and upstream/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /git remote/ })).toBeDefined()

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

test('f forks the side conversation into an agent that reports to the main chat', async ($, on) => {
  const spawned: Record<string, unknown>[] = []
  const toasts: string[] = []
  let isDenied = false
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => { toasts.push(JSON.stringify(e)); return { value: undefined } as never })
  on('agent.spawn', (_, e) => {
    spawned.push(e as never)
    return isDenied ? { deny: 'too many agents' } : { model: 'm', agentId: 'a2' }
  })
  on('command.run', () => ({}))
  on('state.set', (_, e, next) => {
    if (e.key !== 'runs') return next(e)
    const kept = e.value as unknown as { shape: string; value: object[] }
    const value = kept.value.map(run => ({ ...run, agentId: 'a1', status: 'done', answer: 'On main.' }))
    return next({ ...e, value: { ...kept, value } } as never)
  })
  // With no agentId from the stub the fork is never recorded: put it in the list by hand.
  let hasFork = false
  on('state.get', (_, e, next) => e.key === 'forks' && hasFork
    ? { value: { value: { shape: 'forks-1', value: [{ agentId: 'a2', task: 'rename it' }] }, version: 1 } } as never
    : next(e))
  const clock = mock.clock(on)
  const submitted: { text: string; wait?: boolean }[] = []
  on('prompt.submit', (_, e) => { submitted.push(e as never); return { text: e.text } })
  on('agent.report', (_, e) => ({ text: e.text, warning: 'Check this.' }))

  await $.command.run(RUN)
  const ui = await $.ui.mount(PANE)
  const field = async () => (await ui.find({ type: 'Input' }))?.key as string
  expect((await field()).startsWith('reply:')).toBe(true)

  await ui.press({ key: 'fork' })
  expect((await field()).startsWith('fork:')).toBe(true)
  await ui.press({ key: 'fork' })
  expect((await field()).startsWith('reply:')).toBe(true)
  await ui.press({ key: 'fork' })

  await ui.input({ key: await field(), text: '   ' })
  expect(spawned.length).toBe(1)

  isDenied = true
  await ui.input({ key: await field(), text: 'rename it' })
  expect(spawned.length).toBe(2)
  expect((await field()).startsWith('fork:')).toBe(true)
  expect(toasts.some(text => text.includes('too many agents'))).toBe(true)

  isDenied = false
  await ui.input({ key: await field(), text: 'rename it' })
  expect(spawned.length).toBe(3)
  const fork = JSON.stringify(spawned[2])
  for (const part of ['"subagent_type":"fork"', 'what branch?', 'On main.', 'rename it']) {
    expect(fork.includes(part)).toBe(true)
  }
  expect(spawned[2]!.parentAgentId).toBe(undefined)
  // The test host gives a stubbed spawn no agentId, which the mod takes for a fork that never
  // started: the field stays open. A fork that does start closes it, which only a live run shows.
  expect(toasts.at(-1)!.includes('did not start')).toBe(true)
  expect((await field()).startsWith('fork:')).toBe(true)

  hasFork = true
  const report = await $.agent.report({
    subagentType: 'fork', provider: { plugin: 'engine', tier: 'core' },
    status: 'completed', text: 'Renamed.', agentId: 'a2',
  } as never)
  expect((report as { consumed?: string }).consumed).toBeDefined()
  await clock.advance(1)
  expect(submitted.length).toBe(1)
  expect(submitted[0]!.wait).toBe(false)
  for (const part of ['rename it', 'Check this.', 'Renamed.']) {
    expect(submitted[0]!.text.includes(part)).toBe(true)
  }
  await ui.unmount()
})
