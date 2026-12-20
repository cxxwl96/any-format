<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue'
import './Context'
import { useEditCache, type EditCacheData } from '@/utils/CacheData'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data'
import { Icon } from '@/components/icon'
import * as prettier from 'prettier/standalone'
import * as parserBabel from 'prettier/parser-babel'
import * as prettierPluginEstree from 'prettier/plugins/estree'
// @ts-ignore
import contextText from './Context.ts?raw'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'

const props = defineProps({ modelValue: String })
const pageData = ref({
  help: {
    open: false,
    value: computed(() => {
      const s =
        '/*------------------------------------------------------------------------------------------------------------------------------------------*/'
      return contextText.substring(contextText.indexOf(s) + s.length + 1)
    })
  }
})
const data = useEditCache<EditCacheData>('JSRunner', {
  mode: 'editor',
  language: usedLang('javascript'),
  value: ''
})
const value = toRef(data, 'value')
const result = ref<{ data: any; success: boolean }>({ data: '', success: true })
watch(
  () => props.modelValue,
  (modelValue) => {
    if (modelValue) {
      value.value = modelValue
    }
  },
  { immediate: true }
)

const formatCode = async (code: string): Promise<string> => {
  if (!code) {
    return ''
  }
  return await prettier.format(code, {
    parser: 'babel',
    plugins: [parserBabel, prettierPluginEstree],
    arrowParens: 'always',
    bracketSameLine: false,
    bracketSpacing: true,
    semi: true,
    experimentalTernaries: false,
    singleQuote: true,
    jsxSingleQuote: false,
    quoteProps: 'as-needed',
    trailingComma: 'all',
    singleAttributePerLine: false,
    htmlWhitespaceSensitivity: 'css',
    vueIndentScriptAndStyle: false,
    proseWrap: 'preserve',
    insertPragma: false,
    printWidth: 80,
    requirePragma: false,
    tabWidth: 2,
    useTabs: false,
    embeddedLanguageFormatting: 'auto'
  })
}

const handleRunner = () => {
  if (value.value) {
    try {
      result.value.data = eval(value.value)?.toString()
      result.value.success = true
    } catch (e) {
      result.value.data = e?.toString()
      result.value.success = false
    }
  } else {
    result.value.data = '请编辑脚本后运行'
    result.value.success = false
  }
}

const handleFormat = async () => {
  try {
    value.value = await formatCode(value.value)
  } catch (e) {
    message.error(`格式化失败：${(e as Error).message}`)
  }
}
</script>

<template>
  <a-space direction="vertical" :size="20" style="width: 100%">
    <MonacoEditor
      v-model="value"
      v-model:language="data.language"
      :switchable="false"
      height="calc(100vh - 400px)"
    >
      <template #title>
        <a-flex align="center" gap="middle">
          <div class="tip-font">
            脚本：
            <a-flex gap="small" style="display: inline-flex">
              <ActionLink @click="handleFormat">格式化</ActionLink>
            </a-flex>
          </div>
          <a-button type="primary" @click="handleRunner" size="small">运行脚本</a-button>
          <a-tooltip title="查看脚本可用 API">
            <ActionLink label="帮助" @click="pageData.help.open = true">
              <Icon icon="material-symbols:help-outline" />
            </ActionLink>
          </a-tooltip>
        </a-flex>
      </template>
    </MonacoEditor>
    <div class="tip-font">运行结果：</div>
    <a-textarea
      v-model:value="result.data"
      :style="{ color: result.success ? 'black' : 'red' }"
      readonly
    />
    <a-modal title="Help" v-model:open="pageData.help.open" :footer="null" width="80vw">
      <MonacoEditor
        v-model="pageData.help.value"
        read-only
        :show-tool="false"
        :language="usedLang('typescript')"
      />
    </a-modal>
  </a-space>
</template>

<style scoped></style>
