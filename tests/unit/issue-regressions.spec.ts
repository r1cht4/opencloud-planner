/**
 * Regression tests for GitHub issues #1 and #4.
 *
 * Issue #1: contactInitials split UTF-16 surrogate pairs when a name word
 *           starts with an emoji (charAt(0) returns half a code point).
 * Issue #4a: ensureVtimezone generated the VTIMEZONE window starting Jan 1 of
 *            the event's own year, so events before the first DST transition
 *            (Jan–Mar) had no matching observance and ical.js treated them
 *            as UTC. Fix: the window now starts one year earlier.
 * Issue #4b: minutesToWallClock in seriesEdit.ts formatted a UTC-based
 *            timestamp with local getters, shifting the result by the
 *            browser's UTC offset in any non-UTC timezone.
 * Issue #4c: ensureVtimezone never replaced an existing VTIMEZONE, so an event
 *            moved across a year boundary kept the stale zone (generated for
 *            the old year window). Fix: generated zones carry an
 *            X-PLANNER-GENERATED:<fromYear>-<toYear> marker; our own zones are
 *            regenerated when the window no longer covers the request, foreign
 *            zones (no marker) are still never touched.
 *
 * The #4a end-to-end tests stub Intl.DateTimeFormat so that getLocalTimeZone()
 * returns 'Europe/Berlin' regardless of the ambient TZ. Offset probing
 * (zoneOffsetMsAt) still uses the real Intl.DateTimeFormat with explicit
 * timeZone arguments, so generateVTimezone works correctly.
 *
 * Run with TZ=Europe/Berlin to verify #4b: the series-edit tests must pass
 * in any timezone, not just UTC.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contactInitials } from '../../src/composables/contactAvatar'
import { shiftSeriesTimes } from '../../src/ics/seriesEdit'
import { ensureVtimezone, generateVTimezone } from '../../src/composables/vtimezone'
import { getICAL } from '../../src/ics/ical'
import { buildIcs, patchIcs } from '../../src/composables/useCalendarService'

/**
 * Stub only the no-argument Intl.DateTimeFormat call that getLocalTimeZone()
 * makes. Calls with explicit locale/options (used by zoneOffsetMsAt for offset
 * probing) delegate to the real implementation.
 */
function stubLocalTz(tzid: string) {
  const RealDateTimeFormat = Intl.DateTimeFormat
  vi.stubGlobal('Intl', {
    ...Intl,
    DateTimeFormat: function (locales?: any, options?: any) {
      if (locales === undefined && options === undefined) {
        return { resolvedOptions: () => ({ timeZone: tzid }) }
      }
      return new RealDateTimeFormat(locales, options)
    }
  } as any)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Issue #1: contactInitials handles emoji surrogate pairs', () => {
  it('returns the full emoji code point, not half a surrogate pair', () => {
    // 💕 is U+1F495 — a surrogate pair in UTF-16 (0xD83D 0xDC95).
    // charAt(0) returned only 0xD83D, rendering as a broken unicode box.
    const result = contactInitials('Jane 💕')
    expect(result).toBe('J💕')
  })

  it('handles emoji as first name word', () => {
    const result = contactInitials('🎉 Party')
    expect(result).toBe('🎉P')
  })

  it('still works for normal names', () => {
    expect(contactInitials('Maria Weber')).toBe('MW')
    expect(contactInitials('John')).toBe('J')
    expect(contactInitials('')).toBe('')
  })

  it('handles CJK characters (also outside BMP)', () => {
    // 𠮷 is U+20BB7 — a CJK extension B character, also a surrogate pair
    const result = contactInitials('𠮷 Tanaka')
    expect(result).toBe('𠮷T')
  })
})

