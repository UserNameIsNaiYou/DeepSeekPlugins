import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { parsePromptsMarkdown, serializePromptsMarkdown } from '../lib/core/markdown.js'
import { DEFAULT_TAG, normalizeTag } from '../lib/core/types.js'

describe('markdown parser & serializer', () => {
  it('把普通提示词序列化为纯净 Markdown（无 UUID/frontmatter/多余注释）', () => {
    const md = serializePromptsMarkdown([
      { tag: '代码', content: '先定位根因，不要急着改代码。' },
      { tag: '代码', content: '把这段逻辑拆成纯函数，保持对外行为不变。' },
      { tag: '', content: '说人话，去掉 AI 味和套话。' },
    ])
    assert.equal(
      md,
      [
        '## 代码',
        '',
        '先定位根因，不要急着改代码。',
        '',
        '---',
        '',
        '把这段逻辑拆成纯函数，保持对外行为不变。',
        '',
        '## 未分类',
        '',
        '说人话，去掉 AI 味和套话。',
        '',
      ].join('\n'),
    )
    const parsed = parsePromptsMarkdown(md)
    assert.equal(parsed.length, 3)
    assert.equal(parsed[0]?.tag, '代码')
    assert.equal(parsed[0]?.content, '先定位根因，不要急着改代码。')
    assert.equal(parsed[1]?.tag, '代码')
    assert.equal(parsed[2]?.tag, DEFAULT_TAG)
    assert.equal(parsed[2]?.content, '说人话，去掉 AI 味和套话。')
  })

  it('兼容记事本手改：BOM、CRLF、首个标题前的散落文本、多级点号 tag', () => {
    const handEdited = '\uFEFF先别写代码，先反问我三个问题。\r\n\r\n## 代码 . 重构 \r\n\r\n只改最小范围，顺手跑单测。\r\n'
    const parsed = parsePromptsMarkdown(handEdited)
    assert.equal(parsed.length, 2)
    assert.equal(parsed[0]?.tag, DEFAULT_TAG)
    assert.equal(parsed[0]?.content, '先别写代码，先反问我三个问题。')
    assert.equal(parsed[1]?.tag, '代码.重构')
    assert.equal(parsed[1]?.content, '只改最小范围，顺手跑单测。')
  })

  it('保留代码围栏内的 --- 与 ## 标题且不加多余注释', () => {
    const content = [
      '请按下面模板输出：',
      '```md',
      '## 结论',
      '---',
      '内容',
      '```',
    ].join('\n')
    const md = serializePromptsMarkdown([{ tag: '模板', content }])
    assert.ok(!md.includes('<!-- prompt:begin -->'))
    const parsed = parsePromptsMarkdown(md)
    assert.equal(parsed.length, 1)
    assert.equal(parsed[0]?.content, content)
  })

  it('正文含裸 --- 或 ## 行时自动无损往返', () => {
    const tricky = '先输出：\n## 方案对比\n---\n最后给结论。'
    const md = serializePromptsMarkdown([
      { tag: '写作', content: tricky },
      { tag: '写作', content: '普通短句。' },
    ])
    const parsed = parsePromptsMarkdown(md)
    assert.equal(parsed.length, 2)
    assert.equal(parsed[0]?.content, tricky)
    assert.equal(parsed[1]?.content, '普通短句。')
  })

  it('同内容重复提示词拥有不同稳定 id，且 normalizeTag 清理杂字符', () => {
    assert.equal(normalizeTag('  ## 代码 . 评审  '), '代码.评审')
    assert.equal(normalizeTag('   '), DEFAULT_TAG)

    const md = serializePromptsMarkdown([
      { tag: '代码', content: '说人话。' },
      { tag: '代码', content: '说人话。' },
    ])
    const parsed = parsePromptsMarkdown(md)
    assert.equal(parsed.length, 2)
    assert.notEqual(parsed[0]?.id, parsed[1]?.id)
  })
})
