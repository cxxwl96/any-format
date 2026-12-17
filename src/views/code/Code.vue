<script setup lang="ts">
import { MonacoEditor } from '@/components/monaco'
import { ref, watch } from 'vue'
import { useSessionCache } from '@/utils/CacheData'
import { usedLang, type Language, type Theme } from '@/components/monaco/data'

const sessionCache = useSessionCache('Code')

const data = ref<{
  mode: 'editor' | 'diff'
  originValue: string
  modifyValue: string
  language: Language
  theme: Theme
}>(
  sessionCache.load() || {
    mode: 'editor',
    originValue: '',
    modifyValue: '',
    language: usedLang('kotlin'),
  }
)

// 单编辑器写的内容就是对比的左侧，切模式不用搬文本
watch(data, (value) => sessionCache.cache(value), { deep: true })
</script>

<template>
  <MonacoEditor
    v-model:mode="data.mode"
    v-model="data.originValue"
    v-model:modified-value="data.modifyValue"
    v-model:language="data.language"
    class="any-monaco-editor"
  />
</template>

<style scoped></style>