describe('Issue #4b: shiftSeriesTimes is timezone-independent', () => {
  // These tests must pass with ANY TZ setting (e.g. TZ=Europe/Berlin).
  // Before the fix, minutesToWallClock used local getters on a UTC-based
  // timestamp, shifting results by the UTC offset.

  const base = {
    masterStart: '2026-01-05 09:00',
    masterEnd: '2026-01-05 10:00',
    oldOccStart: '2026-11-23 09:00',
    isAllDay: false
  }

  it('round-trips wall-clock strings exactly (no timezone shift)', () => {
    const result = shiftSeriesTimes({
      ...base,
      newOccStart: '2026-11-23 09:00',
      newOccEnd: '2026-11-23 10:00'
    })
    expect(result.start).toBe('2026-01-05 09:00')
    expect(result.end).toBe('2026-01-05 10:00')
    expect(result.changed).toBe(false)
  })

  it('shifting by +1h produces exactly +1h wall-clock, regardless of TZ', () => {
    const result = shiftSeriesTimes({
      ...base,
      newOccStart: '2026-11-23 10:00',
      newOccEnd: '2026-11-23 11:00'
    })
    expect(result.start).toBe('2026-01-05 10:00')
    expect(result.end).toBe('2026-01-05 11:00')
  })

  it('shifting across midnight stays on the correct date', () => {
    const result = shiftSeriesTimes({
      masterStart: '2026-01-05 23:00',
      masterEnd: '2026-01-06 00:00',
      oldOccStart: '2026-11-23 23:00',
      newOccStart: '2026-11-24 00:00',
      newOccEnd: '2026-11-24 01:00',
      isAllDay: false
    })
    expect(result.start).toBe('2026-01-06 00:00')
    expect(result.end).toBe('2026-01-06 01:00')
  })

  it('all-day values round-trip without a time part', () => {
    const result = shiftSeriesTimes({
      masterStart: '2026-01-05',
      masterEnd: '2026-01-06',
      oldOccStart: '2026-11-23',
      newOccStart: '2026-11-26',
      newOccEnd: '2026-11-27',
      isAllDay: true
    })
    expect(result.start).toBe('2026-01-08')
    expect(result.end).toBe('2026-01-09')
    expect(result.start).not.toContain(' ')
    expect(result.end).not.toContain(' ')
  })

  it('negative deltas work correctly across month boundaries', () => {
    const result = shiftSeriesTimes({
      masterStart: '2026-03-01 09:00',
      masterEnd: '2026-03-01 10:00',
      oldOccStart: '2026-11-23 09:00',
      newOccStart: '2026-11-20 09:00',
      newOccEnd: '2026-11-20 10:00',
      isAllDay: false
    })
    // -3 days from March 1 = Feb 26 (2026 is not a leap year)
    expect(result.start).toBe('2026-02-26 09:00')
    expect(result.end).toBe('2026-02-26 10:00')
  })
})

