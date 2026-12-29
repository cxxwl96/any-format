<script setup lang="ts">
import { computed } from 'vue'
import { message } from 'ant-design-vue'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import ActionLink from '@/components/ActionLink.vue'
import { pickFile } from '@/views/comparator/fs'
import { useEditCache } from '@/utils/CacheData'
import { useClipboard } from '@/utils/Clipboard'
import {
  DEFAULT_CSV_OPTIONS,
  SAMPLE_CSV,
  detectKind,
  sortCells,
  tableToCsv,
  tableToJson,
  tableToMarkdown,
  toTable,
  type CsvOptions
} from './table.ts'

const OUT_KINDS = [
  { value: 'table', label: '表格预览' },
  { value: 'csv', label: 'CSV' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' }
] as const
type OutKind = (typeof OUT_KINDS)[number]['value']

const DELIMITERS = [
  { value: '', label: '自动识别' },
  { value: ',', label: '逗号 ,' },
  { value: ';', label: '分号 ;' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: '竖线 |' }
]

const data = useEditCache('TableView', {
  mode: 'edit',
  language: usedLang('plaintext'),
  value: SAMPLE_CSV,
  modifiedValue: '',
  mergedValue: '',
  outKind: 'table' as OutKind,
  csv: { ...DEFAULT_CSV_OPTIONS } as CsvOptions
})

const parsed = computed(() => toTable(data.value, data.csv))
const kind = computed(() => (data.value.trim() ? detectKind(data.value) : 'csv'))
const columns = computed(() =>
  parsed.value.table.columns.map((column, index) => ({
    title: column,
    dataIndex: `c${index}`,
    ellipsis: true,
    sorter: (a: Record<string, unknown>, b: Record<string, unknown>) =>
      sortCells(a[`c${index}`] as string, b[`c${index}`] as string)
  }))
)
const rows = computed(() =>
  parsed.value.table.rows.map((row, index) => {
    const record: Record<string, string | number> = { __key: index }
    parsed.value.table.columns.forEach((_, col) => {
      record[`c${col}`] = row[col] === null || row[col] === undefined ? '' : String(row[col])
    })
    return record
  })
)
const output = computed(() => {
  const table = parsed.value.table
  if (!table.columns.length) {
    return ''
  }
  switch (data.outKind) {
    case 'csv':
      return tableToCsv(table, data.csv.delimiter || ',')
    case 'json':
      return tableToJson(table, data.csv.header)
    case 'markdown':
      return tableToMarkdown(table)
    default:
      return ''
  }
})
const fileExt = computed(
  () => ({ table: 'txt', csv: 'csv', json: 'json', markdown: 'md' })[data.outKind]
)

const copy = (text: string) => {
  if (!text) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(text)
}
const paste = () => useClipboard().pasteTextTo((text) => (data.value = text))
const save = () => {
  if (!output.value) {
    message.info('先生成结果')
    return
  }
  const blob = new Blob([output.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `converted.${fileExt.value}`
  anchor.click()
  URL.revokeObjectURL(url)
}
const readFile = async () => {
  const picked = await pickFile()
  if (!picked) {
    return
  }
  const target = picked.file ?? (await picked.handle?.getFile())
  if (!target) {
    return
  }
  data.value = await target.text()
  message.success(`已读取 ${picked.name}`)
}
const swapInputOutput = () => {
  if (!output.value) {
    return
  }
  data.value = output.value
  data.outKind = 'table'
}
/** 预览态没有现成文本，切到 CSV 再读 output 复制 */
const exportCsv = () => {
  data.outKind = 'csv'
  copy(output.value)
}
</script>

<template>
  <div>
    <MonacoEditor
      v-model="data.value"
      v-model:mode="data.mode"
      v-model:language="data.language"
      :modes="['edit']"
      class="any-monaco-editor"
    >
      <template #title>
        <div class="tip-font">
          识别为 {{ kind.toUpperCase() }} · {{ parsed.table.rows.length }} 行 ×
          {{ parsed.table.columns.length }} 列
        </div>
      </template>
    </MonacoEditor>

    <a-flex gap="small" align="center" wrap="wrap" style="margin-top: 12px">
      <a-segmented v-model:value="data.outKind" :options="[...OUT_KINDS]" size="small" />
      <a-select
        v-model:value="data.csv.delimiter"
        :options="DELIMITERS"
        size="small"
        style="min-width: 130px"
      />
      <a-checkbox v-model:checked="data.csv.header">首行是表头</a-checkbox>
      <a-checkbox v-model:checked="data.csv.dynamicTyping">数字转成数值</a-checkbox>
      <a-checkbox v-model:checked="data.csv.skipEmptyLines">跳过空行</a-checkbox>
      <a-button size="small" @click="paste">粘贴输入</a-button>
      <a-button size="small" @click="readFile">读文件</a-button>
      <a-button size="small" @click="data.value = SAMPLE_CSV">填示例</a-button>
    </a-flex>

    <div v-if="parsed.errors.length" class="error-tip tip-font" style="margin-top: 10px">
      解析问题：{{ parsed.errors.slice(0, 3).join('；')
      }}<span v-if="parsed.errors.length > 3"> 等 {{ parsed.errors.length }} 条</span>
    </div>

    <template v-if="data.outKind === 'table'">
      <a-table
        v-if="rows.length"
        size="small"
        row-key="__key"
        :columns="columns"
        :data-source="rows"
        :pagination="{
          pageSize: 10,
          showSizeChanger: true,
          pageSizeOptions: ['10', '20', '50', '100']
        }"
        :scroll="{ x: 'max-content' }"
        style="margin-top: 12px"
      />
      <div v-else class="tip-font" style="margin-top: 12px">
        左边贴入 CSV / TSV / JSON，这里就能预览成表格
      </div>
    </template>
    <template v-else>
      <a-textarea
        :value="output"
        :auto-size="{ minRows: 6, maxRows: 20 }"
        readonly
        style="margin-top: 12px"
        placeholder="切换上面的输出格式看结果"
      />
    </template>

    <a-flex gap="small" wrap="wrap" style="margin-top: 10px">
      <a-button
        size="small"
        type="primary"
        :disabled="data.outKind === 'table'"
        @click="copy(output)"
      >复制结果</a-button
      >
      <a-button size="small" :disabled="data.outKind === 'table'" @click="save"
      >下载 {{ fileExt.toUpperCase() }}</a-button
      >
      <a-button size="small" :disabled="data.outKind === 'table'" @click="swapInputOutput"
      >结果回填输入</a-button
      >
      <ActionLink v-if="data.outKind === 'table'" label="把当前表格导出为 CSV" @click="exportCsv">
        导出 CSV 并复制
      </ActionLink>
    </a-flex>
    <div class="tip-font">
      Tip：CSV 的引号与换行按 RFC 4180 处理（papaparse），JSON
      支持对象数组、二维数组和扁平对象三种形态
    </div>
  </div>
</template>

<style scoped>
.error-tip {
  color: var(--af-danger);
}
</style>
