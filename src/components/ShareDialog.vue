<template>
  <Teleport to="body">
    <div class="modal-overlay" @click.self="emit('close')">
      <div
        ref="panel"
        class="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
      >
        <h2 id="share-dialog-title" class="modal-title">
          <span class="dot" :style="{ backgroundColor: calendar.color?.slice(0, 7) }" />
          {{ $gettext('Share "%{name}"', { name: calendar.displayName }) }}
        </h2>

        <PeoplePicker :exclude="excluded" :disabled="busy" @pick="add" />

        <h3 class="section">{{ $gettext('People with access') }}</h3>
        <p v-if="!shares.length" class="hint">{{ $gettext('Only you, so far.') }}</p>
        <ul v-else class="list">
          <li v-for="share in shares" :key="share.PathOrToken" class="row">
            <PersonAvatar :name="names[share.User] || share.User" />
            <span class="who">
              <span class="name">{{ names[share.User] || share.User.slice(0, 8) }}</span>
              <span class="hint">
                {{ share.Permissions.includes('w') ? $gettext('Can edit') : $gettext('Can view') }}
              </span>
            </span>
            <span v-if="!isAccepted(share)" class="pending">{{
              $gettext('Not accepted yet')
            }}</span>
            <oc-button
              appearance="raw"
              size="small"
              :disabled="busy"
              :aria-label="`${$gettext('Stop sharing')}: ${names[share.User] || share.User}`"
              :title="$gettext('Stop sharing')"
              @click="remove(share)"
            >
              <oc-icon name="close" size="small" />
            </oc-button>
          </li>
        </ul>

        <div class="actions">
          <oc-button appearance="filled" @click="emit('close')">{{ $gettext('Done') }}</oc-button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useMessages, useUserStore } from '@opencloud-eu/web-pkg'
import {
  createShare,
  isAccepted,
  personName,
  removeShare,
  type Person,
  type Share,
  type SharingContext
} from '../composables/sharing'
import { useModalA11y } from '../composables/useModalA11y'
import PeoplePicker from './PeoplePicker.vue'
import PersonAvatar from './PersonAvatar.vue'

defineOptions({ name: 'ShareDialog' })

const props = defineProps<{
  context: SharingContext
  calendar: { url: string; displayName: string; color?: string }
  /** Existing shares of this calendar. */
  shares: Share[]
}>()
const emit = defineEmits<{ close: []; changed: [] }>()

const { $gettext } = useGettext()
const { showErrorMessage } = useMessages()
const userStore = useUserStore()

const panel = ref<HTMLElement | null>(null)
const busy = ref(false)
const names = ref<Record<string, string>>({})

// The helper reacts to changes, so open it after mounting.
const open = ref(false)
useModalA11y(panel, open, { onClose: () => emit('close') })
onMounted(() => (open.value = true))

watch(
  () => props.shares,
  async (shares) => {
    for (const { User } of shares) {
      if (!names.value[User]) names.value[User] = await personName(User)
    }
  },
  { immediate: true }
)

const excluded = computed(() => [props.context.me, ...props.shares.map((s) => s.User)])

async function run(action: () => Promise<void>, failure: string) {
  busy.value = true
  try {
    await action()
    emit('changed')
  } catch (err) {
    console.warn('[planner] sharing failed:', err)
    showErrorMessage({ title: failure })
  } finally {
    busy.value = false
  }
}

function add(person: Person, canEdit: boolean) {
  names.value[person.id] = person.displayName
  return run(
    () =>
      createShare(
        props.context,
        props.calendar,
        person.id,
        canEdit,
        userStore.user?.displayName ?? ''
      ),
    $gettext('Could not share calendar')
  )
}

function remove(share: Share) {
  return run(() => removeShare(props.context, share), $gettext('Could not stop sharing'))
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
}
.modal-panel {
  background: var(--oc-role-surface-container-lowest, #ffffff);
  color: var(--oc-role-on-surface, #191c1d);
  border-radius: 16px;
  padding: 16px 24px;
  width: 460px;
  max-width: 90vw;
  max-height: 85vh;
  overflow-y: auto;
}
.modal-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 1.125rem;
  font-weight: 600;
  margin-bottom: 16px;
}
.dot {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
.section {
  margin: 20px 0 6px;
  font-size: 0.8125rem;
  font-weight: 600;
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
}
.who {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.name {
  font-size: 0.875rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hint {
  margin: 0;
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.pending {
  font-size: 0.6875rem;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--oc-role-secondary-container, #e6ebed);
  white-space: nowrap;
}
.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
