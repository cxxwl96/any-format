<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import JsBarcode from 'jsbarcode'
// 包的 browser 入口是全局脚本，ESM 入口才导出解码器。
import QrCode from 'qrcode-decoder/dist/index.esm.js'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'
import { handleReadDragFileEvent } from '@/utils/Event'
import ActionLink from '@/components/ActionLink.vue'
import { isDark } from '@/views/setting/appSetting'

const qrCodeRef = ref()
const barcodeRef = ref<SVGSVGElement | null>(null)

const pageData = ref({
  data: '',
  segmentedData: ['L', 'M', 'Q', 'H'],
  level: 'M' as 'L' | 'M' | 'Q' | 'H',
  showIcon: true,
  dragging: false,
  img: ''
})

// 条形码只做常用的一维码，CODEBAR/pharma 这类冷门格式不铺
const BARCODE_FORMATS = [
  'CODE128',
  'CODE128A',
  'CODE128B',
  'CODE128C',
  'CODE39',
  'EAN13',
  'EAN8',
  'UPC',
  'ITF',
  'MSI'
]
const NUMERIC_FORMATS = ['EAN13', 'EAN8', 'UPC', 'ITF', 'MSI']
const BARCODE_FORMAT_OPTIONS = BARCODE_FORMATS.map((format) => ({ label: format, value: format }))

const barcodeCache = useLocalCache('QrCode.barcode')
const barcode = ref({
  format: 'CODE128',
  width: 2,
  height: 100,
  displayValue: true,
  textMargin: 2,
  ...(barcodeCache.load() || {})
})
watch(barcode, (value) => barcodeCache.cache(value), { deep: true })

const kind = ref<'qr' | 'barcode'>('qr')
const kindOptions = [
  { label: '二维码', value: 'qr' },
  { label: '条形码', value: 'barcode' }
]
// 左右两栏固定：左边输入框（文本态）或模板表单，右边始终是二维码/条码

// ---- 内容模板：WiFi/邮件/短信/vCard 按各自协议拼串，一键填回输入框走正常出码 ----
type TemplateKind = 'text' | 'wifi' | 'mail' | 'sms' | 'vcard'
const TEMPLATE_OPTIONS: { label: string; value: TemplateKind }[] = [
  { label: '文本', value: 'text' },
  { label: 'WiFi', value: 'wifi' },
  { label: '邮件', value: 'mail' },
  { label: '短信', value: 'sms' },
  { label: '名片', value: 'vcard' }
]
const templateCache = useLocalCache('QrCode.template')
const tpl = ref({
  kind: 'text' as TemplateKind,
  wifi: { auth: 'WPA' as 'WPA' | 'WEP' | 'nopass', ssid: '', password: '', hidden: false },
  mail: { to: '', subject: '', body: '' },
  sms: { phone: '', body: '' },
  vcard: {
    lastName: '',
    firstName: '',
    org: '',
    title: '',
    phone: '',
    workPhone: '',
    email: '',
    url: '',
    address: '',
    note: ''
  }
})
{
  // 缓存按字段合并：以后加字段时旧缓存不会把新字段抹成 undefined
  const saved = templateCache.load() as Partial<typeof tpl.value> | null
  if (saved) {
    tpl.value = {
      ...tpl.value,
      ...saved,
      wifi: { ...tpl.value.wifi, ...saved.wifi },
      mail: { ...tpl.value.mail, ...saved.mail },
      sms: { ...tpl.value.sms, ...saved.sms },
      vcard: { ...tpl.value.vcard, ...saved.vcard }
    }
  }
}
watch(tpl, (value) => templateCache.cache(value), { deep: true })

