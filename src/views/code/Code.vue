<script setup lang="ts">
import { MonacoEditor } from '@/components/monaco'
import { useEditCache, type EditCacheData } from '@/utils/CacheData'
import { usedLang } from '@/components/monaco/data'

const data = useEditCache<EditCacheData>('Code', {
  mode: 'editor',
  language: usedLang('kotlin'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
</script>

<template>
  <MonacoEditor
    v-model="data.value"
    v-model:modified-value="data.modifiedValue"
    v-model:merged-value="data.mergedValue"
    v-model:mode="data.mode"
    v-model:language="data.language"
    class="any-monaco-editor"
  />
</template>

<style scoped></style>
