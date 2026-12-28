import { beforeEach, describe, expect, it, vi } from 'vitest'

const davFetch = vi.fn()

/**
 * `sharingContext()` must take the user id from the shared derivation
 * (`davUserId()`), not from a path segment of its own — see M1.
 */
const dav = vi.hoisted(() => ({
  davUserId: vi.fn(() => 'me'),
  ensureReady: vi.fn(async () => true),
  getState: vi.fn(() => ({ baseUrl: 'https://cloud.example/caldav', principalUrl: '' }))
}))

vi.mock('../../src/composables/useDAVClient', () => ({
  davFetch: (...args: unknown[]) => davFetch(...args),
  davUserId: () => dav.davUserId(),
  useDAVClient: () => ({ ensureReady: dav.ensureReady, getState: dav.getState })
}))

import {
  createShare,
  listShares,
  shareCalendar,
  SharingError,
  sharePath,
  sharingContext
} from '../../src/composables/sharing'

const ctx = { baseUrl: 'https://cloud.example/caldav', me: 'me' }
const ok = (body: object) => new Response(JSON.stringify({ Status: 'success', ...body }))
const calendar = () => ({ url: 'https://cloud.example/caldav/me/cal/', displayName: 'Home' })

/** A share row of the owner: `me` shared `cal` with `them`. */
const row = (overrides: Record<string, unknown> = {}) =>
  ({
    PathOrToken: '/them/abc-123/',
    PathMapped: '/me/cal/',
    Owner: 'me',
    User: 'them',
    Permissions: 'rw',
    EnabledByUser: false,
    HiddenByUser: true,
    Properties: null,
    ...overrides
  }) as any

describe('sharing', () => {
  beforeEach(() => {
    davFetch.mockReset()
    dav.davUserId.mockReset()
    dav.davUserId.mockReturnValue('me')
    dav.ensureReady.mockReset()
    dav.ensureReady.mockResolvedValue(true)
    dav.getState.mockReset()
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/caldav/me/'
    })
  })

  it('turns collection URLs into paths relative to the DAV base', () => {
    expect(sharePath(ctx, 'https://cloud.example/caldav/me/cal')).toBe('/me/cal/')
  })

  it('creates an unaccepted share for the recipient', async () => {
    davFetch.mockResolvedValue(ok({}))
    const calendar = { url: 'https://cloud.example/caldav/me/cal/', displayName: 'Home' }
    await createShare(ctx, calendar, 'them', false, 'Ann')

    const [url, init] = davFetch.mock.calls[0]
    expect(url).toBe('https://cloud.example/caldav/.sharing/v1/map/create')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({
      PathMapped: '/me/cal/',
      User: 'them',
      Permissions: 'r',
      Properties: { 'D:displayname': 'Home (Ann)' }
    })
    expect(body.PathOrToken).toMatch(/^\/them\/[^/]+\/$/)
  })

  it('treats an empty share list as success', async () => {
    davFetch.mockResolvedValue(
      new Response(JSON.stringify({ Status: 'not-found', Lines: 0, Content: [] }))
    )
    await expect(listShares(ctx)).resolves.toEqual([])
  })

  it('throws when the server has sharing switched off', async () => {
    davFetch.mockResolvedValue(new Response('not found', { status: 404 }))
    await expect(listShares(ctx)).rejects.toThrow('404')
  })

  it('reports the HTTP status of a failed request', async () => {
    davFetch.mockResolvedValue(new Response('conflict', { status: 409 }))
    await expect(createShare(ctx, calendar(), 'them', true, 'Ann')).rejects.toMatchObject({
      name: 'SharingError',
      status: 409
    })
    // ...and the body status of a 200 with `Status: conflict`.
    davFetch.mockResolvedValue(new Response(JSON.stringify({ Status: 'conflict' })))
    const err = await createShare(ctx, calendar(), 'them', true, 'Ann').catch((e) => e)
    expect(err).toBeInstanceOf(SharingError)
    expect(err.status).toBe(0)
    expect(err.message).toContain('conflict')
  })
})

/**
 * Owner-side re-share (F4): a recipient who left keeps the share row (only the
 * owner may delete it), so `map/create` answers 409. Delete + create is the way
 * out — and it hands the recipient a new `PathOrToken`, i.e. a real invitation
 * again.
 */
