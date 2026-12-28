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
  const words = props.name.trim().split(/\s+/)
  const last = words.length > 1 ? words[words.length - 1][0] : ''
  return `${words[0]?.[0] ?? '?'}${last}`.toUpperCase()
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
