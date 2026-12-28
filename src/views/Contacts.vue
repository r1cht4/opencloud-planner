<template>
  <main class="contacts-page" :class="{ 'is-contact-detail-open': selectedContact }">
    <ConnectionGate>
      <div class="toolbar">
        <div class="page-title-row">
          <h1 class="page-title">{{ $gettext('Contacts') }}</h1>
          <PageHeaderActions />

          <oc-select
            v-if="addressBooks.length > 1"
            :model-value="selectedAddressBook"
            :options="addressBooks"
            :label="$gettext('Address book')"
            label-hidden
            option-label="displayName"
            :clearable="false"
            class="addressbook-select"
            @update:model-value="onAddressBookChange"
          />
        </div>

        <div class="search-wrap">
          <oc-text-input
            v-model="searchQuery"
            :label="$gettext('Search contacts')"
            :placeholder="$gettext('Search contacts')"
            :clear-button-enabled="true"
            :clear-button-accessible-label="$gettext('Clear search')"
          />
        </div>

        <div class="toolbar-actions">
          <oc-button v-if="selectedAddressBook" appearance="outline" @click="openCategoryManager">
            <span>{{ $gettext('Manage categories') }}</span>
          </oc-button>
          <oc-button appearance="filled" @click="openCreateDialog">
            <oc-icon name="add" size="small" />
            <span>{{ $gettext('New contact') }}</span>
          </oc-button>
        </div>
      </div>

      <div v-if="!initialized && loading" class="empty-state">
        <oc-spinner size="medium" />
        <span>{{ $gettext('Loading contacts...') }}</span>
      </div>

      <!-- Keep background reloads silent: a failed refresh must not blank a list
         that is already on screen. -->
      <div v-else-if="errorMessage && contacts.length === 0" class="error-banner">
        <oc-icon name="warning" size="small" fill-type="fill" />
        <p class="error-text">{{ errorMessage }}</p>
      </div>

      <div v-else class="split-view" :class="{ 'is-detail-open': selectedContact }">
        <div class="contact-list-column">
          <div class="contact-list-controls">
            <div
              class="contact-view-toggle"
              role="group"
              :aria-label="$gettext('Contact list view')"
            >
              <button
                type="button"
                :aria-pressed="!groupByCategory"
                @click="setGroupByCategory(false)"
              >
                {{ $gettext('All contacts') }}
              </button>
              <button
                type="button"
                :aria-pressed="groupByCategory"
                @click="setGroupByCategory(true)"
              >
                {{ $gettext('Group by category') }}
              </button>
            </div>
          </div>

          <div class="contact-list">
            <div v-if="displayContacts.length === 0" class="empty-state-sm">
              {{ $gettext('No contacts found.') }}
            </div>

            <section
              v-for="group in contactListGroups"
              :key="group.key"
              :class="{ 'category-group': groupByCategory }"
              :role="groupByCategory ? 'group' : undefined"
              :aria-label="groupByCategory ? group.name : undefined"
            >
              <button
                v-if="groupByCategory"
                type="button"
                class="category-group-toggle"
                :aria-expanded="!group.collapsed"
                @click="toggleCategory(group.key)"
              >
                <span>
                  {{ group.name }}
                  <span class="category-group-count">({{ group.count }})</span>
                </span>
                <oc-icon :name="group.collapsed ? 'arrow-right-s' : 'arrow-down-s'" size="small" />
              </button>
              <template v-if="!group.collapsed">
                <button
                  v-for="row in group.rows"
                  :key="`${group.name}-${row.contact.id}`"
                  type="button"
                  class="contact-row"
                  :class="{ 'is-selected': selectedContact?.id === row.contact.id }"
                  :aria-pressed="selectedContact?.id === row.contact.id"
                  :tabindex="
                    selectedContact?.id === row.contact.id
                      ? 0
                      : selectedContact === null && row.index === 0
                        ? 0
                        : -1
                  "
                  @click="selectContact(row.contact)"
                  @keydown.up.prevent="navigateContacts(-1, row.index)"
                  @keydown.down.prevent="navigateContacts(1, row.index)"
                  @keydown.enter.prevent="selectContact(row.contact)"
                  @keydown.space.prevent="selectContact(row.contact)"
                >
                  <img
                    v-if="safePhotoSrc(row.contact.photo)"
                    :src="safePhotoSrc(row.contact.photo)"
                    class="avatar avatar-photo"
                    alt=""
                  />
                  <div
                    v-else
                    class="avatar"
                    :style="{ backgroundColor: avatarColor(row.contact.displayName) }"
                  >
                    {{ initials(row.contact.displayName) }}
                  </div>
                  <div class="contact-info">
                    <div class="contact-name">{{ contactLabel(row.contact) }}</div>
                    <div v-if="row.contact.organization" class="contact-sub">
                      {{ row.contact.organization }}
                    </div>
                    <div v-else-if="row.contact.emails.length" class="contact-sub">
                      {{ row.contact.emails[0].value }}
                    </div>
                  </div>
                </button>
              </template>
            </section>
          </div>
        </div>

        <div class="contact-detail-pane">
          <button
            v-if="selectedContact"
            type="button"
            class="contact-detail-close"
            :aria-label="$gettext('Close')"
            @click="closeContactDetail"
          >
            <oc-icon name="close" size="small" />
          </button>
          <ContactDetail
            v-if="selectedContact"
            :contact="selectedContact"
            @edit="openEditDialog"
            @delete="onDeleteContact"
          />
          <div v-else class="empty-state">
            <oc-icon name="contacts-book" size="xlarge" />
            <span>{{ $gettext('Select a contact to view details.') }}</span>
          </div>
        </div>
      </div>
    </ConnectionGate>

    <ContactDialog
      :open="showDialog"
      :edit-mode="editMode"
      :contact="editingContact"
      :categories="categoryOptions"
      @close="closeDialog"
      @save="onSaveContact"
    />
    <CategoryManagerDialog
      :open="categoryManagerOpen"
      :categories="managedCategories"
      :busy="categoryBusy"
      :progress="categoryProgress"
      :on-create="createCategory"
      :on-rename="renameCategory"
      :on-delete="deleteCategory"
      @close="closeCategoryManager"
    />
  </main>
