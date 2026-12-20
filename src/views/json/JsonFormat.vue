<script setup lang="ts">
import { JsonEditor } from '@/components/CodeEditor'
import { ref, toRef, watch } from 'vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data'
import DataTransferButton from '@/components/DataTransfer/DataTransferButton.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { type ClearOption, useJSONUtil } from '@/views/json/JsonFormat'
import { message } from 'ant-design-vue'
import JsonPath from '@/views/json/JsonPath.vue'

type JsonFormatData = EditCacheData & {
  // view 是本页私有字段：Monaco 文本视图 / JsonEditor 树视图
  view: 'MonacoEditor' | 'JsonEditor'
}

const data = useEditCache<JsonFormatData>('JsonFormat', {
  view: 'MonacoEditor',
  mode: 'editor',
  language: usedLang('json'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
const value = toRef(data, 'value')
const modifiedValue = toRef(data, 'modifiedValue')
const mergedValue = toRef(data, 'mergedValue')
const clearData = ref<{
  open: boolean
  operateType: 'value' | 'modified' | null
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
      <div class="tip-font">Tip：双击格式化</div>
    </template>
  </MonacoEditor>
  <JsonEditor v-if="data.view === 'JsonEditor'" v-model="value" mode="tree" />
  <a-row>
    <a-col :span="data.mode === 'diff' ? 12 : 24">
      <AffixButtonGroup>
        <a-button type="primary" @click="valueUtil.formatValidate()" size="small"
        >格式化校验</a-button
        >
        <a-button @click="valueUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button
          @click="valueUtil.deepDelEscape(true)"
          size="small"
          placement="topRight"
        >
          深度去除转义
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="valueUtil.deepDelEscape(false)">
                不加 [@String]
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <a-button @click="valueUtil.delEscape" size="small">去除转义</a-button>
        <a-button @click="valueUtil.escape" size="small">转义</a-button>
        <a-dropdown-button @click="valueUtil.fieldSort(true)" size="small" placement="topRight">
          字段升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="valueUtil.fieldSort(false)"> 字段降序 </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton
          :value="value"
          :type="'JSON'"
          :toTypes="['XML', 'YAML', 'TypeScript']"
        >
          <template #button="{ finish }">
            <a-menu-item
              @click="
                () => {
                  const result = valueUtil.toGetParams()
                  if (!result.error) {
                    finish(result.value, 'plaintext')
                  }
                }
              "
            >转GET请求字符串
            </a-menu-item>
          </template>
        </DataTransferButton>
        <a-button @click="clearData.operateType = 'value'" size="small">JSON清理</a-button>
        <json-path :data="value" />
        <a-divider type="vertical" v-if="data.mode !== 'diff'" />
        <a-button
          v-if="data.mode !== 'diff'"
          @click="data.view = data.view === 'JsonEditor' ? 'MonacoEditor' : 'JsonEditor'"
          type="primary"
          ghost
          size="small"
        >
          切换视图
        </a-button>
      </AffixButtonGroup>
    </a-col>
    <a-col :span="data.mode === 'diff' ? 12 : 0" align="right">
      <AffixButtonGroup>
        <a-button type="primary" @click="modifiedUtil.formatValidate()" size="small"
        >格式化校验</a-button
        >
        <a-button @click="modifiedUtil.compress" size="small">压缩</a-button>
        <a-dropdown-button
          @click="modifiedUtil.deepDelEscape(true)"
          size="small"
          placement="topRight"
        >
          深度去除转义
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="modifiedUtil.deepDelEscape(false)">
                不加 [@String]
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <a-button @click="modifiedUtil.delEscape" size="small">去除转义</a-button>
        <a-button @click="modifiedUtil.escape" size="small">转义</a-button>
        <a-dropdown-button @click="modifiedUtil.fieldSort(true)" size="small" placement="topRight">
          字段升序
          <template #overlay>
            <a-menu>
              <a-menu-item key="1" @click="modifiedUtil.fieldSort(false)"> 字段降序 </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown-button>
        <DataTransferButton
          :value="modifiedValue"
          :type="'JSON'"
          :toTypes="['XML', 'YAML', 'TypeScript']"
        >
          <template #button="{ finish }">
            <a-menu-item
              @click="
                () => {
                  const result = modifiedUtil.toGetParams()
                  if (!result.error) {
                    finish(result.value, 'plaintext')
                  }
                }
              "
            >转GET请求字符串
            </a-menu-item>
          </template>
        </DataTransferButton>
        <a-button @click="clearData.operateType = 'modified'" size="small">JSON清理</a-button>
        <json-path :data="modifiedValue" />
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
