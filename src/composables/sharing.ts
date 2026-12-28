/**
 * sharing – calendar sharing through Radicale's map-based sharing API
 * (`/.sharing/v1/`, Radicale >= 3.7) plus OpenCloud's user search.
 *
 * Radicale user names are OpenCloud user ids, so a Graph user id is used
 * directly as the share's `User`. Paths in the API are relative to the DAV base.
 *
 * Topology this module relies on (checked against a live OpenCloud + Radicale):
 * the principal sits directly under the DAV base — `<base>/<user id>/` — so a
 * collection is addressed as `<base>/<user id>/<collection>/` and `map/list`
 * answers `PathMapped: "/<owner id>/<collection>/"`, `PathOrToken:
 * "/<recipient id>/<collection or token>/"`. A DAV server with a deeper
 * principal path (e.g. `/principals/users/<id>/`) is handled fail-closed:
 * `sharingContext()` then returns null instead of deriving a user name from a
 * structural path segment.
 */

import { davFetch, davUserId, useDAVClient } from './useDAVClient'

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

/** Percent-decoding never throws: a malformed escape stays as it is. */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** `url` as a path relative to the DAV base, always ending in `/`. */
function relativePath(baseUrl: string, url: string): string {
  const base = new URL(baseUrl, globalThis.location?.origin).pathname.replace(/\/+$/, '')
  const path = decodeSegment(new URL(url, baseUrl).pathname)
  const relative = path.startsWith(`${base}/`) ? path.slice(base.length) : path
  // zero-width match: a path without a trailing slash gets one too.
  return relative.replace(/\/*$/, '/')
}

export async function sharingContext(): Promise<SharingContext | null> {
  const { ensureReady, getState } = useDAVClient()
  if (!(await ensureReady('calendar'))) return null
  const state = getState('calendar')
  if (!state?.principalUrl) return null
  const baseUrl = state.baseUrl.replace(/\/+$/, '')
  // Same user id the rest of the app derives (M1): the first path segment beyond
  // the DAV base. Radicale user names are plain OpenCloud user ids, so the
  // segment is decoded.
  const me = decodeSegment(davUserId())
  // `davUserId()` falls back to 'shared' when discovery has not run; using that
  // as a user name would create shares for a non-existent user.
  if (!me || me === 'shared') return null
  // ...and that only *is* the user while the principal sits directly under the
  // DAV base. In a deeper layout ("/principals/users/<id>/", "/u/<id>/") the
  // first segment is structural - the same for every account - so addressing a
  // share with it would hit the wrong user. Switch sharing off instead of
  // guessing a user name.
  const principalPath = relativePath(baseUrl, state.principalUrl)
  if (principalPath !== `/${me}/`) {
    console.warn(
      '[planner] unexpected DAV principal layout, calendar sharing disabled:',
      state.principalUrl
    )
    return null
  }
  return { baseUrl, me }
}

/**
 * `/caldav/<user>/<collection>/` -> `/<user>/<collection>/`, the form the sharing
 * API uses. (`<user>` is the Radicale user name, not a literal path segment.)
 */
export function sharePath(ctx: SharingContext, url: string): string {
  return relativePath(ctx.baseUrl, url)
}

/**
 * A failed sharing request. Radicale reports trouble either as an HTTP status
 * (409 for a conflicting share row) or as `Status` in a 200 body ("conflict"),
 * so both are kept — the owner-side re-share has to recognise the conflict.
 */
export class SharingError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'SharingError'
    this.status = status
  }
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
  if (!resp.ok)
    throw new SharingError(`Sharing request ${hook} failed: ${resp.status}`, resp.status)
  const result = await resp.json()
  if (!accepted.includes(result.Status))
    throw new SharingError(`Sharing request ${hook}: ${result.Status}`)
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

/** True when the failure is "a share row for this path and user already exists". */
function isShareConflict(err: unknown): boolean {
  return err instanceof SharingError && (err.status === 409 || /conflict/i.test(err.message))
}

/**
 * Share a calendar, replacing a leftover share row of the same recipient.
 *
 * A recipient who *left* keeps their row: only the owner may delete it, the row
 * is flag-identical to a fresh invitation, and `map/create` for the same path
 * and user therefore answers 409. Deleting the row and creating it again is the
 * way out — it gives the recipient a new `PathOrToken`, i.e. a new invitation
 * that their local "left" marker (see `markShareLeft`) no longer hides.
 *
 * `shares` are the caller's already-loaded rows of this calendar (the owner's
 * half); an empty list is re-read from the server before giving up on the 409.
 */
export async function shareCalendar(
  ctx: SharingContext,
  calendar: { url: string; displayName: string },
  userId: string,
  canEdit: boolean,
  ownerName: string,
  shares: Share[] = []
): Promise<void> {
  try {
    await createShare(ctx, calendar, userId, canEdit, ownerName)
    return
  } catch (err) {
    if (!isShareConflict(err)) throw err

    const path = sharePath(ctx, calendar.url)
    const known = shares.length ? shares : await listShares(ctx).catch(() => [] as Share[])
    const stale = known.filter((row) => row.User === userId && row.PathMapped === path)
    // Nothing of ours is in the way: the conflict comes from somewhere else and
    // deleting an unrelated row would be worse than reporting it.
    if (!stale.length) throw err

    console.warn('[planner] replacing a leftover share row for', userId)
    for (const row of stale) await removeShare(ctx, row)
    await createShare(ctx, calendar, userId, canEdit, ownerName)
  }
}

// ── Recipient-side "left calendar" markers (F4) ────────────────────────────
//
// Leaving a shared calendar is `map/update` (Enabled false, Hidden true) — the
// row stays, and it is flag-identical to a fresh, never-accepted invitation, so
// the server cannot say which is which. Without a local note the invitation
// simply reappears in the pending list. The marker is per browser and per
// `PathOrToken` (`/<user>/<uuid>/`), so other accounts and re-created rows are
// unaffected; anything unreadable is treated as "no marker" (the invitation
// shows again, i.e. the behaviour before F4). The marker also keeps the
// calendar's name: a hidden share row comes back without `D:displayname`, so the
// "Left calendars" list could otherwise only say "Shared calendar".

/** `localStorage` key of the markers: `PathOrToken -> LeftMarker`. */
const LEFT_MARKERS_KEY = 'planner.sharing.left'

/** What a marker remembers about one left share. */
export interface LeftMarker {
  /** When the user left (ms since epoch). */
  leftAt: number
  /**
   * Display name of the calendar when it was left. A left row comes back from
   * the server without `D:displayname` (it is hidden/disabled), so without this
   * the row could only say "Shared calendar".
   */
  name?: string
}

type LeftMarkers = Record<string, LeftMarker>

function markerStorage(): Storage | null {
  try {
    // Access can throw when storage is blocked by the browser.
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * One stored marker, in the current shape. Markers written before the name was
 * kept are a plain timestamp (`1234567890`); those are still read (and simply
 * carry no name), so an upgrade never resurrects a left invitation.
 */
function toLeftMarker(value: unknown): LeftMarker | null {
  if (typeof value === 'number') return Number.isFinite(value) ? { leftAt: value } : null
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { leftAt, name } = value as { leftAt?: unknown; name?: unknown }
  if (typeof leftAt !== 'number' || !Number.isFinite(leftAt)) return null
  const trimmed = typeof name === 'string' ? name.trim() : ''
  return trimmed ? { leftAt, name: trimmed } : { leftAt }
}

function readLeftMarkers(): LeftMarkers {
  const storage = markerStorage()
  if (!storage) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(LEFT_MARKERS_KEY) || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const markers: LeftMarkers = {}
    for (const [token, value] of Object.entries(parsed as Record<string, unknown>)) {
      const marker = toLeftMarker(value)
      if (marker) markers[token] = marker
    }
    return markers
  } catch {
    return {}
  }
}

function writeLeftMarkers(markers: LeftMarkers): void {
  const storage = markerStorage()
  if (!storage) return
  try {
    if (Object.keys(markers).length) storage.setItem(LEFT_MARKERS_KEY, JSON.stringify(markers))
    else storage.removeItem(LEFT_MARKERS_KEY)
  } catch {
    // Quota/blocked storage: the marker is a convenience, never authoritative.
  }
}

/** True when this browser recorded that the user left the share. */
export function hasLeftShare(share: Pick<Share, 'PathOrToken'>): boolean {
  return share.PathOrToken in readLeftMarkers()
}

/**
 * Name the calendar had when it was left, or `undefined` (the caller then falls
 * back to the server row and finally to a generic label).
 */
export function leftShareName(token: string): string | undefined {
  return readLeftMarkers()[token]?.name
}

/**
 * Record that the user left a share, so the invitation does not come back.
 * `name` is kept because the server row stops carrying `D:displayname` once the
 * share is hidden.
 */
export function markShareLeft(share: Pick<Share, 'PathOrToken'>, name?: string): void {
  const trimmed = name?.trim()
  const marker: LeftMarker = trimmed
    ? { leftAt: Date.now(), name: trimmed }
    : { leftAt: Date.now() }
  writeLeftMarkers({ ...readLeftMarkers(), [share.PathOrToken]: marker })
}

/** Rejoined (or accepted): the row is a normal invitation again. */
export function clearShareLeft(share: Pick<Share, 'PathOrToken'>): void {
  const markers = readLeftMarkers()
  if (!(share.PathOrToken in markers)) return
  delete markers[share.PathOrToken]
  writeLeftMarkers(markers)
}

/**
 * Drop markers whose share row is gone (the owner deleted or re-created the
 * share) so the map cannot grow forever. Only call with a *successfully* listed
 * set of rows.
 */
export function pruneLeftMarkers(knownTokens: Iterable<string>): void {
  const markers = readLeftMarkers()
  const known = new Set(knownTokens)
  const kept: LeftMarkers = {}
  for (const [token, marker] of Object.entries(markers)) if (known.has(token)) kept[token] = marker
  if (Object.keys(kept).length !== Object.keys(markers).length) writeLeftMarkers(kept)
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
