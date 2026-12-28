// @vitest-environment happy-dom
/**
 * Recipient-side "left calendar" markers (F4).
 *
 * Leaving a shared calendar is `map/update` (Enabled false, Hidden true): the
 * row stays and is flag-identical to a fresh invitation, and only the owner may
 * delete it. The local marker is therefore the only thing that can keep a left
 * calendar out of the pending list — these tests pin its behaviour, including
 * the calendar name it remembers (a hidden row comes back without
 * `D:displayname`) and every "storage does not cooperate" case (fail-safe: the
 * invitation shows again rather than an exception).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@opencloud-eu/web-pkg', () => ({ useAuthStore: () => ({}) }))
vi.mock('../../src/composables/useDAVClient', () => ({
  davFetch: vi.fn(),
  davUserId: () => 'me',
  useDAVClient: () => ({
    ensureReady: async (): Promise<boolean> => true,
    getState: (): null => null
  })
}))

import {
  clearShareLeft,
  hasLeftShare,
  leftShareName,
  markShareLeft,
  pruneLeftMarkers
} from '../../src/composables/sharing'

const KEY = 'planner.sharing.left'
const A = { PathOrToken: '/me/aaaa-1111/' }
const B = { PathOrToken: '/me/bbbb-2222/' }

function stored(): Record<string, unknown> {
  return JSON.parse(localStorage.getItem(KEY) ?? 'null')
}

describe('left-calendar markers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('remembers a left share by its PathOrToken and keeps the name', () => {
    expect(hasLeftShare(A)).toBe(false)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()

    markShareLeft(A, 'Team (Ann)')

    expect(hasLeftShare(A)).toBe(true)
    expect(leftShareName(A.PathOrToken)).toBe('Team (Ann)')
    // Per row: another calendar's invitation is untouched.
    expect(hasLeftShare(B)).toBe(false)
    const markers = stored() as Record<string, { leftAt: number; name?: string }>
    expect(Object.keys(markers)).toEqual([A.PathOrToken])
    expect(markers[A.PathOrToken]).toEqual({ leftAt: expect.any(Number), name: 'Team (Ann)' })
  })

  it('writes the same marker without a name when none is known', () => {
    markShareLeft(A)

    expect(hasLeftShare(A)).toBe(true)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()
    expect(stored()[A.PathOrToken]).toEqual({ leftAt: expect.any(Number) })

    // An empty or whitespace-only name is no name.
    markShareLeft(B, '   ')
    expect(leftShareName(B.PathOrToken)).toBeUndefined()
  })

  it('stores the name trimmed', () => {
    markShareLeft(A, '  Team (Ann)  ')
    expect(leftShareName(A.PathOrToken)).toBe('Team (Ann)')
  })

  it('reads markers written by the previous version (a bare timestamp)', () => {
    // Format before the name was kept: `{ "<token>": 1700000000000 }`.
    localStorage.setItem(KEY, JSON.stringify({ [A.PathOrToken]: 1_700_000_000_000 }))

    expect(hasLeftShare(A)).toBe(true)
    // Nothing to show, but the invitation must stay hidden.
    expect(leftShareName(A.PathOrToken)).toBeUndefined()

    // Mixed store: the old entry survives a new marker being written.
    markShareLeft(B, 'Team (Ann)')
    expect(hasLeftShare(A)).toBe(true)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()
    expect(leftShareName(B.PathOrToken)).toBe('Team (Ann)')
    // ...and is migrated to the current shape on write.
    expect(stored()[A.PathOrToken]).toEqual({ leftAt: 1_700_000_000_000 })
  })

  it('forgets the marker (and its name) when the user rejoins', () => {
    markShareLeft(A, 'Team (Ann)')
    markShareLeft(B, 'Private')

    clearShareLeft(A)

    expect(hasLeftShare(A)).toBe(false)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()
    expect(hasLeftShare(B)).toBe(true)
    expect(leftShareName(B.PathOrToken)).toBe('Private')
    expect(Object.keys(stored())).toEqual([B.PathOrToken])
  })

  it('drops the storage key when the last marker is cleared', () => {
    markShareLeft(A, 'Team (Ann)')
    clearShareLeft(A)

    expect(localStorage.getItem(KEY)).toBeNull()
    // Clearing an unknown row is a no-op, not an error.
    expect(() => clearShareLeft(A)).not.toThrow()
  })

  it('treats an unreadable store as "no marker" (the invitation shows again)', () => {
    localStorage.setItem(KEY, 'not json at all')
    expect(hasLeftShare(A)).toBe(false)

    // Valid JSON of the wrong shape / with junk values.
    localStorage.setItem(
      KEY,
      JSON.stringify({
        [A.PathOrToken]: 'yesterday',
        other: null,
        [B.PathOrToken]: { leftAt: 'soon', name: 'Broken' }
      })
    )
    expect(hasLeftShare(A)).toBe(false)
    expect(hasLeftShare(B)).toBe(false)
    expect(leftShareName(B.PathOrToken)).toBeUndefined()

    expect(() => markShareLeft(A, 'Team (Ann)')).not.toThrow()
    expect(hasLeftShare(A)).toBe(true)
  })

  it('survives blocked or missing storage', () => {
    // No `localStorage` at all (e.g. a browser that blocks it).
    vi.stubGlobal('localStorage', undefined)
    expect(hasLeftShare(A)).toBe(false)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()
    expect(() => markShareLeft(A, 'Team (Ann)')).not.toThrow()
    expect(() => clearShareLeft(A)).not.toThrow()
    expect(() => pruneLeftMarkers([])).not.toThrow()
    expect(hasLeftShare(A)).toBe(false)
    vi.unstubAllGlobals()

    // A storage whose writes throw (quota, private mode) is not fatal either.
    const throwing = {
      getItem: (): string | null => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {}
    } as unknown as Storage
    vi.stubGlobal('localStorage', throwing)
    expect(() => markShareLeft(A, 'Team (Ann)')).not.toThrow()
    expect(hasLeftShare(A)).toBe(false)
  })

  it('prunes markers of rows that no longer exist', () => {
    markShareLeft(A, 'Team (Ann)')
    markShareLeft(B, 'Private')

    // The owner deleted/re-created the share behind A: its token is gone.
    pruneLeftMarkers([B.PathOrToken])

    expect(hasLeftShare(A)).toBe(false)
    expect(leftShareName(A.PathOrToken)).toBeUndefined()
    expect(hasLeftShare(B)).toBe(true)
    expect(leftShareName(B.PathOrToken)).toBe('Private')
    // Nothing to do when every marker is still backed by a row.
    const before = localStorage.getItem(KEY)
    pruneLeftMarkers([A.PathOrToken, B.PathOrToken])
    expect(localStorage.getItem(KEY)).toBe(before)
  })

  it('prunes old-shape markers as well', () => {
    localStorage.setItem(KEY, JSON.stringify({ [A.PathOrToken]: 1_700_000_000_000 }))
    markShareLeft(B, 'Private')

    pruneLeftMarkers([])

    expect(localStorage.getItem(KEY)).toBeNull()
  })
})
