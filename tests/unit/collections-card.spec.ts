// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'

const mockState = vi.hoisted(() => ({
  calendarsRef: null as any,
  addressBooksRef: null as any,
  principal: 'https://cloud.example/caldav/user-1/'
}))

const fns = vi.hoisted(() => ({
  renameCollection: vi.fn(async () => undefined),
  setCollectionColor: vi.fn(async () => undefined),
  deleteCollection: vi.fn(async (_url: string) => undefined),
  createCalendar: vi.fn(async () => 'https://cloud.example/caldav/user-1/new/'),
  createAddressBook: vi.fn(async () => 'https://cloud.example/carddav/user-1/new/'),
  isBirthdaySyncEnabled: vi.fn(() => true),
  setBirthdaySyncEnabled: vi.fn(),
  dispatchModal: vi.fn(),
  showMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  // Sharing API (see M1/H1): available unless a test switches it off.
  sharingContext: vi.fn(),
  listShares: vi.fn(),
  removeShare: vi.fn(async (_ctx: unknown, _share: unknown) => undefined),
  setShareAccepted: vi.fn(async (_ctx: unknown, _share: unknown, _accepted: boolean) => undefined),
  // Recipient-side "left calendar" markers (F4); no real localStorage here.
  hasLeftShare: vi.fn((_share: { PathOrToken: string }) => false),
  leftShareName: vi.fn((_token: string): string | undefined => undefined),
  markShareLeft: vi.fn((_share: { PathOrToken: string }, _name?: string) => undefined),
  clearShareLeft: vi.fn((_share: { PathOrToken: string }) => undefined),
  pruneLeftMarkers: vi.fn((_tokens: Iterable<string>) => undefined),
  searchPeople: vi.fn(async (_term: string) => [{ id: 'lynn', displayName: 'Lynn' }])
}))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useMessages: () => ({ showMessage: fns.showMessage, showErrorMessage: fns.showErrorMessage }),
  useModals: () => ({ dispatchModal: fns.dispatchModal })
}))

vi.mock('vue3-gettext', () => ({
  useGettext: () => ({
    $gettext: (text: string, params?: Record<string, string | number>) =>
      text.replace(/%\{\s*([\w.]+)\s*\}/g, (_m, key: string) => String(params?.[key] ?? ''))
  })
}))

vi.mock('../../src/composables/useCalendarService', async () => {
  const { ref } = await import('vue')
  const calendars = ref<any[]>([])
  mockState.calendarsRef = calendars
  return {
    useCalendarService: () => ({
      calendars,
      fetchCalendars: async () => calendars.value
    }),
    createCollection: vi.fn(),
    escapeXml: (value: string) => value
  }
})

vi.mock('../../src/composables/useContactsService', async () => {
  const { ref } = await import('vue')
  const addressBooks = ref<any[]>([])
  mockState.addressBooksRef = addressBooks
  return {
    useContactsService: () => ({
      addressBooks,
      fetchAddressBooks: async () => addressBooks.value
    })
  }
})

vi.mock('../../src/composables/useDAVClient', () => ({
  useDAVClient: () => ({
    getState: () => ({ principalUrl: mockState.principal })
  }),
  davUserId: () => 'user-1',
  davFetch: vi.fn()
}))

vi.mock('../../src/composables/useCollections', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/composables/useCollections')>()
  return {
    ...actual,
    renameCollection: fns.renameCollection,
    setCollectionColor: fns.setCollectionColor,
    deleteCollection: fns.deleteCollection,
    createCalendar: fns.createCalendar,
    createAddressBook: fns.createAddressBook
  }
})

