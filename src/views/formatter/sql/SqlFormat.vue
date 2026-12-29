<script setup lang="ts">
import { computed, toRef } from 'vue'
import { supportedDialects, type KeywordCase, type SqlLanguage } from 'sql-formatter'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useSqlUtil } from '@/views/formatter/sql/SqlFormat.ts'

type SqlFormatData = EditCacheData & {
  // SQL 方言/关键字大小写/保留注释是本页私有字段，三栏共用同一套选项
  dialect: SqlLanguage
  keywordCase: KeywordCase
  useTabs: boolean
  keepComments: boolean
}

const data = useEditCache<SqlFormatData>('SqlFormat', {
  mode: 'edit',
  language: usedLang('sql'),
  value: '',
  modifiedValue: '',
  mergedValue: '',
  dialect: 'sql',
  keywordCase: 'upper',
  useTabs: false,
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

const valueUtil = useSqlUtil(value, data)
const modifiedUtil = useSqlUtil(modifiedValue, data)
const mergedUtil = useSqlUtil(mergedValue, data)
const groups = computed(() => [
  { name: 'value', util: valueUtil, text: data.value },
  { name: 'merged', util: mergedUtil, text: data.mergedValue ?? '' },
  { name: 'modified', util: modifiedUtil, text: data.modifiedValue ?? '' }
])
const dialectOptions = computed(() =>
  supportedDialects.map((item) => ({ value: item, label: item }))
)
const keywordCaseOptions: { value: KeywordCase; label: string }[] = [
  { value: 'upper', label: '关键字大写' },
  { value: 'lower', label: '关键字小写' },
  { value: 'preserve', label: '保持原样' }
]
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
        <span class="tip-font">方言</span>
        <a-select
          v-model:value="data.dialect"
          size="small"
          :options="dialectOptions"
          style="min-width: 130px"
        />
        <a-tooltip title="缩进方式">
          <a-switch
            v-model:checked="data.useTabs"
            size="small"
            checked-children="Tab"
            un-checked-children="空格"
          />
        </a-tooltip>
        <a-tooltip title="格式化/压缩时保留注释（默认剥掉）">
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
        <a-dropdown-button
          @click="group.util.setKeywordCase('upper')"
          size="small"
          placement="topRight"
        >
          关键字大写
          <template #overlay>
            <a-menu>
              <a-menu-item
                v-for="item in keywordCaseOptions"
                :key="item.value"
                @click="group.util.setKeywordCase(item.value)"
              >
                {{ item.label }}
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>