describe('Issue #4a: VTIMEZONE window starts before the event year', () => {
  beforeEach(() => {
    // buildIcs tags events with the ambient local zone. Stub it to Berlin
    // so the end-to-end tests are independent of the runner's TZ.
    stubLocalTz('Europe/Berlin')
  })

  it('generateVTimezone with year-1 window includes previous-year transitions', () => {
    // With the fix, ensureVtimezone calls generateVTimezone(tzid, year-1, year+5).
    // For an event in 2026, the window is [2025, 2031).
    const vtz = generateVTimezone('Europe/Berlin', 2025, 2031)!
    // 2025 transitions (year - 1) — these cover Jan-Mar 2026 events
    expect(vtz).toContain('RDATE:20250330T020000')
    expect(vtz).toContain('RDATE:20251026T030000')
    // 2026 transitions (event year)
    expect(vtz).toContain('RDATE:20260329T020000')
    expect(vtz).toContain('RDATE:20261025T030000')
    // 2030 transitions (year + 4, last full year in [2025, 2031))
    expect(vtz).toContain('RDATE:20300331T020000')
    expect(vtz).toContain('RDATE:20301027T030000')
  })

  it('buildIcs embeds a VTIMEZONE covering January events (year-1 window)', async () => {
    // End-to-end: build an ICS for a January event. With the fix, the
    // VTIMEZONE window starts in 2025 (year - 1), so 2025 RDATEs are present.
    // Without the fix, the window started at 2026-01-01 and January events
    // had no matching observance (ical.js treated them as UTC).
    const ics = await buildIcs({
      id: 'test-jan-event',
      title: 'January Event',
      start: '2026-01-15 09:00',
      end: '2026-01-15 10:00'
    })
    expect(ics).toContain('BEGIN:VTIMEZONE')
    expect(ics).toContain('TZID:Europe/Berlin')
    // The window starts in 2025 (year - 1), so 2025 RDATEs must be present
    expect(ics).toContain('RDATE:20250330T020000')
    expect(ics).toContain('RDATE:20251026T030000')
    // VTIMEZONE must precede VEVENT (RFC 5545 ordering)
    const vtimezoneIdx = ics.indexOf('BEGIN:VTIMEZONE')
    const veventIdx = ics.indexOf('BEGIN:VEVENT')
    expect(vtimezoneIdx).toBeLessThan(veventIdx)
  })

  it('buildIcs does not duplicate an existing VTIMEZONE', async () => {
    // buildIcs creates a fresh VCALENDAR each time, so this tests that
    // ensureVtimezone adds exactly one VTIMEZONE per calendar.
    const ics = await buildIcs({
      id: 'test-no-dup',
      title: 'No Duplicate',
      start: '2026-06-15 09:00',
      end: '2026-06-15 10:00'
    })
    const matches = ics.match(/BEGIN:VTIMEZONE/g)
    expect(matches?.length).toBe(1)
  })

  it('old window (starting at event year) misses previous-year transitions', () => {
    // Demonstrates the bug: generating from the event year (2026) means the
    // window starts 2026-01-01. The first transition found is 2026-03-29.
    // An event on 2026-01-15 has no observance covering it before that date.
    const vtz = generateVTimezone('Europe/Berlin', 2026, 2030)!
    expect(vtz).not.toContain('RDATE:20250330T020000')
    expect(vtz).not.toContain('RDATE:20251026T030000')
    expect(vtz).toContain('RDATE:20260329T020000')
  })
})

/**
 * Build a minimal VCALENDAR with one VEVENT and, optionally, one VTIMEZONE.
 * `position` mirrors the two shapes we see in the wild: our own files put the
 * VTIMEZONE first (buildIcs attaches the VEVENT last), foreign files may list
 * it after the VEVENT.
 */
async function makeCalendar(vtimezoneText?: string, position: 'before' | 'after' = 'before') {
  const ical = await getICAL()
  const comp = new ical.Component('vcalendar')
  comp.updatePropertyWithValue('version', '2.0')
  comp.updatePropertyWithValue('prodid', '-//Test//EN')
  const vevent = new ical.Component('vevent')
  vevent.updatePropertyWithValue('uid', 'tz-test-1')
  const vtimezone = vtimezoneText ? new ical.Component(ical.parse(vtimezoneText)) : null
  if (vtimezone && position === 'before') comp.addSubcomponent(vtimezone)
  comp.addSubcomponent(vevent)
  if (vtimezone && position === 'after') comp.addSubcomponent(vtimezone)
  return { ical, comp }
}

/** A foreign (Thunderbird-style) zone: RRULE-based, historical offsets, no marker. */
const FOREIGN_VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE'
].join('\r\n')

