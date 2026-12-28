<template>
  <span class="avatar" :style="{ backgroundColor: `hsl(${hue}, 45%, 40%)` }" aria-hidden="true">
    {{ initials }}
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

defineOptions({ name: 'PersonAvatar' })
const props = defineProps<{ name: string }>()

const initials = computed(() => {
  // Surrogate-safe first code point per word: indexing [0] would split UTF-16
  // surrogate pairs (emoji names) - the same bug main fixed in contactInitials
  // (src/composables/contactAvatar.ts), mirrored here for the sharing UI.
  const firstCp = (w: string | undefined): string => {
    const cp = w?.codePointAt(0)
    return cp === undefined ? '' : String.fromCodePoint(cp)
  }
  const words = props.name.trim().split(/\s+/)
  const last = words.length > 1 ? firstCp(words[words.length - 1]) : ''
  return `${firstCp(words[0]) || '?'}${last}`.toUpperCase()
})
const hue = computed(() => [...props.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0))
</script>

<style scoped>
.avatar {
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 0.75rem;
  font-weight: 600;
}
</style>
