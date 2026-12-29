<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'
import {
  blendOver,
  colorFormats,
  contrastRatio,
  parseColor,
  palette,
  rgbToHex,
  rgbToHsl,
  rgbToOklch,
  wcagRows,
  type Rgba
} from './color.ts'

type InputFormat = 'hex' | 'rgb' | 'hsl' | 'oklch'
const FORMAT_OPTIONS: { value: InputFormat; label: string }[] = [
  { value: 'hex', label: 'HEX' },
  { value: 'rgb', label: 'RGB' },
  { value: 'hsl', label: 'HSL' },
  { value: 'oklch', label: 'OKLCH' }
]
const FORMAT_PLACEHOLDERS: Record<InputFormat, string> = {
  hex: '#1677ff / 1677ff / fff',
  rgb: '22, 119, 255 或 rgb(22 119 255 / .5)',
  hsl: '217, 100%, 54% 或 hsl(217 100% 54%)',
  oklch: '59.87% 0.2194 259.04 或 oklch(... / .5)'
}

const cache = useLocalCache('ColorTool')
const saved = cache.load() || {}
const input = ref<string>(saved.input ?? '#1677ff')
const bgInput = ref<string>(saved.bgInput ?? '#ffffff')
const inputFormat = ref<InputFormat>(saved.inputFormat ?? 'hex')
watch([input, bgInput, inputFormat], () =>
  cache.cache({
    input: input.value,
    bgInput: bgInput.value,
    inputFormat: inputFormat.value
  })
)

