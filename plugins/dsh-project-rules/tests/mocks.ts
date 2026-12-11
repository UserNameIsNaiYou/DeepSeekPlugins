/** mock 宿主：装配 ctx / agent / session，用于无 key 集成测试。 */
import type {
  PreStepDecision,
  PreToolDecision,
  Session,
  SessionEvent,
  ToolExecution,
  UserMessage,
} from '../lib/dsh/dsh-contracts.js'

export interface MockSession extends Session {
  id: string
  surface: { nodes: number[] }
  events: Map<number, SessionEvent>
}

export interface MockAgent {
  session: MockSession
  ctx: unknown
}

export interface MockHarness {
  ctx: never
  agent: MockAgent
  tools: Map<string, { definition: Record<string, unknown> }>
  guards: Array<(exec: Readonly<ToolExecution>) => unknown>
  preStep: (payload: unknown, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>
  preExecute: (exec: ToolExecution, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision>
  setTurn(turn: number): void
  execTool(name: string, args: unknown): Promise<unknown>
  runPreStep(messages: unknown[], turn: number, step: number): Promise<PreStepDecision>
  logs: string[]
}

export function makeMockHarness(options: { cwd: string }): MockHarness {
  const events = new Map<number, SessionEvent>()
  const session: MockSession = {
    id: 'mock-session',
    surface: { nodes: [] },
    events,
    eventAt(seq: number) { return events.get(seq) },
  }
  const agent: MockAgent = { session, ctx: {} }
  const tools = new Map<string, { definition: Record<string, unknown> }>()
  const guards: Array<(exec: Readonly<ToolExecution>) => unknown> = []
  const logs: string[] = []
  let turn = 0
  let preStep: MockHarness['preStep'] = async (_payload, next) => await next()
  let preExecute: MockHarness['preExecute'] = async (_exec, next) => await next()

  const ctx = {
    effect(_setup: () => void | (() => void)) { return () => undefined },
    get() { return undefined },
    on(event: string, listener: (...args: never[]) => unknown) {
      if (event === 'agent/pre-step') preStep = listener as never as MockHarness['preStep']
      if (event === 'tools/pre-execute') preExecute = listener as never as MockHarness['preExecute']
      return () => undefined
    },
    tools: {
      guard(guard: (exec: Readonly<ToolExecution>) => unknown) { guards.push(guard); return () => undefined },
      register(definition: Record<string, unknown>) {
        tools.set(definition.name as string, { definition })
        return () => undefined
      },
    },
    workingDirectory: { ensure: async () => options.cwd },
    agents: { turnBoundaryOf() { return { openTurnStartSeq: 0, lastTurn: turn } } },
    logger: {
      warn(message: string) { logs.push(`warn:${message}`) },
      info(message: string) { logs.push(`info:${message}`) },
    },
  }

  const execTool = async (name: string, args: unknown): Promise<unknown> => {
    const entry = tools.get(name)
    if (entry === undefined) throw new Error(`tool not registered: ${name}`)
    const execute = entry.definition.execute as (args: unknown, exec: unknown) => Promise<unknown>
    const exec = {
      callId: `call-${name}`,
      rootCallId: `call-${name}`,
      name,
      arguments: args,
      agent,
      signal: new AbortController().signal,
      token: Symbol('t'),
      deferContext() {},
      concludeTurn() {},
    }
    return await execute(args, exec)
  }

  const runPreStep = async (messages: UserMessage[], t: number, step: number): Promise<PreStepDecision> => {
    turn = t
    return await preStep(
      {
        agent,
        messages,
        turn: t,
        step,
        signal: new AbortController().signal,
        modelSelection: {},
      },
      async () => ({ kind: 'proceed', messages }),
    )
  }

  return {
    ctx: ctx as never,
    agent,
    tools,
    guards,
    get preStep() { return preStep },
    get preExecute() { return preExecute },
    setTurn(t: number) { turn = t },
    execTool,
    runPreStep,
    logs,
  }
}

/** 构造一条用户消息。 */
export function userMessage(text: string, seq: number): { id: string; role: 'user'; content: { type: string; text: string }[]; source: { kind: string } } {
  return { id: `m-${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }
}
