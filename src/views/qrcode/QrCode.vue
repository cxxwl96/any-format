<script setup lang="ts">
import { ref } from 'vue'
import { message } from 'ant-design-vue'
// 包的 browser 入口是全局脚本，ESM 入口才导出解码器。
import QrCode from 'qrcode-decoder/dist/index.esm.js'
import { useClipboard } from '@/utils/Clipboard'
import { handleReadDragFileEvent } from '@/utils/Event'
import ActionLink from '@/components/ActionLink.vue'
import { isDark } from '@/views/setting/appSetting'

const qrCodeRef = ref()

const pageData = ref({
  data: '',
  segmentedData: ['L', 'M', 'Q', 'H'],
  level: 'M' as 'L' | 'M' | 'Q' | 'H',
  showIcon: true,
  dragging: false,
  img: ''
})


const downloadImage = async () => {
  const url = await qrCodeRef.value.toDataURL()
  const a = document.createElement('a')
  a.download = 'QRCode.png'
  a.href = url
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

// 粘贴事件：直接读取事件里的剪贴板数据，纯文本粘贴时不打扰
const handlePaste = (e: ClipboardEvent) => {
  const imageItem = Array.from(e.clipboardData?.items || []).find(item => item.type.startsWith('image/'))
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
  new QrCode().decodeFromImage(url).then(res => {
    if (res?.data) {
      message.success('识别成功')
      pageData.value.data = res.data
    } else {
      message.error('未识别到二维码')
      pageData.value.data = ''
    }
  }).catch(() => {
    message.error('二维码解析失败，请确认图片内容')
  }).finally(() => {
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
      Tip：在此处 <ActionLink @click="useClipboard().pasteTextTo((value) => pageData.data = value)">粘贴文本</ActionLink>、<ActionLink
      @click="handlePasteImage">粘贴二维码图片</ActionLink>、拖拽文本文件、拖拽二维码图片 进行<span class="tip-highlight">解析</span>或<span
      class="tip-highlight">生成</span>二维码
    </div>
    <a-divider class="divider-border-none divider-10" />
    <a-row :gutter="20" justify="center">
      <a-col flex="7">
        <a-textarea
          v-model:value="pageData.data"
          :auto-size="{ minRows: 10, maxRows: 30 }"
          allowClear
          showCount
          placeholder="在此处 粘贴文本、粘贴二维码图片、拖拽文本文件、拖拽二维码图片 进行解析或生成二维码"
          @dragenter.prevent="pageData.dragging=true"
          @dragleave.prevent="pageData.dragging=false"
          @dragover.prevent
          @drop.prevent="handleDragFile"
          @paste="handlePaste"
          @change="pageData.img=''"
          class="drag-zone"
          :class="{'drag-over': pageData.dragging}"
        />
      </a-col>
      <a-col flex="5">
        <a-flex v-if="pageData.img" vertical gap="middle" align="center">
          <a-image :width="200" :src="pageData.img" />
        </a-flex>
        <a-flex v-else vertical gap="middle" align="center">
          <!-- 码色必须钉死：ant 的 color 默认取 token.colorText，暗色下会变白，和透明白底叠成一片雾 -->
          <a-qrcode ref="qrCodeRef" :value="pageData.data" :error-level="pageData.level" :size="200"
                    @click="downloadImage"
                    @keydown.enter.prevent="downloadImage"
                    role="button"
                    tabindex="0"
                    aria-label="下载二维码图片"
                    :bgColor="isDark ? '#ffffff' : 'rgba(255, 255, 255, 0.8)'" :color="isDark ? '#000000' : undefined"
                    :icon="pageData.showIcon? 'favicon.png' : undefined"
                    style="cursor: pointer" />
          <a-tag color="green">点击图片即可下载</a-tag>
          <a-flex gap="middle" align="center">
            <p>容错率：
              <a-segmented v-model:value="pageData.level" :options="pageData.segmentedData" />
            </p>
            <p>ICON：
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
</style>