vi.mock('../../src/composables/sharing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/composables/sharing')>()
  return {
    ...actual,
    sharingContext: () => fns.sharingContext(),
    listShares: () => fns.listShares(),
    removeShare: (ctx: unknown, share: unknown) => fns.removeShare(ctx, share),
    setShareAccepted: (ctx: unknown, share: unknown, accepted: boolean) =>
      fns.setShareAccepted(ctx, share, accepted),
    hasLeftShare: (share: { PathOrToken: string }) => fns.hasLeftShare(share),
    leftShareName: (token: string) => fns.leftShareName(token),
    markShareLeft: (share: { PathOrToken: string }, name?: string) =>
      fns.markShareLeft(share, name),
    clearShareLeft: (share: { PathOrToken: string }) => fns.clearShareLeft(share),
    pruneLeftMarkers: (tokens: Iterable<string>) => fns.pruneLeftMarkers(tokens),
    searchPeople: (term: string) => fns.searchPeople(term)
  }
})

vi.mock('../../src/composables/useBirthdaySync', () => ({
  isBirthdaySyncEnabled: fns.isBirthdaySyncEnabled,
  setBirthdaySyncEnabled: fns.setBirthdaySyncEnabled
}))

import CollectionsCard from '../../src/components/CollectionsCard.vue'
import { DavStatusError } from '../../src/composables/useCollections'

const OcButtonStub = defineComponent({
  name: 'OcButton',
  props: {
    disabled: { type: Boolean, default: false },
    ariaLabel: { type: String as PropType<string>, default: '' },
    title: { type: String as PropType<string>, default: '' }
  },
  setup(props, { slots, attrs }) {
    return () =>
      h(
        'button',
        {
          ...attrs,
          disabled: props.disabled,
          'aria-label': props.ariaLabel || undefined,
          title: props.title || undefined
        },
        slots.default?.()
      )
  }
})

const CALENDAR = {
  url: 'https://cloud.example/caldav/user-1/personal/',
  displayName: 'Personal',
  color: '#00677FFF',
  description: '',
  ctag: ''
}
const BIRTHDAYS = {
  url: 'https://cloud.example/caldav/user-1/birthdays/',
  displayName: 'Birthdays',
  color: '#C41E3AFF',
  description: '',
  ctag: ''
}
/** A calendar someone else shared with user-1: mapped into user-1's home. */
const SHARED = {
  url: 'https://cloud.example/caldav/user-1/team-share/',
  displayName: 'Team (Ann)',
  color: '#00AA55FF',
  description: '',
  ctag: ''
}
const BOOK = {
  url: 'https://cloud.example/carddav/user-1/contacts/',
  displayName: 'Contacts',
  description: '',
  ctag: ''
}

const CTX = { baseUrl: 'https://cloud.example/caldav', me: 'user-1' }

function share(overrides: Record<string, unknown> = {}) {
  return {
    PathOrToken: '/user-1/team-share/',
    PathMapped: '/user-2/team/',
    Owner: 'user-2',
    User: 'user-1',
    Permissions: 'rw',
    EnabledByUser: true,
    HiddenByUser: false,
    Properties: null,
    ...overrides
  } as any
}

function mountCard() {
  return mount(CollectionsCard, {
    // Teleport stub keeps the dialog inside the wrapper so it can be queried.
    global: { stubs: { 'oc-button': OcButtonStub, 'oc-icon': true, teleport: true } }
  })
}

function group(wrapper: ReturnType<typeof mountCard>, index: number) {
  return wrapper.findAll('.collection-group')[index]
}

/** Buttons by aria-label: stable against added row actions (share/leave/delete). */
function button(wrapper: ReturnType<typeof mountCard>, label: string) {
  const found = wrapper.findAll('button').find((b) => (b.attributes('aria-label') ?? '') === label)
  if (!found) throw new Error(`no button labelled "${label}"`)
  return found
}

/**
 * Row badges — only the birthday calendar still has one; the shared row badge was
 * removed because the group heading already says "Shared with me".
 */
function badgeTexts(wrapper: ReturnType<typeof mountCard>): string[] {
  return wrapper.findAll('.badge').map((b) => b.text())
}