/** 按选定格式解析；裸分量也能吃，同时兼容其它格式写法，不硬卡 */
const parseAs = (text: string): Rgba | null => {
  const trimmed = text.trim()
  if (!trimmed) {
    return null
  }
  const lower = trimmed.toLowerCase()
  // 先按通用写法直接认（换格式瞬间旧文本不至于变红），失败再按当前格式补裸分量前缀
  const direct = parseColor(trimmed)
  if (direct) {
    return direct
  }
  if (inputFormat.value === 'hex') {
    return /^[\da-f]{3,8}$/.test(lower) ? parseColor(`#${lower}`) : null
  }
  return /^[a-z]+\(/.test(lower) ? null : parseColor(`${inputFormat.value}(${lower})`)
}

const color = computed(() => parseAs(input.value))
const bg = computed(() => parseColor(bgInput.value))
const formats = computed(() => (color.value ? colorFormats(color.value) : []))
const hexValue = computed(() => (color.value ? rgbToHex(color.value, true) : '#000000'))
const pickerHex = computed(() => (color.value ? rgbToHex(color.value) : '#000000'))
const swatchStyle = computed(() =>
  color.value ? { backgroundColor: rgbToHex(color.value, true) } : {}
)

/** 把当前色按输入格式写回输入框，选格式/取色/点色阶后输入框跟着换写法 */
const formatColor = (c: Rgba): string => {
  const a = c.a < 1 ? Number(c.a.toFixed(2)) : null
  switch (inputFormat.value) {
    case 'hex':
      return rgbToHex(c, true)
    case 'rgb':
      return a === null
        ? `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`
        : `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`
    case 'hsl': {
      const hsl = rgbToHsl(c)
      const body = `${hsl.h}, ${(hsl.s * 100).toFixed(1)}%, ${(hsl.l * 100).toFixed(1)}%`
      return a === null ? `hsl(${body})` : `hsla(${body}, ${a})`
    }
    case 'oklch': {
      const oklch = rgbToOklch(c)
      const body = `${(oklch.l * 100).toFixed(2)}% ${oklch.c.toFixed(4)} ${oklch.h.toFixed(2)}`
      return a === null ? `oklch(${body})` : `oklch(${body} / ${a})`
    }
  }
}
watch(inputFormat, () => {
  if (color.value) {
    input.value = formatColor(color.value)
  }
})

const setFromPicker = (e: Event) => {
  const picked = parseColor((e.target as HTMLInputElement).value)
  if (!picked) {
    return
  }
  // 原生取色器带不了透明度，保留当前值
  input.value = formatColor({ ...picked, a: color.value?.a ?? 1 })
}
const setAlpha = (percent: number) => {
  if (!color.value) {
    return
  }
  input.value = formatColor({ ...color.value, a: percent / 100 })
}

/** 半透明色要先叠到实际底色上，否则对比度算的是个虚数 */
const solidColor = computed<Rgba | null>(() =>
  color.value
    ? color.value.a < 1 && bg.value
      ? blendOver(color.value, bg.value)
      : color.value
    : null
)
const ratio = computed(() =>
  solidColor.value && bg.value ? contrastRatio(solidColor.value, bg.value) : 0
)
const wcag = computed(() => wcagRows(ratio.value))
const ratioText = computed(() => (ratio.value ? `${ratio.value.toFixed(2)}:1` : '—'))

const steps = computed(() =>
  color.value
    ? palette({ ...color.value, a: 1 }).map((item) => ({
      step: item.step,
      hex: rgbToHex(item.color),
      color: item.color,
      contrastWhite: contrastRatio(item.color, { r: 255, g: 255, b: 255, a: 1 }),
      contrastBlack: contrastRatio(item.color, { r: 0, g: 0, b: 0, a: 1 })
    }))
    : []
)
const setColor = (c: Rgba) => {
  input.value = formatColor(c)
}

const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
</script>

<template>
  <div class="content-center">
    <a-card size="small" title="取色与格式" :bordered="false">
      <a-flex gap="small" align="center" wrap="wrap">
        <input
          type="color"
          :value="pickerHex"
          class="color-input"
          aria-label="选择颜色"
          @input="setFromPicker"
        />
        <a-select
          v-model:value="inputFormat"
          size="small"
          :options="FORMAT_OPTIONS"
          style="width: 96px"
        />
        <a-input
          v-model:value="input"
          size="small"
          :placeholder="FORMAT_PLACEHOLDERS[inputFormat]"
          style="max-width: 340px"
        />
        <a-slider
          :value="color ? Math.round(color.a * 100) : 100"
          :min="0"
          :max="100"
          size="small"
          style="width: 140px"
          @change="(value) => setAlpha(Number(value))"
        />
        <div class="swatch">
          <div class="swatch-fill" :style="swatchStyle" />
        </div>
      </a-flex>
      <div v-if="input && !color" class="error-tip tip-font" style="margin-top: 8px">
        颜色无法解析
      </div>
      <a-table
        v-if="formats.length"
        size="small"
        row-key="label"
        :pagination="false"
        :data-source="formats"
        :columns="[
          { title: '格式', dataIndex: 'label', width: 150 },
          { title: '值', dataIndex: 'value' },
          { title: '操作', dataIndex: 'action', width: 70 }
        ]"
        style="margin-top: 12px"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'value'">
            <span class="mono">{{ record.value }}</span>
          </template>
          <template v-else-if="column.dataIndex === 'action'">
            <ActionLink :label="`复制 ${record.label}`" @click="copy(record.value)"
            >复制</ActionLink
            >
          </template>
        </template>
      </a-table>
    </a-card>

    <a-card size="small" title="WCAG 对比度" :bordered="false" style="margin-top: 16px">
      <a-flex gap="small" align="center" wrap="wrap">
        <span class="tip-font">背景色</span>
        <input v-model="bgInput" type="color" class="color-input" aria-label="选择背景色" />
        <a-input v-model:value="bgInput" size="small" style="width: 160px" />
        <a-button size="small" @click="bgInput = '#ffffff'">白</a-button>
        <a-button size="small" @click="bgInput = '#000000'">黑</a-button>
        <a-button size="small" @click="bgInput = '#fafafa'">浅底</a-button>
        <a-button size="small" @click="bgInput = '#1f2024'">深底</a-button>
        <span class="ratio">{{ ratioText }}</span>
      </a-flex>
      <div class="preview" :style="{ backgroundColor: bgInput, color: hexValue }">
        示例文本 Aa 12px 正文 · The quick brown fox
      </div>
      <a-flex gap="small" wrap="wrap" style="margin-top: 10px">
        <a-tag
          v-for="row in wcag"
          :key="row.label"
          :color="row.pass ? 'green' : 'red'"
          :bordered="false"
        >
          {{ row.pass ? '通过' : '不通过' }} · {{ row.label }}
        </a-tag>
      </a-flex>
      <div class="tip-font" style="margin-top: 8px">
        前景带透明度时按当前背景色混合后再算；对比度只解决亮度差，色盲可读性仍需自查
      </div>
    </a-card>

    <a-card size="small" title="色阶" :bordered="false" style="margin-top: 16px">
      <div class="palette-row">
        <div
          v-for="item in steps"
          :key="item.step"
          class="palette-cell"
          :style="{ backgroundColor: item.hex }"
          :title="`${item.step} · ${item.hex} · 对白 ${item.contrastWhite.toFixed(2)} 对黑 ${item.contrastBlack.toFixed(2)}`"
          @click="setColor(item.color)"
        >
          <span :style="{ color: item.contrastWhite >= 4.5 ? '#000' : '#fff' }">{{
              item.step
            }}</span>
        </div>
      </div>
      <div class="tip-font" style="margin-top: 8px">
        按 HSL 亮度等分生成，点击色块按当前输入格式填入；提示里带对白/对黑对比度
      </div>
    </a-card>
  </div>
</template>

<style scoped>
.mono {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.color-input {
  width: 34px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--af-border);
  border-radius: 6px;
  background: none;
  cursor: pointer;
}

.swatch {
  width: 60px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  overflow: hidden;
  background-image:
    linear-gradient(
      45deg,
      var(--af-divider) 25%,
      transparent 25%,
      transparent 75%,
      var(--af-divider) 75%
    ),
    linear-gradient(
      45deg,
      var(--af-divider) 25%,
      transparent 25%,
      transparent 75%,
      var(--af-divider) 75%
    );
  background-size: 10px 10px;
  background-position:
    0 0,
    5px 5px;
}

.swatch-fill {
  width: 100%;
  height: 100%;
}

.preview {
  margin-top: 10px;
  padding: 14px 16px;
  border-radius: 8px;
  border: 1px solid var(--af-border);
  font-size: 14px;
}

.ratio {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 16px;
  font-weight: 600;
}

.palette-row {
  display: flex;
  gap: 2px;
  border-radius: 8px;
  overflow: hidden;
}

.palette-cell {
  flex: 1;
  min-width: 42px;
  height: 52px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 6px;
  font-size: 12px;
  cursor: pointer;
}

.error-tip {
  color: var(--af-danger);
}
</style>