// WiFi 协议里 ; , : " 是分隔符，值里出现要转义
const escapeWifi = (value: string) => value.replace(/([\\;,:"])/g, '\\$1')
// vCard 值里的 ; , \ 和换行都要转义
const escapeVcard = (value: string) => value.replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n')

const payload = computed(() => {
  switch (tpl.value.kind) {
    case 'wifi': {
      const { auth, ssid, password, hidden } = tpl.value.wifi
      if (!ssid) {
        return ''
      }
      const parts = [`T:${auth}`, `S:${escapeWifi(ssid)}`]
      if (auth !== 'nopass' && password) {
        parts.push(`P:${escapeWifi(password)}`)
      }
      if (hidden) {
        parts.push('H:true')
      }
      return `WIFI:${parts.join(';')};;`
    }
    case 'mail': {
      const { to, subject, body } = tpl.value.mail
      if (!to) {
        return ''
      }
      const query: string[] = []
      if (subject) {
        query.push(`subject=${encodeURIComponent(subject)}`)
      }
      if (body) {
        query.push(`body=${encodeURIComponent(body)}`)
      }
      return `mailto:${to}${query.length ? `?${query.join('&')}` : ''}`
    }
    case 'sms': {
      const { phone, body } = tpl.value.sms
      return phone ? `SMSTO:${phone}:${body}` : ''
    }
    case 'vcard': {
      const card = tpl.value.vcard
      const name = `${card.lastName}${card.firstName}`.trim()
      if (!name && !card.phone) {
        return ''
      }
      const lines = ['BEGIN:VCARD', 'VERSION:3.0']
      if (name) {
        lines.push(`N:${escapeVcard(card.lastName)};${escapeVcard(card.firstName)};;;`)
        lines.push(`FN:${escapeVcard(name)}`)
      }
      if (card.org) {
        lines.push(`ORG:${escapeVcard(card.org)}`)
      }
      if (card.title) {
        lines.push(`TITLE:${escapeVcard(card.title)}`)
      }
      if (card.phone) {
        lines.push(`TEL;TYPE=CELL:${card.phone}`)
      }
      if (card.workPhone) {
        lines.push(`TEL;TYPE=WORK:${card.workPhone}`)
      }
      if (card.email) {
        lines.push(`EMAIL:${card.email}`)
      }
      if (card.url) {
        lines.push(`URL:${card.url}`)
      }
      if (card.address) {
        lines.push(`ADR;TYPE=HOME:;;${escapeVcard(card.address)}`)
      }
      if (card.note) {
        lines.push(`NOTE:${escapeVcard(card.note)}`)
      }
      lines.push('END:VCARD')
      return lines.join('\n')
    }
    default:
      return ''
  }
})

// 表单驱动出码：模板态下 payload 就是码内容，改表单即时生效，不需要按钮搬运
watch(
  payload,
  (value) => {
    if (tpl.value.kind !== 'text') {
      pageData.value.data = value
      pageData.value.img = ''
    }
  },
  { immediate: true }
)
const barcodeError = ref('')
const numericOnly = computed(() => NUMERIC_FORMATS.includes(barcode.value.format))

const drawBarcode = () => {
  if (kind.value !== 'barcode' || !barcodeRef.value) {
    return
  }
  const value = pageData.value.data
  if (!value) {
    barcodeError.value = ''
    barcodeRef.value.replaceChildren()
    return
  }
  if (numericOnly.value && !/^\d+$/.test(value)) {
    barcodeError.value = `${barcode.value.format} 只接受数字`
    barcodeRef.value.replaceChildren()
    return
  }
  try {
    JsBarcode(barcodeRef.value, value, {
      format: barcode.value.format,
      width: barcode.value.width,
      height: barcode.value.height,
      displayValue: barcode.value.displayValue,
      textMargin: barcode.value.textMargin,
      // 条码靠黑白对比被扫描，暗色主题下也必须保持黑条白底
      lineColor: '#000000',
      background: '#ffffff',
      font: 'monospace',
      margin: 10
    })
    barcodeError.value = ''
  } catch (e) {
    barcodeError.value = (e as Error).message || '条码生成失败'
    barcodeRef.value.replaceChildren()
  }
}
// 条码渲染目标是 v-if 里的 svg，必须等 DOM 更新完再画，否则切到条形码那一轮 ref 还是 null
watch([kind, barcode], drawBarcode, { deep: true, flush: 'post' })
watch(() => pageData.value.data, drawBarcode, { flush: 'post' })
onMounted(drawBarcode)

const serializeSvg = () => {
  if (!barcodeRef.value || barcodeError.value || !pageData.value.data) {
    message.info('先生成条码')
    return ''
  }
  return new XMLSerializer().serializeToString(barcodeRef.value)
}
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.download = name
  a.href = url
  a.click()
  URL.revokeObjectURL(url)
}
const downloadSvg = () => {
  const svg = serializeSvg()
  if (svg) {
    saveBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'barcode.svg')
  }
}
const downloadPng = () => {
  const svg = serializeSvg()
  if (!svg) {
    return
  }
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth * 2
    canvas.height = img.naturalHeight * 2
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      message.error('当前浏览器不支持导出 PNG')
      return
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => blob && saveBlob(blob, 'barcode.png'), 'image/png')
  }
  img.onerror = () => message.error('SVG 转 PNG 失败')
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const downloadImage = async () => {
  if (!pageData.value.data) {
    message.info('先输入内容')
    return
  }
  const url = await qrCodeRef.value.toDataURL()
  const a = document.createElement('a')
  a.download = 'QRCode.png'
  a.href = url
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

// a-qrcode 只能吐位图，矢量 SVG 用 qrcode 包按同一份内容直接生成
const downloadQrSvg = async () => {
  if (!pageData.value.data) {
    message.info('先输入内容')
    return
  }
  try {
    const QR = (await import('qrcode')).default
    const svg = await QR.toString(pageData.value.data, {
      type: 'svg',
      errorCorrectionLevel: pageData.value.level,
      margin: 2,
      color: { dark: '#000000', light: '#ffffff' }
    })
    saveBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'qrcode.svg')
  } catch {
    message.error('二维码 SVG 生成失败')
  }
}