function buttonLabels(wrapper: ReturnType<typeof mountCard>): string[] {
  return wrapper.findAll('button').map((b) => b.attributes('aria-label') ?? '')
}

function confirm(wrapper: ReturnType<typeof mountCard>) {
  return (fns.dispatchModal.mock.calls[0][0] as any).onConfirm()
}

beforeEach(() => {
  mockState.calendarsRef.value = [CALENDAR]
  mockState.addressBooksRef.value = [BOOK]
  fns.isBirthdaySyncEnabled.mockReturnValue(true)
  fns.deleteCollection.mockReset()
  fns.deleteCollection.mockResolvedValue(undefined)
  fns.removeShare.mockReset()
  fns.sharingContext.mockReset()
  fns.sharingContext.mockResolvedValue({ ...CTX })
  fns.listShares.mockReset()
  fns.listShares.mockResolvedValue([])
  fns.setShareAccepted.mockReset()
  fns.setShareAccepted.mockResolvedValue(undefined)
  fns.hasLeftShare.mockReset()
  fns.hasLeftShare.mockReturnValue(false)
  fns.leftShareName.mockReset()
  fns.leftShareName.mockReturnValue(undefined)
  fns.markShareLeft.mockReset()
  fns.clearShareLeft.mockReset()
  fns.pruneLeftMarkers.mockReset()
  fns.searchPeople.mockReset()
  fns.searchPeople.mockResolvedValue([{ id: 'lynn', displayName: 'Lynn' }])
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('CollectionsCard', () => {
  it('lists calendars with a color swatch and address books', async () => {
    const wrapper = mountCard()
    await flushPromises()

    expect(group(wrapper, 0).text()).toContain('Personal')
    expect(group(wrapper, 1).text()).toContain('Contacts')
  })

  it('disables deletion of the last remaining calendar and explains why', async () => {
    const wrapper = mountCard()
    await flushPromises()

    const deleteButton = button(wrapper, 'Delete Personal')
    expect(deleteButton.attributes('disabled')).toBeDefined()
    expect(deleteButton.attributes('title')).toContain('At least one calendar must remain.')
    expect(group(wrapper, 0).text()).toContain('At least one calendar must remain.')
  })

  it('allows deleting a calendar once another one exists', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    const wrapper = mountCard()
    await flushPromises()

    expect(button(wrapper, 'Delete Personal').attributes('disabled')).toBeUndefined()
  })

  it('deletes a calendar after confirmation and names it in the dialog', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Delete Personal').trigger('click')

    expect(fns.dispatchModal).toHaveBeenCalledTimes(1)
    const opts = fns.dispatchModal.mock.calls[0][0] as any
    expect(opts.title).toBe('Delete calendar')
    expect(opts.message).toContain('Personal')
    expect(opts.message).toContain('deleted permanently')

    await confirm(wrapper)
    expect(fns.deleteCollection).toHaveBeenCalledWith(CALENDAR.url)
    // No 409 in the way → no share is touched.
    expect(fns.removeShare).not.toHaveBeenCalled()
    // A normal calendar is unrelated to the birthday sync toggle.
    expect(fns.setBirthdaySyncEnabled).not.toHaveBeenCalled()
  })

  it('turns the birthday sync off when the birthday calendar is deleted', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    const wrapper = mountCard()
    await flushPromises()

    expect(group(wrapper, 0).text()).toContain('Birthday calendar')

    await button(wrapper, 'Delete Birthdays').trigger('click')

    expect((fns.dispatchModal.mock.calls[0][0] as any).message).toContain('Birthdays')

    await confirm(wrapper)
    expect(fns.deleteCollection).toHaveBeenCalledWith(BIRTHDAYS.url)
    expect(fns.setBirthdaySyncEnabled).toHaveBeenCalledWith(false)
  })

  it('keeps the birthday toggle when it was already off', async () => {
    fns.isBirthdaySyncEnabled.mockReturnValue(false)
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Delete Birthdays').trigger('click')
    await confirm(wrapper)

    expect(fns.deleteCollection).toHaveBeenCalledWith(BIRTHDAYS.url)
    expect(fns.setBirthdaySyncEnabled).not.toHaveBeenCalled()
  })

  it('renames a calendar from the inline dialog', async () => {
    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Rename Personal').trigger('click')

    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    const input = wrapper.find('[role="dialog"] input[type="text"]')
    expect((input.element as HTMLInputElement).value).toBe('Personal')
    await input.setValue('Work')
    await flushPromises()

    const buttons = wrapper.findAll('[role="dialog"] button')
    await buttons[buttons.length - 1].trigger('click')
    await flushPromises()

    expect(fns.renameCollection).toHaveBeenCalledWith(CALENDAR.url, 'Work')
  })

  it('sends the chosen color as #RRGGBB', async () => {
    const wrapper = mountCard()
    await flushPromises()

    const colorInput = group(wrapper, 0).find('input[type="color"]')
    await colorInput.setValue('#123456')
    await colorInput.trigger('change')
    await flushPromises()

    expect(fns.setCollectionColor).toHaveBeenCalledWith(CALENDAR.url, '#123456')
  })

  it('creates a calendar with name and color', async () => {
    const wrapper = mountCard()
    await flushPromises()

    const newCalendarButton = group(wrapper, 0).findAll('button')[0]
    await newCalendarButton.trigger('click')

    await wrapper.find('[role="dialog"] input[type="text"]').setValue('Team')
    await wrapper.find('[role="dialog"] input[type="color"]').setValue('#00aa55')
    await flushPromises()

    const buttons = wrapper.findAll('[role="dialog"] button')
    await buttons[buttons.length - 1].trigger('click')
    await flushPromises()

    expect(fns.createCalendar).toHaveBeenCalledWith('Team', '#00aa55')
    expect(fns.showMessage).toHaveBeenCalledWith({ title: 'Calendar created' })
  })

  it('clears the invitee search after a chip was added (no confirmation there)', async () => {
    vi.useFakeTimers()
    // No teleport *stub*: its children are re-created on every re-render, which
    // would reset the picker and hide whether it was cleared on purpose.
    const wrapper = mount(CollectionsCard, {
      global: { stubs: { 'oc-button': OcButtonStub, 'oc-icon': true } }
    })
    const search = () =>
      document.querySelector<HTMLInputElement>('[role="dialog"] input[type="search"]')
    try {
      await flushPromises()

      // "New calendar" opens the dialog with the PeoplePicker for invitees.
      await group(wrapper, 0).findAll('button')[0].trigger('click')
      await flushPromises()

      const input = search()!
      input.value = 'lynn'
      input.dispatchEvent(new Event('input'))
      await vi.advanceTimersByTimeAsync(300)
      await flushPromises()

      document
        .querySelector<HTMLButtonElement>('[role="dialog"] .results li button')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await flushPromises()

      expect(document.querySelector('.chips')?.textContent).toContain('Lynn')
      expect(search()!.value).toBe('')
    } finally {
      wrapper.unmount()
      document.body.innerHTML = ''
      vi.useRealTimers()
    }
  })

  it('creates an address book without a color', async () => {
    const wrapper = mountCard()
    await flushPromises()

    await group(wrapper, 1).findAll('button')[0].trigger('click')
    await wrapper.find('[role="dialog"] input[type="text"]').setValue('Family')
    await flushPromises()

    const buttons = wrapper.findAll('[role="dialog"] button')
    await buttons[buttons.length - 1].trigger('click')
    await flushPromises()

    expect(fns.createAddressBook).toHaveBeenCalledWith('Family')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })
})

