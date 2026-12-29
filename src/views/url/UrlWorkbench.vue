<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'
import {
  buildCurl,
  buildUrl,
  nestParams,
  nextParamId,
  paramsFromSearch,
  parseUrl,
  safeDecode,
  safeEncode,
  tryBase64,
  type Param
} from './url.ts'

const cache = useLocalCache('UrlWorkbench')
const settings = reactive({
  raw: 'https://example.com/api/search?q=any%20format&page=2&tag[]=vue&tag[]=tool&filter[size]=1024#results',
  method: 'GET',
  body: '',
  compressed: true,
  insecure: false
})
Object.assign(settings, cache.load() || {})
watch(settings, (value) => cache.cache(value), { deep: true })

const parsed = computed(() => parseUrl(settings.raw))
const params = ref<Param[]>([])
watch(
  parsed,
  (url) => {
    params.value = url ? paramsFromSearch(url.search) : []
  },
  { immediate: true }
)

const parts = computed(() => {
  const url = parsed.value
  if (!url) {
    return []
  }
  return [
    { label: '协议 protocol', value: url.protocol.replace(/:$/, '') },
    {
      label: '账号 userinfo',
      value: url.username ? `${url.username}${url.password ? `:${url.password}` : ''}` : ''
    },
    { label: '主机 host', value: url.host },
    { label: '域名 hostname', value: url.hostname },
    { label: '端口 port', value: url.port },
    { label: '路径 pathname', value: url.pathname },
    { label: '查询 search', value: url.search },
    { label: '片段 hash', value: url.hash },
    { label: '源 origin', value: url.origin }
  ].filter((part) => part.value)
})

const rebuilt = computed(() => (parsed.value ? buildUrl(parsed.value, params.value) : ''))
const changed = computed(() => !!rebuilt.value && rebuilt.value !== parsed.value?.href)
const nestedJson = computed(() => {
  const data = nestParams(params.value)
  return Object.keys(data).length ? JSON.stringify(data, null, 2) : ''
})
const curl = computed(() =>
  buildCurl({
    method: settings.method,
    url: rebuilt.value || settings.raw,
    headers: headers.value,
    body: settings.body,
    compressed: settings.compressed,
    insecure: settings.insecure
  })
)

const headers = ref<Param[]>([
  { id: nextParamId(), key: 'Content-Type', value: 'application/json' }
])

const addParam = () => params.value.push({ id: nextParamId(), key: '', value: '' })
const addHeader = () => headers.value.push({ id: nextParamId(), key: '', value: '' })
const removeParam = (id: number) => {
  params.value = params.value.filter((param) => param.id !== id)
}
const removeHeader = (id: number) => {
  headers.value = headers.value.filter((header) => header.id !== id)
}
const decodeParam = (param: Param) => {
  const decoded = tryBase64(param.value)
  if (!decoded) {
    message.info('这个值不是可读的 Base64')
    return
  }
  param.value = decoded
}
const applyRebuilt = () => {
  if (!changed.value) {
    message.info('重建结果与输入一致')
    return
  }
  settings.raw = rebuilt.value
}
const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
const paste = () =>
  useClipboard().pasteTextTo((value) => {
    const text = value.trim()
    if (parseUrl(text)) {
      settings.raw = text
      return
    }
    const imported = paramsFromSearch(
      text.startsWith('?') || text.includes('=') ? text : `?${text}`
    )
    if (!imported.length) {
      message.error('剪贴板里既不是链接也不是查询串')
      return
    }
    params.value = [...params.value.filter((param) => param.key), ...imported]
    message.success(`已导入 ${imported.length} 个参数`)
  })
const encodeValue = (param: Param) => {
  if (!param.value) {
    message.info('这个参数还没有值')
    return
  }
  param.value = safeEncode(param.value)
}
const decodeValue = (param: Param) => {
  const decoded = safeDecode(param.value)
  if (decoded === param.value) {
    message.info('这个值没有可解码的内容')
    return
  }
  param.value = decoded
}
const sortParams = () => {
  params.value = [...params.value].sort((a, b) => a.key.localeCompare(b.key))
}
</script>

