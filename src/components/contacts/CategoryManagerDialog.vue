<template>
  <Teleport to="body">
    <div v-if="open" class="modal-overlay" @click.self="emit('close')">
      <div
        ref="panelRef"
        class="modal-panel category-manager"
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-manager-title"
        :aria-busy="busy"
      >
        <h2 id="category-manager-title" class="modal-title">
          {{ $gettext('Manage categories') }}
        </h2>

        <form class="new-category-row" @submit.prevent="create">
          <span class="new-category-label">{{ $gettext('New category') }}</span>
          <oc-text-input
            v-model="newCategory"
            :label="$gettext('New category')"
            :placeholder="$gettext('Category name')"
            label-hidden
          />
          <oc-button appearance="outline" submit="submit" :disabled="busy || !newCategory.trim()">
            {{ $gettext('Create') }}
          </oc-button>
        </form>

        <!-- A rename/delete writes one contact after another; the counter keeps a
             long operation from looking frozen. Plain text on purpose: a live
             region would announce every single contact (`aria-busy` on the panel
             already reports the state). -->
        <p v-if="busy" class="category-progress">
          {{
            progress
              ? $gettext('Updating %{done} of %{total} contacts', {
                  done: progress.done,
                  total: progress.total
                })
              : $gettext('Saving…')
          }}
        </p>

        <p v-if="!categories.length" class="empty-categories">
          {{ $gettext('No categories yet.') }}
        </p>
        <ul v-else class="category-list">
          <li v-for="category in categories" :key="category.name" class="category-item">
            <template v-if="renaming !== category.name">
              <span class="category-name">
                {{ category.name }}
                <span class="category-count">
                  {{
                    $ngettext('%{count} contact', '%{count} contacts', category.count, {
                      count: category.count
                    })
                  }}
                </span>
              </span>
              <div class="category-actions">
                <button
                  type="button"
                  class="text-action"
                  :disabled="busy"
                  @click="startRename(category.name)"
                >
                  {{ $gettext('Rename') }}
                </button>
                <button
                  type="button"
                  class="text-action delete-action"
                  :disabled="busy"
                  @click="confirming = category.name"
                >
                  {{ $gettext('Delete') }}
                </button>
              </div>
              <div v-if="confirming === category.name" class="category-confirm">
                <span>{{ $gettext('Remove this category from its contacts?') }}</span>
                <button
                  type="button"
                  class="text-action delete-action"
                  :disabled="busy"
                  @click="remove(category.name)"
                >
                  {{ $gettext('Confirm') }}
                </button>
                <button type="button" class="text-action" @click="confirming = ''">
                  {{ $gettext('Cancel') }}
                </button>
              </div>
            </template>
            <form v-else class="rename-row" @submit.prevent="saveRename(category.name)">
              <oc-text-input v-model="renamedValue" :label="$gettext('Category name')" />
              <button type="submit" class="text-action" :disabled="busy || !renamedValue.trim()">
                {{ $gettext('Save') }}
              </button>
              <button type="button" class="text-action" @click="renaming = ''">
                {{ $gettext('Cancel') }}
              </button>
            </form>
          </li>
        </ul>

        <div class="modal-actions">
          <div class="spacer" />
          <oc-button appearance="filled" @click="emit('close')">
            {{ $gettext('Close') }}
          </oc-button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useModalA11y } from '../../composables/useModalA11y'
import '../../styles/modal.css'

defineOptions({ name: 'CategoryManagerDialog' })

const props = defineProps<{
  open: boolean
  categories: Array<{ name: string; count: number }>
  /** True while a create/rename/delete runs — every action button is disabled. */
  busy?: boolean
  /** Contacts the running edit has written, for the progress line. */
  progress?: { done: number; total: number } | null
  onCreate: (name: string) => Promise<boolean>
  onRename: (oldName: string, newName: string) => Promise<boolean>
  onDelete: (name: string) => Promise<boolean>
}>()
const emit = defineEmits<{ close: [] }>()
const { $gettext, $ngettext } = useGettext()

const panelRef = ref<HTMLElement | null>(null)
const newCategory = ref('')
const renaming = ref('')
const renamedValue = ref('')
const confirming = ref('')

useModalA11y(
  panelRef,
  computed(() => props.open),
  { onClose: () => emit('close') }
)

watch(
  () => props.open,
  (open) => {
    if (open) {
      newCategory.value = ''
      renaming.value = ''
      confirming.value = ''
    }
  }
)

async function create() {
  const name = newCategory.value.trim()
  if (!name || !(await props.onCreate(name))) return
  newCategory.value = ''
}

function startRename(name: string) {
  renaming.value = name
  renamedValue.value = name
}

async function saveRename(oldName: string) {
  const name = renamedValue.value.trim()
  if (!name || !(await props.onRename(oldName, name))) return
  renaming.value = ''
}

async function remove(name: string) {
  if (!(await props.onDelete(name))) return
  confirming.value = ''
}
</script>

<style scoped>
.category-manager {
  width: min(560px, calc(100vw - 32px));
}
.new-category-row,
.rename-row {
  display: flex;
  gap: 8px;
}
.new-category-row {
  align-items: center;
}
.rename-row {
  align-items: flex-end;
}
.new-category-label {
  flex: none;
  font-size: 0.8125rem;
  white-space: nowrap;
}
.new-category-row :deep(.oc-text-input),
.rename-row :deep(.oc-text-input) {
  flex: 1;
  min-width: 0;
  margin-bottom: 0;
}
.category-list {
  list-style: none;
  margin: 16px 0;
  padding: 0;
}
.category-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 0;
  border-bottom: 1px solid var(--oc-role-surface-container, #eceef0);
}
.category-name {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-weight: 500;
}
.category-count,
.category-progress,
.empty-categories {
  color: var(--oc-role-on-surface-variant, #40484c);
  font-size: 0.75rem;
  font-weight: 400;
}
.category-actions,
.category-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.category-confirm {
  flex-basis: 100%;
  font-size: 0.8125rem;
}
.text-action {
  border: 0;
  padding: 4px;
  background: transparent;
  color: var(--oc-role-secondary, #20434f);
  cursor: pointer;
  font: inherit;
}
.text-action:disabled {
  opacity: 0.5;
  cursor: default;
}
.delete-action {
  color: var(--oc-role-error, #ba1a1a);
}
.empty-categories {
  margin: 16px 0;
}
.modal-actions {
  padding: 12px 24px;
  margin: 12px -24px -24px;
  background: var(--oc-role-surface-container-lowest, #ffffff);
  position: sticky;
  bottom: -24px;
  border-radius: 0 0 16px 16px;
}
</style>
