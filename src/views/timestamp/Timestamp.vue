<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import moment from 'moment'
import { message } from 'ant-design-vue'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'
import ActionLink from '@/components/ActionLink.vue'

const ZONE_PRESETS = [
  { value: 'local', label: '本地时区' },
  { value: 'UTC', label: 'UTC' },
  { value: 'Asia/Shanghai', label: '上海' },
  { value: 'Asia/Singapore', label: '新加坡' },
  { value: 'Asia/Tokyo', label: '东京' },
  { value: 'Europe/London', label: '伦敦' },
  { value: 'Europe/Berlin', label: '柏林' },
  { value: 'America/New_York', label: '纽约' },
  { value: 'America/Los_Angeles', label: '洛杉矶' },
  { value: 'Australia/Sydney', label: '悉尼' }
]
const ZONE_WIDTH = 340

const zoneCache = useLocalCache('Timestamp')
const savedZone = String(zoneCache.load()?.zone ?? 'local')
// 时区是跨会话偏好，转换结果和输入文本一样只留在页面内
const zone = ref(savedZone)
const customZone = ref('')
const activeZone = computed(() => customZone.value.trim() || zone.value)
watchZonePersist()

const now = ref(Date.now())
let timer = 0
onMounted(() => {
  timer = window.setInterval(() => (now.value = Date.now()), 1000)
})
onBeforeUnmount(() => window.clearInterval(timer))

/** 纯数字按位数判秒/毫秒/微秒，其余交给 moment 解析常见日期串 */
const toMillis = (raw: string): number | null => {
  const text = raw.trim()
  if (!text) {
    return null
  }
  if (/^-?\d+$/.test(text)) {
    const digits = text.replace('-', '').length
    const num = Number(text)
    if (digits <= 10) return num * 1000
    if (digits <= 13) return num
    return Math.round(num / 1000)
  }
  const parsed = moment(text, [
    moment.ISO_8601,
    'YYYY-MM-DD HH:mm:ss',
    'YYYY/MM/DD HH:mm:ss',
    'YYYY-MM-DD'
  ])
  return parsed.isValid() ? parsed.valueOf() : null
}

const timeZoneOf = (ms: number, tz: string) => {
  const zone = tz === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : tz
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'shortOffset'
    }).format(new Date(ms))
  } catch {
    return `无效时区「${tz}」`
  }
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536000000],
  ['month', 2592000000],
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000],
  ['second', 1000]
]
// moment 的 zh-cn 语言包在 Vite 预打包里挂在它自己的私有实例上，页面拿不到，中文相对时长改用 Intl 算
const relativeFormat = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })
const relativeOf = (ms: number) => {
  const diff = ms - Date.now()
  if (Math.abs(diff) < 1000) {
    return '刚刚'
  }
  const hit =
    RELATIVE_UNITS.find(([, size]) => Math.abs(diff) >= size) ||
    RELATIVE_UNITS[RELATIVE_UNITS.length - 1]
  return relativeFormat.format(Math.round(diff / hit[1]), hit[0])
}

const stampInput = ref(String(moment.now()))
const stampMillis = computed(() => toMillis(stampInput.value))
const stampRows = computed(() => {
  const ms = stampMillis.value
  if (ms === null) {
    return []
  }
  return [
    { label: 'Unix 秒', value: String(Math.floor(ms / 1000)) },
    { label: 'Unix 毫秒', value: String(ms) },
    { label: 'ISO 8601', value: new Date(ms).toISOString() },
    { label: 'UTC', value: timeZoneOf(ms, 'UTC') },
    { label: '所选时区', value: timeZoneOf(ms, activeZone.value) },
    { label: '相对时长', value: relativeOf(ms) },
    { label: '星期', value: WEEKDAYS[moment(ms).day()] }
  ]
})

// antd v4 的日期选择器底层是 dayjs，用 value-format 拿字符串回传，页面就不必引 dayjs 类型
const DATE_FORMAT = 'YYYY-MM-DD HH:mm:ss'
const parseDate = (text: string) => moment(text, DATE_FORMAT, true)
const dateText = ref(moment().format(DATE_FORMAT))
const dateMillis = computed(() => {
  const m = parseDate(dateText.value)
  return m.isValid() ? m.valueOf() : null
})

const durationFromText = ref(moment().subtract(1, 'day').format(DATE_FORMAT))
const durationToText = ref(moment().format(DATE_FORMAT))
const durationText = computed(() => {
  const from = parseDate(durationFromText.value)
  const to = parseDate(durationToText.value)
  if (!from.isValid() || !to.isValid()) {
    return ''
  }
  const total = to.diff(from)
  const dur = moment.duration(Math.abs(total))
  const sign = total < 0 ? '-' : ''
  return `${sign}${dur.as('days').toFixed(4)} 天 ｜ ${sign}${dur.days()}天${dur.hours()}时${dur.minutes()}分${dur.seconds()}秒 ｜ ${sign}${Math.abs(total)} 毫秒`
})

const batchInput = ref('')
const batchRows = computed(() =>
  batchInput.value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line)
    .map((line) => {
      const ms = toMillis(line)
      if (ms === null) {
        return { raw: line, seconds: '-', utc: '-', zone: '-', relative: '-', error: true }
      }
      return {
        raw: line,
        seconds: String(Math.floor(ms / 1000)),
        utc: timeZoneOf(ms, 'UTC'),
        zone: timeZoneOf(ms, activeZone.value),
        relative: relativeOf(ms),
        error: false
      }
    })
)
const batchColumns = [
  { title: '原始输入', dataIndex: 'raw', width: 160 },
  { title: 'Unix 秒', dataIndex: 'seconds', width: 120 },
  { title: 'UTC', dataIndex: 'utc', width: ZONE_WIDTH },
  { title: '所选时区', dataIndex: 'zone', width: ZONE_WIDTH },
  { title: '相对', dataIndex: 'relative', width: 120 }
]

