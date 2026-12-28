<template>
  <div class="collections-card">
    <!-- ── Calendars ─────────────────────────────────────────────────────── -->
    <div class="collection-group">
      <div class="group-head">
        <h3 class="group-title">{{ $gettext('Calendars') }}</h3>
        <oc-button appearance="outline" size="small" @click="openCreate('calendar')">
          <oc-icon name="add" size="small" />
          <span>{{ $gettext('New calendar') }}</span>
        </oc-button>
      </div>

      <p v-if="!calendars.length" class="card-hint">{{ $gettext('No calendars found.') }}</p>

      <div v-else class="calendar-groups">
        <div v-for="group in calendarGroups" :key="group.key" class="calendar-group">
          <h4 class="group-subtitle">{{ group.title }}</h4>
          <ul class="collection-list">
            <li v-for="cal in group.calendars" :key="cal.url" class="collection-row">
              <span
                class="swatch"
                :style="{ backgroundColor: hex6(cal.color) }"
                aria-hidden="true"
              />
              <span class="collection-name" :title="cal.displayName">{{ cal.displayName }}</span>
              <span v-if="isBirthdayCalendar(cal.url)" class="badge">
                {{ $gettext('Birthday calendar') }}
              </span>
              <span class="row-actions">
                <oc-button
                  v-if="sharing && !incomingFor(cal.url) && !isBirthdayCalendar(cal.url)"
                  appearance="raw"
                  size="small"
                  :aria-label="`${$gettext('Share')} ${cal.displayName}`"
                  :title="$gettext('Share')"
                  @click="shareTarget = cal"
                >
                  <oc-icon name="user-add" size="small" />
                </oc-button>
                <input
                  type="color"
                  class="color-input"
                  :value="hex6(cal.color)"
                  :aria-label="`${$gettext('Color')}: ${cal.displayName}`"
                  :title="$gettext('Color')"
                  @change="onColorChange(cal, $event)"
                />
                <oc-button
                  appearance="raw"
                  size="small"
                  :aria-label="`${$gettext('Rename')} ${cal.displayName}`"
                  :title="$gettext('Rename')"
                  @click="openRename('calendar', cal)"
                >
                  <oc-icon name="pencil" size="small" />
                </oc-button>
                <oc-button
                  v-if="incomingFor(cal.url)"
                  appearance="raw"
                  size="small"
                  :aria-label="`${$gettext('Leave')} ${cal.displayName}`"
                  :title="$gettext('Leave')"
                  @click="accept(incomingFor(cal.url)!, false, cal.displayName)"
                >
                  <oc-icon name="logout-box" size="small" />
                </oc-button>
                <!-- Delete only for a calendar we know is ours: without the sharing API
                     a mapped share cannot be told apart from an own calendar, and a
                     DELETE on it answers 403 after a "deleted permanently" dialog. -->
                <oc-button
                  v-else-if="sharing"
                  appearance="raw"
                  size="small"
                  :disabled="lastCalendar"
                  :aria-label="`${$gettext('Delete')} ${cal.displayName}`"
                  :aria-description="
                    lastCalendar ? $gettext('At least one calendar must remain.') : ''
                  "
                  :title="
                    lastCalendar
                      ? $gettext('At least one calendar must remain.')
                      : $gettext('Delete')
                  "
                  @click="confirmDelete('calendar', cal)"
                >
                  <oc-icon name="delete-bin" size="small" />
                </oc-button>
              </span>
            </li>
          </ul>
        </div>
      </div>

      <ul v-if="invitations.length" class="collection-list invitations">
        <li v-for="share in invitations" :key="share.PathOrToken" class="invitation">
          <oc-icon name="user-add" size="small" />
          <span class="collection-name">{{ shareLabel(share) }}</span>
          <span class="badge">{{ $gettext('Invitation pending') }}</span>
          <oc-button appearance="outline" size="small" @click="accept(share, true)">
            {{ $gettext('Accept') }}
          </oc-button>
        </li>
      </ul>

      <!-- Calendars the user left: the row still exists on the server and
           re-accepting it works, so it stays reachable instead of silently
           turning back into an invitation (F4). -->
      <h4 v-if="leftShares.length" class="group-subtitle">{{ $gettext('Left calendars') }}</h4>
      <ul v-if="leftShares.length" class="collection-list left-invitations">
        <li v-for="share in leftShares" :key="share.PathOrToken" class="invitation left-invitation">
          <oc-icon name="logout-box" size="small" />
          <span class="collection-name">{{ shareLabel(share) }}</span>
          <oc-button appearance="outline" size="small" @click="accept(share, true)">
            {{ $gettext('Rejoin') }}
          </oc-button>
        </li>
      </ul>

      <ShareDialog
        v-if="shareTarget && sharing"
        :context="sharing"
        :calendar="shareTarget"
        :shares="sharesOf(shareTarget.url)"
        @close="shareTarget = null"
        @changed="loadShares"
      />

      <p v-if="lastCalendar" class="card-hint">
        {{ $gettext('At least one calendar must remain.') }}
      </p>
    </div>

    <!-- ── Address books ─────────────────────────────────────────────────── -->
    <div class="collection-group">
      <div class="group-head">
        <h3 class="group-title">{{ $gettext('Address books') }}</h3>
        <oc-button appearance="outline" size="small" @click="openCreate('addressbook')">
          <oc-icon name="add" size="small" />
          <span>{{ $gettext('New address book') }}</span>
        </oc-button>
      </div>

      <p v-if="!addressBooks.length" class="card-hint">{{ $gettext('No address books found.') }}</p>

      <ul v-else class="collection-list">
        <li v-for="book in addressBooks" :key="book.url" class="collection-row">
          <span class="swatch" :style="{ backgroundColor: addressBookSwatch }" aria-hidden="true" />
          <span class="collection-name" :title="book.displayName">{{ book.displayName }}</span>
          <span class="row-actions">
            <oc-button
              appearance="raw"
              size="small"
              :aria-label="`${$gettext('Rename')} ${book.displayName}`"
              :title="$gettext('Rename')"
              @click="openRename('addressbook', book)"
            >
              <oc-icon name="pencil" size="small" />
            </oc-button>
            <oc-button
              appearance="raw"
              size="small"
              :disabled="lastAddressBook"
              :aria-label="`${$gettext('Delete')} ${book.displayName}`"
              :aria-description="
                lastAddressBook ? $gettext('At least one address book must remain.') : ''
              "
              :title="
                lastAddressBook
                  ? $gettext('At least one address book must remain.')
                  : $gettext('Delete')
              "
              @click="confirmDelete('addressbook', book)"
            >
              <oc-icon name="delete-bin" size="small" />
            </oc-button>
          </span>
        </li>
      </ul>

      <p v-if="lastAddressBook" class="card-hint">
        {{ $gettext('At least one address book must remain.') }}
      </p>
    </div>

    <!-- ── Create / rename dialog ────────────────────────────────────────── -->
    <Teleport to="body">
      <div v-if="dialogMode" class="modal-overlay" @click.self="closeDialog">
        <div
          ref="dialogPanelRef"
          class="modal-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="collection-dialog-title"
        >
          <h2 id="collection-dialog-title" class="modal-title">{{ dialogTitle }}</h2>

          <label class="form-field">
            <span class="form-label">{{ $gettext('Name') }}</span>
            <input
              v-model="formName"
              type="text"
              class="form-input"
              :aria-label="$gettext('Name')"
              @keydown.enter.prevent="submitDialog"
            />
          </label>

          <label v-if="dialogMode === 'create-calendar'" class="form-field">
            <span class="form-label">{{ $gettext('Color') }}</span>
            <input
              v-model="formColor"
              type="color"
              class="form-input color-input"
              :aria-label="$gettext('Color')"
            />
          </label>

          <div v-if="dialogMode === 'create-calendar' && sharing" class="form-field">
            <span class="form-label">{{ $gettext('Share with (optional)') }}</span>
            <ul v-if="invitees.length" class="chips">
              <li v-for="invitee in invitees" :key="invitee.id" class="chip">
                <PersonAvatar :name="invitee.displayName" />
                <span>{{ invitee.displayName }}</span>
                <span class="chip-role">
                  {{ invitee.canEdit ? $gettext('Can edit') : $gettext('Can view') }}
                </span>
                <button
                  type="button"
                  class="chip-remove"
                  :aria-label="`${$gettext('Remove')} ${invitee.displayName}`"
                  @click="invitees = invitees.filter((i) => i.id !== invitee.id)"
                >
                  ×
                </button>
              </li>
            </ul>
            <PeoplePicker
              ref="invitePicker"
              :exclude="[sharing.me, ...invitees.map((i) => i.id)]"
              :disabled="busy"
              @pick="addInvitee"
            />
          </div>

          <p v-if="busy" class="card-hint" role="status">{{ $gettext('Saving…') }}</p>

          <div class="modal-actions">
            <div class="spacer" />
            <oc-button appearance="outline" :disabled="busy" @click="closeDialog">
              {{ $gettext('Cancel') }}
            </oc-button>
            <oc-button
              appearance="filled"
              :disabled="busy || !formName.trim()"
              @click="submitDialog"
            >
              {{ dialogMode === 'rename' ? $gettext('Save') : $gettext('Add') }}
            </oc-button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { useMessages, useModals, useUserStore } from '@opencloud-eu/web-pkg'
