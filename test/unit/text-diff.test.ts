import { describe, expect, it } from 'vitest'
import { diffWords } from '#shared/utils/text-diff'

describe('diffWords', () => {
  it('marks nothing when the sentences are identical', () => {
    expect(diffWords('Save changes', 'Save changes')).toEqual({
      old: [{ type: 'same', text: 'Save changes' }],
      current: [{ type: 'same', text: 'Save changes' }],
    })
  })

  it('marks the removed and added words separately', () => {
    const result = diffWords('Save change', 'Save this change')
    expect(result.old).toEqual([{ type: 'same', text: 'Save change' }])
    expect(result.current).toEqual([
      { type: 'same', text: 'Save ' },
      { type: 'added', text: 'this ' },
      { type: 'same', text: 'change' },
    ])
  })

  it('handles CJK text character by character', () => {
    const result = diffWords('保存变更', '保存更改')
    expect(result.old).toEqual([
      { type: 'same', text: '保存' },
      { type: 'removed', text: '变' },
      { type: 'same', text: '更' },
    ])
    expect(result.current).toEqual([
      { type: 'same', text: '保存更' },
      { type: 'added', text: '改' },
    ])
  })

  it('reconstructs both original sentences from the segments', () => {
    const oldText = 'Delete {count} files now?'
    const newText = 'Delete {count} item'
    const result = diffWords(oldText, newText)
    expect(result.old.map((s) => s.text).join('')).toBe(oldText)
    expect(result.current.map((s) => s.text).join('')).toBe(newText)
  })
})
