/**
 * sharing – calendar sharing through Radicale's map-based sharing API
 * (`/.sharing/v1/`, Radicale >= 3.7) plus OpenCloud's user search.
 *
 * Radicale user names are OpenCloud user ids, so a Graph user id is used
 * directly as the share's `User`. Paths in the API are relative to the DAV base.
 */

import { davFetch, useDAVClient } from './useDAVClient'

export interface Share {
  PathOrToken: string
  PathMapped: string
  Owner: string
  User: string
  Permissions: string
  EnabledByUser: boolean
  HiddenByUser: boolean
  Properties: Record<string, string> | null
}

export interface Person {
  id: string
  displayName: string
}

export interface SharingContext {
  /** DAV base URL without trailing slash. */
  baseUrl: string
  /** The signed-in user's Radicale name. */
  me: string
}

export async function sharingContext(): Promise<SharingContext | null> {
  const { ensureReady, getState } = useDAVClient()
  if (!(await ensureReady('calendar'))) return null
  const state = getState('calendar')
  if (!state) return null
  const me = decodeURIComponent(state.principalUrl.split('/').filter(Boolean).pop() || '')
  return { baseUrl: state.baseUrl.replace(/\/+$/, ''), me }
}

/** `https://host/caldav/u/c/` → `/u/c/`, the form the sharing API uses. */
export function sharePath(ctx: SharingContext, url: string): string {
  const base = new URL(ctx.baseUrl, globalThis.location?.origin).pathname.replace(/\/+$/, '')
  const path = decodeURIComponent(new URL(url, ctx.baseUrl).pathname)
  const relative = path.startsWith(`${base}/`) ? path.slice(base.length) : path
  return relative.replace(/\/*$/, '/')
}

async function call(
  ctx: SharingContext,
  hook: string,
  body: object,
  accepted = ['success']
): Promise<any> {
  const resp = await davFetch(`${ctx.baseUrl}/.sharing/v1/${hook}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body)
  })
  if (!resp.ok) throw new Error(`Sharing request ${hook} failed: ${resp.status}`)
  const result = await resp.json()
  if (!accepted.includes(result.Status))
    throw new Error(`Sharing request ${hook}: ${result.Status}`)
  return result
}

/** All map shares the user owns or receives. Throws when sharing is switched off. */
export async function listShares(ctx: SharingContext): Promise<Share[]> {
  // Radicale answers `not-found` when there is simply no share yet.
  return (await call(ctx, 'map/list', {}, ['success', 'not-found'])).Content ?? []
}

export async function createShare(
  ctx: SharingContext,
  calendar: { url: string; displayName: string },
  userId: string,
  canEdit: boolean,
  ownerName: string
): Promise<void> {
  await call(ctx, 'map/create', {
    PathMapped: sharePath(ctx, calendar.url),
    PathOrToken: `/${userId}/${crypto.randomUUID()}/`,
    User: userId,
    Permissions: canEdit ? 'rw' : 'r',
    // The owner's half; the recipient still has to accept.
    Enabled: true,
    Hidden: false,
    Properties: {
      'D:displayname': ownerName ? `${calendar.displayName} (${ownerName})` : calendar.displayName
    }
  })
}

export async function removeShare(ctx: SharingContext, share: Share): Promise<void> {
  const { PathOrToken, PathMapped, User } = share
  await call(ctx, 'map/delete', { PathOrToken, PathMapped, User })
}

/** Recipient side: show (accept) or hide (leave) a calendar shared with me. */
export async function setShareAccepted(
  ctx: SharingContext,
  share: Share,
  accepted: boolean
): Promise<void> {
  await call(ctx, 'map/update', {
    PathOrToken: share.PathOrToken,
    Enabled: accepted,
    Hidden: !accepted
  })
}

export function isAccepted(share: Share): boolean {
  return share.EnabledByUser && !share.HiddenByUser
}

async function graph(path: string): Promise<any> {
  const resp = await davFetch(`${globalThis.location?.origin}/graph/v1.0/${path}`, {
    method: 'GET'
  })
  if (!resp.ok) throw new Error(`User lookup failed: ${resp.status}`)
  return resp.json()
}

export async function searchPeople(term: string): Promise<Person[]> {
  const query = encodeURIComponent(`"${term.replace(/"/g, '')}"`)
  return (await graph(`users?$search=${query}`)).value ?? []
}

/** Display name of a user id; a short id when the server does not tell. */
export async function personName(id: string): Promise<string> {
  try {
    return (await graph(`users/${encodeURIComponent(id)}`)).displayName || id.slice(0, 8)
  } catch {
    return id.slice(0, 8)
  }
}
