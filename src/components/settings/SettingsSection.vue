<template>
  <details
    v-if="collapsible"
    :id="id"
    class="settings-section settings-section--collapsible"
    :class="{ 'settings-section--wide': wide }"
  >
    <summary class="settings-section-summary">
      <span class="settings-section-heading">
        <h2 class="settings-section-title">{{ title }}</h2>
        <!-- In the summary, so the collapsed card still says what it holds. -->
        <span v-if="hint" class="settings-section-hint">{{ hint }}</span>
      </span>
      <span class="settings-section-chevron" aria-hidden="true">
        <oc-icon name="arrow-down-s" size="small" />
      </span>
    </summary>
    <div class="settings-section-body">
      <slot />
    </div>
  </details>

  <section
    v-else
    :id="id"
    class="settings-section"
    :class="{ 'settings-section--wide': wide }"
    :aria-labelledby="id ? `${id}-title` : undefined"
  >
    <h2 :id="id ? `${id}-title` : undefined" class="settings-section-title">{{ title }}</h2>
    <p v-if="hint" class="settings-section-hint">{{ hint }}</p>
    <div class="settings-section-body">
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * One group card of a Settings tab (`Apps`, `View & time`, `Import & export`, …).
 *
 * The card is the layout primitive of the redesign: heading, optional one-line
 * hint and the rows/blocks of the group. In the tab's grid it is one column;
 * `wide` makes it span both. `collapsible` renders the card as a `<details>` for
 * a whole group that is rarely used (Data → Clean up).
 */
defineOptions({ name: 'SettingsSection' })

defineProps<{
  /** Visible group heading. */
  title: string
  /** Optional one-line explanation under the heading. */
  hint?: string
  /** Anchor id (also used for the heading id); optional for plain groups. */
  id?: string
  /** Span both grid columns (sync setup, bulk import/export, collections). */
  wide?: boolean
  /** Render as a `<details>` that is collapsed by default. */
  collapsible?: boolean
}>()
</script>

<style scoped>
.settings-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 16px;
  border-radius: 8px;
  background: var(--oc-role-surface-container-low, #f3f4f5);
  /* The card must stay separable from the page and from its neighbours in both
     themes: in dark mode `surface-container-low` can coincide with the page
     background, so the outline-variant border carries the separation there (and
     adds a crisp edge in light mode). */
  border: 1px solid var(--oc-role-outline-variant, #bfc8cc);
}

.settings-section--wide {
  grid-column: 1 / -1;
}

.settings-section-title {
  /* The host's base stylesheet gives h2 a `margin-block: 16px`; inside the flex
     card that margin doubled the space above the heading (padding + margin)
     while the last row only had the padding below it. Zeroing it balances top
     and bottom (16 px each) in light and dark mode. */
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--oc-role-on-surface, #191c1d);
}

.settings-section-hint {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.35;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.settings-section-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

/* Collapsible group (Data → Clean up): the summary is the heading, the chevron
   replaces the default disclosure marker. */
.settings-section-heading {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.settings-section-summary {
  display: flex;
  /* Centred, so the chevron lines up with a two-line heading+hint block instead
     of hanging off its first line. */
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  list-style: none;
  cursor: pointer;
}

.settings-section-summary::-webkit-details-marker {
  display: none;
}

.settings-section-summary:focus-visible {
  outline: 2px solid var(--oc-role-secondary, #20434f);
  outline-offset: 2px;
  border-radius: 4px;
}

/* Collapsed, the card is stretched to the height of its grid neighbour (see
   Settings.vue). The heading stays where it always was — at the top — and the
   hint moves to the bottom end of the box, so the stretched height is filled
   instead of leaving an empty strip under the text (user decision after browser
   feedback; centring the whole summary moved the heading down, which was not
   wanted). `gap: 0` drops the gap the hidden body would still contribute.
   Opened, summary and body stay related (12px instead of the 16px group gap). */
.settings-section--collapsible:not([open]) {
  gap: 0;
}

/* The heading block has to take the card's height for `space-between` below to
   reach the bottom: a `justify-content` on the summary alone would only spread
   the heading block and the chevron horizontally. */
.settings-section--collapsible:not([open]) .settings-section-summary {
  flex: 1;
  align-items: stretch;
}

/* Title at the top, hint at the bottom end of the stretched box. */
.settings-section--collapsible:not([open]) .settings-section-heading {
  justify-content: space-between;
}

/* The chevron stays centred instead of being stretched over the whole height. */
.settings-section--collapsible:not([open]) .settings-section-chevron {
  align-self: center;
}

.settings-section--collapsible[open] {
  gap: 12px;
}

.settings-section-chevron {
  display: inline-flex;
  color: var(--oc-role-on-surface-variant, #40484c);
  transition: transform 0.15s ease;
}

.settings-section--collapsible[open] .settings-section-chevron {
  transform: rotate(180deg);
}
</style>
