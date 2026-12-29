<script setup lang="ts">
import { computed, toRef } from 'vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useYamlUtil } from '@/views/formatter/yaml/YamlFormat.ts'

type YamlFormatData = EditCacheData & {
  // 缩进/键排序/保留注释是本页私有选项，三栏共用
  indent: number
  sortKeys: boolean
  keepComments: boolean
}

const data = useEditCache<YamlFormatData>('YamlFormat', {
  mode: 'edit',
  language: usedLang('yaml'),
  value: '',
  modifiedValue: '',
  mergedValue: '',
  indent: 2,
  sortKeys: false,
  keepComments: false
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
// 列宽与三栏视觉顺序对齐（左 value / 中 merged / 右 modified），diff 没有中栏所以第 2 组让位给 modified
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

const valueUtil = useYamlUtil(value, data)
const modifiedUtil = useYamlUtil(modifiedValue, data)
const mergedUtil = useYamlUtil(mergedValue, data)
const groups = computed(() => [
  { name: 'value', util: valueUtil, text: data.value },
  { name: 'merged', util: mergedUtil, text: data.mergedValue ?? '' },
  { name: 'modified', util: modifiedUtil, text: data.modifiedValue ?? '' }
])
const indentOptions = [2, 4, 8].map((value) => ({ value, label: `${value} 空格` }))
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
      <a-flex gap="small" align="center" wrap="wrap">
        <span class="tip-font">缩进</span>
        <a-select
          v-model:value="data.indent"
          size="small"
          :options="indentOptions"
          style="min-width: 100px"
        />
        <a-tooltip title="格式化时按键名排序（保留注释时不生效）">
          <a-switch
            v-model:checked="data.sortKeys"
            size="small"
            checked-children="排序"
            un-checked-children="原序"
          />
        </a-tooltip>
        <a-tooltip title="格式化/压缩时把注释带回来（默认剥掉）">
          <a-switch
            v-model:checked="data.keepComments"
            size="small"
            checked-children="留注释"
            un-checked-children="去注释"
          />
        </a-tooltip>
        <div class="tip-font">Tip：双击编辑器格式化</div>
      </a-flex>
    </template>
  </MonacoEditor>
  <a-row>
    <a-col v-for="(group, i) in groups" :key="group.name" v-bind="cols[i]">
      <AffixButtonGroup>
        <a-button type="primary" @click="group.util.format" size="small">格式化</a-button>
        <a-button @click="group.util.compress" size="small">压缩</a-button>
        <a-button @click="group.util.validate" size="small">校验</a-button>
        <DataTransferButton :value="group.text" :type="'YAML'" :toTypes="['JSON', 'XML']" />
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>
