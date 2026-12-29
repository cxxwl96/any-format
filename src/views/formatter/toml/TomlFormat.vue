<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { message } from 'ant-design-vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import { useClipboard } from '@/utils/Clipboard'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useTomlUtil } from '@/views/formatter/toml/TomlFormat.ts'

type TomlFormatData = EditCacheData & {
  // 保留注释是本页私有选项，三栏共用
  keepComments: boolean
}

const data = useEditCache<TomlFormatData>('TomlFormat', {
  mode: 'edit',
  language: usedLang('toml'),
  value: '',
  modifiedValue: '',
  mergedValue: '',
  keepComments: false
})
const value = toRef(data, 'value')
const language = toRef(data, 'language')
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

const valueUtil = useTomlUtil(value, data)
const modifiedUtil = useTomlUtil(modifiedValue, data)
const mergedUtil = useTomlUtil(mergedValue, data)
const groups = computed(() => [
  { name: 'value', util: valueUtil, text: data.value },
  { name: 'merged', util: mergedUtil, text: data.mergedValue ?? '' },
  { name: 'modified', util: modifiedUtil, text: data.modifiedValue ?? '' }
])

// 转 JSON 只看结果不改编辑器内容，弹窗里给 Monaco + 复制
const modal = ref<{ open: boolean; json: string }>({ open: false, json: '' })
const showJson = (util: { toJson: () => string }) => {
  try {
    modal.value = { open: true, json: util.toJson() }
    message.success('已转为 JSON')
  } catch {
    // 解析失败原因已在 toJson 内提示
  }
}
const copyJson = () => useClipboard().copyText(modal.value.json)
</script>

<template>
  <MonacoEditor
    v-model="value"
    v-model:modified-value="modifiedValue"
    v-model:merged-value="mergedValue"
    v-model:mode="data.mode"
    v-model:language="language"
    @dblClick="valueUtil.format"
    @modifiedDblClick="modifiedUtil.format"
    @mergedDblClick="mergedUtil.format"
    class="any-monaco-editor"
  >
    <template #title>
      <a-flex gap="small" align="center" wrap="wrap">
        <a-tooltip title="格式化/压缩时把源文件里的注释带回来（默认剥掉）">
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
        <a-button @click="showJson(group.util)" size="small">转 JSON</a-button>
      </AffixButtonGroup>
    </a-col>
  </a-row>
  <a-modal
    v-model:open="modal.open"
    :closable="false"
    width="65%"
    cancel-text="关闭"
    ok-text="复制"
    :cancel-button-props="{ size: 'small' }"
    :ok-button-props="{ size: 'small' }"
    @ok="copyJson"
  >
    <MonacoEditor :language="usedLang('json')" v-model="modal.json" height="65vh" />
  </a-modal>
</template>

<style scoped></style>
