<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'
import {
  RADIX_PRESETS,
  bitLength,
  categoryOf,
  convertUnits,
  formatNumber,
  groupBinary,
  groupDecimal,
  isRadixSupported,
  parseRadix,
  UNIT_CATEGORIES,
  type Unit
} from './radix.ts'

const cache = useLocalCache('Radix')
const settings = reactive({
  tab: 'radix' as 'radix' | 'unit',
  input: '255',
  base: 10,
  customBase: 16,
  useCustomBase: false,
  category: 'byte',
  unit: 'MiB',
  amount: '1.5'
})
Object.assign(settings, cache.load() || {})
watch(settings, (value) => cache.cache(value), { deep: true })

const activeBase = computed(() => (settings.useCustomBase ? settings.customBase : settings.base))
const parsed = computed(() => parseRadix(settings.input, activeBase.value))
const radixError = computed(() => {
  if (!settings.input.trim()) {
    return ''
  }
  if (!isRadixSupported(activeBase.value)) {
    return '进制需在 2~36 之间的整数'
  }
  return parsed.value ? '' : '当前进制下不是合法数字'
})
const radixRows = computed(() => {
  if (!parsed.value) {
    return []
  }
  const value = parsed.value.value
  const bases = [...new Set([...RADIX_PRESETS, activeBase.value])].sort((a, b) => a - b)
  return bases.map((base) => ({
    base,
    label: `${base} 进制`,
    value: value.toString(base),
    grouped:
      base === 2
        ? groupBinary(value.toString(2))
        : base === 10
          ? groupDecimal(value.toString(10))
          : ''
  }))
})
const bitHint = computed(() => {
  if (!parsed.value) {
    return ''
  }
  const value = parsed.value.value
  const bits = bitLength(value)
  const bytes =
    value < 0n ? null : value.toString(16).padStart(2, '0').match(/../g)?.join(' ').toUpperCase()
  return `有效位宽 ${bits} bit，约 ${Math.ceil(bits / 8)} 字节${bytes ? `；大端字节：${bytes}` : ''}`
})

const category = computed(() => categoryOf(settings.category))
const unitOptions = computed(() =>
  category.value.units.map((unit) => ({ value: unit.key, label: unit.label }))
)
const activeUnit = computed<Unit>(
  () => category.value.units.find((unit) => unit.key === settings.unit) ?? category.value.units[0]
)
const amountNumber = computed(() => Number(settings.amount.replace(/[,，\s]/g, '')))
const unitRows = computed(() => {
  if (!settings.amount.trim() || !Number.isFinite(amountNumber.value)) {
    return []
  }
  return convertUnits(amountNumber.value, activeUnit.value, category.value).map(
    ({ unit, result }) => ({
      label: unit.label,
      value: formatNumber(result)
    })
  )
})
const switchCategory = (key: string) => {
  settings.category = key
  settings.unit = categoryOf(key).units[0].key
}

const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
const pasteInput = () => useClipboard().pasteTextTo((value) => (settings.input = value))
</script>

<template>
  <div class="content-center">
    <a-tabs v-model:activeKey="settings.tab">
      <a-tab-pane key="radix" tab="进制换算">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-input
            v-model:value="settings.input"
            size="small"
            placeholder="输入数字，支持 0x/0o/0b 前缀与下划线分隔"
            style="min-width: 260px; flex: 1"
          >
            <template #addonAfter>
              <ActionLink label="粘贴" @click="pasteInput">粘贴</ActionLink>
            </template>
          </a-input>
          <a-select
            v-model:value="settings.base"
            size="small"
            :disabled="settings.useCustomBase"
            :options="RADIX_PRESETS.map((v) => ({ value: v, label: `${v} 进制` }))"
            style="width: 110px"
          />
          <a-input-number
            v-model:value="settings.customBase"
            size="small"
            :min="2"
            :max="36"
            :disabled="!settings.useCustomBase"
            style="width: 110px"
          />
          <a-checkbox v-model:checked="settings.useCustomBase">自定义进制</a-checkbox>
        </a-flex>
        <div v-if="radixError" class="error-tip tip-font">{{ radixError }}</div>
        <div v-else-if="parsed" class="tip-font" style="margin-top: 8px">
          识别为 {{ parsed.radix }} 进制，BigInt 计算不受 Number 精度限制
        </div>
        <a-table
          v-if="radixRows.length"
          size="small"
          row-key="base"
          :pagination="false"
          :data-source="radixRows"
          :columns="[
            { title: '进制', dataIndex: 'label', width: 100 },
            { title: '值', dataIndex: 'value' },
            { title: '操作', dataIndex: 'action', width: 70 }
          ]"
          style="margin-top: 10px"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'value'">
              <div class="result-value">{{ record.value }}</div>
              <div v-if="record.grouped" class="tip-font">分组读数：{{ record.grouped }}</div>
            </template>
            <template v-else-if="column.dataIndex === 'action'">
              <ActionLink :label="`复制 ${record.label}`" @click="copy(record.value)"
              >复制</ActionLink
              >
            </template>
          </template>
        </a-table>
        <div v-if="bitHint" class="tip-font" style="margin-top: 8px">{{ bitHint }}</div>
      </a-tab-pane>

      <a-tab-pane key="unit" tab="单位换算">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-segmented
            :value="settings.category"
            :options="UNIT_CATEGORIES.map((v) => ({ value: v.key, label: v.label }))"
            size="small"
            @change="(val: any) => switchCategory(String(val))"
          />
          <a-input
            v-model:value="settings.amount"
            size="small"
            placeholder="数值"
            style="width: 180px"
          />
          <a-select
            v-model:value="settings.unit"
            size="small"
            :options="unitOptions"
            style="min-width: 150px"
          />
          <a-button
            size="small"
            @click="copy(unitRows.map((row) => `${row.label}\t${row.value}`).join('\n'))"
          >
            复制全部
          </a-button>
        </a-flex>
        <div
          v-if="settings.amount.trim() && !Number.isFinite(amountNumber)"
          class="error-tip tip-font"
        >
          数值无法解析
        </div>
        <a-table
          v-if="unitRows.length"
          size="small"
          row-key="label"
          :pagination="false"
          :data-source="unitRows"
          :columns="[
            { title: '单位', dataIndex: 'label', width: 150 },
            { title: '值', dataIndex: 'value' },
            { title: '操作', dataIndex: 'action', width: 70 }
          ]"
          style="margin-top: 10px"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'value'">
              <span class="result-value">{{ record.value }}</span>
            </template>
            <template v-else-if="column.dataIndex === 'action'">
              <ActionLink :label="`复制 ${record.label}`" @click="copy(record.value)"
              >复制</ActionLink
              >
            </template>
          </template>
        </a-table>
        <div class="tip-font" style="margin-top: 8px">
          Tip：字节同时给 1024（KiB）与 1000（kB）两套口径，硬盘厂商用的是后者
        </div>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<style scoped>
.result-value {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  word-break: break-all;
}

.error-tip {
  margin-top: 8px;
  color: var(--af-danger);
}
</style>
