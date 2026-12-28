// @vitest-environment happy-dom
/**
 * ShareDialog — the F1 confirmation flow.
 *
 * A pick in the people picker only *requests* a share (`shareCalendar` hands the
 * calendar over and mails an invitation), so it dispatches a platform
 * confirmation modal first. Covered here:
 *   - confirm creates the share; nothing is shared before the confirmation,
 *   - cancel shares nothing and keeps the typed search (F1 regression),
 *   - a failure propagates out of `onConfirm` (the platform keeps the modal open,
 *     so the dialog never reports a success it did not have),
 *   - `remove()` still swallows its error at the list row (toast only).
 *
 * The dialog teleports to `<body>`, so the DOM is queried through `document` and
 * the Teleport is *not* stubbed: a stub would re-create its children on every
 * parent re-render and reset the picker's state.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { defineComponent, h, nextTick, type PropType } from 'vue'
import { mount } from '@vue/test-utils'

const fns = vi.hoisted(() => ({
  shareCalendar: vi.fn(async (..._args: unknown[]) => undefined),
  removeShare: vi.fn(async (..._args: unknown[]) => undefined),
  personName: vi.fn(async (id: string) => `Name of ${id}`),
  searchPeople: vi.fn(async (_term: string) => [{ id: 'lynn', displayName: 'Lynn' }]),
  dispatchModal: vi.fn(),
  showErrorMessage: vi.fn()
}))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useMessages: () => ({ showErrorMessage: fns.showErrorMessage }),
  useModals: () => ({ dispatchModal: fns.dispatchModal }),
  useUserStore: () => ({ user: { displayName: 'Ann Owner' } })
}))

vi.mock('vue3-gettext', () => ({
  useGettext: () => ({
    $gettext: (text: string, params?: Record<string, string | number>) =>
      text.replace(/%\{\s*([\w.]+)\s*\}/g, (_m, key: string) => String(params?.[key] ?? ''))
  })
}))

vi.mock('../../src/composables/sharing', () => ({
  shareCalendar: (...args: unknown[]) => fns.shareCalendar(...args),
  removeShare: (...args: unknown[]) => fns.removeShare(...args),
  personName: (id: string) => fns.personName(id),
  searchPeople: (term: string) => fns.searchPeople(term),
  isAccepted: (share: { EnabledByUser?: boolean }) => share.EnabledByUser !== false
}))

import ShareDialog from '../../src/components/ShareDialog.vue'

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

const CTX = { baseUrl: 'https://cloud.example/caldav', me: 'me' }
const CALENDAR = { url: 'https://cloud.example/caldav/me/home/', displayName: 'Home' }
const SHARE = {
  PathOrToken: '/lynn/abc/',
  PathMapped: '/me/home/',
  Owner: 'me',
  User: 'lynn',
  Permissions: 'rw',
  EnabledByUser: true,
  HiddenByUser: false,
  Properties: null as Record<string, string> | null
}

type Wrapper = ReturnType<typeof mountDialog>

function mountDialog(shares: unknown[] = []) {
  return mount(ShareDialog, {
    props: { context: CTX, calendar: CALENDAR, shares: shares as never },
    global: { stubs: { 'oc-button': OcButtonStub, 'oc-icon': true, PersonAvatar: true } }
  })
}

/** The dialog lives in `<body>` (Teleport), so queries go through `document`. */
function searchBox(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="search"]')
  if (!input) throw new Error('no picker search box in the document')
  return input
}

function results(): NodeListOf<HTMLElement> {
  return document.querySelectorAll<HTMLElement>('.results li')
}

/** Type into the picker's search box the way a keystroke would. */
async function type(term: string) {
  const input = searchBox()
  input.value = term
  input.dispatchEvent(new Event('input'))
  await nextTick()
}

/** Type a term, let the 300 ms debounce run and click the first result. */
async function searchAndPick(term = 'lynn') {
  await type(term)
  await vi.advanceTimersByTimeAsync(300)
  await nextTick()
  expect(results()).toHaveLength(1)
  const hit = results()[0].querySelector('button')
  hit!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await nextTick()
}

/** The options of the confirmation modal the dialog dispatched. */
function modal(wrapper: Wrapper) {
  expect(fns.dispatchModal).toHaveBeenCalledTimes(1)
  return fns.dispatchModal.mock.calls[0][0] as {
    title: string
    message: string
    confirmText: string
    onConfirm: () => Promise<void>
    onCancel?: () => void
  }
}

let wrapper: Wrapper | null = null
let warn: MockInstance

