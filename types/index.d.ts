export type Step =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'tool'; id: string; label: string; state: 'running' | 'done' | 'failed' }

export type Run = {
  id: string
  question: string
  agentId?: string
  status: 'running' | 'done' | 'stopped' | 'failed'
  steps: Step[]
  answer: string
}

declare module 'claude-code' {
  interface PluginState {
    'btw-tools': { runs: Shaped<Run[]>; shown: string }
  }
}
