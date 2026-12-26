import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Fork, Run, Step } from '../types'

const PANE = 'btw'
const ASK = 'ask'
const KEEP = 10
const FLUSH_MS = 150

const runs = atom({ plugin: 'btw-tools', key: 'runs' } as const, [], { shape: 'runs-1' })
const shown = atom({ plugin: 'btw-tools', key: 'shown' } as const, '')
const forks = atom({ plugin: 'btw-tools', key: 'forks' } as const, [], { shape: 'forks-2' })

const framed = (question: string) =>
  `This is a side question from the user, asked with /btw while the main conversation carries on without you. ` +
  `Answer only this question; do not continue the main task. Use tools and run commands whenever they help. ` +
  `Do not change files or anything else unless the question asks for it. ` +
  `Your final message is shown to the user in a small window, so make it complete and concise.\n\n${question}`

// Sent to the side agent as a message, which the engine frames as coming from a peer.
const followUp = (text: string) =>
  `The user typed this follow-up in the /btw window. Answer it the same way as their first side question.\n\n${text}`

const replyKey = (run: Run) => `reply:${run.id}`

// The fork copies the side agent, so it has that conversation whole, command output included.
const FORK_PROMPT =
  `The user has now forked this side conversation out of the /btw window, into a full-size conversation of its own with you. ` +
  `They talk to you directly from here on: each message that reaches you is theirs, so answer it in full, over as many turns as they like. ` +
  `The limits on a side question no longer apply: use tools, and change files where they ask for it. ` +
  `The main conversation carries on without you; do not continue its task.\n\n` +
  `The side agent you were copied from carries on too: anything unfinished above is its work, so do not run it again or finish it. ` +
  `They have not asked you anything new yet. Reply now with one short line saying you are ready to carry on, naming the topic, and use no tools.`

// In a long thread the newest exchange is below the fold: bring its question to the top.
const showLatest = ($: EngineInterface) =>
  void $.ui.scroll({ in: PANE, to: { key: ASK }, block: 'start' }).catch(() => {})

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

const reply = async ($: EngineInterface, run: Run, typed: string) => {
  const text = typed.trim()
  const { agentId } = run
  if (!text || !agentId) return
  const isThis = (one: Run) => one.id === run.id
  // Asked while it works, the message joins the turn under way, whose steps stay on show.
  await change($, isThis, one => ({
    ...one,
    earlier: [...(one.earlier ?? []), { question: one.question, answer: one.answer }],
    question: text,
    status: 'running',
    steps: one.status === 'running' ? one.steps : [],
    answer: '',
  }))
  showLatest($)
  const sent = await $.session
    .send({ to: { agentId }, text: followUp(text) })
    .catch((error: unknown) => ({ isDelivered: false as const, reason: String(error) }))
  if (!sent.isDelivered) {
    await change($, isThis, one => ({ ...one, status: 'failed', answer: sent.reason }))
  }
}

