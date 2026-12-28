// @vitest-environment happy-dom
/**
 * `CategoryManagerDialog` while a category edit runs (finding L-4 of the PR #2
 * review). A rename/delete writes one contact after another; the dialog must
 * show how far it got and must not offer a second pass — otherwise a second
 * click started an overlapping run over the same contacts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('vue3-gettext', () => ({
  useGettext: () => ({
    $gettext: (text: string, params?: Record<string, unknown>) =>
      params
        ? text.replace(/%\{(\w+)\}/g, (_match, key: string) => String(params[key] ?? ''))
        : text,
    $ngettext: (singular: string, plural: string, count: number, params?: Record<string, number>) =>
      (count === 1 ? singular : plural).replace(/%\{(\w+)\}/g, (_match, key: string) =>
        String(params?.[key] ?? '')
      )
  })
}))

import CategoryManagerDialog from '../../src/components/contacts/CategoryManagerDialog.vue'

type DialogProps = {
  open: boolean
  categories: Array<{ name: string; count: number }>
  busy: boolean
  progress: { done: number; total: number } | null
  onCreate: (name: string) => Promise<boolean>
  onRename: (oldName: string, newName: string) => Promise<boolean>
  onDelete: (name: string) => Promise<boolean>
}

let wrapper: VueWrapper | null = null

function mountDialog(overrides: Partial<DialogProps> = {}): VueWrapper {
  const props: DialogProps = {
    open: true,
    categories: [{ name: 'Work', count: 2 }],
    busy: false,
    progress: null,
    onCreate: async () => true,
    onRename: async () => true,
    onDelete: async () => true,
    ...overrides
  }
  wrapper = mount(CategoryManagerDialog, {
    props,
    global: {
      // The panel teleports to <body>; keeping it inline makes the queries local.
      stubs: {
        teleport: true,
        'oc-text-input': true,
        'oc-button': {
          props: ['disabled', 'appearance', 'submit'],
          template: '<button :disabled="disabled"><slot /></button>'
        }
      }
    }
  })
  return wrapper
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('CategoryManagerDialog while an edit runs', () => {
  it('shows no progress and keeps the actions enabled while idle', () => {
    const view = mountDialog()
    expect(view.find('.category-progress').exists()).toBe(false)
    expect(view.find('.modal-panel').attributes('aria-busy')).toBe('false')
    for (const action of view.findAll('.category-actions button')) {
      expect(action.attributes('disabled')).toBeUndefined()
    }
  })

  it('shows the contact counter and disables rename/delete while busy', () => {
    const view = mountDialog({ busy: true, progress: { done: 0, total: 2 } })

    expect(view.find('.category-progress').text()).toBe('Updating 0 of 2 contacts')
    expect(view.find('.modal-panel').attributes('aria-busy')).toBe('true')
    const actions = view.findAll('.category-actions button')
    expect(actions).toHaveLength(2)
    for (const action of actions) expect(action.attributes('disabled')).toBeDefined()
    // The create button of the "new category" form is disabled as well.
    expect(view.find('.new-category-row button').attributes('disabled')).toBeDefined()
  })

  it('updates the counter and disables Confirm while a delete runs', async () => {
    const view = mountDialog()
    await view.findAll('.category-actions button')[1].trigger('click')
    const confirm = () => view.find('.category-confirm button.delete-action')
    expect(confirm().attributes('disabled')).toBeUndefined()

    await view.setProps({ busy: true, progress: { done: 1, total: 2 } })
    await nextTick()

    expect(view.find('.category-progress').text()).toBe('Updating 1 of 2 contacts')
    expect(confirm().attributes('disabled')).toBeDefined()
  })

  it('disables Save while a rename runs', async () => {
    const view = mountDialog()
    await view.findAll('.category-actions button')[0].trigger('click')
    expect(view.find('.rename-row button[type="submit"]').attributes('disabled')).toBeUndefined()

    await view.setProps({ busy: true, progress: { done: 2, total: 2 } })
    await nextTick()

    expect(view.find('.rename-row button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(view.find('.category-progress').text()).toBe('Updating 2 of 2 contacts')
  })

  it('falls back to a generic note when there is no contact counter yet', () => {
    const view = mountDialog({ busy: true, progress: null })
    expect(view.find('.category-progress').text()).toBe('Saving…')
  })
})
