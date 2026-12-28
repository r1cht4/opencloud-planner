<template>
  <div class="picker">
    <div class="search-line">
      <label class="search">
        <oc-icon name="search" size="small" />
        <input
          v-model="term"
          type="search"
          :placeholder="$gettext('Search people…')"
          :aria-label="$gettext('Add a person (type at least 3 letters)')"
          @input="onSearchInput"
          @keydown.enter.prevent
        />
      </label>
      <div class="segmented" role="radiogroup" :aria-label="$gettext('Permission')">
        <button
          v-for="option in options"
          :key="String(option.value)"
          type="button"
          role="radio"
          :aria-checked="canEdit === option.value"
          :class="{ active: canEdit === option.value }"
          @click="canEdit = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <ul v-if="candidates.length" class="results">
      <li v-for="person in candidates" :key="person.id">
        <button type="button" class="result" :disabled="disabled" @click="pick(person)">
          <PersonAvatar :name="person.displayName" />
          <span class="name">{{ person.displayName }}</span>
          <oc-icon name="add" size="small" />
        </button>
      </li>
    </ul>
    <p v-else-if="noMatch" class="hint">{{ $gettext('No one found.') }}</p>
    <p v-else-if="term.trim().length < 3" class="hint">
      {{ $gettext('Add a person (type at least 3 letters)') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useMessages } from '@opencloud-eu/web-pkg'
import { searchPeople, type Person } from '../composables/sharing'
import PersonAvatar from './PersonAvatar.vue'

defineOptions({ name: 'PeoplePicker' })

const props = defineProps<{ exclude: string[]; disabled?: boolean }>()
const emit = defineEmits<{ pick: [person: Person, canEdit: boolean] }>()

const { $gettext } = useGettext()
const { showErrorMessage } = useMessages()

const term = ref('')
const canEdit = ref(true)
const found = ref<Person[]>([])
const searched = ref('')

const options = computed(() => [
  { value: true, label: $gettext('Can edit') },
  { value: false, label: $gettext('Can view') }
])
const candidates = computed(() => found.value.filter((p) => !props.exclude.includes(p.id)))
const noMatch = computed(
  () => searched.value !== '' && searched.value === term.value.trim() && !found.value.length
)

/**
 * A pick is only a *request* to share (the caller asks for confirmation first),
 * so the search box is left alone here: closing or cancelling that confirmation
 * must not force the user to type the search again. The caller clears it with
 * `clearSearch()` once the share actually went through.
 */
function pick(person: Person) {
  emit('pick', person, canEdit.value)
}

/** Empty the search box once a pick was accepted (`ShareDialog`, `CollectionsCard`). */
function clearSearch() {
  term.value = ''
  found.value = []
  searched.value = ''
}

defineExpose({ clearSearch })

async function search() {
  const query = term.value.trim()
  if (query.length < 3) {
    found.value = []
    searched.value = ''
    return
  }
  try {
    const people = await searchPeople(query)
    // A slower, older answer must not replace a newer one.
    if (query !== term.value.trim()) return
    found.value = people
    searched.value = query
  } catch (err) {
    console.warn('[planner] user search failed:', err)
    showErrorMessage({ title: $gettext('Could not search for people') })
  }
}

/** How long typing pauses before a Graph user search is sent. */
const SEARCH_DEBOUNCE_MS = 300
let debounceTimer: ReturnType<typeof setTimeout> | undefined

/**
 * One search per typing pause instead of one per keystroke: every keystroke
 * would otherwise be a `users?$search=` request. A term that is too short is
 * cleared at once, so no stale result list lingers for the debounce delay.
 */
function onSearchInput() {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer)
  if (term.value.trim().length < 3) {
    debounceTimer = undefined
    found.value = []
    searched.value = ''
    return
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = undefined
    void search()
  }, SEARCH_DEBOUNCE_MS)
}

// A pending timer must not fire after the picker is gone (dialog closed).
onBeforeUnmount(() => {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer)
  debounceTimer = undefined
})
</script>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.search-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.search {
  flex: 1 1 180px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 999px;
  background: var(--oc-role-surface, #fbfcfe);
}
.search:focus-within {
  border-color: var(--oc-role-secondary, #20434f);
}
.search input {
  flex: 1;
  min-width: 0;
  height: 36px;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font-size: 0.875rem;
}
.segmented {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: var(--oc-role-secondary-container, #e6ebed);
}
.segmented button {
  border: 0;
  border-radius: 999px;
  padding: 5px 12px;
  background: transparent;
  color: var(--oc-role-on-surface-variant, #40484c);
  font-size: 0.8125rem;
  cursor: pointer;
}
.segmented button.active {
  background: var(--oc-role-surface-container-lowest, #ffffff);
  color: var(--oc-role-on-surface, #191c1d);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}
.results {
  list-style: none;
  margin: 0;
  padding: 4px;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 12px;
  max-height: 200px;
  overflow-y: auto;
}
.result {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.result:hover,
.result:focus-visible {
  background: var(--oc-role-secondary-container, #e6ebed);
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hint {
  margin: 0;
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}
</style>
