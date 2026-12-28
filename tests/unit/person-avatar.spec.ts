// @vitest-environment happy-dom
/**
 * Regression test for the PersonAvatar initials fix (issue #1 bug class):
 * word initials must be taken per Unicode code point, not per UTF-16 code
 * unit, so emoji names do not render as broken surrogate halves. Mirrors the
 * contactInitials regression in tests/unit/issue-regressions.spec.ts (main);
 * PersonAvatar is stubbed in the sharing specs, so without this file no test
 * would exercise the initials computation at all.
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'

import PersonAvatar from '../../src/components/PersonAvatar.vue'

function initialsOf(name: string): string {
  return mount(PersonAvatar, { props: { name } }).text()
}

describe('PersonAvatar initials are surrogate-safe', () => {
  it('keeps a full emoji code point as last-word initial', () => {
    // 💕 is U+1F495, a surrogate pair in UTF-16 (0xD83D 0xDC95); [0] indexing
    // returned only the high surrogate 0xD83D and rendered a broken glyph.
    expect(initialsOf('Jane 💕')).toBe('J💕')
  })

  it('keeps a full emoji code point as first-word initial', () => {
    expect(initialsOf('💕')).toBe('💕')
    expect(initialsOf('anna-maria 💕')).toBe('A💕')
  })

  it('keeps the ? fallback for empty names', () => {
    expect(initialsOf('')).toBe('?')
    expect(initialsOf('   ')).toBe('?')
  })

  it('keeps the first+last word semantics for plain names', () => {
    expect(initialsOf('Alan Turing')).toBe('AT')
    expect(initialsOf('Jane 💕 Extra')).toBe('JE')
  })
})
