// @vitest-environment jsdom
/**
 * Service state under parallel DAV calls.
 *
 * The Calendar view fetches several calendars at once. With a single boolean
 * `loading` flag the first call to finish reported "not loading" while other
 * calls were still running, and every call cleared `error` at its start — so a
 * successful sibling call could hide a concurrent failure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authState = vi.hoisted(() => ({ accessToken: 'test-token' }))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => ({ accessToken: authState.accessToken })
}))

import { useCalendarService } from '../../src/composables/useCalendarService'
import { useContactsService } from '../../src/composables/useContactsService'
import { resetDAVClient } from '../../src/composables/useDAVClient'

const CAL_DAV = 'http://localhost:3000/caldav/'
const CARD_DAV = 'http://localhost:3000/carddav/'
const CAL_A = 'http://localhost:3000/caldav/user-1/cal-a/'
const CAL_B = 'http://localhost:3000/caldav/user-1/cal-b/'

function xmlResponse(body: string): Response {
  return new Response(body, { status: 207, headers: { 'Content-Type': 'application/xml' } })
}

function principalXml(service: 'caldav' | 'carddav'): string {
  return `<?xml version="1.0"?>
    <d:multistatus xmlns:d="DAV:">
      <d:response>
        <d:href>/${service}/</d:href>
        <d:propstat>
          <d:prop>
            <d:current-user-principal><d:href>/${service}/user-1/</d:href></d:current-user-principal>
          </d:prop>
        </d:propstat>
      </d:response>
    </d:multistatus>`
}

function emptyReport(): Response {
  return xmlResponse('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>')
}

interface Deferred {
  promise: Promise<Response>
  resolve: (response: Response) => void
}

function deferred(): Deferred {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

/** Fetch stub that answers discovery immediately and lets tests gate REPORTs. */
function stubbedFetch(reportResponses: Record<string, Deferred | Response>) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const requestUrl = String(url)
    const method = init?.method ?? 'GET'

    if (method === 'PROPFIND' && requestUrl === CAL_DAV) return xmlResponse(principalXml('caldav'))
    if (method === 'PROPFIND' && requestUrl === CARD_DAV)
      return xmlResponse(principalXml('carddav'))
    if (method === 'REPORT') {
      const entry = reportResponses[requestUrl]
      if (!entry) return new Response('', { status: 500 })
      return entry instanceof Response ? entry : entry.promise
    }
    return new Response('', { status: 500 })
  })
}

/** Wait until the fetch mock has seen `count` REPORT requests. */
async function waitForReports(fetchMock: ReturnType<typeof vi.fn>, count: number): Promise<void> {
  await vi.waitFor(() => {
    const reports = fetchMock.mock.calls.filter(
      (call) => (call[1] as RequestInit | undefined)?.method === 'REPORT'
    )
    expect(reports).toHaveLength(count)
  })
}

beforeEach(() => {
  resetDAVClient()
})

afterEach(() => {
  vi.unstubAllGlobals()
  resetDAVClient()
})

describe('useCalendarService – loading/error under parallel fetches', () => {
  it('keeps loading true while any call is in flight and keeps a concurrent failure', async () => {
    const reportA = deferred()
    const reportB = deferred()
    const fetchMock = stubbedFetch({ [CAL_A]: reportA, [CAL_B]: reportB })
    vi.stubGlobal('fetch', fetchMock)

    const { loading, error, fetchEvents } = useCalendarService()

    const pendingA = fetchEvents(CAL_A)
    const pendingB = fetchEvents(CAL_B)
    await waitForReports(fetchMock, 2)

    expect(loading.value).toBe(true)

    // First call succeeds while the second is still running.
    reportA.resolve(emptyReport())
    await pendingA

    expect(error.value).toBeNull()
    expect(loading.value).toBe(true)

    // Second call fails — its error must not be hidden by the successful sibling.
    reportB.resolve(new Response('', { status: 500 }))
    await pendingB

    expect(loading.value).toBe(false)
    expect(error.value).toContain('calendar-query failed')
  })

  it('clears a previous error when a fresh top-level fetch starts and succeeds', async () => {
    vi.stubGlobal('fetch', stubbedFetch({ [CAL_A]: new Response('', { status: 500 }) }))

    const { loading, error, fetchEvents } = useCalendarService()

    await fetchEvents(CAL_A)
    expect(error.value).toContain('calendar-query failed')

    vi.stubGlobal('fetch', stubbedFetch({ [CAL_A]: emptyReport() }))
    const pending = fetchEvents(CAL_A)
    expect(loading.value).toBe(true)
    await pending

    expect(error.value).toBeNull()
    expect(loading.value).toBe(false)
  })
})