describe('Issue #4c: self-generated VTIMEZONEs are replaced when stale', () => {
  beforeEach(() => {
    // The patchIcs test goes through buildIcs, which tags events with the
    // ambient local zone — stub it so the test is TZ-independent.
    stubLocalTz('Europe/Berlin')
  })

  it('generateVTimezone marks the window right after TZID', async () => {
    const vtz = generateVTimezone('Europe/Berlin', 2025, 2031)!
    const lines = vtz.split('\r\n')
    expect(lines[0]).toBe('BEGIN:VTIMEZONE')
    expect(lines[1]).toBe('TZID:Europe/Berlin')
    expect(lines[2]).toBe('X-PLANNER-GENERATED:2025-2031')

    // ical.js only resolves the marker through its lowercase name.
    const ical = await getICAL()
    const tz = new ical.Component(ical.parse(vtz))
    expect(tz.getFirstPropertyValue('x-planner-generated')).toBe('2025-2031')
    expect(tz.getFirstPropertyValue('X-PLANNER-GENERATED')).toBeNull()
    // …and it survives a parse/serialize round-trip (the stored ICS keeps it).
    expect(tz.toString()).toContain('X-PLANNER-GENERATED:2025-2031')
  })

  it('keeps a foreign zone (no marker) untouched', async () => {
    const { ical, comp } = await makeCalendar(FOREIGN_VTIMEZONE)
    const before = comp.toString()

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2026)

    // Byte-for-byte identical: no regeneration, no marker added, RRULEs kept.
    expect(comp.toString()).toBe(before)
    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(1)
    const tz = comp.getFirstSubcomponent('vtimezone')!
    expect(tz.getFirstPropertyValue('x-planner-generated')).toBeNull()
    expect(comp.toString()).toContain('RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU')
  })

  it('keeps our zone while its window covers the request', async () => {
    // window 2025-2031 covers an event in 2026 (needs year-1 … year+5)
    const { ical, comp } = await makeCalendar(generateVTimezone('Europe/Berlin', 2025, 2031)!)
    const before = comp.toString()

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2026)

    expect(comp.toString()).toBe(before)
    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(1)
  })

  it('keeps our zone at the exact edges of its window', async () => {
    // Window 2025-2031 covers years whose need is [y-1, y+5] ⊆ [2025, 2031]:
    // y = 2026 (2025…2031) is the widest request that still fits.
    const covered = await makeCalendar(generateVTimezone('Europe/Berlin', 2025, 2031)!)
    const beforeCovered = covered.comp.toString()
    ensureVtimezone(covered.ical, covered.comp, 'Europe/Berlin', 2026)
    expect(covered.comp.toString()).toBe(beforeCovered)

    // y = 2027 needs 2026…2032 → the 2032 end is missing → regenerate.
    const uncovered = await makeCalendar(generateVTimezone('Europe/Berlin', 2025, 2031)!)
    ensureVtimezone(uncovered.ical, uncovered.comp, 'Europe/Berlin', 2027)
    const out = uncovered.comp.toString()
    expect(out).toContain('X-PLANNER-GENERATED:2026-2032')
    expect(out).not.toContain('X-PLANNER-GENERATED:2025-2031')
    expect(uncovered.comp.getAllSubcomponents('vtimezone')).toHaveLength(1)
  })

  it('regenerates our zone when the window no longer covers the request', async () => {
    // Stale zone generated for 2019-2025, event moved to 2030.
    const stale = generateVTimezone('Europe/Berlin', 2019, 2025)!
    expect(stale).toContain('RDATE:20200329T020000') // old-window observance
    const { ical, comp } = await makeCalendar(stale)

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2030)
    const out = comp.toString()

    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(1)
    expect(out).toContain('X-PLANNER-GENERATED:2029-2035')
    expect(out).not.toContain('X-PLANNER-GENERATED:2019-2025')
    // New window observances are there, the stale ones are gone.
    expect(out).toContain('RDATE:20300331T020000')
    expect(out).toContain('RDATE:20301027T030000')
    expect(out).not.toContain('RDATE:20200329T020000')
    expect(out).not.toContain('RDATE:20190331T020000')
    expect(out).toContain('TZID:Europe/Berlin')
    // In-place rewrite keeps the VTIMEZONE ahead of the VEVENT (RFC 5545 clients).
    expect(out.indexOf('BEGIN:VTIMEZONE')).toBeLessThan(out.indexOf('BEGIN:VEVENT'))
  })

  it('regenerates our zone when the marker is unreadable', async () => {
    const odd = generateVTimezone('Europe/Berlin', 2025, 2031)!.replace(
      'X-PLANNER-GENERATED:2025-2031',
      'X-PLANNER-GENERATED:whatever'
    )
    const { ical, comp } = await makeCalendar(odd)

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2026)

    expect(comp.toString()).toContain('X-PLANNER-GENERATED:2025-2031')
    expect(comp.toString()).not.toContain('X-PLANNER-GENERATED:whatever')
  })

  it('adds a zone when none exists', async () => {
    const { ical, comp } = await makeCalendar()
    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(0)

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2026)
    const out = comp.toString()

    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(1)
    expect(out).toContain('TZID:Europe/Berlin')
    expect(out).toContain('X-PLANNER-GENERATED:2025-2031')
    // ical.js append-only addSubcomponent(): the fresh zone lands where the
    // caller can still reorder it — buildIcs attaches the VEVENT last, so the
    // VTIMEZONE ends up first there (see tests/unit/vtimezone.spec.ts).
    expect(out).toContain('BEGIN:DAYLIGHT')
  })

  it('regeneration keeps the position the zone already had', async () => {
    // Our own files: VTIMEZONE before the VEVENT — stays before.
    const before = await makeCalendar(generateVTimezone('Europe/Berlin', 2019, 2025)!, 'before')
    ensureVtimezone(before.ical, before.comp, 'Europe/Berlin', 2030)
    const outBefore = before.comp.toString()
    expect(outBefore.indexOf('BEGIN:VTIMEZONE')).toBeLessThan(outBefore.indexOf('BEGIN:VEVENT'))

    // Foreign layout: VTIMEZONE after the VEVENT — left there, not reordered.
    const after = await makeCalendar(generateVTimezone('Europe/Berlin', 2019, 2025)!, 'after')
    ensureVtimezone(after.ical, after.comp, 'Europe/Berlin', 2030)
    const outAfter = after.comp.toString()
    expect(outAfter).toContain('X-PLANNER-GENERATED:2029-2035')
    expect(outAfter.indexOf('BEGIN:VEVENT')).toBeLessThan(outAfter.indexOf('BEGIN:VTIMEZONE'))
  })

  it('leaves a zone for a different TZID alone and adds ours', async () => {
    const { ical, comp } = await makeCalendar(generateVTimezone('Asia/Tokyo', 2025, 2031)!)

    ensureVtimezone(ical, comp, 'Europe/Berlin', 2026)

    expect(comp.getAllSubcomponents('vtimezone')).toHaveLength(2)
    const tzids = comp
      .getAllSubcomponents('vtimezone')
      .map((tz) => tz.getFirstPropertyValue('tzid'))
    expect(tzids).toEqual(['Asia/Tokyo', 'Europe/Berlin'])
  })

  it('patchIcs regenerates the stale zone when an event moves years ahead', async () => {
    const first = await buildIcs({
      id: 'move-years',
      title: 'Moves ahead',
      start: '2026-07-20 10:00',
      end: '2026-07-20 11:00'
    })
    expect(first).toContain('X-PLANNER-GENERATED:2025-2031')

    const patched = await patchIcs(first, {
      title: 'Moves ahead',
      start: '2033-07-20 10:00',
      end: '2033-07-20 11:00'
    })

    expect(patched).toContain('X-PLANNER-GENERATED:2032-2038')
    expect(patched).not.toContain('X-PLANNER-GENERATED:2025-2031')
    expect((patched.match(/BEGIN:VTIMEZONE/g) ?? []).length).toBe(1)
    expect(patched).toContain('RDATE:20330327T020000')
    expect(patched.indexOf('BEGIN:VTIMEZONE')).toBeLessThan(patched.indexOf('BEGIN:VEVENT'))
    // The moved event still round-trips to the wall clock we wrote.
    expect(patched).toContain('DTSTART;TZID=Europe/Berlin:20330720T100000')
  })
})
