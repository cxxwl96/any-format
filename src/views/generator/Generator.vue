<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import { useLocalCache } from '@/utils/CacheData'
import { useClipboard } from '@/utils/Clipboard'
import {
  CHAR_CLASS,
  UUID_STYLES,
  formatUuid,
  humanizeSeconds,
  randomBytesBase64,
  randomBytesHex,
  randomInts,
  randomStrings,
  strengthOf,
  uuid,
  type CharClass,
  type StringOptions,
  type UuidStyle
} from './random.ts'

const UUID_STYLE_LABEL: Record<UuidStyle, string> = {
  hyphen: '标准 8-4-4-4-12',
  plain: '去连字符',
  upper: '大写去连字符',
  urn: 'urn:uuid:',
  braces: '{大写}'
}
const CLASS_LABEL: Record<CharClass, string> = {
  lower: '小写 a-z',
  upper: '大写 A-Z',
  digit: '数字 0-9',
  symbol: '符号'
}

// 口令输入框与生成结果都不落盘，只存参数，避免把真实密码写进 localStorage
const cache = useLocalCache('Generator')
const settings = reactive({
  uuidCount: 8,
  uuidStyle: 'hyphen' as UuidStyle,
  length: 20,
  count: 8,
  classes: ['lower', 'upper', 'digit'] as CharClass[],
  custom: '',
  dropAmbiguous: true,
  requireEach: true,
  intMin: 1,
  intMax: 100,
  intCount: 10,
  intUnique: false,
  byteSize: 16,
  byteEnc: 'hex' as 'hex' | 'base64'
})
Object.assign(settings, cache.load() || {})
watch(settings, (value) => cache.cache(value), { deep: true })

const stringOptions = computed<StringOptions>(() => ({
  length: settings.length,
  count: settings.count,
  classes: settings.classes,
  custom: settings.custom,
  dropAmbiguous: settings.dropAmbiguous,
  requireEach: settings.requireEach,
  separator: '\n'
}))

const uuidList = ref<string[]>([])
const strList = ref<string[]>([])
const intList = ref<number[]>([])
const byteText = ref('')
const password = ref('')

const genUuid = () => {
  uuidList.value = Array.from({ length: settings.uuidCount }, () =>
    formatUuid(uuid(), settings.uuidStyle)
  )
}
const genString = () => {
  const result = randomStrings(stringOptions.value)
  if (!result.length) {
    message.warning('字符集为空或长度不足以容纳所选类别')
    strList.value = []
    return
  }
  strList.value = result
  password.value = result[0]
}
const genInt = () => {
  intList.value = randomInts(
    settings.intMin,
    settings.intMax,
    settings.intCount,
    settings.intUnique
  )
}
const genBytes = () => {
  byteText.value =
    settings.byteEnc === 'hex'
      ? randomBytesHex(settings.byteSize)
      : randomBytesBase64(settings.byteSize)
}
const regenerateAll = () => {
  genUuid()
  genString()
  genInt()
  genBytes()
}
onMounted(regenerateAll)

const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
const copyAll = (list: string[]) => copy(list.join('\n'))
const pasteToPassword = () => useClipboard().pasteTextTo((value) => (password.value = value))

const strength = computed(() => strengthOf(password.value, stringOptions.value))
const strengthColor = computed(() =>
  strength.value.entropy >= 75
    ? 'var(--af-success)'
    : strength.value.entropy >= 50
      ? 'var(--af-warning)'
      : 'var(--af-danger)'
)
const poolHint = computed(() => {
  const pool = settings.classes.reduce((size, name) => size + CHAR_CLASS[name].length, 0)
  const extra = settings.custom ? settings.custom.length : 0
  return `字符集约 ${pool + extra} 个${settings.dropAmbiguous ? '（已剔除易混字符）' : ''}`
})
</script>