import { useCalendarService } from '../composables/useCalendarService'
import { DEFAULT_CALENDAR_COLOR } from '../composables/colorUtils'
import { useContactsService } from '../composables/useContactsService'
import { useDAVClient } from '../composables/useDAVClient'
import {
  clearShareLeft,
  createShare,
  hasLeftShare,
  isAccepted,
  leftShareName,
  listShares,
  markShareLeft,
  pruneLeftMarkers,
  removeShare,
  setShareAccepted,
  sharePath,
  sharingContext,
  type Person,
  type Share,
  type SharingContext
} from '../composables/sharing'
import PeoplePicker from './PeoplePicker.vue'
import PersonAvatar from './PersonAvatar.vue'
import ShareDialog from './ShareDialog.vue'
import {
  createAddressBook,
  createCalendar,
  davStatusOf,
  deleteCollection,
  normalizeHexColor,
  renameCollection,
  setCollectionColor
} from '../composables/useCollections'
import { isBirthdaySyncEnabled, setBirthdaySyncEnabled } from '../composables/useBirthdaySync'
import { useModalA11y } from '../composables/useModalA11y'
import type { AddressBook, CalendarCollection } from '../types'

defineOptions({ name: 'CollectionsCard' })

const emit = defineEmits<{ changed: [] }>()

