/** types.ts：tag/输入校验、规范化、id。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  isValidRuleId,
  newRuleId,
  normalizeTag,
  validateRuleAdditions,
  validateRuleInput,
  validateTag,
} from '../lib/core/types.js'

test('validateTag 接受合法的中文与英文点号分层', () => {
  assert.deepEqual(validateTag('接口.错误处理'), [])
  assert.deepEqual(validateTag('a.b.c'), [])
  assert.deepEqual(validateTag('api'), [])
})

test('validateTag 拒绝空段、空格段、非法字符、过长段', () => {
  assert.notEqual(validateTag('').length, 0)
  assert.notEqual(validateTag('a..b').length, 0)
  assert.notEqual(validateTag('a. b').length, 0)
  assert.notEqual(validateTag('a/b').length, 0)
  assert.notEqual(validateTag('a:b').length, 0)
  assert.notEqual(validateTag('a?b').length, 0)
  assert.notEqual(validateTag('a.*b').length, 0)
  assert.notEqual(validateTag(`a.${'x'.repeat(61)}`).length, 0)
  assert.notEqual(validateTag('a.b').length > 0 ? 1 : 0, 1) // 对照：合法
})

test('normalizeTag 规范化：ASCII 小写、去段首尾空格', () => {
  assert.equal(normalizeTag('API.错误处理'), 'api.错误处理')
  assert.equal(normalizeTag(' a . b '), 'a.b')
})

test('validateRuleInput 校验六字段输入', () => {
  assert.deepEqual(validateRuleInput({ tag: 'a.b', title: '标题' }), [])
  assert.deepEqual(
    validateRuleInput({ tag: 'a.b', title: '标题', checklist: ['x', 'y'] }),
    [],
  )
  assert.notEqual(validateRuleInput({ tag: 'a.b', title: '' }).length, 0)
  assert.notEqual(validateRuleInput({ tag: 'bad/tag', title: '标题' }).length, 0)
  // 段内空格在 Windows 文件名里合法，属允许的 tag
  assert.deepEqual(validateRuleInput({ tag: 'bad tag', title: '标题' }), [])
  assert.notEqual(validateRuleInput({ tag: 'a.b', title: '多\n行' }).length, 0)
  assert.notEqual(validateRuleInput({ tag: 'a.b', title: '标题', positive: [''] }).length, 0)
})

test('validateRuleAdditions 增量校验', () => {
  assert.deepEqual(validateRuleAdditions({}), [])
  assert.deepEqual(validateRuleAdditions({ checklist: ['新条目'] }), [])
  assert.deepEqual(validateRuleAdditions({ checklist: [] }), []) // 空数组 = 无增量，合法
  assert.notEqual(validateRuleAdditions({ scenario: '  ' }).length, 0)
})

test('newRuleId 形状与唯一性；isValidRuleId 校验', () => {
  const id = newRuleId()
  assert.match(id, /^r-[0-9a-f]{8}$/)
  assert.notEqual(id, newRuleId())
  assert.equal(isValidRuleId(id), true)
  assert.equal(isValidRuleId('r-zzzzzzzz'), false)
  assert.equal(isValidRuleId('abc'), false)
})