/**
 * F4: a calendar the recipient left keeps its share row (only the owner may
 * delete it) and the row is flag-identical to a fresh invitation — so the local
 * marker is what keeps it out of the pending list, and the "Left calendars"
 * section keeps it reachable.
 */
describe('CollectionsCard – left calendars (F4)', () => {
  // `Properties` carries the display name: after leaving, the calendar is gone
  // from the list, so the share row is the only place the name can come from.
  const pending = () =>
    share({
      EnabledByUser: false,
      HiddenByUser: true,
      Properties: { 'D:displayname': 'Team (Ann)' }
    })

  it('hides a left invitation and lists the calendar under "Left calendars"', async () => {
    fns.listShares.mockResolvedValue([pending()])
    fns.hasLeftShare.mockReturnValue(true)
    const wrapper = mountCard()
    await flushPromises()

    // Not an invitation any more: no pending row, no Accept button for it.
    expect(wrapper.findAll('.invitations li')).toHaveLength(0)
    expect(wrapper.findAll('button').filter((b) => b.text() === 'Accept')).toHaveLength(0)

    const left = wrapper.findAll('.left-invitations li')
    expect(left).toHaveLength(1)
    expect(left[0].text()).toContain('Team (Ann)')
    expect(wrapper.text()).toContain('Left calendars')
    expect(left[0].findAll('button').some((b) => b.text() === 'Rejoin')).toBe(true)
  })

  it('still shows a fresh invitation as pending, with the invitation badge', async () => {
    fns.listShares.mockResolvedValue([pending()])
    const wrapper = mountCard()
    await flushPromises()

    const invitations = wrapper.findAll('.invitations li')
    expect(invitations).toHaveLength(1)
    expect(invitations[0].text()).toContain('Invitation pending')
    expect(wrapper.findAll('.left-invitations li')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Left calendars')
  })

  it('shows the name remembered when leaving if the server row has none', async () => {
    // A left row really comes back without `D:displayname` (hidden/disabled).
    fns.listShares.mockResolvedValue([
      share({ EnabledByUser: false, HiddenByUser: true, Properties: null })
    ])
    fns.hasLeftShare.mockReturnValue(true)
    fns.leftShareName.mockReturnValue('Team (Ann)')
    const wrapper = mountCard()
    await flushPromises()

    const left = wrapper.findAll('.left-invitations li')
    expect(left).toHaveLength(1)
    expect(left[0].text()).toContain('Team (Ann)')
    expect(left[0].text()).not.toContain('Shared calendar')
    // The marker of that row was asked for its name.
    expect(fns.leftShareName).toHaveBeenCalledWith('/user-1/team-share/')
  })

  it('prefers the server displayname over the remembered one', async () => {
    fns.listShares.mockResolvedValue([pending()])
    fns.hasLeftShare.mockReturnValue(true)
    fns.leftShareName.mockReturnValue('Old name')
    const wrapper = mountCard()
    await flushPromises()

    const left = wrapper.findAll('.left-invitations li')
    expect(left[0].text()).toContain('Team (Ann)')
    expect(left[0].text()).not.toContain('Old name')
  })

  it('falls back to "Shared calendar" when neither the row nor the marker has a name', async () => {
    fns.listShares.mockResolvedValue([
      share({ EnabledByUser: false, HiddenByUser: true, Properties: null })
    ])
    fns.hasLeftShare.mockReturnValue(true)
    const wrapper = mountCard()
    await flushPromises()

    const left = wrapper.findAll('.left-invitations li')
    expect(left[0].text()).toContain('Shared calendar')
    expect(left[0].findAll('button').some((b) => b.text() === 'Rejoin')).toBe(true)
  })

  it('rejoins through Rejoin: re-accepts the share and clears the marker', async () => {
    fns.listShares.mockResolvedValue([pending()])
    fns.hasLeftShare.mockReturnValue(true)
    const wrapper = mountCard()
    await flushPromises()

    const rejoin = wrapper
      .findAll('.left-invitations li')[0]
      .findAll('button')
      .find((b) => b.text() === 'Rejoin')
    await rejoin!.trigger('click')
    await flushPromises()

    // Re-accepting works on the server (the row is still there).
    expect(fns.setShareAccepted).toHaveBeenCalledWith(CTX, pending(), true)
    expect(fns.clearShareLeft).toHaveBeenCalledTimes(1)
    expect(fns.markShareLeft).not.toHaveBeenCalled()
  })

  it('marks the calendar as left when the user leaves it', async () => {
    mockState.calendarsRef.value = [CALENDAR, SHARED]
    fns.listShares.mockResolvedValue([share()])
    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Leave Team (Ann)').trigger('click')
    await flushPromises()

    expect(fns.setShareAccepted).toHaveBeenCalledWith(CTX, share(), false)
    // Without the marker the invitation would come back on the next reload.
    expect(fns.markShareLeft).toHaveBeenCalledTimes(1)
    expect(fns.markShareLeft.mock.calls[0][0]).toMatchObject({ PathOrToken: '/user-1/team-share/' })
    // ...and it carries the name: the hidden row comes back without
    // `D:displayname`, so "Left calendars" would else only say "Shared calendar".
    expect(fns.markShareLeft.mock.calls[0][1]).toBe('Team (Ann)')
    expect(fns.clearShareLeft).not.toHaveBeenCalled()
  })

  it('prunes markers of rows the server no longer lists', async () => {
    fns.listShares.mockResolvedValue([pending()])
    const wrapper = mountCard()
    await flushPromises()

    expect(fns.pruneLeftMarkers).toHaveBeenCalledTimes(1)
    expect(Array.from(fns.pruneLeftMarkers.mock.calls[0][0] as string[])).toEqual([
      '/user-1/team-share/'
    ])
  })

  it('shows neither list while the sharing API is unavailable (fail-closed)', async () => {
    fns.sharingContext.mockResolvedValue(null)
    fns.listShares.mockResolvedValue([pending()])
    fns.hasLeftShare.mockReturnValue(true)
    const wrapper = mountCard()
    await flushPromises()

    expect(wrapper.findAll('.invitations li')).toHaveLength(0)
    expect(wrapper.findAll('.left-invitations li')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('Left calendars')
    // No sharing context → nothing to mark or prune either.
    expect(fns.markShareLeft).not.toHaveBeenCalled()
    expect(fns.pruneLeftMarkers).not.toHaveBeenCalled()
  })
})

describe('CollectionsCard – leave vs. delete (H1)', () => {
  it('offers no delete at all while the sharing API is unavailable', async () => {
    // Without the sharing API an incoming share cannot be told apart from an own
    // calendar, so the destructive action must not be offered (H1).
    fns.sharingContext.mockResolvedValue(null)
    mockState.calendarsRef.value = [CALENDAR, SHARED]
    const wrapper = mountCard()
    await flushPromises()

    const labels = group(wrapper, 0)
      .findAll('button')
      .map((b) => b.attributes('aria-label') ?? '')
    expect(labels.some((l) => l.startsWith('Delete '))).toBe(false)
    expect(labels.some((l) => l.startsWith('Leave '))).toBe(false)
    // The row still offers rename and color, so the calendar stays manageable.
    expect(labels).toContain('Rename Personal')
  })

  it('shows a Leave action with the logout-box icon for an incoming share', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS, SHARED]
    fns.listShares.mockResolvedValue([share()])
    const wrapper = mountCard()
    await flushPromises()

    // The grouping (heading) says it; the row no longer repeats it as a badge.
    expect(badgeTexts(wrapper)).toEqual(['Birthday calendar'])
    expect(group(wrapper, 0).text()).toContain('Shared with me')
    // The shared calendar has no Delete button, only Leave.
    expect(buttonLabels(wrapper)).not.toContain('Delete Team (Ann)')
    const leave = button(wrapper, 'Leave Team (Ann)')
    expect(leave.attributes('title')).toBe('Leave')
    // micbar review: a logout icon, not a bin — leaving keeps the calendar alive.
    expect(leave.find('oc-icon-stub').attributes('name')).toBe('logout-box')

    await leave.trigger('click')
    expect(fns.setShareAccepted).toHaveBeenCalledWith(CTX, share(), false)
  })

  it('does not count an incoming share as an own calendar', async () => {
    // Two rows, but only one own calendar: deleting it stays blocked.
    mockState.calendarsRef.value = [CALENDAR, SHARED]
    fns.listShares.mockResolvedValue([share()])
    const wrapper = mountCard()
    await flushPromises()

    // No badge on the shared row any more (only the birthday calendar has one).
    expect(badgeTexts(wrapper)).toEqual([])
    expect(button(wrapper, 'Delete Personal').attributes('disabled')).toBeDefined()
    // With a second own calendar the delete is offered again.
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS, SHARED]
    const wrapper2 = mountCard()
    await flushPromises()
    expect(button(wrapper2, 'Delete Personal').attributes('disabled')).toBeUndefined()
  })

  it('removes the shares only after a 409 and retries the delete', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    const outgoing = share({
      PathOrToken: '/user-2/abc/',
      PathMapped: '/user-1/personal/',
      Owner: 'user-1',
      User: 'user-2'
    })
    fns.listShares.mockResolvedValue([outgoing])
    fns.deleteCollection
      .mockRejectedValueOnce(new DavStatusError('DELETE failed: 409', 409))
      .mockResolvedValue(undefined)

    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Delete Personal').trigger('click')
    await confirm(wrapper)

    // micbar review: DELETE first — shares are only removed once Radicale says 409.
    expect(fns.deleteCollection).toHaveBeenCalledTimes(2)
    expect(fns.deleteCollection.mock.calls[0][0]).toBe(CALENDAR.url)
    expect(fns.removeShare).toHaveBeenCalledTimes(1)
    expect(fns.deleteCollection.mock.invocationCallOrder[0]).toBeLessThan(
      fns.removeShare.mock.invocationCallOrder[0]
    )
    expect(fns.removeShare.mock.calls[0][1]).toMatchObject({ PathOrToken: '/user-2/abc/' })
    expect(fns.showErrorMessage).not.toHaveBeenCalled()
    expect(fns.showMessage).toHaveBeenCalledWith({ title: 'Calendar deleted' })
  })

  it('does not touch shares when the delete fails for another reason', async () => {
    mockState.calendarsRef.value = [CALENDAR, BIRTHDAYS]
    fns.listShares.mockResolvedValue([
      share({
        PathOrToken: '/user-2/abc/',
        PathMapped: '/user-1/personal/',
        Owner: 'user-1',
        User: 'user-2'
      })
    ])
    fns.deleteCollection.mockRejectedValue(new DavStatusError('DELETE failed: 500', 500))

    const wrapper = mountCard()
    await flushPromises()

    await button(wrapper, 'Delete Personal').trigger('click')
    await confirm(wrapper)

    expect(fns.deleteCollection).toHaveBeenCalledTimes(1)
    expect(fns.removeShare).not.toHaveBeenCalled()
    expect(fns.showErrorMessage).toHaveBeenCalledWith({ title: 'Could not delete calendar' })
  })

  it('reports the 409 instead of guessing when sharing is unavailable', async () => {
    fns.sharingContext.mockResolvedValue(null)
    mockState.calendarsRef.value = [BIRTHDAYS, CALENDAR]
    fns.deleteCollection.mockRejectedValue(new DavStatusError('DELETE failed: 409', 409))

    const wrapper = mountCard()
    await flushPromises()

    // No delete button exists (see H1); confirm the guard in onConfirm anyway.
    ;(wrapper.vm as any).confirmDelete('calendar', CALENDAR)
    await confirm(wrapper)

    expect(fns.removeShare).not.toHaveBeenCalled()
    expect(fns.showErrorMessage).toHaveBeenCalledWith({ title: 'Could not delete calendar' })
  })
})