const { $gettext } = useGettext()
const { showMessage, showErrorMessage } = useMessages()
const { dispatchModal } = useModals()
const { getState } = useDAVClient()
const { calendars, fetchCalendars } = useCalendarService()
const { addressBooks, fetchAddressBooks } = useContactsService()

const addressBookSwatch = 'var(--oc-role-outline, #6F797D)'

type DialogMode = 'create-calendar' | 'create-addressbook' | 'rename'
type CollectionKind = 'calendar' | 'addressbook'

const dialogPanelRef = ref<HTMLElement | null>(null)
const dialogMode = ref<DialogMode | null>(null)
const formName = ref('')
const formColor = ref(DEFAULT_CALENDAR_COLOR)
const busy = ref(false)
/** People to share a new calendar with once it exists. */
const invitees = ref<Array<Person & { canEdit: boolean }>>([])
const renameTarget = ref<{ kind: CollectionKind; url: string } | null>(null)

const isDialogOpen = computed(() => dialogMode.value !== null)

const dialogTitle = computed(() => {
  switch (dialogMode.value) {
    case 'create-calendar':
      return $gettext('New calendar')
    case 'create-addressbook':
      return $gettext('New address book')
    case 'rename':
      return renameTarget.value?.kind === 'addressbook'
        ? $gettext('Rename address book')
        : $gettext('Rename calendar')
    default:
      return ''
  }
})