<template>
  <div class="content-center">
    <a-tabs size="small">
      <a-tab-pane key="uuid" tab="UUID">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-input-number
            v-model:value="settings.uuidCount"
            size="small"
            :min="1"
            :max="500"
            style="width: 110px"
          />
          <a-select
            v-model:value="settings.uuidStyle"
            size="small"
            :options="UUID_STYLES.map((v) => ({ value: v, label: UUID_STYLE_LABEL[v] }))"
            style="min-width: 170px"
          />
          <a-button size="small" type="primary" @click="genUuid">重新生成</a-button>
          <a-button size="small" @click="copyAll(uuidList)">复制全部</a-button>
        </a-flex>
        <div class="result-list">
          <div v-for="(item, index) in uuidList" :key="index" class="result-row">
            <span class="result-index">{{ index + 1 }}</span>
            <span class="result-value">{{ item }}</span>
            <ActionLink :label="`复制第 ${index + 1} 个 UUID`" @click="copy(item)">复制</ActionLink>
          </div>
        </div>
        <div class="tip-font">
          来源：crypto.randomUUID（浏览器 CSPRNG），不支持时按 RFC 4122 用随机字节兜底拼装
        </div>
      </a-tab-pane>

      <a-tab-pane key="string" tab="随机串 / 口令">
        <a-row :gutter="[10, 10]">
          <a-col :xs="12" :md="6">
            <a-input-number
              v-model:value="settings.length"
              size="small"
              :min="1"
              :max="256"
              style="width: 100%"
              placeholder="长度"
            />
          </a-col>
          <a-col :xs="12" :md="6">
            <a-input-number
              v-model:value="settings.count"
              size="small"
              :min="1"
              :max="500"
              style="width: 100%"
              placeholder="数量"
            />
          </a-col>
          <a-col :xs="24" :md="12">
            <a-input
              v-model:value="settings.custom"
              size="small"
              placeholder="追加自定义字符（可留空）"
            />
          </a-col>
        </a-row>
        <a-flex gap="small" align="center" wrap="wrap" style="margin-top: 10px">
          <a-checkbox-group
            v-model:value="settings.classes"
            :options="
              (Object.keys(CHAR_CLASS) as CharClass[]).map((v) => ({
                value: v,
                label: CLASS_LABEL[v]
              }))
            "
          />
        </a-flex>
        <a-flex gap="small" align="center" wrap="wrap" style="margin-top: 4px">
          <a-checkbox v-model:checked="settings.dropAmbiguous">剔除易混字符（0O1lI 等）</a-checkbox>
          <a-checkbox v-model:checked="settings.requireEach">每类至少一个</a-checkbox>
          <a-button size="small" type="primary" @click="genString">生成</a-button>
          <a-button size="small" @click="copyAll(strList)">复制全部</a-button>
        </a-flex>
        <div class="result-list">
          <div v-for="(item, index) in strList" :key="index" class="result-row">
            <span class="result-index">{{ index + 1 }}</span>
            <span class="result-value">{{ item }}</span>
            <ActionLink :label="`复制第 ${index + 1} 个随机串`" @click="copy(item)"
            >复制</ActionLink
            >
          </div>
        </div>
        <a-divider style="margin: 12px 0" />
        <div class="tip-font">口令强度（只按字符集和长度估算爆破量级，不检测字典）</div>
        <a-input
          v-model:value="password"
          size="small"
          placeholder="粘贴或输入要评估的口令"
          style="margin-top: 6px"
        >
          <template #addonAfter>
            <ActionLink label="粘贴口令" @click="pasteToPassword">粘贴</ActionLink>
          </template>
        </a-input>
        <a-progress
          :percent="strength.percent"
          :stroke-color="strengthColor"
          :show-info="false"
          size="small"
          style="margin-top: 8px"
        />
        <a-flex gap="middle" wrap="wrap" class="tip-font" style="margin-top: 4px">
          <span
          >等级：<b :style="{ color: strengthColor }">{{
              password ? strength.level : '待输入'
            }}</b></span
          >
          <span>熵：{{ password ? `${strength.entropy.toFixed(1)} bit` : '-' }}</span>
          <span
          >暴力破解（1e11 次/秒）：{{ password ? humanizeSeconds(strength.seconds) : '-' }}</span
          >
          <span>{{ poolHint }}</span>
        </a-flex>
      </a-tab-pane>

      <a-tab-pane key="int" tab="随机数">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-input-number
            v-model:value="settings.intMin"
            size="small"
            style="width: 120px"
            placeholder="最小值"
          />
          <span class="tip-font">~</span>
          <a-input-number
            v-model:value="settings.intMax"
            size="small"
            style="width: 120px"
            placeholder="最大值"
          />
          <a-input-number
            v-model:value="settings.intCount"
            size="small"
            :min="1"
            :max="1000"
            style="width: 110px"
          />
          <a-checkbox v-model:checked="settings.intUnique">不重复</a-checkbox>
          <a-button size="small" type="primary" @click="genInt">生成</a-button>
          <a-button size="small" @click="copyAll(intList.map(String))">复制全部</a-button>
        </a-flex>
        <div class="tip-font" style="margin-top: 6px">
          区间整数，拒绝采样保证均匀；勾选不重复时最多产出「区间长度」个
        </div>
        <a-flex gap="small" wrap="wrap" style="margin-top: 10px">
          <a-tag v-for="(item, index) in intList" :key="index" :bordered="false">{{ item }}</a-tag>
        </a-flex>
        <a-divider style="margin: 12px 0" />
        <a-flex gap="small" align="center" wrap="wrap">
          <span class="tip-font">随机字节</span>
          <a-input-number
            v-model:value="settings.byteSize"
            size="small"
            :min="1"
            :max="4096"
            style="width: 110px"
          />
          <a-segmented
            v-model:value="settings.byteEnc"
            :options="[
              { value: 'hex', label: 'Hex' },
              { value: 'base64', label: 'Base64' }
            ]"
            size="small"
          />
          <a-button size="small" @click="genBytes">重新生成</a-button>
          <a-button size="small" type="primary" @click="copy(byteText)">复制</a-button>
        </a-flex>
        <a-textarea
          :value="byteText"
          :auto-size="{ minRows: 2, maxRows: 6 }"
          readonly
          style="margin-top: 8px"
        />
        <div class="tip-font">
          {{
            settings.byteEnc === 'hex'
              ? `${settings.byteSize} 字节 → ${settings.byteSize * 2} 个十六进制字符`
              : `${settings.byteSize} 字节 → Base64`
          }}，适合做盐、nonce
        </div>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<style scoped>
.result-list {
  margin-top: 12px;
  border: 1px solid var(--af-border);
  border-radius: 8px;
  overflow: hidden;
}

.result-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--af-divider);
}

.result-row:last-child {
  border-bottom: none;
}

.result-row:hover {
  background-color: var(--af-fill-weak);
}

.result-index {
  color: var(--af-text-secondary);
  font-size: 12px;
  min-width: 28px;
}

.result-value {
  flex: 1;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 13px;
  word-break: break-all;
}
</style>