// 粘贴事件：直接读取事件里的剪贴板数据，纯文本粘贴时不打扰
const handlePaste = (e: ClipboardEvent) => {
  const imageItem = Array.from(e.clipboardData?.items || []).find((item) =>
    item.type.startsWith('image/')
  )
  const file = imageItem?.getAsFile()
  if (!file) {
    return
  }
  e.preventDefault()
  const reader = new FileReader()
  reader.onload = () => {
    pageData.value.img = reader.result as string
    decodeQR(null, pageData.value.img)
  }
  reader.onerror = () => message.error('剪贴板图片读取失败')
  reader.readAsDataURL(file)
}

// 点击“粘贴二维码图片”
const handlePasteImage = async () => {
  try {
    const img = await useClipboard().pasteImage()
    pageData.value.img = img
    decodeQR(null, img)
  } catch (e) {
    // 失败原因已在 pasteImage 内提示
  }
}

const decodeQR = (file: File | null, img: string | null) => {
  let url: string = ''
  let isObjectUrl = false
  if (file) {
    url = window.URL.createObjectURL(file) || window.webkitURL.createObjectURL(file)
    isObjectUrl = true
  } else if (img) {
    url = img
  }
  new QrCode()
    .decodeFromImage(url)
    .then((res) => {
      if (res?.data) {
        message.success('识别成功')
        pageData.value.data = res.data
      } else {
        message.error('未识别到二维码')
        pageData.value.data = ''
      }
    })
    .catch(() => {
      message.error('二维码解析失败，请确认图片内容')
    })
    .finally(() => {
      if (isObjectUrl) {
        window.URL.revokeObjectURL(url)
      }
    })
}

// 拖拽文件
const handleDragFile = (event: DragEvent) => {
  const file = event.dataTransfer?.files[0]
  if (file && file.type.startsWith('image')) {
    decodeQR(file, null)
  } else {
    handleReadDragFileEvent(event, (value) => {
      const text = value as string
      if (text.length >= 26799) {
        message.error('数据太大了')
      } else {
        pageData.value.data = text
      }
    })
  }
  pageData.value.dragging = false
}
</script>

