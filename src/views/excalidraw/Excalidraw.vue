<template>
  <div ref="excalidrawRef" />
</template>

<script setup lang="ts">
import { Excalidraw } from '@excalidraw/excalidraw'
import React from 'react'
import { createRoot } from 'react-dom/client'

import '@excalidraw/excalidraw/index.css'
import { onMounted, ref, shallowRef } from 'vue'
import type {OrderedExcalidrawElement} from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFiles, ExcalidrawProps, LibraryItems } from '@excalidraw/excalidraw/types'
import {useLocal} from '@/utils/CacheData'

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
  if (initialData.value.appState?.collaborators) {
    // @ts-ignore
    initialData.value.appState.collaborators = Array.from(initialData.value.appState.collaborators)
  }
}
onMounted(() => {
  if (!excalidrawRef.value) return
  processTypeError()
  const root = createRoot(excalidrawRef.value)
  root.render(React.createElement(
    'div',
    {
      style: { height: '100vh' }
    },
    React.createElement(ExcalidrawComponent, {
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
  ))
})
</script>
<style scoped lang="scss"></style>
