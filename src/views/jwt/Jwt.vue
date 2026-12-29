<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Base64 } from 'js-base64'
import CryptoJS from 'crypto-js'
import moment from 'moment'
import { message } from 'ant-design-vue'
import { useClipboard } from '@/utils/Clipboard'
import ActionLink from '@/components/ActionLink.vue'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'

const KNOWN_CLAIMS: Record<string, string> = {
  iss: '签发者',
  sub: '主题',
  aud: '接收方',
  exp: '过期时间',
  nbf: '生效时间',
  iat: '签发时间',
  jti: '唯一标识',
  scope: '授权范围',
  email: '邮箱',
  name: '名称'
}
const HS_ALG: Record<string, (msg: string, key: CryptoJS.lib.WordArray) => CryptoJS.lib.WordArray> =
  {
    HS256: CryptoJS.HmacSHA256,
    HS384: CryptoJS.HmacSHA384,
    HS512: CryptoJS.HmacSHA512
  }

const token = ref('')
const secret = ref('')
const now = ref(Date.now())
const humanize = (ms: number) => {
  const abs = Math.abs(ms)
  if (abs < 60000) return `${Math.round(abs / 1000)} 秒`
  if (abs < 3600000) return `${Math.floor(abs / 60000)} 分 ${Math.round((abs % 60000) / 1000)} 秒`
  if (abs < 86400000)
    return `${Math.floor(abs / 3600000)} 小时 ${Math.round((abs % 3600000) / 60000)} 分`
  return `${Math.floor(abs / 86400000)} 天 ${Math.round((abs % 86400000) / 3600000)} 小时`
}
let timer = 0
onMounted(() => {
  timer = window.setInterval(() => (now.value = Date.now()), 1000)
})
onBeforeUnmount(() => window.clearInterval(timer))

const base64Url = (word: CryptoJS.lib.WordArray) =>
  CryptoJS.enc.Base64.stringify(word).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const parseSegment = (segment: string) => {
  try {
    return JSON.parse(Base64.decode(segment)) as Record<string, unknown>
  } catch {
    return null
  }
}

const parts = computed(() => token.value.trim().split('.'))
const header = computed(() => (parts.value.length >= 2 ? parseSegment(parts.value[0]) : null))
const payload = computed(() => (parts.value.length >= 2 ? parseSegment(parts.value[1]) : null))
const signature = computed(() => (parts.value.length >= 3 ? parts.value[2] : ''))
const formatError = computed(() => {
  const text = token.value.trim()
  if (!text) {
    return ''
  }
  if (parts.value.length < 3) {
    return 'JWT 应为 header.payload.signature 三段'
  }
  if (!header.value) {
    return 'header 不是合法 JSON'
  }
  if (!payload.value) {
    return 'payload 不是合法 JSON'
  }
  return ''
})

const claimRows = computed(() => {
  if (!payload.value) {
    return []
  }
  return Object.entries(payload.value).map(([key, value]) => {
    const timeLike = typeof value === 'number' && ['exp', 'iat', 'nbf'].includes(key)
    return {
      key,
      value: typeof value === 'string' ? value : JSON.stringify(value),
      note: KNOWN_CLAIMS[key] || '',
      time: timeLike ? moment((value as number) * 1000).format('YYYY-MM-DD HH:mm:ss') : ''
    }
  })
})

const expState = computed(() => {
  if (!payload.value) {
    return null
  }
  const exp = payload.value.exp
  if (typeof exp !== 'number') {
    return { color: 'default', text: '无过期时间（token 里不含 exp）', remain: '' }
  }
  const remainMs = exp * 1000 - now.value
  // moment.duration().humanize() 只有英文（zh-cn 语言包在 Vite 预打包里挂在它自己的私有实例上），中文自己拼
  const remain = humanize(remainMs)
  if (remainMs < 0) {
    return { color: 'error', text: '已过期', remain: `${remain}前` }
  }
  return { color: 'success', text: '未过期', remain: `剩余 ${remain}` }
})

const verifyState = computed(() => {
  const alg = String(header.value?.alg || '')
  if (!payload.value) {
    return null
  }
  if (!secret.value) {
    return {
      status: 'idle' as const,
      text:
        alg === 'none' ? '该 token 声明为 alg=none，无签名' : '填入密钥可校验 HS256/384/512 签名'
    }
  }
  const hmac = HS_ALG[alg]
  if (!hmac) {
    return {
      status: 'skip' as const,
      text: `${alg || '未知算法'} 需要公钥，浏览器端只支持 HMAC 系列校验`
    }
  }
  const signed = `${parts.value[0]}.${parts.value[1]}`
  const expect = base64Url(hmac(signed, CryptoJS.enc.Utf8.parse(secret.value)))
  return expect === signature.value
    ? { status: 'pass' as const, text: '签名一致' }
    : { status: 'fail' as const, text: '签名不一致，token 可能被篡改或密钥不对' }
})