<template>
  <div class="content-center">
    <div class="tip-font">
      Tip：在此处
      <ActionLink @click="useClipboard().pasteTextTo((value) => (pageData.data = value))"
      >粘贴文本</ActionLink
      >、<ActionLink @click="handlePasteImage">粘贴二维码图片</ActionLink
    >、拖拽文本文件、拖拽二维码图片 进行<span class="tip-highlight">解析</span>或<span
      class="tip-highlight"
    >生成</span
    >二维码；切到条形码可用同一份文本生成一维码
    </div>
    <a-divider class="divider-border-none divider-10" />
    <a-flex align="center" gap="small" style="margin-bottom: 12px" wrap="wrap">
      <a-segmented v-model:value="kind" :options="kindOptions" />
      <a-segmented v-model:value="tpl.kind" :options="TEMPLATE_OPTIONS" />
    </a-flex>
    <a-row :gutter="[20, 20]" class="qr-row">
      <a-col flex="7" class="qr-col">
        <a-textarea
          v-if="tpl.kind === 'text'"
          v-model:value="pageData.data"
          :auto-size="{ minRows: 10, maxRows: 30 }"
          allowClear
          showCount
          placeholder="在此处 粘贴文本、粘贴二维码图片、拖拽文本文件、拖拽二维码图片 进行解析或生成二维码"
          @dragenter.prevent="pageData.dragging = true"
          @dragleave.prevent="pageData.dragging = false"
          @dragover.prevent
          @drop.prevent="handleDragFile"
          @paste="handlePaste"
          @change="pageData.img = ''"
          class="drag-zone"
          :class="{ 'drag-over': pageData.dragging }"
        />
        <div v-else class="template-card">
          <a-flex v-if="tpl.kind === 'wifi'" gap="small" align="center" wrap="wrap">
            <span class="tip-font">认证</span>
            <a-select
              v-model:value="tpl.wifi.auth"
              size="small"
              :options="[
                { label: 'WPA/WPA2', value: 'WPA' },
                { label: 'WEP', value: 'WEP' },
                { label: '无密码', value: 'nopass' }
              ]"
              style="width: 110px"
            />
            <span class="tip-font">SSID</span>
            <a-input
              v-model:value="tpl.wifi.ssid"
              size="small"
              placeholder="WiFi 名称"
              style="width: 200px"
            />
            <span class="tip-font">密码</span>
            <a-input-password
              v-model:value="tpl.wifi.password"
              size="small"
              :disabled="tpl.wifi.auth === 'nopass'"
              style="width: 180px"
              placeholder="选无密码时可留空"
            />
            <a-checkbox v-model:checked="tpl.wifi.hidden">隐藏网络</a-checkbox>
          </a-flex>
          <a-flex v-else-if="tpl.kind === 'mail'" gap="small" align="center" wrap="wrap">
            <span class="tip-font">收件人</span>
            <a-input
              v-model:value="tpl.mail.to"
              size="small"
              placeholder="name@example.com"
              style="width: 240px"
            />
            <span class="tip-font">主题</span>
            <a-input v-model:value="tpl.mail.subject" size="small" style="width: 200px" />
            <span class="tip-font">正文</span>
            <a-input v-model:value="tpl.mail.body" size="small" style="flex: 1; min-width: 200px" />
          </a-flex>
          <a-flex v-else-if="tpl.kind === 'sms'" gap="small" align="center" wrap="wrap">
            <span class="tip-font">手机号</span>
            <a-input v-model:value="tpl.sms.phone" size="small" style="width: 200px" />
            <span class="tip-font">内容</span>
            <a-input v-model:value="tpl.sms.body" size="small" style="flex: 1; min-width: 200px" />
          </a-flex>
          <div v-else-if="tpl.kind === 'vcard'" class="vcard-grid">
            <a-input v-model:value="tpl.vcard.lastName" size="small" placeholder="姓" />
            <a-input v-model:value="tpl.vcard.firstName" size="small" placeholder="名" />
            <a-input v-model:value="tpl.vcard.org" size="small" placeholder="公司" />
            <a-input v-model:value="tpl.vcard.title" size="small" placeholder="职位" />
            <a-input v-model:value="tpl.vcard.phone" size="small" placeholder="手机" />
            <a-input v-model:value="tpl.vcard.workPhone" size="small" placeholder="工作电话" />
            <a-input v-model:value="tpl.vcard.email" size="small" placeholder="邮箱" />
            <a-input v-model:value="tpl.vcard.url" size="small" placeholder="网址" />
            <a-input v-model:value="tpl.vcard.address" size="small" placeholder="地址" />
            <a-input v-model:value="tpl.vcard.note" size="small" placeholder="备注" />
          </div>
          <a-divider class="template-divider" />
          <span v-if="payload" class="mono payload">{{ payload }}</span>
        </div>
      </a-col>
      <a-col flex="5" class="qr-col">
        <a-flex v-if="pageData.img" vertical gap="middle" align="center">
          <a-image :width="200" :src="pageData.img" />
        </a-flex>
        <a-flex v-else-if="kind === 'barcode'" vertical gap="small" class="barcode-panel">
          <div class="barcode-stage">
            <!-- JsBarcode 会覆写 svg 自己的 style，v-show 得挂在外层容器上才管得住显隐；点图默认下载 PNG -->
            <div
              v-show="!barcodeError && pageData.data"
              class="barcode-holder"
              style="cursor: pointer"
              @click="downloadPng"
            >
              <svg ref="barcodeRef" role="img" aria-label="条形码" />
            </div>
            <p v-if="barcodeError" class="barcode-error">{{ barcodeError }}</p>
            <p v-else-if="!pageData.data" class="tip-font">先在左侧输入内容</p>
          </div>
          <a-tag v-if="pageData.data && !barcodeError" color="green">点击图片即可下载（PNG）</a-tag>
          <a-flex gap="small" align="center">
            <span class="tip-font">格式</span>
            <a-select
              v-model:value="barcode.format"
              size="small"
              :options="BARCODE_FORMAT_OPTIONS"
              style="width: 130px"
            />
            <span class="tip-font">文字</span>
            <a-switch v-model:checked="barcode.displayValue" size="small" />
          </a-flex>
          <a-flex gap="small" align="center">
            <span class="tip-font">线宽</span>
            <a-slider
              v-model:value="barcode.width"
              :min="1"
              :max="5"
              :step="1"
              size="small"
              style="flex: 1"
            />
            <span class="tip-font">高度</span>
            <a-slider
              v-model:value="barcode.height"
              :min="40"
              :max="300"
              :step="10"
              size="small"
              style="flex: 1"
            />
          </a-flex>
          <a-flex gap="small" align="center">
            <span class="tip-font">字距</span>
            <a-slider
              v-model:value="barcode.textMargin"
              :min="0"
              :max="10"
              size="small"
              style="flex: 1"
            />
            <a-button size="small" @click="downloadSvg">下载 SVG</a-button>
            <a-button size="small" @click="downloadPng">下载 PNG</a-button>
          </a-flex>
          <div v-if="numericOnly" class="tip-font">
            {{ barcode.format }} 只接受数字{{
              barcode.format === 'EAN13' || barcode.format === 'UPC' ? '，末位校验码会自动补齐' : ''
            }}
          </div>
        </a-flex>
        <a-flex v-else vertical gap="middle" align="center">
          <!-- 码色必须钉死：ant 的 color 默认取 token.colorText，暗色下会变白，和透明白底叠成一片雾 -->
          <a-qrcode
            ref="qrCodeRef"
            :value="pageData.data"
            :error-level="pageData.level"
            :size="200"
            @click="downloadImage"
            @keydown.enter.prevent="downloadImage"
            role="button"
            tabindex="0"
            aria-label="下载二维码图片"
            :bgColor="isDark ? '#ffffff' : 'rgba(255, 255, 255, 0.8)'"
            :color="isDark ? '#000000' : undefined"
            :icon="pageData.showIcon ? 'favicon.png' : undefined"
            style="cursor: pointer"
          />
          <a-tag color="green">点击图片即可下载</a-tag>
          <a-flex gap="small" align="center">
            <a-button size="small" @click="downloadQrSvg">下载 SVG</a-button>
            <a-button size="small" @click="downloadImage">下载 PNG</a-button>
          </a-flex>
          <a-flex gap="middle" align="center">
            <p>
              容错率：
              <a-segmented v-model:value="pageData.level" :options="pageData.segmentedData" />
            </p>
            <p>
              ICON：
              <a-switch v-model:checked="pageData.showIcon" />
            </p>
          </a-flex>
        </a-flex>
      </a-col>
    </a-row>
  </div>
</template>

<style scoped>
.tip-highlight {
  color: var(--af-primary);
}

.template-card {
  margin: 0 0 12px;
  max-width: 860px;
  padding: 10px 12px;
  border: 1px solid var(--af-border);
  border-radius: 8px;
  background-color: var(--af-fill-weak);
}

.template-divider {
  margin: 10px 0;
}

.vcard-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
}

.mono.payload {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
  color: var(--af-text-secondary);
}

.barcode-panel {
  /* 条码比二维码宽得多，整行铺开时也要给个上限，否则控件拉到一屏宽很难看 */
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
}

.barcode-stage {
  min-height: 120px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--af-border);
  background: var(--af-fill-weak);
  overflow: hidden;
}

.barcode-holder svg {
  max-width: 100%;
  height: auto;
}

.barcode-error {
  margin: 0;
  color: var(--af-danger);
}

/* 窄屏时左右两栏改上下堆叠，flex 属性是行内的，需要 !important 压过 */
@media (max-width: 767px) {
  .qr-row {
    flex-direction: column;
  }

  .qr-col {
    flex: 0 0 100% !important;
    max-width: 100%;
  }
}
</style>