</template>

<script setup lang="ts">
/**
 * ContactsView – page shell for the contacts app.
 *
 * The page is wiring-only: the list/selection/DAV logic lives in
 * `useContactsView`, the contact form dialog in
 * `components/contacts/ContactDialog.vue`. The rendered DOM, classes and e2e
 * selectors are unchanged.
 */
import { onMounted } from 'vue'
import { useGettext } from 'vue3-gettext'
import { safePhotoSrc } from '../composables/useContactsService'
import { useContactsView } from '../composables/useContactsView'
import ConnectionGate from '../components/ConnectionGate.vue'
import ContactDetail from '../components/ContactDetail.vue'
import ContactDialog from '../components/contacts/ContactDialog.vue'
import CategoryManagerDialog from '../components/contacts/CategoryManagerDialog.vue'
import PageHeaderActions from '../components/PageHeaderActions.vue'
import '../styles/modal.css'

defineOptions({ name: 'ContactsView' })

const { $gettext } = useGettext()

const {
  addressBooks,
  contacts,
  searchQuery,
  loading,
  errorMessage,
  displayContacts,
  contactListGroups,
  groupByCategory,
  categoryOptions,
  managedCategories,
  categoryManagerOpen,
  categoryBusy,
  categoryProgress,
  selectedAddressBook,
  selectedContact,
  initialized,
  showDialog,
  editMode,
  editingContact,
  contactLabel,
  initials,
  avatarColor,
  loadInitial,
  selectContact,
  closeContactDetail,
  navigateContacts,
  onAddressBookChange,
  openCreateDialog,
  openEditDialog,
  closeDialog,
  onSaveContact,
  onDeleteContact,
  toggleCategory,
  setGroupByCategory,
  openCategoryManager,
  closeCategoryManager,
  createCategory,
  renameCategory,
  deleteCategory
} = useContactsView()

onMounted(loadInitial)
</script>

<style scoped>
.contacts-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 16px;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.contact-list-controls {
  display: flex;
  align-items: center;
  width: 100%;
  flex: none;
}
.page-title-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-basis: 100%;
}
.page-title {
  font-size: 1.25rem;
  font-weight: 600;
}
/* Row 2: search as wide as the contact list below it, "New contact" at the far
   right. */
.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}
.addressbook-select {
  /* Fixed width: vue-select sizes to the selected text, which it hides while open,
     so a content-sized select shrank on click. */
  width: 240px;
  flex: none;
  /* Row 1, far right (the title row spans the toolbar). */
  margin-inline-start: auto;
}

/* Same height and line as the "New contact" button next to it (the toggle is
   3px taller and sat a pixel too high). */
.addressbook-select :deep(.vs__dropdown-toggle) {
  position: relative;
  top: 1px;
  height: 33px;
  min-height: 0;
  box-sizing: border-box;
}

.toolbar-actions > .oc-button {
  height: 33px;
  box-sizing: border-box;
}

