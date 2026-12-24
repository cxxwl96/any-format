<script setup lang="ts">
import { computed, toRef } from 'vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useXMLUtil } from '@/views/xml/XmlFormat'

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

const valueUtil = useXMLUtil(value)
const modifiedUtil = useXMLUtil(modifiedValue)
const mergedUtil = useXMLUtil(mergedValue)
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
    <a-col :span="data.mode === 'diff' ? 12 : 24">
      <AffixButtonGroup>
        <a-button type="primary" @click="valueUtil.format" size="small">格式化</a-button>
        <a-button @click="valueUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button @click="valueUtil.sort(true)" size="small" placement="topRight">
          节点升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="valueUtil.sort(false)"> 节点降序 </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton :value="value" :type="'XML'" :toTypes="['JSON', 'YAML']" />
      </AffixButtonGroup>
    </a-col>
    <a-col :span="data.mode === 'diff' ? 12 : 0" align="right">
      <AffixButtonGroup>
        <a-button type="primary" @click="modifiedUtil.format" size="small">格式化</a-button>
        <a-button @click="modifiedUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button @click="modifiedUtil.sort(true)" size="small" placement="topRight">
          节点升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="modifiedUtil.sort(false)"> 节点降序 </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton :value="modifiedValue" :type="'XML'" :toTypes="['JSON', 'YAML']" />
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>
