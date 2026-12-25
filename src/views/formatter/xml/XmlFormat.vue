<script setup lang="ts">
import { computed, toRef } from 'vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useXMLUtil } from '@/views/formatter/xml/XmlFormat.ts'

const data = useEditCache<EditCacheData>('XmlFormat', {
  mode: 'edit',
  language: usedLang('xml'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
const value = toRef(data, 'value')
// modifiedValue/mergedValue 在缓存类型里是可选字段，这里兜空字符串，对编辑器和工具类保持 Ref<string>
const modifiedValue = computed({
  get: () => data.modifiedValue ?? '',
  set: (v) => (data.modifiedValue = v)
})
const mergedValue = computed({
  get: () => data.mergedValue ?? '',
  set: (v) => (data.mergedValue = v)
})
// 按钮组列宽：992 以下每组整行堆叠，并排时一栏只有三百多 px，节点排序加转换按钮会堆好几行。
// 顺序跟三栏的视觉顺序一致（左 value / 中 merged / 右 modified），diff 没有中栏所以第 2 组让位给 modified
const cols = computed(() => {
  const spans = data.mode === 'edit' ? [24, 0, 0] : data.mode === 'diff' ? [12, 0, 12] : [8, 8, 8]
  return spans.map((span) => ({
    span,
    xs: span ? 24 : 0,
    sm: span ? 24 : 0,
    md: span ? 24 : 0,
    lg: span
  }))
})

const valueUtil = useXMLUtil(value)
const modifiedUtil = useXMLUtil(modifiedValue)
const mergedUtil = useXMLUtil(mergedValue)
// 三组按钮按视觉栏序排（左 value / 中 merged / 右 modified），下标与 cols 一一对应
const groups = computed(() => [
  { name: 'value', util: valueUtil, text: data.value },
  { name: 'merged', util: mergedUtil, text: data.mergedValue ?? '' },
  { name: 'modified', util: modifiedUtil, text: data.modifiedValue ?? '' }
])
</script>

<template>
  <MonacoEditor
    v-model="value"
    v-model:modified-value="modifiedValue"
    v-model:merged-value="mergedValue"
    v-model:mode="data.mode"
    v-model:language="data.language"
    @dblClick="valueUtil.format"
    @modifiedDblClick="modifiedUtil.format"
    @mergedDblClick="mergedUtil.format"
    class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">Tip：双击编辑器格式化</div>
    </template>
  </MonacoEditor>
  <a-row>
    <a-col v-for="(group, i) in groups" :key="group.name" v-bind="cols[i]">
      <AffixButtonGroup>
        <a-button type="primary" @click="group.util.format" size="small">格式化</a-button>
        <a-button @click="group.util.compress" size="small">压缩</a-button>
        <a-dropdown-button @click="group.util.sort(true)" size="small" placement="topRight">
          节点升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="group.util.sort(false)"> 节点降序 </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton :value="group.text" :type="'XML'" :toTypes="['JSON', 'YAML']" />
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>
