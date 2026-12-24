import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Run, Step } from '../types'

const PANE = 'btw'
const KEEP = 10
const FLUSH_MS = 150

const runs = atom({ plugin: 'btw-tools', key: 'runs' } as const, [], { shape: 'runs-1' })
const shown = atom({ plugin: 'btw-tools', key: 'shown' } as const, '')

const framed = (question: string) =>
  `This is a side question from the user, asked with /btw while the main conversation carries on without you. ` +
  `Answer only this question; do not continue the main task. Use tools and run commands whenever they help. ` +
  `Do not change files or anything else unless the question asks for it. ` +
  `Your final message is shown to the user in a small window, so make it complete and concise.\n\n${question}`

const change = ($: EngineInterface, match: (run: Run) => boolean, fn: (run: Run) => Run) =>
  update($, runs, list => list.map(run => (match(run) ? fn(run) : run)))

const put = (steps: Step[], step: Step): Step[] =>
  steps.some(one => one.id === step.id)
    ? steps.map(one => (one.id === step.id ? step : one))
    : [...steps, step]

const labelOf = (tool: string, input: Record<string, unknown>) => {
  const detail = ['command', 'file_path', 'pattern', 'url', 'query', 'description']
    .map(key => input[key])
    .find(value => typeof value === 'string')
  return detail ? `${tool}: ${String(detail).replace(/\s+/g, ' ').slice(0, 200)}` : tool
}

// No fill of its own: text is drawn in the terminal's default color, which a dark
// theme's fill makes unreadable in a light window (one tmux session can show in both).
const openPane = ($: EngineInterface) =>
  $.ui.open({
    id: PANE,
    title: 'btw',
    focus: true,
    closeOnEscape: true,
    rows: 20,
    backgroundColor: 'transparent',
  })

export const register: Register = on => {
  on('command.run', { command: 'btw' }, async ($, e, next) => {
    const question = e.args.trim()
    // Bare /btw brings the last answer back; with none, it is the built-in's.
    if (!question && (await read($, runs)).length === 0) return next(e)

    const { isPlaced } = await openPane($)
    if (!isPlaced) {
      await $.ui.close({ id: PANE })
      return next(e)
    }
    if (!question) return {}

    const id = crypto.randomUUID()
    const run: Run = { id, question, status: 'running', steps: [], answer: '' }
    await update($, runs, list => [...list, run].slice(-KEEP))
    await update($, shown, () => id)

    const started = await $.agent.spawn({
      prompt: framed(question),
      description: `btw: ${question.replace(/\s+/g, ' ').slice(0, 40)}`,
      subagentType: 'fork',
    })
    if (started.deny !== undefined || !started.agentId) {
      const why = started.deny ?? 'the fork did not start'
      await change($, one => one.id === id, one => ({ ...one, status: 'failed', answer: why }))
      return {}
    }
    const { agentId } = started
    await change($, one => one.id === id, one => ({ ...one, agentId }))
    return {}
  })

  on('turn.step', async function* ($, e, next) {
    const { agentId } = e
    if (!agentId || !(await read($, runs)).some(run => run.status === 'running')) {
      return yield* next(e)
    }
    const id = `${e.turnId}:${e.index}`
    let text = ''
    let flushedAt = 0
    const flush = () =>
      change($, run => run.agentId === agentId, run => ({
        ...run,
        steps: put(run.steps, { kind: 'text', id, text }),
      }))
    const stream = next(e)
    while (true) {
      const item = await stream.next()
      if (item.done) {
        if (text) await flush()
        return item.value
      }
      yield item.value
      if (item.value.kind === 'text') {
        text += item.value.text
        if (Date.now() - flushedAt > FLUSH_MS) {
          flushedAt = Date.now()
          await flush()
        }
      }
    }
  })

  on('tool.call', async ($, e, next) => {
    const { agentId } = e
    if (!agentId || !(await read($, runs)).some(run => run.agentId === agentId)) return next(e)
    const label = labelOf(String(e.tool), e as unknown as Record<string, unknown>)
    const mark = (state: 'running' | 'done' | 'failed') =>
      change($, run => run.agentId === agentId, run => ({
        ...run,
        steps: put(run.steps, { kind: 'tool', id: e.tool_use_id, label, state }),
      }))
    await mark('running')
    const ran = await next(e)
    await mark(ran.deny !== undefined || ('isError' in ran && ran.isError) ? 'failed' : 'done')
    return ran
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      await change($, run => run.agentId === e.agentId && run.status === 'running', run => ({
        ...run,
        status: e.reason === 'answer' ? 'done' : e.isAborted ? 'stopped' : 'failed',
        answer: e.answer,
      }))
    }
    return next(e)
  })

  // The answer lives in the window; the main conversation is not told of it.
  on('agent.report', async ($, e, next) => {
    if (!(await read($, runs)).some(run => run.agentId === e.agentId)) return next(e)
    await change($, run => run.agentId === e.agentId, run => ({
      ...run,
      status: e.status === 'completed' ? 'done' : e.status,
      answer: e.text || run.answer,
    }))
    return { consumed: 'shown in the /btw window' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Markdown, Progress } = $.ui.resolve(e)
    const list = await read($, runs)
    const wanted = await read($, shown)
    const at = Math.max(0, list.findIndex(run => run.id === wanted))
    const run = list[at]
    if (!run) return <Text dimColor>Ask with /btw followed by a question.</Text>

    const isRunning = run.status === 'running'
    const tools = run.steps.filter(step => step.kind === 'tool')
    const texts = run.steps.filter(step => step.kind === 'text')
    const lastText = texts[texts.length - 1]?.text ?? ''
    const body = isRunning ? lastText : run.answer || lastText
    const previous = list[at - 1]
    const following = list[at + 1]

    return (
      <Box flexDirection="column">
        <Text bold maxLines={2}>/btw {run.question}</Text>
        <Box flexDirection="column" overflowY="scroll">
          {(isRunning ? tools.slice(-6) : tools).map(step => (
            <Text dimColor maxLines={1}>
              {step.state === 'running' ? '… ' : step.state === 'failed' ? '✗ ' : '✓ '}
              {step.label}
            </Text>
          ))}
          {isRunning && <Progress label="Working" />}
          {run.status === 'stopped' && <Text color="warning">Stopped.</Text>}
          {run.status === 'failed' && <Text color="error">Failed.</Text>}
          {body !== '' && <Markdown text={body.slice(0, 60000)} />}
        </Box>
        <Box gap={2}>
          {isRunning && run.agentId && (
            <Button
              key="stop"
              hotkey="x"
              plain
              onPress={async () => {
                await $.tool.call({ tool: 'TaskStop', task_id: run.agentId })
              }}
            >
              stop
            </Button>
          )}
          {previous && (
            <Button key="previous" hotkey="p" plain onPress={() => update($, shown, () => previous.id)}>
              previous
            </Button>
          )}
          {following && (
            <Button key="following" hotkey="n" plain onPress={() => update($, shown, () => following.id)}>
              next
            </Button>
          )}
          <Text dimColor>Esc closes{isRunning ? ', keeps running' : ''}; /btw reopens</Text>
        </Box>
      </Box>
    )
  })
}