.contact-view-toggle {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  height: 33px;
  padding: 2px;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 10px;
  box-sizing: border-box;
  flex: none;
}

.contact-view-toggle button {
  flex: 1;
  height: 27px;
  padding: 0 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.8125rem;
  white-space: nowrap;
  cursor: pointer;
}

.contact-view-toggle button[aria-pressed='true'] {
  background: var(--oc-role-secondary-container, #cfe6f1);
  font-weight: 600;
}

.contact-view-toggle button:focus-visible {
  outline: 2px solid var(--oc-role-secondary, #356c8c);
  outline-offset: 1px;
}

.file-input-hidden {
  display: none;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 48px;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.empty-state-sm {
  padding: 16px;
  text-align: center;
  font-size: 0.875rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.error-banner {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  background: var(--oc-role-error-container, #ffdad6);
  border-radius: 8px;
  padding: 16px;
  color: var(--oc-role-on-error-container, #410002);
}
.error-text {
  font-size: 0.875rem;
}

.search-wrap {
  width: 320px;
}

.search-wrap :deep(.oc-text-input) {
  margin-bottom: 0;
}

/* The label stays for screen readers; the placeholder says the same on screen. */
.search-wrap :deep(label) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.search-wrap :deep(input) {
  height: 33px;
  box-sizing: border-box;
  /* Same corners as the contact list below. */
  border-radius: 12px;
}

.split-view {
  flex: 1;
  display: flex;
  gap: 16px;
  min-height: 0;
  overflow: hidden;
}

.contact-list-column {
  width: 320px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}

.contact-list {
  width: 100%;
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 12px;
  background: var(--oc-role-surface-container-lowest, #ffffff);
}

.category-group-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border: 0;
  border-bottom: 1px solid var(--oc-role-surface-container, #eceef0);
  background: var(--oc-role-surface-container-low, #f2f4f5);
  color: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.category-group-count {
  color: var(--oc-role-on-surface-variant, #40484c);
  font-weight: 400;
}

.contact-row {
  width: 100%;
  text-align: left;
  padding: 8px 16px;
  border: none;
  border-bottom: 1px solid var(--oc-role-surface-container, #eceef0);
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  background: transparent;
  color: inherit;
  /* Native virtualization: offscreen rows skip layout/paint entirely, keeping
     multi-thousand-contact lists smooth without a virtual-scroll dependency.
     The intrinsic size (avatar 32px + 2×8px padding + border) preserves a
     stable scrollbar. */
  content-visibility: auto;
  contain-intrinsic-size: auto 49px;
}
.contact-row:hover {
  background: var(--oc-role-surface-container-low, #f2f4f5);
}
.contact-row.is-selected {
  background: var(--oc-role-secondary-container, #cfe6f1);
}

.avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-weight: 600;
  font-size: 0.75rem;
  flex-shrink: 0;
}
.avatar-photo {
  object-fit: cover;
}

.contact-info {
  min-width: 0;
}
.contact-name {
  font-weight: 500;
  font-size: 0.875rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.contact-sub {
  font-size: 0.75rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.contact-detail-pane {
  flex: 1;
  position: relative;
  overflow-y: auto;
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
  border-radius: 12px;
  padding: 24px;
  background: var(--oc-role-surface-container-lowest, #ffffff);
}

.contact-detail-close {
  display: none;
}

@media (max-width: 640px) {
  /* 1. Single-box drill-in: list first, selected contact replaces it */
  .split-view {
    display: block;
    overflow: hidden;
  }
  .is-contact-detail-open .search-wrap {
    display: none;
  }
  .search-wrap {
    width: 100%;
  }
  .contact-list-column {
    width: 100%;
    height: 100%;
  }
  .split-view.is-detail-open .contact-list-column {
    display: none;
  }
  .split-view:not(.is-detail-open) .contact-detail-pane {
    display: none;
  }
  .contact-detail-pane {
    height: 100%;
    padding: 16px;
    padding-top: 48px;
  }
  .contact-detail-close {
    position: absolute;
    top: 10px;
    right: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--oc-role-on-surface-variant, #40484c);
    cursor: pointer;
  }
  .contact-detail-close:hover,
  .contact-detail-close:focus-visible {
    background: var(--oc-role-surface-container-low, #f5f6f8);
    outline: none;
  }

  /* 3. Reduce page padding */
  .contacts-page {
    padding: 8px;
  }

  /* 4. Prevent toolbar-actions from overflowing narrow screens */
  .toolbar-actions {
    flex-wrap: wrap;
  }
  .page-title-row {
    flex-wrap: wrap;
  }
  .addressbook-select {
    min-width: 0;
    width: 100%;
  }
}
</style>