/** Null while sharing is unavailable (switched off on the server). */
const sharing = ref<SharingContext | null>(null)
const shares = ref<Share[]>([])
const shareTarget = ref<CalendarCollection | null>(null)
/** The picker of the create dialog, cleared after each added person. */
const invitePicker = ref<{ clearSearch: () => void } | null>(null)

/**
 * Shares addressed to me that I have not accepted (yet). A share I *left* is
 * flag-identical on the server, so the local marker is what keeps it out of this
 * list — otherwise every reload brought the invitation back (F4).
 */
const invitations = computed(() =>
  shares.value.filter((s) => s.User === sharing.value?.me && !isAccepted(s) && !hasLeftShare(s))
)

/** The inverse of `invitations`: calendars I left, offered for rejoining. */
const leftShares = computed(() =>
  shares.value.filter((s) => s.User === sharing.value?.me && !isAccepted(s) && hasLeftShare(s))
)

function incomingFor(url: string): Share | undefined {
  const ctx = sharing.value
  if (!ctx) return undefined
  const path = sharePath(ctx, url)
  return shares.value.find((s) => s.User === ctx.me && s.PathOrToken === path)
}

/**
 * Own and incoming shared calendars are listed separately: a calendar somebody
 * else owns only carried a small badge before, which made the list look like one
 * flat set of "your" calendars. An empty group is dropped, so a user without
 * incoming shares keeps a single list and no empty heading.
 *
 * The heading says "Shared with me" (first person, like "My calendars"); the row
 * badge that repeated it — and before that said "Shared with you" — is gone,
 * because the group already says what the badge said.
 */
const calendarGroups = computed(() => {
  const own: CalendarCollection[] = []
  const shared: CalendarCollection[] = []
  for (const cal of calendars.value) (incomingFor(cal.url) ? shared : own).push(cal)
  return [
    { key: 'own', title: $gettext('My calendars'), calendars: own },
    { key: 'shared', title: $gettext('Shared with me'), calendars: shared }
  ].filter((group) => group.calendars.length > 0)
})

/**
 * Label of a share row: the name the owner set, then the name remembered when
 * the calendar was left (a left row comes back from the server without
 * `D:displayname`), then the generic fallback.
 */
function shareLabel(share: Share): string {
  return (
    share.Properties?.['D:displayname'] ||
    leftShareName(share.PathOrToken) ||
    $gettext('Shared calendar')
  )
}

function sharesOf(url: string): Share[] {
  const ctx = sharing.value
  if (!ctx) return []
  const path = sharePath(ctx, url)
  return shares.value.filter((s) => s.Owner === ctx.me && s.PathMapped === path)
}

async function loadShares() {
  try {
    const ctx = await sharingContext()
    shares.value = ctx ? await listShares(ctx) : []
    sharing.value = ctx
    // Rows the owner deleted or re-created leave a marker behind; the listed
    // rows are the only ones that can still come back as an invitation. An
    // empty answer is not pruned: `map/list` says `not-found` both for "no
    // shares" and while the sharing API is only half readable.
    if (shares.value.length) pruneLeftMarkers(shares.value.map((s) => s.PathOrToken))
  } catch {
    sharing.value = null
    shares.value = []
  }
}

