<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import ActionLink from '@/components/ActionLink.vue'
import { useEditCache } from '@/utils/CacheData'
import { useClipboard } from '@/utils/Clipboard'
import {
  CASE_TRANSFORMS,
  DEFAULT_LINE_OPTIONS,
  caseLabel,
  countText,
  detectSpecial,
  duplicateLines,
  processLines,
  specialCharLabel,
  stripSpecial,
  toFull,
  toHalf,
  transformCase,
  type CaseTransform,
  type LineOptions
} from './textClean.ts'

const data = useEditCache('TextClean', {
  mode: 'edit',
  language: usedLang('plaintext'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
const options = reactive<LineOptions>({ ...DEFAULT_LINE_OPTIONS })
const caseChoice = ref<CaseTransform | 'none'>('none')
const halfWidth = ref<'none' | 'half' | 'full'>('none')
const removeSpecial = ref(true)

const pipeline = computed(() => {
  let text = data.value
  if (!text) {
    return ''
  }
  if (removeSpecial.value) {
    text = stripSpecial(text)
  }
  if (halfWidth.value === 'half') {
    text = toHalf(text)
  } else if (halfWidth.value === 'full') {
    text = toFull(text)
  }
  if (caseChoice.value !== 'none') {
    text = transformCase(text, caseChoice.value)
  }
  return processLines(text, options)
})

const stats = computed(() => countText(data.value))
const resultStats = computed(() => countText(pipeline.value))
const hits = computed(() =>
  data.value
    ? detectSpecial(data.value).map((hit) => ({ ...hit, label: specialCharLabel(hit) }))
    : []
)
const duplicates = computed(() => duplicateLines(data.value).slice(0, 50))
const removedLines = computed(() => Math.max(0, stats.value.lines - resultStats.value.lines))

const SORT_OPTIONS = [
  { value: 'none', label: '不排序' },
  { value: 'asc', label: '升序' },
  { value: 'desc', label: '降序' },
  { value: 'numeric', label: '按数字' },
  { value: 'length', label: '按长度' },
  { value: 'random', label: '随机打乱' }
] as const
const EOL_OPTIONS = [
  { value: 'none', label: '保持原样' },
  { value: 'lf', label: 'LF (\\n)' },
  { value: 'crlf', label: 'CRLF (\\r\\n)' },
  { value: 'cr', label: 'CR (\\r)' }
] as const

const copy = (text: string) => {
  if (!text) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(text)
}
const paste = () => useClipboard().pasteTextTo((text) => (data.value = text))
const applyResult = () => {
  if (!pipeline.value) {
    message.info('先输入文本')
    return
  }
  data.value = pipeline.value
}
const resetOptions = () => {
  Object.assign(options, DEFAULT_LINE_OPTIONS)
  caseChoice.value = 'none'
  halfWidth.value = 'none'
  removeSpecial.value = true
}
</script>

<template>
  <div class="content-center">
    <MonacoEditor
      v-model="data.value"
      v-model:mode="data.mode"
      v-model:language="data.language"
      :modes="['edit']"
      class="any-monaco-editor"
    >
      <template #title>
        <div class="tip-font">
          字符 {{ stats.chars }} · 词 {{ stats.words }} · 行 {{ stats.lines }} · 中文字
          {{ stats.cjk }} · 字节
          {{ stats.bytes }}
        </div>
      </template>
    </MonacoEditor>

    <a-alert
      v-if="hits.some((hit) => hit.risk === 'rtl')"
      type="error"
      show-icon
      message="检测到方向控制字符（RTL/LTR 覆盖或隔离）"
      description="这类字符可以让文件名和代码在显示时与真实内容相反（Trojan Source）。勾掉「剔除不可见字符」前先确认它是不是你要的。"
      style="margin-top: 12px"
    />
    <template v-if="hits.length">
      <a-table
        size="small"
        row-key="code"
        :pagination="false"
        :data-source="hits"
        :columns="[
          { title: '字符', dataIndex: 'label' },
          { title: '名称', dataIndex: 'name' },
          { title: '次数', dataIndex: 'count', width: 70 },
          { title: '首个位置', dataIndex: 'first', width: 90 }
        ]"
        style="margin-top: 12px"
      />
    </template>

    <a-card size="small" title="处理选项" :bordered="false" style="margin-top: 16px">
      <a-flex gap="small" align="center" wrap="wrap">
        <a-checkbox v-model:checked="removeSpecial">剔除不可见字符</a-checkbox>
        <a-select
          v-model:value="halfWidth"
          size="small"
          :options="[
            { value: 'none', label: '全半角不动' },
            { value: 'half', label: '全角转半角' },
            { value: 'full', label: '半角转全角' }
          ]"
          style="min-width: 130px"
        />
        <a-select
          v-model:value="caseChoice"
          size="small"
          :options="[
            { value: 'none', label: '大小写不动' },
            ...CASE_TRANSFORMS.map((v) => ({ value: v, label: caseLabel(v) }))
          ]"
          style="min-width: 130px"
        />
        <a-select
          v-model:value="options.sort"
          :options="[...SORT_OPTIONS]"
          size="small"
          style="min-width: 120px"
        />
        <a-select
          v-model:value="options.eol"
          :options="[...EOL_OPTIONS]"
          size="small"
          style="min-width: 130px"
        />
        <a-button size="small" @click="resetOptions">重置</a-button>
      </a-flex>
      <a-flex gap="small" align="center" wrap="wrap" style="margin-top: 8px">
        <a-checkbox v-model:checked="options.trim">去行首空白</a-checkbox>
        <a-checkbox v-model:checked="options.trimTail">去行尾空白</a-checkbox>
        <a-checkbox v-model:checked="options.collapseSpace">折叠连续空格</a-checkbox>
        <a-checkbox v-model:checked="options.dropEmpty">删除空行</a-checkbox>
        <a-checkbox v-model:checked="options.dedupe">行去重</a-checkbox>
        <a-checkbox v-model:checked="options.ignoreCase" :disabled="!options.dedupe"
        >去重忽略大小写</a-checkbox
        >
      </a-flex>
      <a-flex gap="small" wrap="wrap" style="margin-top: 12px">
        <a-button size="small" @click="paste">粘贴</a-button>
        <a-button size="small" @click="copy(pipeline)">复制结果</a-button>
        <a-button size="small" type="primary" @click="applyResult">结果回填编辑器</a-button>
        <a-button size="small" @click="data.value = ''">清空</a-button>
      </a-flex>
      <div class="tip-font" style="margin-top: 8px">
        结果：字符 {{ resultStats.chars }} · 行 {{ resultStats.lines
        }}<span v-if="removedLines">（少 {{ removedLines }} 行）</span>
      </div>
    </a-card>

    <a-card size="small" title="清洗结果" :bordered="false" style="margin-top: 16px">
      <a-textarea :value="pipeline" :auto-size="{ minRows: 4, maxRows: 16 }" readonly />
      <template v-if="duplicates.length">
        <a-divider style="margin: 12px 0">重复行 Top {{ duplicates.length }}</a-divider>
        <div v-for="item in duplicates" :key="item.line" class="dup-row">
          <span class="dup-count">{{ item.count }}×</span>
          <span class="mono dup-line">{{ item.line }}</span>
          <ActionLink label="复制该行" @click="copy(item.line)">复制</ActionLink>
        </div>
      </template>
    </a-card>
  </div>
</template>

<style scoped>
.mono {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.dup-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
}

.dup-count {
  color: var(--af-text-secondary);
  font-size: 12px;
  min-width: 36px;
}

.dup-line {
  flex: 1;
  min-width: 0;
}
</style>
