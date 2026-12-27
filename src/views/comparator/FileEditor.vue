<script setup lang="ts">
import { MonacoEditor } from '@/components/monaco'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { usedLang } from '@/components/monaco/data.ts'
import CompareNavBar from './CompareNavBar.vue'

const data = useEditCache<EditCacheData>('Editor', {
  mode: 'edit',
  language: usedLang('kotlin'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
</script>

<template>
  <div class="file-editor">
    <CompareNavBar />
    <MonacoEditor
      v-model="data.value"
      v-model:modified-value="data.modifiedValue"
      v-model:merged-value="data.mergedValue"
      mode="edit"
      :modes="null"
      v-model:language="data.language"
      class="any-monaco-editor"
    />
  </div>
</template>

<style scoped></style>
