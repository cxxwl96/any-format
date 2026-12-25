<script setup lang="ts">
import { ref, watch } from 'vue'
import { useSessionCache } from '@/utils/CacheData.ts'
import { defineAsyncView } from 'src/components/AsyncView'

// 三种格式各存各的内容和视图状态（缓存键沿用 LogFormat/JsonFormat/XmlFormat），切走再切回不丢
const LogFormat = defineAsyncView(() => import('./log/LogFormat.vue'))
const JsonFormat = defineAsyncView(() => import('./json/JsonFormat.vue'))
const XmlFormat = defineAsyncView(() => import('./xml/XmlFormat.vue'))
const FORMATTERS: { value: string; label: string }[] = [
  { value: 'log', label: 'LogFormat' },
  { value: 'json', label: 'JSON' },
  { value: 'xml', label: 'XML' }
]

const formatCache = useSessionCache('Formatter')
const savedFormat = String(formatCache.load()?.format ?? '')
const format = ref(
  FORMATTERS.some((item) => item.value === savedFormat) ? savedFormat : FORMATTERS[0].value
)
watch(format, (value) => formatCache.cache({ format: value }))
const onFormatChange = (value: string | number) => {
  format.value = String(value)
}
</script>

<template>
  <div>
    <a-segmented
      class="formatter-nav"
      :value="format"
      :options="FORMATTERS"
      @change="onFormatChange"
    />
    <a-divider class="divider-10 divider-border-obvious" />
    <LogFormat v-if="format === 'log'" />
    <JsonFormat v-else-if="format === 'json'" />
    <XmlFormat v-else />
  </div>
</template>

<style scoped>
/* .ant-segmented 是 block，在 .fit-viewport 的 flex 列里会被交叉轴拉伸成整行，
   多出来的宽度全是轨道底色；收成内容宽（实测 955 -> 206） */
.formatter-nav {
  align-self: flex-start;
}

/* 手机宽度下三项会挤不下，横向滚动而不是把标签压变形 */
@media (max-width: 575.98px) {
  .formatter-nav {
    max-width: 100%;
    overflow-x: auto;
  }
}
</style>