async function accept(share: Share, accepted: boolean, name?: string) {
  if (!sharing.value) return
  try {
    await setShareAccepted(sharing.value, share, accepted)
    // Leaving and joining look the same on the server (only the owner may
    // delete a row), so the local marker carries the difference — including the
    // name: once the row is hidden the server stops sending `D:displayname`.
    if (accepted) clearShareLeft(share)
    else markShareLeft(share, name || share.Properties?.['D:displayname'])
    await refresh()
  } catch (err) {
    console.warn('[planner] updating share failed:', err)
    showErrorMessage({ title: $gettext('Could not update the shared calendar') })
  }
}

// Calendars shared with me do not count: one of my own must remain.
const lastCalendar = computed(() => calendars.value.filter((c) => !incomingFor(c.url)).length <= 1)
const lastAddressBook = computed(() => addressBooks.value.length <= 1)

function hex6(color: string): string {
  return normalizeHexColor(color) || DEFAULT_CALENDAR_COLOR
}

/**
 * The birthday calendar is materialised by the birthday sync under
 * `<principal>/birthdays/`; deleting it must also switch the toggle off,
 * otherwise the next auto-sync silently recreates it.
 */
function isBirthdayCalendar(url: string): boolean {
  const principal = getState('calendar')?.principalUrl
  const normalized = url.replace(/\/+$/, '')
  if (principal && normalized === `${principal.replace(/\/+$/, '')}/birthdays`) return true
  return /\/birthdays$/i.test(normalized)
}

async function refresh() {
  await fetchCalendars()
  await fetchAddressBooks()
  await loadShares()
  emit('changed')
}

onMounted(refresh)

useModalA11y(dialogPanelRef, isDialogOpen, { onClose: closeDialog })

/**
 * Invitees for a calendar that does not exist yet are collected as chips, i.e.
 * without a confirmation, so the search box is cleared right away — unlike the
 * share dialog, where a cancelled confirmation keeps it (see `PeoplePicker`).
 */
function addInvitee(person: Person, canEdit: boolean) {
  invitees.value.push({ ...person, canEdit })
  invitePicker.value?.clearSearch()
}

function openCreate(kind: CollectionKind) {
  renameTarget.value = null
  dialogMode.value = kind === 'calendar' ? 'create-calendar' : 'create-addressbook'
  formName.value = ''
  formColor.value = DEFAULT_CALENDAR_COLOR
  invitees.value = []
}

function openRename(kind: CollectionKind, collection: CalendarCollection | AddressBook) {
  renameTarget.value = { kind, url: collection.url }
  dialogMode.value = 'rename'
  formName.value = collection.displayName
}

function closeDialog() {
  if (busy.value) return
  dialogMode.value = null
  renameTarget.value = null
}

async function submitDialog() {
  if (busy.value) return
  const name = formName.value.trim()
  if (!name) return
  busy.value = true
  try {
    if (dialogMode.value === 'rename' && renameTarget.value) {
      const { kind, url } = renameTarget.value
      await renameCollection(url, name)
      showMessage({
        title: kind === 'calendar' ? $gettext('Calendar renamed') : $gettext('Address book renamed')
      })
    } else if (dialogMode.value === 'create-calendar') {
      const url = await createCalendar(name, formColor.value)
      showMessage({ title: $gettext('Calendar created') })
      await shareNewCalendar({ url, displayName: name })
    } else if (dialogMode.value === 'create-addressbook') {
      await createAddressBook(name)
      showMessage({ title: $gettext('Address book created') })
    }
    dialogMode.value = null
    renameTarget.value = null
    await refresh()
  } catch (err) {
    console.warn('[planner] collection dialog failed:', err)
    if (dialogMode.value === 'rename') {
      showErrorMessage({
        title:
          renameTarget.value?.kind === 'addressbook'
            ? $gettext('Could not rename address book')
            : $gettext('Could not rename calendar')
      })
    } else if (dialogMode.value === 'create-addressbook') {
      showErrorMessage({ title: $gettext('Could not create address book') })
    } else {
      showErrorMessage({ title: $gettext('Could not create calendar') })
    }
  } finally {
    busy.value = false
  }
}

