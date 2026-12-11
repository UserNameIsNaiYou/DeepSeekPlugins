/** telemetry.ts：JSONL 记录、解析、汇总、落盘往返。 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { parseHitRecords, readHitSummary, recordHits, serializeHitRecord, summarizeHits } from '../lib/core/telemetry.js'
import { makeTmpDir } from './helpers.ts'

test('序列化/解析往返；坏行计数', () => {
  const line = serializeHitRecord({ t: 1_000, ids: ['r-aaaaaaaa', 'r-bbbbbbbb'] })
  const text = `${line}not-json\n${serializeHitRecord({ t: 2_000, ids: ['r-aaaaaaaa'] })}\n`
  const { records, badLines } = parseHitRecords(text)
  assert.equal(badLines, 1)
  assert.equal(records.length, 2)
  assert.equal(records[0]?.t, 1_000)
})

test('summarizeHits：次数累计、最近时间取最大、乱序容忍', () => {
  const summary = summarizeHits([
    { t: 1_000, ids: ['a', 'b'] },
    { t: 3_000, ids: ['a'] },
    { t: 2_000, ids: ['a', 'b'] },
  ])
  assert.equal(summary.get('a')?.count, 3)
  assert.equal(summary.get('a')?.lastAt, 3_000)
  assert.equal(summary.get('b')?.count, 2)
  assert.equal(summary.get('b')?.lastAt, 2_000)
  assert.equal(summary.get('c'), undefined)
})

test('recordHits + readHitSummary：落盘往返；空 ids 不写文件', async () => {
  const dir = await makeTmpDir()
  const file = join(dir, 'telemetry', 'hits.jsonl')
  const at = new Date('2026-12-10T12:00:00.000Z')
  await recordHits(file, ['r-aaaaaaaa', 'r-bbbbbbbb'], at)
  await recordHits(file, ['r-aaaaaaaa'], at)
  const text = await readFile(file, 'utf8')
  assert.equal(text.split('\n').filter(l => l.trim().length > 0).length, 2)
  const summary = await readHitSummary(file)
  assert.equal(summary.get('r-aaaaaaaa')?.count, 2)
  assert.equal(summary.get('r-bbbbbbbb')?.count, 1)
  // 空 ids：不建文件
  const emptyFile = join(dir, 'telemetry2', 'hits.jsonl')
  await recordHits(emptyFile, [], at)
  assert.equal(existsSync(emptyFile), false)
  // 不存在的文件读出空表
  assert.equal((await readHitSummary(join(dir, 'none.jsonl'))).size, 0)
})
