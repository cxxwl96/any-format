<script setup lang="ts">
import { JsonEditor } from '@/components/CodeEditor'
import { computed, ref, toRef, watch } from 'vue'
import { type EditCacheData, useEditCache } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang, type Language } from '@/components/monaco/data.ts'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { type ClearOption, useJSONUtil } from '@/views/formatter/json/JsonFormat.ts'
import { message, notification } from 'ant-design-vue'
import { stringify } from 'smol-toml'
import JsonPath from '@/views/formatter/json/JsonPath.vue'

/** JSON → TOML，走 DataTransferButton 的弹窗展示，顶层必须是对象 */
const toToml = (finish: (value: string, lang: Language) => void, text: string) => {
  try {
    finish(stringify(JSON.parse(text)), usedLang('toml'))
  } catch (e) {
    notification.error({
      message: '转换失败',
      description: (e as Error).message || 'JSON 解析失败或顶层不是对象',
      placement: 'topRight'
    })
  }
}

type JsonFormatData = EditCacheData & {
  // view 是本页私有字段：Monaco 文本视图 / JsonEditor 树视图
  view: 'MonacoEditor' | 'JsonEditor'
}

const data = useEditCache<JsonFormatData>('JsonFormat', {
  view: 'MonacoEditor',
  mode: 'edit',
  language: usedLang('json'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
const value = toRef(data, 'value')
const modifiedValue = toRef(data, 'modifiedValue')
const mergedValue = toRef(data, 'mergedValue')
// 按钮组列宽：992 以下每组整行堆叠，并排时一栏只有三百多 px（手机连 120 都不到），
// 9 个按钮会堆成 9 行还撑破列宽；992 以上才按模式并排。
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
const clearData = ref<{
  open: boolean
  operateType: 'value' | 'modified' | 'merged' | null
  options: ClearOption[]
}>({
  open: false,
  operateType: null,
  options: [
    { title: '清理null', key: 'null', checked: true, case: ['"name": null'] },
    { title: '清理空字符串', key: 'string', checked: false, case: ['"name": ""', '"name": " "'] },
    { title: '清理false', key: 'boolean', checked: false, case: ['"isBlank": false'] },
    { title: '清理空对象', key: 'object', checked: false, case: ['"person": {}'] },
    { title: '清理空数组', key: 'array', checked: false, case: ['addresses: []'] },
    {
      title: '清理指定字段名（正则匹配）',
      key: 'keyRegExp',
      checked: false,
      case: ['AnyFormat: "abcxxx" // 例如Any开头的字段名：^Any.+'],
      value: '',
      placeholder: '输入需要匹配的字段名，支持正则，例如Any开头的字段名：^Any.+'
    },
    {
      title: '清理指定字段值（正则匹配）',
      key: 'valueRegExp',
      checked: false,
      case: ['AnyFormat: "abcxxx" // 例如abc开头的字段值：^abc.+'],
      value: '',
      placeholder: '输入需要匹配的字段值，支持正则，例如abc开头的字段值：^abc.+'
    }
  ]
})
const valueUtil = useJSONUtil(value)
const modifiedUtil = useJSONUtil(modifiedValue)
const mergedUtil = useJSONUtil(mergedValue)
// 三组按钮按视觉栏序排（左 value / 中 merged / 右 modified），下标与 cols 一一对应
const groups = computed(() => [
  {
    name: 'value',
    util: valueUtil,
    text: data.value,
    clearKey: 'value' as const,
    viewToggle: true
  },
  {
    name: 'merged',
    util: mergedUtil,
    text: data.mergedValue ?? '',
    clearKey: 'merged' as const,
    viewToggle: false
  },
  {
    name: 'modified',
    util: modifiedUtil,
    text: data.modifiedValue ?? '',
    clearKey: 'modified' as const,
    viewToggle: false
  }
])

const clearJson = () => {
  // option校验
  for (let option of clearData.value.options) {
    if (option.checked && option.value === '') {
      message.error(option.placeholder || '表单项未填写完成')
      return
    }
  }
  const operateType = clearData.value.operateType
  if (operateType === 'value') {
    valueUtil.clearJson(clearData.value.options)
  } else if (operateType === 'modified') {
    modifiedUtil.clearJson(clearData.value.options)
  } else if (operateType === 'merged') {
    mergedUtil.clearJson(clearData.value.options)
  }
  clearData.value.open = false
  clearData.value.operateType = null
}
watch(
  () => clearData.value.open,
  (value) => {
    if (!value) {
      clearData.value.operateType = null
    }
  }
)
watch(
  () => clearData.value.operateType,
  (value) => {
    if (value != null) {
      clearData.value.open = true
    }
  }
)
</script>

<template>
  <MonacoEditor
    v-if="data.view !== 'JsonEditor'"
    v-model="value"
    v-model:modified-value="modifiedValue"
    v-model:merged-value="mergedValue"
    v-model:mode="data.mode"
    v-model:language="data.language"
    @dblClick="valueUtil.formatValidate"
    @modifiedDblClick="modifiedUtil.formatValidate"
    @mergedDblClick="mergedUtil.formatValidate"
    class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">Tip：双击编辑器格式化</div>
    </template>
  </MonacoEditor>
  <JsonEditor v-if="data.view === 'JsonEditor'" v-model="value" mode="tree" />
  <a-row>
    <a-col v-for="(group, i) in groups" :key="group.name" v-bind="cols[i]">
      <AffixButtonGroup>
        <a-button type="primary" @click="group.util.formatValidate()" size="small"
        >格式化校验</a-button
        >
        <a-button @click="group.util.compress" size="small">压缩</a-button>
        <a-dropdown-button
          @click="group.util.deepDelEscape(true)"
          size="small"
          placement="topRight"
        >
          深度去除转义
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="group.util.deepDelEscape(false)">
                不加 [@String]
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <a-button @click="group.util.delEscape" size="small">去除转义</a-button>
        <a-button @click="group.util.escape" size="small">转义</a-button>
        <a-dropdown-button @click="group.util.fieldSort(true)" size="small" placement="topRight">
          字段升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="group.util.fieldSort(false)"> 字段降序</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton
          :value="group.text"
          :type="'JSON'"
          :toTypes="['XML', 'YAML', 'TypeScript']"
        >
          <template #button="{ finish }">
            <a-menu-item @click="toToml(finish, group.text)">转TOML</a-menu-item>
            <a-menu-item
              @click="
                () => {
                  const result = group.util.toGetParams()
                  if (!result.error) {
                    finish(result.value, 'plaintext')
                  }
                }
              "
            >转GET请求字符串
            </a-menu-item>
          </template>
        </DataTransferButton>
        <a-button @click="clearData.operateType = group.clearKey" size="small">JSON清理</a-button>
        <json-path :data="group.text" />
        <a-divider type="vertical" v-if="group.viewToggle && data.mode === 'edit'" />
        <a-button
          v-if="group.viewToggle && data.mode === 'edit'"
          @click="data.view = data.view === 'JsonEditor' ? 'MonacoEditor' : 'JsonEditor'"
          type="primary"
          ghost
          size="small"
        >
          切换视图
        </a-button>
      </AffixButtonGroup>
    </a-col>
  </a-row>
  <a-modal
    title="清理设置"
    v-model:open="clearData.open"
    @ok="clearJson"
    cancel-text="关闭"
    ok-text="开始清理"
    :cancel-button-props="{ size: 'small' }"
    :ok-button-props="{ size: 'small' }"
    width="650px"
  >
    <div v-for="option in clearData.options" :key="option.title">
      <a-flex style="margin: 5px 0">
        <a-checkbox v-model:checked="option.checked">{{ option.title }}</a-checkbox>
        <a-tag v-for="ca in option.case" :key="ca" color="geekblue">
          {{ ca }}
        </a-tag>
      </a-flex>
      <a-input
        v-if="option.key === 'keyRegExp' && option.checked"
        v-model:value="option.value"
        size="small"
        :placeholder="option.placeholder"
      />
      <a-input
        v-if="option.key === 'valueRegExp' && option.checked"
        v-model:value="option.value"
        size="small"
        :placeholder="option.placeholder"
      />
    </div>
  </a-modal>
</template>

<style scoped></style>