const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
const useNowAsStamp = () => {
  stampInput.value = String(Math.floor(now.value / 1000))
}
const pasteBatch = () => {
  useClipboard().pasteTextTo((value) => (batchInput.value = value))
}

function watchZonePersist() {
  // 只在显式改动时落盘，避免初始化即写缓存
  const stop = watch([zone, customZone], () => zoneCache.cache({ zone: zone.value }), {
    flush: 'post'
  })
  onBeforeUnmount(stop)
}
</script>

<template>
  <a-flex vertical gap="large">
    <a-card size="small" title="当前时间">
      <a-row :gutter="[16, 12]">
        <a-col :xs="24" :sm="12" :md="8">
          <a-statistic title="Unix 秒" :value="Math.floor(now / 1000)" />
        </a-col>
        <a-col :xs="24" :sm="12" :md="8">
          <a-statistic title="Unix 毫秒" :value="now" />
        </a-col>
        <a-col :xs="24" :sm="24" :md="8">
          <a-statistic
            title="本地时间"
            :value="timeZoneOf(now, 'local')"
            :value-style="{ fontSize: '18px' }"
          />
        </a-col>
      </a-row>
      <div class="tip-font">
        Tip：
        <ActionLink label="取当前时间戳" @click="useNowAsStamp">取当前时间戳</ActionLink>
        ，或改下面的时区看同一瞬间在各地的读法
      </div>
    </a-card>

    <a-card size="small" title="时区">
      <a-flex gap="small" align="center" wrap="wrap">
        <a-select
          v-model:value="zone"
          size="small"
          style="min-width: 160px"
          :options="ZONE_PRESETS"
        />
        <a-input
          v-model:value="customZone"
          size="small"
          style="min-width: 220px"
          placeholder="自定义 IANA 时区，如 Asia/Hong_Kong"
          allowClear
        />
        <span class="tip-font">当前生效：{{ activeZone }}</span>
      </a-flex>
    </a-card>

    <a-card size="small" title="时间戳 / 日期串 → 各读法">
      <a-input
        v-model:value="stampInput"
        placeholder="1735689600、1735689600000 或 2025-01-01 08:00:00"
        allowClear
      />
      <a-table
        v-if="stampRows.length"
        class="ts-table"
        size="small"
        :pagination="false"
        :data-source="stampRows"
        :columns="[
          { title: '项', dataIndex: 'label', width: 120 },
          { title: '值', dataIndex: 'value' }
        ]"
        row-key="label"
      >
        <template #bodyCell="{ column, record }">
          <a-space v-if="column.dataIndex === 'value'" :size="4">
            <span>{{ record.value }}</span>
            <ActionLink label="复制" @click="copy(record.value)">复制</ActionLink>
          </a-space>
        </template>
      </a-table>
      <a-alert
        v-else
        type="warning"
        show-icon
        message="无法识别的输入，试试纯数字时间戳或 ISO 日期"
      />
    </a-card>

    <a-card size="small" title="日期 → 时间戳">
      <a-flex gap="small" align="center" wrap="wrap">
        <a-date-picker
          v-model:value="dateText"
          :value-format="DATE_FORMAT"
          show-time
          size="small"
          style="min-width: 240px"
        />
        <span class="tip-font"
        >秒 {{ dateMillis === null ? '-' : Math.floor(dateMillis / 1000) }}</span
        >
        <span class="tip-font">毫秒 {{ dateMillis ?? '-' }}</span>
        <ActionLink v-if="dateMillis !== null" label="复制毫秒" @click="copy(String(dateMillis))">
          复制毫秒
        </ActionLink>
      </a-flex>
      <div class="tip-font">选择器按浏览器本地时区取值，需要其它时区请先在系统里切时区</div>
    </a-card>

    <a-card size="small" title="时长差">
      <a-flex gap="small" align="center" wrap="wrap">
        <a-date-picker
          v-model:value="durationFromText"
          :value-format="DATE_FORMAT"
          show-time
          size="small"
          style="min-width: 240px"
        />
        <span>→</span>
        <a-date-picker
          v-model:value="durationToText"
          :value-format="DATE_FORMAT"
          show-time
          size="small"
          style="min-width: 240px"
        />
      </a-flex>
      <div v-if="durationText" class="duration-text">{{ durationText }}</div>
    </a-card>

    <a-card size="small" title="批量转换（每行一个）">
      <div class="tip-font">
        Tip：
        <ActionLink label="粘贴一列时间戳" @click="pasteBatch">粘贴一列时间戳</ActionLink>
        ，秒、毫秒、日期串可混着放
      </div>
      <a-textarea
        v-model:value="batchInput"
        :auto-size="{ minRows: 4, maxRows: 12 }"
        placeholder="1735689600&#10;1735689600000&#10;2025-01-01 08:00:00"
        allowClear
      />
      <a-table
        v-if="batchRows.length"
        class="ts-table"
        size="small"
        :pagination="{ pageSize: 20, hideOnSinglePage: true }"
        :data-source="batchRows"
        :columns="batchColumns"
        row-key="raw"
        :scroll="{ x: 'max-content' }"
      >
        <template #bodyCell="{ column, record }">
          <span v-if="record.error && column.dataIndex === 'raw'" class="ts-error">{{
              record.raw
            }}</span>
        </template>
      </a-table>
    </a-card>
  </a-flex>
</template>

<style scoped>
.ts-table {
  margin-top: 12px;
}

.duration-text {
  margin-top: 10px;
  font-family: 'SFMono-Regular', Consolas, monospace;
}

.ts-error {
  color: var(--af-danger);
}
</style>
