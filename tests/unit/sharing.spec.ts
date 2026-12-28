import { beforeEach, describe, expect, it, vi } from 'vitest'

const davFetch = vi.fn()
vi.mock('../../src/composables/useDAVClient', () => ({
  davFetch: (...args: unknown[]) => davFetch(...args),
  useDAVClient: () => ({})
}))

import { createShare, listShares, sharePath } from '../../src/composables/sharing'

const ctx = { baseUrl: 'https://cloud.example/caldav', me: 'me' }
const ok = (body: object) => new Response(JSON.stringify({ Status: 'success', ...body }))

describe('sharing', () => {
  beforeEach(() => davFetch.mockReset())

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
})
