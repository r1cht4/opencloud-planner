// @vitest-environment happy-dom
/**
 * The view wiring: `views/Contacts.vue` orders and labels the list from
 * `contacts.sortBy` / `contacts.displayOrder`, opens `contacts.defaultAddressBook`
 * first and is wrapped in `ConnectionGate`.
 */
import { setMockSettingsDocument } from './fixtures/settingsStoreMock'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

const settingsState = vi.hoisted(() => ({
  doc: {} as Record<string, unknown>,
  locked: [] as string[],
  admin: {} as Record<string, unknown>,
  calls: [] as Array<[string, unknown]>,
  loaded: true,
  error: null as string | null,
  docRef: undefined as unknown as { value: Record<string, unknown> } | undefined
}))

const probe = vi.hoisted(() => ({ outcome: null as unknown as { value: string } }))

vi.mock('vue3-gettext', () => ({
  useGettext: () => ({ $gettext: (text: string) => text })
}))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useMessages: () => ({ showMessage: vi.fn(), showErrorMessage: vi.fn() }),
  useModals: () => ({ dispatchModal: vi.fn() }),
  useAbility: () => ({ can: () => false })
}))

vi.mock('../../src/settings/settingsStore', async () => {
  const { createSettingsStoreMock } = await import('./fixtures/settingsStoreMock')
  return createSettingsStoreMock(settingsState)
})

vi.mock('../../src/composables/useConnectionProbe', async () => {
  const { ref: vueRef } = await import('vue')
  const outcome = vueRef<string>('ok')
  probe.outcome = outcome as unknown as { value: string }
  return {
    useConnectionProbe: () => ({
      outcome,
      probing: vueRef(false),
      lastResult: vueRef(null),
      retest: async (): Promise<void> => undefined
    }),
    probeOutcomeForStatus: () => 'ok'
  }
})

import ContactsView from '../../src/views/Contacts.vue'

const ORIGIN = 'http://localhost:3000'
const BOOK_PERSONAL = `${ORIGIN}/carddav/user-1/personal/`
const BOOK_WORK = `${ORIGIN}/carddav/user-1/work/`

const principalXml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/carddav/</d:href>
    <d:propstat>
      <d:prop><d:current-user-principal><d:href>/carddav/user-1/</d:href></d:current-user-principal></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`

const addressBooksXml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
  <d:response>
    <d:href>${BOOK_PERSONAL}</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
        <d:displayname>Personal</d:displayname>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>${BOOK_WORK}</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/><card:addressbook/></d:resourcetype>
        <d:displayname>Work</d:displayname>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`

type TestContact = {
  uid: string
  fn: string
  first: string
  last: string
  bday?: string
  categories?: string[]
}

const CONTACTS: TestContact[] = [
  { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace' },
  { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper' },
  { uid: 'zoe', fn: 'Zoe Adams', first: 'Zoe', last: 'Adams' }
]

/** Contacts of the next mount (tests swap in their own fixtures). */
let currentContacts: TestContact[] = CONTACTS

function vcard(contact: TestContact): string {
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `UID:${contact.uid}`,
    `FN:${contact.fn}`,
    `N:${contact.last};${contact.first};;;`,
    ...(contact.bday ? [`BDAY:${contact.bday}`] : []),
    ...(contact.categories?.length ? [`CATEGORIES:${contact.categories.join(',')}`] : []),
    'END:VCARD'
  ].join('\r\n')
}

function reportXml(): string {
  return `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav">
${currentContacts
  .map(
    (contact) => `  <d:response>
    <d:href>${BOOK_PERSONAL}${contact.uid}.vcf</d:href>
    <d:propstat>
      <d:prop><d:getetag>"e-${contact.uid}"</d:getetag><card:address-data>${vcard(contact)}</card:address-data></d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>`
  )
  .join('\n')}
</d:multistatus>`
}

/** An address book without contacts (the second book in the race tests). */
const emptyAddressBookXml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"></d:multistatus>`

function stubFetch(
  options: { putBarrier?: Promise<void>; emptyBooks?: string[] } = {}
): Array<{ method: string; url: string; body: string }> {
  const calls: Array<{ method: string; url: string; body: string }> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: any, init: any = {}) => {
      const method = String(init.method || 'GET')
      const body = String(init.body ?? '')
      calls.push({ method, url: String(url), body })
      const respond = (status: number, text = '') => ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => text,
        headers: new Headers()
      })
      if (method === 'PROPFIND') {
        if (body.includes('current-user-principal')) return respond(207, principalXml)
        return respond(207, addressBooksXml)
      }
      if (method === 'REPORT') {
        const empty = (options.emptyBooks ?? []).includes(String(url))
        return respond(207, empty ? emptyAddressBookXml : reportXml())
      }
      if (method === 'PUT') {
        // Lets a test hold the write open (address-book race, L-2/L-4).
        if (options.putBarrier) await options.putBarrier
        return respond(204)
      }
      return respond(404)
    })
  )
  return calls
}