/** The calendar already exists here, so a failed share is reported on its own. */
async function shareNewCalendar(calendar: { url: string; displayName: string }) {
  const ctx = sharing.value
  if (!ctx || !invitees.value.length) return
  const owner = useUserStore().user?.displayName ?? ''
  for (const { id, canEdit, displayName } of invitees.value) {
    try {
      await createShare(ctx, calendar, id, canEdit, owner)
    } catch (err) {
      console.warn('[planner] sharing new calendar failed:', err)
      showErrorMessage({
        title: $gettext('Could not share calendar with %{name}', { name: displayName })
      })
    }
  }
}

async function onColorChange(cal: CalendarCollection, e: Event) {
  const input = e.target as HTMLInputElement
  const color = normalizeHexColor(input.value)
  if (!color) return
  try {
    await setCollectionColor(cal.url, color)
    showMessage({ title: $gettext('Calendar color updated') })
    await refresh()
  } catch (err) {
    console.warn('[planner] set collection color failed:', err)
    // Restore the previous swatch so the UI does not lie about the server state.
    input.value = hex6(cal.color)
    showErrorMessage({ title: $gettext('Could not change calendar color') })
  }
}

/**
 * Delete a calendar that may still be shared.
 *
 * Try the DELETE first: it is the only request needed in the normal case. Only
 * when Radicale refuses with 409 are the shares in the way, and only then are
 * they removed — before that, dropping them would silently take the calendar
 * away from people who could have kept it.
 */
async function deleteCalendarWithShares(url: string): Promise<void> {
  try {
    await deleteCollection(url)
    return
  } catch (err) {
    // 409: the calendar is still shared. Anything else (network, 403, 5xx) is
    // not ours to repair by removing shares.
    if (davStatusOf(err) !== 409) throw err
    const ctx = sharing.value
    // Without the sharing API the shares cannot be listed or removed.
    if (!ctx) throw err
    for (const share of sharesOf(url)) {
      await removeShare(ctx, share)
    }
    await deleteCollection(url)
  }
}

function confirmDelete(kind: CollectionKind, collection: CalendarCollection | AddressBook) {
  const name = collection.displayName
  const birthday = kind === 'calendar' && isBirthdayCalendar(collection.url)
  dispatchModal({
    title: kind === 'calendar' ? $gettext('Delete calendar') : $gettext('Delete address book'),
    message:
      kind === 'calendar'
        ? $gettext(
            'Do you want to delete the calendar "%{name}"? All events in it will be deleted permanently.',
            { name }
          )
        : $gettext(
            'Do you want to delete the address book "%{name}"? All contacts in it will be deleted permanently.',
            { name }
          ),
    confirmText: $gettext('Delete'),
    async onConfirm() {
      try {
        if (kind === 'calendar') {
          await deleteCalendarWithShares(collection.url)
        } else {
          await deleteCollection(collection.url)
        }
      } catch (err) {
        console.warn('[planner] delete collection failed:', err)
        showErrorMessage({
          title:
            kind === 'calendar'
              ? $gettext('Could not delete calendar')
              : $gettext('Could not delete address book')
        })
        await refresh()
        return
      }

      if (birthday && isBirthdaySyncEnabled()) {
        // The toggle only stops auto-sync; deleting the calendar it manages
        // would otherwise be undone by the next reconcile.
        setBirthdaySyncEnabled(false)
        showMessage({ title: $gettext('Birthday sync turned off') })
      }

      showMessage({
        title: kind === 'calendar' ? $gettext('Calendar deleted') : $gettext('Address book deleted')
      })
      await refresh()
    }
  })
}
</script>

<style scoped>
.collections-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.card-hint {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

/* The groups sit inside the group card of Settings → Data → Calendars & address
   books, so only the second one needs a divider. */
.collection-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--oc-role-outline-variant, #bfc8cc);
}

