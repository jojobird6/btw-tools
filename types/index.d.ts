export type Step =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'tool'; id: string; label: string; state: 'running' | 'done' | 'failed' }

export type Run = {
  id: string
  /** The exchanges before the current one, oldest first. */
  earlier?: { question: string; answer: string }[]
  question: string
  agentId?: string
  status: 'running' | 'done' | 'stopped' | 'failed'
  steps: Step[]
  answer: string
}

/** An agent forked off a side conversation, whose reports go to the main one. */
export type Fork = { agentId: string; task: string }

declare module 'claude-code' {
  interface PluginState {
    'btw-tools': { runs: Shaped<Run[]>; shown: string; forking: string; forks: Shaped<Fork[]> }
  }
}
