<script setup lang="ts">
import { ref, watch } from 'vue'
import { useSessionCache } from '@/utils/CacheData'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from "@/components/AffixButtonGroup.vue";
import { useXMLUtil } from '@/views/xml/XmlFormat'

const sessionCache = useSessionCache('XmlFormat')
const data = ref<{
  mode: 'editor' | 'diff';
  originValue: string;
  modifyValue: string;
}>(sessionCache.load() || {
  mode: 'editor',
  originValue: '',
  modifyValue: ''
})
const originValue = ref(data.value.originValue)
const modifyValue = ref(data.value.modifyValue)

const originUtil = useXMLUtil(originValue)
const modifyUtil = useXMLUtil(modifyValue)

watch(
  () => data.value,
  (value) => {
    sessionCache.cache(value)
  },
  { deep: true }
)
</script>

<template>
  <MonacoEditor v-model:mode="data.mode"
                :language="usedLang('xml')"
                v-model="originValue"
                v-model:modified-value="modifyValue"
                @change="(value) => data.originValue = value"
                @modifiedChange="(value) => data.modifyValue = value"
                @dblClick="originUtil.format"
                @modifiedDblClick="modifyUtil.format"
                class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">Tip：双击格式化</div>
    </template>
  </MonacoEditor>
  <a-row>
    <a-col :span="data.mode === 'diff' ? 12 : 24">
      <AffixButtonGroup>
        <a-button type="primary" @click="originUtil.format" size="small">格式化</a-button>
        <a-button @click="originUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button @click="originUtil.sort(true)" size="small" placement="topRight">
          节点升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="originUtil.sort(false)">
                节点降序
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton :value="originValue" :type="'XML'" :toTypes="['JSON', 'YAML']" />
      </AffixButtonGroup>
    </a-col>
    <a-col :span="data.mode === 'diff' ? 12 : 0" align="right">
      <AffixButtonGroup>
        <a-button type="primary" @click="modifyUtil.format" size="small">格式化</a-button>
        <a-button @click="modifyUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button @click="modifyUtil.sort(true)" size="small" placement="topRight">
          节点升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="modifyUtil.sort(false)">
                节点降序
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton :value="modifyValue" :type="'XML'" :toTypes="['JSON', 'YAML']" />
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>