describe('useContactsService – loading/error under parallel fetches', () => {
  it('keeps loading true while any address book query is in flight', async () => {
    const reportA = deferred()
    const reportB = deferred()
    const bookA = 'http://localhost:3000/carddav/user-1/a/'
    const bookB = 'http://localhost:3000/carddav/user-1/b/'
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const requestUrl = String(url)
      const method = init?.method ?? 'GET'
      if (method === 'PROPFIND' && requestUrl === CARD_DAV)
        return xmlResponse(principalXml('carddav'))
      if (method === 'REPORT') {
        const entry = requestUrl.startsWith(bookA) ? reportA : reportB
        return entry.promise
      }
      return new Response('', { status: 500 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { loading, error, fetchContacts } = useContactsService()

    const pendingA = fetchContacts(bookA)
    const pendingB = fetchContacts(bookB)
    await waitForReports(fetchMock, 2)

    expect(loading.value).toBe(true)

    reportA.resolve(emptyReport())
    await pendingA
    expect(loading.value).toBe(true)

    reportB.resolve(new Response('', { status: 500 }))
    await pendingB
    expect(loading.value).toBe(false)
    expect(error.value).toContain('addressbook-query failed')
  })
})

/**
 * CalDAV has no resourcetype for "task list": a VTODO-only collection is a
 * `<calendar/>` like any other and differs only in
 * `supported-calendar-component-set`. The calendar list must therefore keep it
 * out (owner side *and* shared/mapped copies), while an absent set means the
 * server default (Radicale: VEVENT+VTODO+VJOURNAL) and has to stay.
 */
describe('fetchCalendars – VTODO-only collections are not calendars', () => {
  /** `componentSet` null = the property is missing entirely (server default). */
  function collection(href: string, displayName: string, componentSet: string[] | null): string {
    const set =
      componentSet === null
        ? ''
        : `\n                <cs:supported-calendar-component-set>${componentSet
            .map((name) => `<cs:comp name="${name}"/>`)
            .join('')}</cs:supported-calendar-component-set>`
    return `            <d:response>
              <d:href>${href}</d:href>
              <d:propstat>
                <d:prop>
                  <d:resourcetype><d:collection/><cs:calendar/></d:resourcetype>
                  <d:displayname>${displayName}</d:displayname>${set}
                </d:prop>
                <d:status>HTTP/1.1 200 OK</d:status>
              </d:propstat>
            </d:response>`
  }

  function stubDiscovery(collections: string) {
    const propfind = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const requestUrl = String(url)
      if (init?.method === 'PROPFIND' && requestUrl === CAL_DAV)
        return xmlResponse(principalXml('caldav'))
      if (init?.method === 'PROPFIND' && requestUrl === 'http://localhost:3000/caldav/user-1/') {
        return xmlResponse(
          `<?xml version="1.0"?>
          <d:multistatus xmlns:d="DAV:" xmlns:cs="urn:ietf:params:xml:ns:caldav">
${collections}
          </d:multistatus>`
        )
      }
      return new Response('', { status: 500 })
    })
    vi.stubGlobal('fetch', propfind)
    return propfind
  }

  it('keeps VEVENT-capable and "server default" collections, drops VTODO-only ones', async () => {
    stubDiscovery(
      [
        collection('/caldav/user-1/personal/', 'Personal', ['VEVENT']),
        // Owner-side task list (the case the user hit in Settings).
        collection('/caldav/user-1/tasks/', 'Tasks', ['VTODO']),
        // Shared VTODO list: a mapped collection under the same home, same wire shape.
        collection('/caldav/user-1/team-tasks-share/', 'Team Tasks (Mary)', ['VTODO']),
        // Shared VEVENT calendar: must stay.
        collection('/caldav/user-1/team-share/', 'Team (Ann)', ['VEVENT']),
        // Mixed lists accept events too.
        collection('/caldav/user-1/mixed/', 'Mixed', ['VEVENT', 'VTODO']),
        // Absent component set = server default (VEVENT+VTODO+VJOURNAL): keep it,
        // otherwise calendars disappear on servers that omit the property.
        collection('/caldav/user-1/legacy/', 'Legacy', null)
      ].join('\n')
    )

    const { fetchCalendars } = useCalendarService()
    const calendars = await fetchCalendars()

    expect(calendars.map((cal) => cal.displayName).sort()).toEqual([
      'Legacy',
      'Mixed',
      'Personal',
      'Team (Ann)'
    ])
    // Explicitly: neither the own nor the shared task list is a calendar.
    expect(calendars.map((cal) => cal.url)).not.toContain(
      'http://localhost:3000/caldav/user-1/tasks/'
    )
    expect(calendars.map((cal) => cal.url)).not.toContain(
      'http://localhost:3000/caldav/user-1/team-tasks-share/'
    )
  })

  /** Count the MKCOL writes the auto-create fallback would send. */
  function trackCreations(propfind: ReturnType<typeof stubDiscovery>): string[] {
    const created: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        if (init?.method === 'MKCOL') {
          created.push(String(url))
          return new Response('', { status: 201 })
        }
        return propfind(url, init)
      })
    )
    return created
  }

  it('does not create a calendar when the user only has task lists', async () => {
    // The auto-create fallback looks at the unfiltered discovery: having VTODO
    // lists means the account is set up, so opening Settings → Data must not
    // write an empty default calendar onto the server (user decision, Option B).
    const created = trackCreations(
      stubDiscovery(
        [
          collection('/caldav/user-1/tasks/', 'Tasks', ['VTODO']),
          collection('/caldav/user-1/team-tasks-share/', 'Team Tasks (Mary)', ['VTODO'])
        ].join('\n')
      )
    )

    const { fetchCalendars } = useCalendarService()
    const calendars = await fetchCalendars()

    expect(calendars).toEqual([])
    expect(created).toEqual([])
  })

  it('creates the first-run default calendar when there is no collection at all', async () => {
    const created = trackCreations(stubDiscovery(''))

    const { fetchCalendars } = useCalendarService()
    const calendars = await fetchCalendars()

    expect(calendars.map((cal) => cal.url)).toEqual([
      'http://localhost:3000/caldav/user-1/default-calendar/'
    ])
    expect(created).toEqual(['http://localhost:3000/caldav/user-1/default-calendar/'])
  })

  it('leaves the auto-create alone when the caller opts out', async () => {
    // Background consumers pass `{ autoCreate: false }` (see useCalendarService).
    const created = trackCreations(stubDiscovery(''))

    const { fetchCalendars } = useCalendarService()
    const calendars = await fetchCalendars({ autoCreate: false })

    expect(calendars).toEqual([])
    expect(created).toEqual([])
  })
})

