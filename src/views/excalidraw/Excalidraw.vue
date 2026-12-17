<template>
  <div ref="excalidrawRef" />
</template>

<script setup lang="ts">
import { Excalidraw } from '@excalidraw/excalidraw'
import React from 'react'
import { createRoot } from 'react-dom/client'

import '@excalidraw/excalidraw/index.css'
import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type {OrderedExcalidrawElement} from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFiles, ExcalidrawProps, LibraryItems } from '@excalidraw/excalidraw/types'
import {useLocal} from '@/utils/CacheData'
import { isDark } from '@/views/setting/appSetting'

interface CachedDrawing {
  elements?: readonly OrderedExcalidrawElement[];
  appState?: AppState;
  files?: BinaryFiles;
  libraryItems?: LibraryItems;
}

const localCache = useLocal('excalidraw', 'data');
const excalidrawRef = ref<HTMLDivElement | null>(null)
const excalidrawApi = ref()
const initialData = shallowRef<CachedDrawing>(localCache.load() as CachedDrawing || {})
// Excalidraw 的 memo 声明在 React 18 类型下可能将 props 推断为 never。
const ExcalidrawComponent = Excalidraw as unknown as React.ComponentType<ExcalidrawProps>

const processTypeError = () => {
  if (initialData.value.appState) {
    // 0.18 起 collaborators 是 Map，经 JSON 回读只剩空对象/数组，塞回去会让库按 Map 取值时出错。
    // 它本来就是纯在线协作的运行时状态，缓存里没有可用值，直接重置成空 Map
    initialData.value.appState.collaborators = new Map()
  }
}
// 主题走 props.theme：画板自己存的 appState.theme 会被它盖掉，全局切明暗时画板跟着切
const buildCanvas = () => React.createElement(
  'div',
  {
    style: { height: '100vh' }
  },
  React.createElement(ExcalidrawComponent, {
    theme: isDark.value ? 'dark' : 'light',
    initialData: {
      elements: initialData.value.elements,
      appState: initialData.value.appState,
      files: initialData.value.files,
      libraryItems: initialData.value.libraryItems,
    },
    langCode: "zh-CN",
    onChange: (elements, appState, files) => {
      initialData.value.elements = elements
      initialData.value.appState = appState
      initialData.value.files = files
      localCache.cache(initialData.value)
    },
    onLibraryChange: (libraryItems) => {
      initialData.value.libraryItems = libraryItems
      localCache.cache(initialData.value)
    },
    excalidrawAPI: (api) => {
      excalidrawApi.value = api;
    },
  })
)

let root: ReturnType<typeof createRoot> | undefined
onMounted(() => {
  if (!excalidrawRef.value) return
  processTypeError()
  root = createRoot(excalidrawRef.value)
  root.render(buildCanvas())
})
// React 树读不到 Vue 的响应式，主题变了要手动重渲染一次
watch(isDark, () => root?.render(buildCanvas()))
// 离开页面时 Vue 只拆掉 DOM，React 树要自己卸载，否则画布实例和它的监听一直留着
onUnmounted(() => {
  root?.unmount()
  root = undefined
})
</script>
<style scoped lang="scss"></style>