const buildSample = () => {
  const head = base64Url(CryptoJS.enc.Utf8.parse(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = base64Url(
    CryptoJS.enc.Utf8.parse(
      JSON.stringify({
        sub: '1234567890',
        name: 'Any Format',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600
      })
    )
  )
  const sig = base64Url(
    CryptoJS.HmacSHA256(`${head}.${body}`, CryptoJS.enc.Utf8.parse('any-format-secret'))
  )
  token.value = `${head}.${body}.${sig}`
  secret.value = 'any-format-secret'
  message.success('已填入本地构造的示例 token')
}
const copyPayload = () => {
  if (!payload.value) {
    message.info('没有 payload')
    return
  }
  useClipboard().copyText(JSON.stringify(payload.value, null, 2))
}
const pasteToken = () => useClipboard().pasteTextTo((value) => (token.value = value))
</script>

<template>
  <div class="content-center">
    <div class="tip-font">
      Tip：
      <ActionLink label="粘贴 token" @click="pasteToken">粘贴 token</ActionLink>
      或
      <ActionLink label="填入示例" @click="buildSample">填入示例</ActionLink>
      ，全部解析都在浏览器本地完成，token 不会出机器
    </div>
    <a-divider class="divider-border-none divider-10" />
    <a-row :gutter="20">
      <a-col :xs="24" :md="10">
        <a-textarea
          v-model:value="token"
          :auto-size="{ minRows: 8, maxRows: 20 }"
          allowClear
          placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature"
        />
        <a-input
          v-model:value="secret"
          size="small"
          placeholder="HMAC 密钥（可选，用于校验签名）"
          allowClear
          style="margin-top: 10px"
        />
        <a-flex v-if="verifyState" gap="small" align="center" style="margin-top: 8px">
          <span class="tip-font">签名</span>
          <a-tag
            :color="
              verifyState.status === 'pass'
                ? 'green'
                : verifyState.status === 'fail'
                  ? 'red'
                  : 'default'
            "
          >
            {{ verifyState.text }}
          </a-tag>
        </a-flex>
      </a-col>
      <a-col :xs="24" :md="14">
        <a-alert v-if="formatError" type="error" show-icon :message="formatError" />
        <template v-else-if="payload">
          <a-flex gap="small" align="center" wrap="wrap" class="jwt-head">
            <a-tag color="blue">alg: {{ header?.alg ?? '未知' }}</a-tag>
            <a-tag v-if="header?.typ">typ: {{ header.typ }}</a-tag>
            <a-tag v-if="header?.kid">kid: {{ header.kid }}</a-tag>
            <a-tag v-if="expState" :color="expState.color">{{ expState.text }}</a-tag>
            <a-tag v-if="expState?.remain">{{ expState.remain }}</a-tag>
          </a-flex>
          <a-table
            size="small"
            :pagination="false"
            row-key="key"
            :data-source="claimRows"
            :columns="[
              { title: 'Claim', dataIndex: 'key', width: 120 },
              { title: '值', dataIndex: 'value' },
              { title: '说明', dataIndex: 'note', width: 90 },
              { title: '时间', dataIndex: 'time', width: 170 }
            ]"
            :scroll="{ x: 'max-content' }"
          >
            <template #bodyCell="{ column, record }">
              <a-space v-if="column.dataIndex === 'value'" :size="4">
                <span class="jwt-value">{{ record.value }}</span>
                <ActionLink label="复制" @click="useClipboard().copyText(record.value)"
                >复制</ActionLink
                >
              </a-space>
            </template>
          </a-table>
          <div class="jwt-json">
            <div class="tip-font">header</div>
            <pre>{{ JSON.stringify(header, null, 2) }}</pre>
            <div class="tip-font">payload</div>
            <pre>{{ JSON.stringify(payload, null, 2) }}</pre>
          </div>
        </template>
        <a-empty v-else description="等待解析" />
      </a-col>
    </a-row>
    <AffixButtonGroup>
      <a-button type="primary" size="small" :disabled="!payload" @click="copyPayload">
        复制 payload
      </a-button>
      <a-button
        size="small"
        :disabled="!payload"
        @click="useClipboard().copyText(JSON.stringify(header, null, 2))"
      >
        复制 header
      </a-button>
      <a-button size="small" @click="token = ''">清空</a-button>
    </AffixButtonGroup>
  </div>
</template>

<style scoped>
.jwt-head {
  margin-bottom: 8px;
}

.jwt-value {
  word-break: break-all;
}

.jwt-json pre {
  margin: 4px 0 12px;
  padding: 8px 10px;
  border: 1px solid var(--af-border);
  border-radius: 6px;
  background-color: var(--af-fill-weak);
  overflow: auto;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
}
</style>
