// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

const fns = vi.hoisted(() => ({
  searchPeople: vi.fn(async (_term: string) => [] as Array<{ id: string; displayName: string }>),
  showErrorMessage: vi.fn()
}))

vi.mock('@opencloud-eu/web-pkg', () => ({
  useMessages: () => ({ showErrorMessage: fns.showErrorMessage })
}))

vi.mock('vue3-gettext', () => ({
  useGettext: () => ({ $gettext: (text: string) => text })
}))

vi.mock('../../src/composables/sharing', () => ({
  searchPeople: (term: string) => fns.searchPeople(term)
}))

import PeoplePicker from '../../src/components/PeoplePicker.vue'

function mountPicker() {
  return mount(PeoplePicker, {
    props: { exclude: [] },
    global: { stubs: { 'oc-icon': true, PersonAvatar: true } }
  })
}

async function type(wrapper: ReturnType<typeof mountPicker>, term: string) {
  const input = wrapper.find('input[type="search"]')
  await input.setValue(term)
  return input
}

describe('PeoplePicker user search', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fns.searchPeople.mockClear()
    fns.searchPeople.mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends one Graph search per typing pause instead of one per keystroke', async () => {
    const wrapper = mountPicker()

    // "ly", "lyn", "lynn" in quick succession: only the last term is searched.
    for (const term of ['ly', 'lyn', 'lynn']) {
      await type(wrapper, term)
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(fns.searchPeople).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(300)
    expect(fns.searchPeople).toHaveBeenCalledTimes(1)
    expect(fns.searchPeople).toHaveBeenCalledWith('lynn')
  })

  it('does not search below three characters and clears stale results', async () => {
    fns.searchPeople.mockResolvedValue([{ id: 'mary', displayName: 'Mary' }])
    const wrapper = mountPicker()

    await type(wrapper, 'mary')
    await vi.advanceTimersByTimeAsync(300)
    await nextTick()
    expect(wrapper.findAll('.results li')).toHaveLength(1)

    await type(wrapper, 'ma')
    await nextTick()
    // Cleared immediately, not after the debounce delay.
    expect(wrapper.findAll('.results li')).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(300)
    expect(fns.searchPeople).toHaveBeenCalledTimes(1)
  })

  it('drops a pending search when the picker is unmounted', async () => {
    const wrapper = mountPicker()
    await type(wrapper, 'lynn')
    wrapper.unmount()

    await vi.advanceTimersByTimeAsync(1000)
    expect(fns.searchPeople).not.toHaveBeenCalled()
  })

  it('ignores an answer that arrives after the term changed', async () => {
    let resolveFirst: (people: Array<{ id: string; displayName: string }>) => void = () => {}
    fns.searchPeople.mockImplementationOnce(
      () => new Promise((resolve) => (resolveFirst = resolve))
    )
    const wrapper = mountPicker()

    await type(wrapper, 'mary')
    // Let the debounced search start, then change the term before it answers.
    await vi.advanceTimersByTimeAsync(300)
    await type(wrapper, 'margaret')

    resolveFirst([{ id: 'mary', displayName: 'Mary' }])
    await nextTick()
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()

    expect(wrapper.findAll('.results li')).toHaveLength(0)
  })
})

describe('PeoplePicker pick vs. confirmation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    fns.searchPeople.mockClear()
    fns.searchPeople.mockResolvedValue([{ id: 'lynn', displayName: 'Lynn' }])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** Type a term, let the debounce run and click the first result. */
  async function pickFirst(wrapper: ReturnType<typeof mountPicker>) {
    await type(wrapper, 'lynn')
    await vi.advanceTimersByTimeAsync(300)
    await nextTick()
    await wrapper.find('.results li button').trigger('click')
    await nextTick()
    return wrapper.find('input[type="search"]').element as HTMLInputElement
  }

  it('emits the pick but keeps the search text (the caller confirms first)', async () => {
    const wrapper = mountPicker()

    const input = await pickFirst(wrapper)

    expect(wrapper.emitted('pick')).toHaveLength(1)
    expect(wrapper.emitted('pick')?.[0]).toEqual([{ id: 'lynn', displayName: 'Lynn' }, true])
    // A cancelled/failed confirmation must not force a new search.
    expect(input.value).toBe('lynn')
    expect(wrapper.findAll('.results li')).toHaveLength(1)
    expect(fns.searchPeople).toHaveBeenCalledTimes(1)
  })

  it('clears the box and the results only through clearSearch()', async () => {
    const wrapper = mountPicker()
    const input = await pickFirst(wrapper)

    ;(wrapper.vm as unknown as { clearSearch: () => void }).clearSearch()
    await nextTick()

    expect(input.value).toBe('')
    expect(wrapper.findAll('.results li')).toHaveLength(0)
    // Nothing to search any more: no extra request for the emptied box.
    await vi.advanceTimersByTimeAsync(1000)
    expect(fns.searchPeople).toHaveBeenCalledTimes(1)
  })
})