describe('fetchCalendars – colours from the Apple iCal namespace', () => {
  it('requests calendar-color in both namespaces and normalises the value', async () => {
    const propfind = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const requestUrl = String(url)
      if (init?.method === 'PROPFIND' && requestUrl === CAL_DAV)
        return xmlResponse(principalXml('caldav'))
      if (init?.method === 'PROPFIND' && requestUrl === 'http://localhost:3000/caldav/user-1/') {
        return xmlResponse(`<?xml version="1.0"?>
          <d:multistatus xmlns:d="DAV:" xmlns:cs="urn:ietf:params:xml:ns:caldav" xmlns:ICAL="http://apple.com/ns/ical/">
            <d:response>
              <d:href>/caldav/user-1/apple-cal/</d:href>
              <d:propstat>
                <d:prop>
                  <d:resourcetype><d:collection/><cs:calendar/></d:resourcetype>
                  <d:displayname>Apple Calendar</d:displayname>
                </d:prop>
                <d:status>HTTP/1.1 200 OK</d:status>
              </d:propstat>
              <d:propstat>
                <d:prop><cs:calendar-color/></d:prop>
                <d:status>HTTP/1.1 404 Not Found</d:status>
              </d:propstat>
              <d:propstat>
                <d:prop><ICAL:calendar-color>#E5484DFF</ICAL:calendar-color></d:prop>
                <d:status>HTTP/1.1 200 OK</d:status>
              </d:propstat>
            </d:response>
            <d:response>
              <d:href>/caldav/user-1/plain/</d:href>
              <d:propstat>
                <d:prop>
                  <d:resourcetype><d:collection/><cs:calendar/></d:resourcetype>
                  <d:displayname>Plain</d:displayname>
                </d:prop>
                <d:status>HTTP/1.1 200 OK</d:status>
              </d:propstat>
            </d:response>
          </d:multistatus>`)
      }
      return new Response('', { status: 500 })
    })
    vi.stubGlobal('fetch', propfind)

    const { fetchCalendars } = useCalendarService()
    const calendars = await fetchCalendars()

    expect(calendars.map((cal) => cal.color)).toEqual(['#E5484D', '#00677F'])

    // The Apple namespace must actually be requested (otherwise other clients'
    // colours never reach the browser).
    const calendarsPropfind = propfind.mock.calls.find(
      (call) => String(call[0]) === 'http://localhost:3000/caldav/user-1/'
    )
    const body = String((calendarsPropfind?.[1] as RequestInit | undefined)?.body ?? '')
    expect(body).toContain('http://apple.com/ns/ical/')
    expect(body).toContain('calendar-color')
  })
})