let wrapper: VueWrapper | null = null

async function mountContacts(): Promise<VueWrapper> {
  wrapper = mount(ContactsView, {
    global: {
      stubs: {
        ContactDetail: true,
        CategoryManagerDialog: true,
        PageHeaderActions: true,
        'oc-icon': true,
        'oc-button': true,
        'oc-spinner': true,
        'oc-text-input': true,
        'oc-textarea': true,
        'oc-select': true
      }
    }
  })
  await vi.waitFor(() => expect(wrapper!.findAll('.contact-row').length).toBeGreaterThan(0), {
    timeout: 10_000
  })
  return wrapper
}

function listedNames(view: VueWrapper): string[] {
  return view.findAll('.contact-name').map((node) => node.text())
}

async function expandContactGroups(view: VueWrapper): Promise<void> {
  for (const group of view.findAll('.category-group-toggle')) {
    await group.trigger('click')
  }
}

beforeEach(() => {
  currentContacts = CONTACTS
  setMockSettingsDocument(settingsState, {})
  settingsState.locked = []
  settingsState.admin = {}
  settingsState.calls = []
  settingsState.loaded = true
  settingsState.error = null
  probe.outcome.value = 'ok'
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.unstubAllGlobals()
})

describe('Contacts view keeps year-less birthdays', () => {
  it('saves the stored --MMDD back when the date picker stays empty', async () => {
    currentContacts = [
      {
        uid: 'bettina',
        fn: 'Bettina Yearless',
        first: 'Bettina',
        last: 'Yearless',
        bday: '--0415'
      },
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace' },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper' }
    ]
    const calls = stubFetch()
    const view = await mountContacts()

    // Open the edit dialog of the year-less contact (`<script setup>` state
    // lives on the component instance's setupState, refs already unwrapped).
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as {
      openEditDialog: (contact: Record<string, unknown>) => void
      displayContacts: Record<string, unknown>[]
    }
    const bettina = setupState.displayContacts.find(
      (contact) => contact.id === 'bettina'
    ) as Record<string, unknown>
    expect(bettina).toBeDefined()
    setupState.openEditDialog(bettina)
    await nextTick()

    // The dialog teleports to <body>; the date input shows nothing
    // (`type=date` cannot display --04-15), yet the hint tells the user the
    // value is kept.
    expect(document.body.textContent).toContain('Birthday without year')

    // Save without touching anything: the PUT must carry the year-less BDAY.
    const form = document.querySelector('form.modal-form') as HTMLFormElement | null
    expect(form).not.toBeNull()
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT' && c.body.includes('BDAY:--0415'))).toBe(true)
    )
  })
})