// Awaited by the key press: the engine moves the main view only while answering the person.
const forkOff = async ($: EngineInterface, run: Run) => {
  const started = await $.agent
    .spawn({
      prompt: FORK_PROMPT,
      description: `btw fork: ${(run.earlier?.[0]?.question ?? run.question).replace(/\s+/g, ' ').slice(0, 40)}`,
      subagentType: 'fork',
      parentAgentId: run.agentId,
    })
    .catch((error: unknown) => ({ deny: String(error), agentId: undefined }))
  const { agentId } = started
  if (started.deny !== undefined || !agentId) {
    $.ui.toast(`Could not fork: ${started.deny ?? 'the fork did not start'}`)
    return
  }
  await update($, forks, list => [...list, { agentId, isReady: false }].slice(-50))
  const { deny } = await $.ui.view({ agentId }).catch((error: unknown) => ({ deny: String(error) }))
  if (deny !== undefined) {
    $.ui.toast(`Forked, but it could not open: ${deny}. Pick it from the agents list.`)
    return
  }
  await $.ui.close({ id: PANE })
  $.ui.toast('You are talking to the fork. /btw: back to the main chat; /tasks: reopen the fork.')
}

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
    if (!question) {
      // Typed while talking to a fork, it is the way back; Esc there stops a fork at work.
      await $.ui.view({}).catch(() => {})
      return {}
    }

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
    if (!agentId || !(await read($, runs)).some(run => run.agentId === agentId || (!run.agentId && run.status === 'running'))) {
      return yield* next(e)
    }
    // A message that arrived as the last turn ended starts one of its own: the answer already
    // here was to the question before it.
    await change($, run => run.agentId === agentId && run.status === 'done', run => ({
      ...run,
      earlier: run.earlier?.map((turn, index, all) =>
        index === all.length - 1 && !turn.answer ? { ...turn, answer: run.answer } : turn),
      status: 'running',
      steps: [],
      answer: '',
    }))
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
      // Leave the cursor where it is: the reply field was there all along, and the user may
      // have tabbed out of it to press a key.
      const run = (await read($, runs)).find(one => one.agentId === e.agentId)
      if (run?.earlier && run.id === (await read($, shown))) showLatest($)
    }
    return next(e)
  })

  // A side answer lives in the window; the main conversation is not told of it.
  // The user reads a fork's in the main view; the main conversation gets it as context for its
  // next turn, and is not woken for it.
  on('agent.report', async ($, e, next) => {
    const fork = (await read($, forks)).find(one => one.agentId === e.agentId)
    if (fork) {
      const report = await next(e)
      if (report.consumed !== undefined) return report
      if (!fork.isReady) {
        await update($, forks, list =>
          list.map(one => (one.agentId === e.agentId ? { ...one, isReady: true } : one)))
        return { consumed: 'the fork is ready' }
      }
      const text =
        `The user is talking to a fork of a /btw side conversation, apart from this one. ` +
        `For your information only, its latest answer to them; do not act on it or mention it unless it matters to what they ask you.\n\n` +
        (report.warning ? `${report.warning}\n\n` : '') +
        `<fork_answer>\n${report.text || '(empty)'}\n</fork_answer>`
      // After this hook, which holds up the turn it runs in.
      $.clock.after(0, () => {
        void $.session
          .append({ message: { type: 'user', content: [{ type: 'text', text }] } })
          .catch((error: unknown) => {
            $.ui.toast(`The main chat did not get the fork's answer: ${String(error)}`)
          })
      })
      return { consumed: 'noted for the main conversation' }
    }
    if (!(await read($, runs)).some(run => run.agentId === e.agentId)) return next(e)
    await change($, run => run.agentId === e.agentId, run => ({
      ...run,
      status: e.status === 'completed' ? 'done' : e.status,
      answer: e.text || run.answer,
    }))
    return { consumed: 'shown in the /btw window' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Markdown, Progress } = $.ui.resolve(e)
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

    // Inverse, not a theme color: it stands out in a light and a dark terminal alike.
    const asked = (question: string) => (
      <Box marginTop={1}><Text inverse bold> {question} </Text></Box>
    )

    return (
      <Box flexDirection="column">
        <Text inverse bold maxLines={2}> /btw {run.earlier?.[0]?.question ?? run.question} </Text>
        <Box flexDirection="column" overflowY="scroll">
          {(run.earlier ?? []).map((turn, index) => (
            <Box flexDirection="column">
              {index > 0 && asked(turn.question)}
              {turn.answer !== '' && <Markdown text={turn.answer.slice(0, 20000)} />}
            </Box>
          ))}
          {run.earlier && <Box key={ASK}>{asked(run.question)}</Box>}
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
        {run.agentId && (
          <Input
            key={replyKey(run)}
            label="Reply"
            submitLabel="send"
            autoFocus
            onSubmit={value => void reply($, run, value)}
          />
        )}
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
          {run.agentId && (
            <Button
              key="fork"
              hotkey="f"
              plain
              onPress={() => forkOff($, run)}
            >
              fork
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
          <Text dimColor>Tab, then a key; Esc closes{isRunning ? ', keeps running' : ''}</Text>
        </Box>
      </Box>
    )
  })
}
