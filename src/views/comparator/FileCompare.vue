<script setup lang="ts">
import { computed } from 'vue'
import { MonacoEditor } from '@/components/monaco'
import { usedLang, type Mode, type PaneKey } from '@/components/monaco/data'
import type { FileSource } from '@/components/monaco/fileSource'
import { state, setSide, type SideKey } from './state'
import { langForPath } from './fs'
import CompareNavBar from './CompareNavBar.vue'

const mode = computed<Mode>(() => (state.action === 'merge' ? 'merge' : 'diff'))

const sideContent = (side: SideKey) => {
  const slot = state[side]
  return slot && slot.kind !== 'folder' ? slot.content : ''
}
const setSideContent = (side: SideKey, value: string) => {
  const slot = state[side]
  if (slot && slot.kind !== 'folder') {
    slot.content = value
  }
}
const leftValue = computed({
  get: () => sideContent('left'),
  set: (value) => setSideContent('left', value)
})
const rightValue = computed({
  get: () => sideContent('right'),
  set: (value) => setSideContent('right', value)
})
const mergedValue = computed({
  get: () => state.fileMergedValue,
  set: (value) => (state.fileMergedValue = value)
})

// 语言跟随文件侧的扩展名；两侧都是文本时按纯文本渲染
const language = computed(() => {
  for (const side of ['left', 'right'] as SideKey[]) {
    const slot = state[side]
    if (slot?.kind === 'file') {
      return langForPath(slot.name)
    }
  }
  return usedLang('plaintext')
})

// ---------- 来源绑定：句柄交给 Monaco 来源栏（路径条/写开关/自动保存/外部变更回灌） ----------

// 左右栏来源整槽收录（含无句柄的快照文件，路径条才不会在 state 变更时被覆盖清空）；
// 合并目标文件单独作为中栏来源
const sources = computed(() => {
  const out: Partial<Record<PaneKey, FileSource>> = {}
  for (const side of ['left', 'right'] as SideKey[]) {
    const slot = state[side]
    if (slot?.kind === 'file') {
      out[side === 'left' ? 'value' : 'modified'] = { path: slot.name, handle: slot.handle }
    }
  }
  const target = state.mergeTargetFile
  if (target) {
    out.result = { path: target.name, handle: target }
  }
  return out
})

// 分栏内拖入/另存的来源回写 state：Monaco 重进视图会重建，不回写句柄就丢了
const onSourceChange = ({
                          key,
                          source,
                          content
                        }: {
  key: PaneKey
  source: FileSource
  content: string
}) => {
  if (key === 'result') {
    state.mergeTargetFile = source.handle ?? null
    state.fileMergedValue = content
    return
  }
  // setSide 内部会作废合并目标，与首页换来源的语义一致
  setSide(key === 'value' ? 'left' : 'right', {
    kind: 'file',
    name: source.path,
    content,
    handle: source.handle
  })
}

// 分栏内解除来源时同步清掉对应侧：state 不清的话 sources 计算属性会在下次重算
// 时把旧句柄重新绑回分栏（表现为解除后再拖入一侧，另一侧自动关联上旧文件）
const onUpdateSources = (next: Partial<Record<PaneKey, FileSource>>) => {
  if (!next.value && state.left?.kind === 'file') {
    state.left = null
  }
  if (!next.modified && state.right?.kind === 'file') {
    state.right = null
  }
  if (!next.result) {
    state.mergeTargetFile = null
  }
}
</script>

<template>
  <div class="file-compare">
    <CompareNavBar />
    <MonacoEditor
      v-model="leftValue"
      v-model:modified-value="rightValue"
      v-model:merged-value="mergedValue"
      :mode="mode"
      :modes="null"
      :language="language"
      :sources="sources"
      @source-change="onSourceChange"
      @update:sources="onUpdateSources"
      class="any-monaco-editor"
    />
  </div>
</template>

<style scoped></style>