.collection-group:first-of-type {
  padding-top: 0;
  border-top: 0;
}

.group-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.group-title {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--oc-role-on-surface, #191c1d);
}

/* "My calendars" / "Shared with me": a quieter level under the group title. */
.calendar-groups {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.calendar-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.group-subtitle {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.collection-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.collection-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 0;
  border-bottom: 1px solid var(--oc-role-outline-variant, #bfc8cc);
}
.collection-row:last-child {
  border-bottom: none;
}

.swatch {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
}

.collection-name {
  flex: 1;
  min-width: 0;
  font-size: 0.875rem;
  color: var(--oc-role-on-surface, #191c1d);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  font-size: 0.6875rem;
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--oc-role-secondary-container, #e6ebed);
  color: var(--oc-role-on-surface-variant, #40484c);
  white-space: nowrap;
}

.invitation {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  margin-top: 6px;
  border-radius: 12px;
  background: var(--oc-role-secondary-container, #e6ebed);
}

/* A calendar that was left: quieter than a fresh invitation. */
.left-invitation {
  background: transparent;
  border: 1px dashed var(--oc-role-outline-variant, #bfc8cc);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0 0 6px;
  padding: 0;
}

.chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 8px 3px 3px;
  border-radius: 999px;
  background: var(--oc-role-secondary-container, #e6ebed);
  font-size: 0.8125rem;
}

.chip-role {
  color: var(--oc-role-on-surface-variant, #40484c);
  font-size: 0.6875rem;
}

.chip-remove {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 1rem;
  cursor: pointer;
}

.row-actions {
  display: flex;
  align-items: center;
  /* 8px, not 4px: the raw icon buttons sat so close that the share/rename/
     delete actions were easy to hit by mistake (user feedback). Same rule for
     both calendar groups and the address books — one row structure. */
  gap: 8px;
}

.color-input {
  width: 32px;
  height: 28px;
  padding: 2px;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 4px;
  background: var(--oc-role-surface, #fbfcfe);
  cursor: pointer;
}

/* Modal overlay + panel (same pattern as the other Tools dialogs) */
.modal-overlay {
  position: fixed;
  inset: 0;
  /* One step below the platform modals (`--z-index-modal`): a confirmation
     dispatched through `useModals` has to sit on top of this overlay. */
  z-index: calc(var(--z-index-modal, 9999) - 1);
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(4px);
}

.modal-panel {
  background: var(--oc-role-surface-container-lowest, #ffffff);
  color: var(--oc-role-on-surface, #191c1d);
  border-radius: 16px;
  padding: 12px 24px 24px;
  width: 460px;
  max-width: 90vw;
  max-height: 85vh;
  overflow-y: auto;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
}

.modal-title {
  font-size: 1.125rem;
  font-weight: 600;
  margin-bottom: 14px;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 12px;
}

.form-label {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.form-input {
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 4px;
  padding: 8px 12px;
  font-size: 0.875rem;
  background: var(--oc-role-surface, #fbfcfe);
  color: var(--oc-role-on-surface, #191c1d);
  box-sizing: border-box;
}
.form-input:focus {
  outline: none;
  border-color: var(--oc-role-secondary, #20434f);
}

.form-field .color-input {
  width: 64px;
}

.modal-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  margin: 12px -24px -24px;
  border-top: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  background: var(--oc-role-surface-container-lowest, #ffffff);
  position: sticky;
  bottom: -24px;
  border-radius: 0 0 16px 16px;
}
.spacer {
  flex: 1;
}

@media (max-width: 640px) {
  .group-head {
    flex-direction: column;
    align-items: stretch;
  }

  .modal-panel {
    width: 100%;
    max-width: 100%;
    height: 100%;
    max-height: 100%;
    border-radius: 0;
  }
}
</style>
