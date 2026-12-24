<script setup lang="ts">
defineProps<{ label?: string }>()
const emits = defineEmits<{ (e: 'click'): void }>()
</script>

<template>
  <a role="button"
     tabindex="0"
     :aria-label="label"
     @click="emits('click')"
     @keydown.enter="emits('click')"
     @keydown.space.prevent="emits('click')"
     class="un-select"
  >
    <slot />
  </a>
</template>

<style scoped>
a {
  cursor: pointer;
}

a:focus-visible {
  outline: 2px solid #1677ff;
  outline-offset: 2px;
  border-radius: 2px;
}
</style>
