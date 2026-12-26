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

/** An agent forked off a side conversation, which the user talks to in the main view. */
export type Fork = {
  agentId: string
  /** Its opening turn, which only says it is ready, is over. */
  isReady: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'btw-tools': { runs: Shaped<Run[]>; shown: string; forks: Shaped<Fork[]> }
  }
}