describe('Contacts view honours the contacts settings', () => {
  it('shows all contacts by default and can group multi-category contacts', async () => {
    currentContacts = [
      {
        uid: 'ada',
        fn: 'Ada Lovelace',
        first: 'Ada',
        last: 'Lovelace',
        categories: ['Family', 'Work']
      },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] },
      { uid: 'zoe', fn: 'Zoe Adams', first: 'Zoe', last: 'Adams' }
    ]
    stubFetch()
    const view = await mountContacts()

    expect(view.findAll('.category-group-toggle')).toHaveLength(0)
    expect(view.findAll('.contact-row')).toHaveLength(3)
    expect(listedNames(view)).toEqual(['Zoe Adams', 'Grace Hopper', 'Ada Lovelace'])

    await view.findAll('.contact-view-toggle button')[1].trigger('click')
    expect(
      view
        .findAll('.category-group-toggle')
        .every((group) => group.attributes('aria-expanded') === 'false')
    ).toBe(true)
    expect(view.findAll('.contact-row')).toHaveLength(0)
    await expandContactGroups(view)

    expect(view.findAll('.contact-row')).toHaveLength(4)
    expect(view.findAll('.category-group-toggle').map((node) => node.text())).toEqual([
      'Family (1)',
      'Work (2)',
      'Uncategorized (1)'
    ])
    expect(listedNames(view)).toContain('Ada Lovelace')
    expect(listedNames(view)).toContain('Grace Hopper')
    expect(listedNames(view)).toContain('Zoe Adams')

    await view.findAll('.contact-view-toggle button')[0].trigger('click')
    expect(view.findAll('.contact-row')).toHaveLength(3)
    expect(new Set(listedNames(view)).size).toBe(3)
  })

  it('lets the editor remove one category without dropping the others', async () => {
    currentContacts = [
      {
        uid: 'ada',
        fn: 'Ada Lovelace',
        first: 'Ada',
        last: 'Lovelace',
        categories: ['Family', 'Work']
      },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper' },
      { uid: 'zoe', fn: 'Zoe Adams', first: 'Zoe', last: 'Adams' }
    ]
    const calls = stubFetch()
    const view = await mountContacts()
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as {
      openEditDialog: (contact: Record<string, unknown>) => void
      displayContacts: Record<string, unknown>[]
    }
    setupState.openEditDialog(
      setupState.displayContacts.find((contact) => contact.id === 'ada') as Record<string, unknown>
    )
    await nextTick()

    const categoryChips = document.body.querySelectorAll('.category-chip')
    expect([...categoryChips].map((chip) => chip.textContent?.trim())).toEqual(['Family', 'Work'])
    const removeCategoryButton = categoryChips[0].querySelector('button') as HTMLButtonElement
    removeCategoryButton.click()
    const editForm = document.body.querySelector('form.modal-form') as HTMLFormElement
    editForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

    await vi.waitFor(() =>
      expect(
        calls.some((call) => call.method === 'PUT' && call.body.includes('CATEGORIES:Work'))
      ).toBe(true)
    )
  })

  it('persists newly created categories per address book', async () => {
    stubFetch()
    const view = await mountContacts()
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as { createCategory: (name: string) => Promise<boolean> }

    expect(await setupState.createCategory('Clients')).toBe(true)
    expect(settingsState.calls).toContainEqual([
      'contacts.categoryCatalog',
      { [BOOK_PERSONAL]: ['Clients'] }
    ])
  })

  it('contacts sorted by firstName', async () => {
    setMockSettingsDocument(settingsState, { contacts: { sortBy: 'firstName' } })
    stubFetch()
    const view = await mountContacts()
    await expandContactGroups(view)

    expect(listedNames(view)).toEqual(['Ada Lovelace', 'Grace Hopper', 'Zoe Adams'])
  })

  it('sorts by last name by default', async () => {
    stubFetch()
    const view = await mountContacts()
    await expandContactGroups(view)

    expect(listedNames(view)).toEqual(['Zoe Adams', 'Grace Hopper', 'Ada Lovelace'])
  })

  it('renders the list label in the configured display order', async () => {
    setMockSettingsDocument(settingsState, {
      contacts: { sortBy: 'firstName', displayOrder: 'lastFirst' }
    })
    stubFetch()
    const view = await mountContacts()
    await expandContactGroups(view)

    expect(listedNames(view)).toEqual(['Lovelace, Ada', 'Hopper, Grace', 'Adams, Zoe'])
    // Only the list is formatted — the detail pane keeps the stored name.
    expect(view.text()).not.toContain('FN:')
  })

  it('opens the default address book first', async () => {
    setMockSettingsDocument(settingsState, { contacts: { defaultAddressBook: BOOK_WORK } })
    const calls = stubFetch()
    await mountContacts()

    // The contacts REPORT went to the configured book, not to the first one.
    const report = calls.find((call) => call.method === 'REPORT')
    expect(report?.url).toBe(BOOK_WORK)
  })

  it('feeds a settings change into the list without reloading', async () => {
    stubFetch()
    const view = await mountContacts()
    await expandContactGroups(view)
    expect(listedNames(view)[0]).toBe('Zoe Adams')

    setMockSettingsDocument(settingsState, { contacts: { sortBy: 'firstName' } })
    await vi.waitFor(() => expect(listedNames(view)[0]).toBe('Ada Lovelace'), {
      timeout: 10_000
    })
  })

  it('keeps an expanded category group open when the settings change (H-1)', async () => {
    currentContacts = [
      {
        uid: 'ada',
        fn: 'Ada Lovelace',
        first: 'Ada',
        last: 'Lovelace',
        categories: ['Family', 'Work']
      },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    stubFetch()
    const view = await mountContacts()
    await view.findAll('.contact-view-toggle button')[1].trigger('click')
    await expandContactGroups(view)
    const expanded = (): Array<string | undefined> =>
      view.findAll('.category-group-toggle').map((node) => node.attributes('aria-expanded'))
    expect(expanded()).toEqual(['true', 'true'])
    expect(view.findAll('.contact-row')).toHaveLength(3)

    // An unrelated settings write recomputes `categoryOptions` with the same
    // names — the groups the user opened must stay open.
    setMockSettingsDocument(settingsState, { contacts: { sortBy: 'firstName' } })
    await vi.waitFor(() => expect(listedNames(view)[0]).toBe('Ada Lovelace'), {
      timeout: 10_000
    })

    expect(expanded()).toEqual(['true', 'true'])
    expect(view.findAll('.contact-row')).toHaveLength(3)
  })

  it('collapses only a category that newly appeared (H-1)', async () => {
    currentContacts = [
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace', categories: ['Work'] },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    stubFetch()
    const view = await mountContacts()
    await view.findAll('.contact-view-toggle button')[1].trigger('click')
    await expandContactGroups(view)
    expect(view.findAll('.contact-row')).toHaveLength(2)

    // A category created in the manager (stored in the catalog) appears collapsed
    // while the existing group keeps its expanded state.
    setMockSettingsDocument(settingsState, {
      contacts: { categoryCatalog: { [BOOK_PERSONAL]: ['Clients'] } }
    })
    await vi.waitFor(
      () =>
        expect(view.findAll('.category-group-toggle').map((node) => node.text())).toEqual([
          'Clients (0)',
          'Work (2)'
        ]),
      { timeout: 10_000 }
    )
    expect(
      view.findAll('.category-group-toggle').map((node) => node.attributes('aria-expanded'))
    ).toEqual(['false', 'true'])
    expect(view.findAll('.contact-row')).toHaveLength(2)
  })

  it('keeps an expanded group open when the first-seen casing flips (M-3)', async () => {
    currentContacts = [
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace', categories: ['Work'] },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    stubFetch()
    const view = await mountContacts()
    await view.findAll('.contact-view-toggle button')[1].trigger('click')
    await expandContactGroups(view)

    const labels = (): string[] => view.findAll('.category-group-toggle').map((node) => node.text())
    const expanded = (): Array<string | undefined> =>
      view.findAll('.category-group-toggle').map((node) => node.attributes('aria-expanded'))
    expect(labels()).toEqual(['Work (2)'])
    expect(expanded()).toEqual(['true'])

    // The next sync poll delivers the contacts in a different order and with a
    // mixed casing, so `work` becomes the first-seen spelling (same category,
    // new label). Collapse state keyed by the *raw* name would treat this as a
    // new category and re-collapse the group the user had just opened.
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as { contacts: Array<Record<string, unknown>> }
    const ada = setupState.contacts.find((contact) => contact.id === 'ada')!
    const grace = setupState.contacts.find((contact) => contact.id === 'grace')!
    setupState.contacts = [
      { ...grace, categories: ['work'] },
      { ...ada, categories: ['Work'] }
    ]
    await vi.waitFor(() => expect(labels()).toEqual(['work (2)']), { timeout: 10_000 })
    expect(expanded()).toEqual(['true'])
    expect(view.findAll('.contact-row')).toHaveLength(2)

    // The identity is symmetric: collapsing the group under the new casing and
    // flipping the casing back keeps it collapsed.
    await view.find('.category-group-toggle').trigger('click')
    expect(expanded()).toEqual(['false'])
    expect(view.findAll('.contact-row')).toHaveLength(0)
    setupState.contacts = [
      { ...grace, categories: ['Work'] },
      { ...ada, categories: ['Work'] }
    ]
    await vi.waitFor(() => expect(labels()).toEqual(['Work (2)']), { timeout: 10_000 })
    expect(expanded()).toEqual(['false'])
  })

  it('groups `Work` and `work` as one category (M-3)', async () => {
    // The catalog holds the casing the user created; a phone synced a contact
    // spelling it `work`. Both belong to one group, shown as the catalog's `Work`.
    setMockSettingsDocument(settingsState, {
      contacts: { categoryCatalog: { [BOOK_PERSONAL]: ['Work'] } }
    })
    currentContacts = [
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace', categories: ['work'] },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    stubFetch()
    const view = await mountContacts()
    await view.findAll('.contact-view-toggle button')[1].trigger('click')

    expect(view.findAll('.category-group-toggle').map((node) => node.text())).toEqual(['Work (2)'])
    await expandContactGroups(view)
    // Both contacts are in the one group (default order: last name).
    expect(listedNames(view)).toEqual(['Grace Hopper', 'Ada Lovelace'])
  })

  it('renames a category in every casing and stores one spelling (M-3)', async () => {
    setMockSettingsDocument(settingsState, {
      contacts: { categoryCatalog: { [BOOK_PERSONAL]: ['Work'] } }
    })
    currentContacts = [
      {
        uid: 'ada',
        fn: 'Ada Lovelace',
        first: 'Ada',
        last: 'Lovelace',
        categories: ['work', 'Family']
      },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    const calls = stubFetch()
    const view = await mountContacts()
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as {
      renameCategory: (oldName: string, newName: string) => Promise<boolean>
    }

    expect(await setupState.renameCategory('Work', 'Clients')).toBe(true)

    const putBodies = calls.filter((call) => call.method === 'PUT').map((call) => call.body)
    expect(putBodies).toHaveLength(2)
    // The contact that spelled it `work` is renamed too, the other category stays.
    expect(putBodies.some((body) => body.includes('CATEGORIES:Clients,Family'))).toBe(true)
    expect(putBodies.some((body) => body.includes('CATEGORIES:Clients'))).toBe(true)
    expect(settingsState.calls).toContainEqual([
      'contacts.categoryCatalog',
      { [BOOK_PERSONAL]: ['Family', 'Clients'] }
    ])
  })

  it('writes the category catalog to the book the edit started in (L-2)', async () => {
    currentContacts = [
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace', categories: ['Work'] },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    let release = (): void => undefined
    const putBarrier = new Promise<void>((resolve) => {
      release = resolve
    })
    // The second book is empty, so switching to it cannot be mistaken for the
    // book the rename is working on.
    const calls = stubFetch({ putBarrier, emptyBooks: [BOOK_WORK] })
    const view = await mountContacts()
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as {
      renameCategory: (oldName: string, newName: string) => Promise<boolean>
      onAddressBookChange: (book: {
        url: string
        displayName: string
        description: string
        ctag: string
      }) => Promise<void>
    }

    const renaming = setupState.renameCategory('Work', 'Clients')
    await vi.waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1))

    // The user switches address books while the first PUT is still open.
    await setupState.onAddressBookChange({
      url: BOOK_WORK,
      displayName: 'Work',
      description: '',
      ctag: ''
    })
    release()

    expect(await renaming).toBe(true)
    // The catalog belongs to the book the rename started in, not to the new one.
    expect(settingsState.calls).toContainEqual([
      'contacts.categoryCatalog',
      { [BOOK_PERSONAL]: ['Clients'] }
    ])
  })

  it('runs one category edit at a time and reports the progress (L-4)', async () => {
    currentContacts = [
      { uid: 'ada', fn: 'Ada Lovelace', first: 'Ada', last: 'Lovelace', categories: ['Work'] },
      { uid: 'grace', fn: 'Grace Hopper', first: 'Grace', last: 'Hopper', categories: ['Work'] }
    ]
    let release = (): void => undefined
    const putBarrier = new Promise<void>((resolve) => {
      release = resolve
    })
    const calls = stubFetch({ putBarrier })
    const view = await mountContacts()
    const setupState = (view.vm.$ as unknown as { setupState: Record<string, unknown> })
      .setupState as unknown as {
      categoryBusy: boolean
      categoryProgress: { done: number; total: number } | null
      renameCategory: (oldName: string, newName: string) => Promise<boolean>
      deleteCategory: (name: string) => Promise<boolean>
    }

    const renaming = setupState.renameCategory('Work', 'Clients')
    await vi.waitFor(() => expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1))
    expect(setupState.categoryBusy).toBe(true)
    expect(setupState.categoryProgress).toEqual({ done: 0, total: 2 })

    // A second click (double click on Save/Confirm) must not start a second pass.
    expect(await setupState.deleteCategory('Work')).toBe(false)
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1)

    release()
    expect(await renaming).toBe(true)
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(2)
    expect(setupState.categoryBusy).toBe(false)
    expect(setupState.categoryProgress).toBeNull()
  })

  it('wraps the view in ConnectionGate', async () => {
    stubFetch()
    const view = await mountContacts()
    expect(view.find('.contact-list').exists()).toBe(true)

    probe.outcome.value = 'unavailable'
    await vi.waitFor(() => expect(view.text()).toContain('The calendar server is not reachable'), {
      timeout: 10_000
    })
    expect(view.find('.contact-list').exists()).toBe(false)
  })
})