<template>
  <div class="content-center">
    <a-card size="small" title="URL 解析" :bordered="false">
      <a-textarea
        v-model:value="settings.raw"
        :auto-size="{ minRows: 2, maxRows: 6 }"
        placeholder="粘贴完整链接，没有协议头会按 http 解析"
      />
      <a-flex gap="small" wrap="wrap" style="margin-top: 10px">
        <a-button size="small" @click="paste">从剪贴板导入</a-button>
        <a-button size="small" @click="copy(settings.raw)">复制输入</a-button>
        <a-button size="small" :disabled="!changed" @click="applyRebuilt">用重建结果替换</a-button>
      </a-flex>
      <div v-if="!parsed" class="error-tip tip-font" style="margin-top: 8px">链接无法解析</div>
      <a-descriptions
        v-else
        size="small"
        :column="{ xs: 1, sm: 2, md: 3 }"
        style="margin-top: 12px"
      >
        <a-descriptions-item v-for="part in parts" :key="part.label" :label="part.label">
          <span class="mono" @dblclick="copy(part.value)">{{ part.value }}</span>
        </a-descriptions-item>
      </a-descriptions>
      <div v-if="parsed" class="tip-font" style="margin-top: 6px">Tip：双击字段值复制</div>
    </a-card>

    <a-card size="small" title="Query 参数" :bordered="false" style="margin-top: 16px">
      <a-flex gap="small" wrap="wrap" style="margin-bottom: 8px">
        <a-button size="small" type="primary" @click="addParam">添加参数</a-button>
        <a-button size="small" @click="sortParams">按 key 排序</a-button>
        <a-button size="small" @click="copy(rebuilt)">复制重建 URL</a-button>
      </a-flex>
      <div v-for="param in params" :key="param.id" class="param-row">
        <a-input v-model:value="param.key" size="small" placeholder="key" class="param-key" />
        <div class="param-value">
          <a-input v-model:value="param.value" size="small" placeholder="value" />
          <div v-if="tryBase64(param.value)" class="tip-font">
            Base64 解出来：<span class="mono">{{ tryBase64(param.value) }}</span>
            <ActionLink label="用解码结果替换该参数值" @click="decodeParam(param)">替换</ActionLink>
          </div>
        </div>
        <a-space :size="4">
          <ActionLink label="复制参数值" @click="copy(param.value)">复制</ActionLink>
          <ActionLink label="URL 编码后填回该参数值" @click="encodeValue(param)">编码</ActionLink>
          <ActionLink label="URL 解码后填回该参数值" @click="decodeValue(param)">解码</ActionLink>
          <ActionLink label="删除该参数" @click="removeParam(param.id)">删除</ActionLink>
        </a-space>
      </div>
      <div v-if="!params.length" class="tip-font">当前链接没有查询参数</div>
      <div v-if="changed" class="tip-font" style="margin-top: 8px">
        重建结果：<span class="mono">{{ rebuilt }}</span>
      </div>
      <template v-if="nestedJson">
        <a-divider style="margin: 12px 0">数组与嵌套语法</a-divider>
        <pre class="code-block">{{ nestedJson }}</pre>
        <div class="tip-font">a[]、a[0]、a[b] 与重名 key 按方括号语法还原，仅用于查看结构</div>
      </template>
    </a-card>

    <a-card size="small" title="转 curl 命令" :bordered="false" style="margin-top: 16px">
      <a-flex gap="small" align="center" wrap="wrap">
        <a-select
          v-model:value="settings.method"
          size="small"
          :options="
            ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((v) => ({ value: v, label: v }))
          "
          style="width: 110px"
        />
        <a-checkbox v-model:checked="settings.compressed">--compressed</a-checkbox>
        <a-checkbox v-model:checked="settings.insecure">-k</a-checkbox>
        <a-button size="small" @click="addHeader">添加请求头</a-button>
      </a-flex>
      <div v-for="header in headers" :key="header.id" class="param-row">
        <a-input v-model:value="header.key" size="small" placeholder="Header" class="param-key" />
        <div class="param-value">
          <a-input v-model:value="header.value" size="small" placeholder="值" />
        </div>
        <a-space :size="4">
          <ActionLink label="删除该请求头" @click="removeHeader(header.id)">删除</ActionLink>
        </a-space>
      </div>
      <a-textarea
        v-model:value="settings.body"
        :auto-size="{ minRows: 2, maxRows: 8 }"
        placeholder="请求体（留空则不带 --data-raw）"
        style="margin-top: 8px"
      />
      <pre class="code-block" style="margin-top: 10px">{{ curl }}</pre>
      <a-flex gap="small" style="margin-top: 8px">
        <a-button size="small" type="primary" @click="copy(curl)">复制命令</a-button>
      </a-flex>
      <div class="tip-font" style="margin-top: 6px">
        Tip：这里只生成命令文本，页面不会替你发请求；要验证接口请在本机终端里执行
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

.param-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-bottom: 8px;
}

.param-key {
  width: 200px;
  flex: none;
}

.param-value {
  flex: 1;
  min-width: 0;
}

.code-block {
  margin: 10px 0 0;
  padding: 10px 12px;
  background-color: var(--af-fill-weak);
  border: 1px solid var(--af-border);
  border-radius: 8px;
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
  overflow: auto;
  max-height: 320px;
}

.error-tip {
  color: var(--af-danger);
}
</style>
