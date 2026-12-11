/**
 * 轻量命中记录（JSONL）：append-only 记录 + 纯函数汇总。
 *
 * 口径（已与用户拍板）：**只有 query_rules 返回的规则计命中**；同一次调用
 * 同一 id 只计 1 次（调用方去重后传入）；提炼状态激活期间的查询不计
 * （由适配层在调用前过滤，本模块不知晓状态机）。
 * 每行：`{"t":<epoch ms>,"ids":["r-…","r-…"]}`。
 * @module
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import type { HitStats } from './types.js'

/** 一条命中记录行。 */
export interface HitRecord {
  readonly t: number
  readonly ids: readonly string[]
}

/** 序列化一条记录为 JSONL 行（含换行）。 */
export function serializeHitRecord(record: HitRecord): string {
  return `${JSON.stringify({ t: record.t, ids: record.ids })}\n`
}

/**
 * 解析全部 JSONL 行（坏行跳过并计数）。
 * @returns 合法记录列表与坏行数。
 */
export function parseHitRecords(text: string): { records: readonly HitRecord[]; badLines: number } {
  const records: HitRecord[] = []
  let badLines = 0
  for (const line of text.split('\n')) {
    if (line.trim().length === 0) continue
    try {
      const parsed: unknown = JSON.parse(line)
      if (typeof parsed === 'object' && parsed !== null
        && typeof (parsed as { t?: unknown }).t === 'number'
        && Array.isArray((parsed as { ids?: unknown }).ids)
        && (parsed as { ids: unknown[] }).ids.every(id => typeof id === 'string')) {
        records.push({ t: (parsed as { t: number }).t, ids: (parsed as { ids: string[] }).ids })
        continue
      }
    } catch {
      // 落到坏行计数
    }
    badLines += 1
  }
  return { records, badLines }
}

/**
 * 纯汇总：按规则 id 折叠出次数与最近时间。
 * @param records - 全部记录（时间序或乱序均可）。
 */
export function summarizeHits(records: readonly HitRecord[]): ReadonlyMap<string, HitStats> {
  const summary = new Map<string, HitStats>()
  for (const record of records) {
    for (const id of record.ids) {
      const existing = summary.get(id)
      summary.set(id, {
        count: (existing?.count ?? 0) + 1,
        lastAt: Math.max(existing?.lastAt ?? 0, record.t),
      })
    }
  }
  return summary
}

/**
 * 追加一条命中记录（同目录自动建）。
 * @param file - hits.jsonl 路径。
 * @param ids - 本次命中的规则 id（调用方已去重、已过滤提炼期）。
 * @param at - 命中时刻。
 */
export async function recordHits(file: string, ids: readonly string[], at: Date): Promise<void> {
  if (ids.length === 0) return
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, serializeHitRecord({ t: at.getTime(), ids: [...ids] }), 'utf8')
}

/** 读文件并汇总（文件不存在返回空表）。 */
export async function readHitSummary(file: string): Promise<ReadonlyMap<string, HitStats>> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return new Map()
  }
  return summarizeHits(parseHitRecords(text).records)
}
