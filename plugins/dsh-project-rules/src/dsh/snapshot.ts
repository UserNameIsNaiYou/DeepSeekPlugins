/**
 * 首步快照注入：会话第 1 步（turn 1 / step 1）以 **user 消息**注入整棵 tag 树。
 *
 * 为什么用 user 消息而非 system prompt：保住 Prompt Cache——system prompt
 * 每步都会参与组装，而 user 快照只进一次、之后保持稳定。
 * 代价（已与用户确认）：会话中途改规则，当前会话不可见；新开对话才生效。
 *
 * 同一监听器还负责推进提炼状态机（口令由用户消息文本触发）。
 * @module
 */

import { join } from 'node:path'

import type { DshContext, PreStepDecision, PreStepPayload, UserMessage } from './dsh-contracts.js'
import { RULES_SOURCE_KIND, createUserTextMessage } from './helpers.js'
import { dshHome, ensureWorkspace, resolveWorkspace } from '../core/paths.js'
import { listRules } from '../core/store.js'
import { renderSnapshotText } from '../core/tagtree.js'
import type { ExtractMachine } from './extract.js'

/** 快照消息的 form 标记（语义：可执行指令，与 AGENTS.md 同类）。 */
const SNAPSHOT_FORM = 'instructions'

/** 安装首步快照注入 + 口令状态机推进。返回卸载函数。 */
export function installSnapshotInjection(
  ctx: DshContext,
  machine: ExtractMachine,
  opts: { projectRulesRoot?: string } = {},
): () => void {
  const projectRulesRoot = opts.projectRulesRoot ?? join(dshHome(), 'project-rules')

  const dispose = ctx.on('agent/pre-step', async (
    payload: PreStepPayload,
    next: () => Promise<PreStepDecision>,
  ): Promise<PreStepDecision> => {
    const decision = await next()
    const { agent, messages, turn, step, signal } = payload

    // 1) 推进提炼状态机（任何 turn / step 都要看真人消息）
    machine.observe(agent.session, messages, turn)

    // 2) 只在会话首步注入快照
    if (turn !== 1 || step !== 1) return decision
    if (decision.kind === 'reject' || decision.messages.length === 0) return decision
    if (hasSnapshot(agent.session, decision.messages)) return decision

    let text: string
    try {
      const cwd = await ctx.workingDirectory.ensure(agent, signal)
      signal.throwIfAborted()
      const paths = resolveWorkspace(cwd)
      await ensureWorkspace(paths)
      const { rules } = await listRules(paths.storeDir)
      text = renderSnapshotText(rules)
    } catch (error) {
      ctx.logger.warn('project-rules: 快照生成失败，跳过注入: %o', error)
      return decision
    }

    const snapshot = createUserTextMessage(text, {
      kind: RULES_SOURCE_KIND,
      form: SNAPSHOT_FORM,
      baseline: true,
    })
    const lastClaimed = decision.messages.findLastIndex(message => messages.includes(message))
    const entered = decision.messages.toSpliced(
      lastClaimed < 0 ? decision.messages.length : lastClaimed + 1,
      0,
      snapshot,
    )
    return { ...decision, messages: entered }
  })

  void projectRulesRoot
  return dispose
}

/** 本步或本会话是否已注入过快照（幂等保护）。 */
function hasSnapshot(
  session: { surface: { nodes: readonly number[] }; eventAt(seq: number): unknown },
  messages: readonly UserMessage[],
): boolean {
  if (messages.some(message => message.source.kind === RULES_SOURCE_KIND)) return true
  for (const seq of session.surface.nodes) {
    const event = session.eventAt(seq) as
      | { type: string; data?: { source?: { kind?: string } } }
      | undefined
    if (event?.type === 'user/message' && event.data?.source?.kind === RULES_SOURCE_KIND) return true
  }
  return false
}