describe('shareCalendar (owner re-share after the recipient left)', () => {
  beforeEach(() => {
    davFetch.mockReset()
  })

  it('shares normally and needs no extra request', async () => {
    davFetch.mockResolvedValue(ok({}))
    await shareCalendar(ctx, calendar(), 'them', true, 'Ann', [row()])

    expect(davFetch).toHaveBeenCalledTimes(1)
    expect(davFetch.mock.calls[0][0]).toBe('https://cloud.example/caldav/.sharing/v1/map/create')
  })

  it('replaces a leftover share row when the server answers 409', async () => {
    davFetch
      .mockResolvedValueOnce(new Response('conflict', { status: 409 }))
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok({}))

    await shareCalendar(ctx, calendar(), 'them', false, 'Ann', [row(), row({ User: 'sam' })])

    const hooks = davFetch.mock.calls.map(([url]) => String(url).split('/').pop())
    expect(hooks).toEqual(['create', 'delete', 'create'])
    // Only *their* row is deleted, with the fields map/delete needs.
    const body = JSON.parse(davFetch.mock.calls[1][1].body)
    expect(body).toEqual({ PathOrToken: '/them/abc-123/', PathMapped: '/me/cal/', User: 'them' })
    // The calendar is shared again afterwards, with the requested right.
    expect(JSON.parse(davFetch.mock.calls[2][1].body)).toMatchObject({
      User: 'them',
      Permissions: 'r'
    })
  })

  it('treats `Status: conflict` in a 200 body the same way', async () => {
    davFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ Status: 'conflict' })))
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok({}))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      await shareCalendar(ctx, calendar(), 'them', true, 'Ann', [row()])
    } finally {
      warn.mockRestore()
    }

    expect(davFetch).toHaveBeenCalledTimes(3)
    expect(String(davFetch.mock.calls[1][0])).toContain('map/delete')
  })

  it('lists the rows itself when the caller has none loaded', async () => {
    davFetch
      .mockResolvedValueOnce(new Response('conflict', { status: 409 }))
      .mockResolvedValueOnce(ok({ Content: [row()] }))
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok({}))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      await shareCalendar(ctx, calendar(), 'them', true, 'Ann')
    } finally {
      warn.mockRestore()
    }

    const hooks = davFetch.mock.calls.map(([url]) => String(url).split('/').pop())
    expect(hooks).toEqual(['create', 'list', 'delete', 'create'])
  })

  it('reports a 409 that no row of ours explains instead of deleting blindly', async () => {
    davFetch.mockResolvedValueOnce(new Response('conflict', { status: 409 }))

    await expect(
      shareCalendar(ctx, calendar(), 'them', true, 'Ann', [row({ User: 'sam' })])
    ).rejects.toMatchObject({ status: 409 })
    // No delete request: an unrelated share must not be touched.
    expect(davFetch).toHaveBeenCalledTimes(1)
  })

  it('lets a non-conflict failure through untouched', async () => {
    davFetch.mockResolvedValueOnce(new Response('forbidden', { status: 403 }))

    await expect(
      shareCalendar(ctx, calendar(), 'them', true, 'Ann', [row()])
    ).rejects.toMatchObject({ status: 403 })
    expect(davFetch).toHaveBeenCalledTimes(1)
  })

  it('reports the second failure when the replacement itself fails', async () => {
    davFetch
      .mockResolvedValueOnce(new Response('conflict', { status: 409 }))
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(new Response('boom', { status: 500 }))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    try {
      await expect(
        shareCalendar(ctx, calendar(), 'them', true, 'Ann', [row()])
      ).rejects.toMatchObject({ status: 500 })
    } finally {
      warn.mockRestore()
    }
  })
})

describe('sharingContext', () => {
  beforeEach(() => {
    dav.davUserId.mockReset()
    dav.davUserId.mockReturnValue('me')
    dav.ensureReady.mockReset()
    dav.ensureReady.mockResolvedValue(true)
    dav.getState.mockReset()
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/caldav/me/'
    })
  })

  it('derives the user from davUserId() for a principal directly under the base', async () => {
    await expect(sharingContext()).resolves.toEqual({
      // trailing slashes are stripped, so callers can append '/.sharing/v1/…'
      baseUrl: 'https://cloud.example/caldav',
      me: 'me'
    })
    expect(dav.davUserId).toHaveBeenCalled()
  })

  it('accepts a principal URL without a trailing slash', async () => {
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav/',
      principalUrl: 'https://cloud.example/caldav/me'
    })
    await expect(sharingContext()).resolves.toEqual({
      baseUrl: 'https://cloud.example/caldav',
      me: 'me'
    })
  })

  it('percent-decodes the user id, as the sharing API uses plain names', async () => {
    dav.davUserId.mockReturnValue('alan%40example.org')
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/caldav/alan%40example.org/'
    })
    await expect(sharingContext()).resolves.toMatchObject({ me: 'alan@example.org' })
  })

  it('keeps a malformed escape instead of throwing', async () => {
    dav.davUserId.mockReturnValue('100%')
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/caldav/100%/'
    })
    await expect(sharingContext()).resolves.toMatchObject({ me: '100%' })
  })

  it('returns null when discovery is not ready', async () => {
    dav.ensureReady.mockResolvedValue(false)
    await expect(sharingContext()).resolves.toBeNull()
    expect(dav.davUserId).not.toHaveBeenCalled()
  })

  it('returns null without a principal URL', async () => {
    dav.getState.mockReturnValue({ baseUrl: 'https://cloud.example/caldav', principalUrl: '' })
    await expect(sharingContext()).resolves.toBeNull()
  })

  it('refuses the "shared" placeholder of davUserId() as a user name', async () => {
    // davUserId() falls back to 'shared' before discovery ran; a share created
    // for that name would belong to nobody.
    dav.davUserId.mockReturnValue('shared')
    await expect(sharingContext()).resolves.toBeNull()
  })

  it('is fail-closed for a principal deeper than one segment (/caldav/u/<id>/)', async () => {
    // davUserId() would answer 'u' here — the same value for every account.
    dav.davUserId.mockReturnValue('u')
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/caldav/u/056fc874-dd7f-11ef-ba84-af6fca4b7289/'
    })
    await expect(sharingContext()).resolves.toBeNull()
  })

  it('is fail-closed for a /principals/users/<id>/ layout', async () => {
    // davUserId() would answer 'principals' here — again shared by all accounts.
    dav.davUserId.mockReturnValue('principals')
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/remote.php/dav',
      principalUrl:
        'https://cloud.example/remote.php/dav/principals/users/b1f74ec4-dd7e-11ef-a543-03775734d0f7/'
    })
    await expect(sharingContext()).resolves.toBeNull()
  })

  it('is fail-closed when the principal is outside the DAV base', async () => {
    dav.davUserId.mockReturnValue('me')
    dav.getState.mockReturnValue({
      baseUrl: 'https://cloud.example/caldav',
      principalUrl: 'https://cloud.example/other/me/'
    })
    await expect(sharingContext()).resolves.toBeNull()
  })
})