describe('ShareDialog sharing confirmation (F1)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    for (const fn of [
      fns.shareCalendar,
      fns.removeShare,
      fns.personName,
      fns.searchPeople,
      fns.dispatchModal,
      fns.showErrorMessage
    ]) {
      fn.mockClear()
    }
    fns.shareCalendar.mockResolvedValue(undefined)
    fns.removeShare.mockResolvedValue(undefined)
    fns.personName.mockImplementation(async (id: string) => `Name of ${id}`)
    fns.searchPeople.mockResolvedValue([{ id: 'lynn', displayName: 'Lynn' }])
    // `run()` logs the failure it re-throws; keep the test output readable.
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    warn.mockRestore()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('asks before sharing: a pick only opens the confirmation', async () => {
    wrapper = mountDialog()

    await searchAndPick()

    const options = modal(wrapper)
    expect(options.title).toBe('Share calendar')
    expect(options.message).toBe('Do you want to share the calendar "Home" with Lynn (Can edit)?')
    expect(options.confirmText).toBe('Share')
    // Nothing is shared (and no invitation mailed) before the confirmation.
    expect(fns.shareCalendar).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
  })

  it('names the read-only right for a view-only pick', async () => {
    wrapper = mountDialog()

    // "Can view" is the segmented control's second option.
    const options = document.querySelectorAll<HTMLButtonElement>('.segmented button')
    options[1].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    await searchAndPick()

    expect(modal(wrapper).message).toBe(
      'Do you want to share the calendar "Home" with Lynn (Can view)?'
    )
  })

  it('shares on confirm and clears the search box', async () => {
    wrapper = mountDialog()
    await searchAndPick()

    await modal(wrapper).onConfirm()
    await nextTick()

    expect(fns.shareCalendar).toHaveBeenCalledTimes(1)
    // `shares` is handed over so a 409 (leftover row of a recipient who left)
    // can be repaired without another list request (F4).
    expect(fns.shareCalendar).toHaveBeenCalledWith(CTX, CALENDAR, 'lynn', true, 'Ann Owner', [])
    expect(wrapper.emitted('changed')).toHaveLength(1)
    // The share happened, so the picker starts over.
    expect(searchBox().value).toBe('')
    expect(results()).toHaveLength(0)
  })

  it('shares nothing when the confirmation is cancelled and keeps the search', async () => {
    wrapper = mountDialog()
    await searchAndPick()
    const options = modal(wrapper)

    // "Cancel" just closes the platform modal — no callback, no share.
    expect(options.onCancel).toBeUndefined()
    options.onCancel?.()
    await nextTick()

    expect(fns.shareCalendar).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
    // Regression: the pick used to clear the box, so a cancelled confirmation
    // forced the user to retype the search.
    expect(searchBox().value).toBe('lynn')
    expect(results()).toHaveLength(1)
  })

  it('propagates a failed share out of onConfirm (the modal stays open)', async () => {
    wrapper = mountDialog()
    await searchAndPick()
    fns.shareCalendar.mockRejectedValueOnce(new Error('500'))

    await expect(modal(wrapper).onConfirm()).rejects.toThrow('500')
    await nextTick()

    // The error is shown AND the rejection travels back to the platform modal,
    // which only closes after a resolved promise.
    expect(fns.showErrorMessage).toHaveBeenCalledTimes(1)
    expect(fns.showErrorMessage).toHaveBeenCalledWith({ title: 'Could not share calendar' })
    expect(wrapper.emitted('changed')).toBeUndefined()
    // A failed share keeps the term too, so it can simply be confirmed again.
    expect(searchBox().value).toBe('lynn')
    expect(results()).toHaveLength(1)
  })

  it('marks an unaccepted share as "Invitation pending"', async () => {
    // F4.4: the owner sees one wording for "not accepted (yet)" — also for a
    // recipient who left the calendar.
    wrapper = mountDialog([{ ...SHARE, EnabledByUser: false, HiddenByUser: true }])
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()

    const badge = document.querySelector('.pending')
    expect(badge?.textContent?.trim()).toBe('Invitation pending')
    expect(document.body.textContent).not.toContain('Not accepted yet')
  })

  it('stops sharing without a confirmation and reports a failure as a toast', async () => {
    fns.removeShare.mockRejectedValueOnce(new Error('500'))
    wrapper = mountDialog([SHARE])
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()

    const stop = Array.from(document.querySelectorAll('button')).find((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith('Stop sharing')
    )
    expect(stop).toBeDefined()

    // No confirmation for removing, and the rejected request must not surface as
    // an unhandled rejection (`run()` re-throws, `remove()` swallows it).
    stop!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(0)

    expect(fns.removeShare).toHaveBeenCalledTimes(1)
    expect(fns.showErrorMessage).toHaveBeenCalledWith({ title: 'Could not stop sharing' })
    expect(fns.dispatchModal).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
})
