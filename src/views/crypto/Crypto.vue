<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { useClipboard } from '@/utils/Clipboard'
import ActionLink from '@/components/ActionLink.vue'
import { pickFile } from '@/views/comparator/fs'
import {
  CIPHERS,
  CIPHER_MODES,
  CIPHER_PADDINGS,
  FILE_HASH_LIMIT,
  HMAC_ALGOS,
  KEY_BITS,
  TEXT_HASHES,
  decryptText,
  derivePbkdf2,
  encryptText,
  hashFile,
  hashHmac,
  hashText,
  isStreamCipher,
  randomHex,
  type CipherConfig,
  type CipherMode,
  type CipherPadding,
  type HmacAlgo,
  type KeyBits,
  type OutEnc
} from '@/views/crypto/Crypto.ts'

const encOptions: { value: OutEnc; label: string }[] = [
  { value: 'hex', label: 'Hex' },
  { value: 'base64', label: 'Base64' }
]
const outEnc = ref<OutEnc>('hex')
const text = ref('')
const hashRows = computed(() =>
  text.value
    ? TEXT_HASHES.map((algo) => ({
      algo,
      value: safeCall(() => hashText(text.value, algo, outEnc.value))
    }))
    : []
)

const hmacKey = ref('')
const hmacAlgo = ref<HmacAlgo>('SHA-256')
const hmacResult = computed(() =>
  text.value && hmacKey.value
    ? safeCall(() => hashHmac(text.value, hmacKey.value, hmacAlgo.value, outEnc.value))
    : ''
)

const kdf = ref({
  password: '',
  salt: 'any-format',
  iterations: 10000,
  keyBits: 256 as KeyBits,
  algo: 'SHA-256' as HmacAlgo
})
const kdfResult = computed(() =>
  kdf.value.password
    ? safeCall(() =>
      derivePbkdf2(
        kdf.value.password,
        kdf.value.salt,
        kdf.value.iterations,
        kdf.value.keyBits,
        kdf.value.algo
      )
    )
    : ''
)

const cipher = ref<CipherConfig>({
  cipher: 'AES',
  mode: 'CBC',
  padding: 'Pkcs7',
  key: '',
  keyBits: 256,
  iv: ''
})
const plain = ref('')
const cipherText = ref('')
const cipherEnc = ref<OutEnc>('base64')
const streamCipher = computed(() => isStreamCipher(cipher.value.cipher))
const doEncrypt = () => {
  if (!plain.value || !cipher.value.key) {
    message.info('请填写明文与密钥')
    return
  }
  const result = safeCall(() => encryptText(plain.value, cipher.value, cipherEnc.value))
  if (result) {
    cipherText.value = result
  }
}
const doDecrypt = () => {
  if (!cipherText.value || !cipher.value.key) {
    message.info('请填写密文与密钥')
    return
  }
  const result = safeCall(() => decryptText(cipherText.value, cipher.value, cipherEnc.value))
  if (!result) {
    message.error('解密失败，检查密钥/IV/模式/填充是否匹配')
    return
  }
  plain.value = result
}
/** 密钥按 UTF-8 字节取长，所以随机口令要正好 keyBits/8 个字符（hex 每字节 2 字符） */
const fillRandomKey = () => {
  cipher.value.key = randomHex(cipher.value.keyBits / 16)
}
const fillRandomIv = () => {
  cipher.value.iv = randomHex(8)
}

const file = ref<{ name: string; size: number } | null>(null)
const fileDigests = ref<{ algo: string; value: string }[]>([])
const fileBusy = ref(false)
const chooseFile = async () => {
  const picked = await pickFile()
  const target = picked?.file ?? (await picked?.handle?.getFile())
  if (!picked || !target) {
    return
  }
  if (target.size > FILE_HASH_LIMIT) {
    message.error(
      `文件超过 ${Math.floor(FILE_HASH_LIMIT / 1024 / 1024)}MB，浏览器整块读进内存不安全，请分段处理`
    )
    return
  }
  fileBusy.value = true
  fileDigests.value = []
  try {
    const digests = await hashFile(target)
    file.value = { name: picked.name, size: target.size }
    fileDigests.value = Object.entries(digests).map(([algo, value]) => ({ algo, value }))
    message.success('哈希完成，全程未离开本机')
  } catch (e) {
    message.error((e as Error).message || '文件读取失败')
  } finally {
    fileBusy.value = false
  }
}
const onDropFile = async (e: DragEvent) => {
  const dropped = e.dataTransfer?.files?.[0]
  if (!dropped) {
    return
  }
  if (dropped.size > FILE_HASH_LIMIT) {
    message.error(
      `文件超过 ${Math.floor(FILE_HASH_LIMIT / 1024 / 1024)}MB，浏览器整块读进内存不安全，请分段处理`
    )
    return
  }
  fileBusy.value = true
  try {
    const digests = await hashFile(dropped)
    file.value = { name: dropped.name, size: dropped.size }
    fileDigests.value = Object.entries(digests).map(([algo, value]) => ({ algo, value }))
  } catch (e) {
    message.error((e as Error).message || '文件读取失败')
  } finally {
    fileBusy.value = false
  }
}

const copy = (value: string) => {
  if (!value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(value)
}
const pasteText = () => useClipboard().pasteTextTo((value) => (text.value = value))
const formatSize = (size: number) =>
  size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(2)} MB` : `${(size / 1024).toFixed(2)} KB`

/** 用户输入的字节序/参数不合法时 crypto-js 会抛，逐格兜住，别整片空白 */
function safeCall(call: () => string) {
  try {
    return call()
  } catch (e) {
    return `计算失败：${(e as Error).message || '参数不合法'}`
  }
}
</script>

<template>
  <div class="content-center">
    <a-tabs size="small">
      <a-tab-pane key="hash" tab="文本哈希">
        <div class="tip-font">
          Tip：
          <ActionLink label="粘贴文本" @click="pasteText">粘贴文本</ActionLink>
          ，输入即时计算，不上传
        </div>
        <a-textarea
          v-model:value="text"
          :auto-size="{ minRows: 4, maxRows: 12 }"
          allowClear
          placeholder="输入要计算的文本"
          style="margin-top: 8px"
        />
        <a-flex gap="small" align="center" style="margin: 10px 0">
          <span class="tip-font">输出</span>
          <a-segmented v-model:value="outEnc" :options="encOptions" size="small" />
        </a-flex>
        <a-table
          v-if="hashRows.length"
          size="small"
          row-key="algo"
          :pagination="false"
          :data-source="hashRows"
          :columns="[
            { title: '算法', dataIndex: 'algo', width: 110 },
            { title: '摘要', dataIndex: 'value' }
          ]"
        >
          <template #bodyCell="{ column, record }">
            <a-space v-if="column.dataIndex === 'value'" :size="4">
              <span class="wrap-mono">{{ record.value }}</span>
              <ActionLink label="复制" @click="copy(record.value)">复制</ActionLink>
            </a-space>
          </template>
        </a-table>
      </a-tab-pane>

      <a-tab-pane key="hmac" tab="HMAC">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-select
            v-model:value="hmacAlgo"
            size="small"
            :options="HMAC_ALGOS.map((v) => ({ value: v, label: v }))"
            style="min-width: 130px"
          />
          <a-input
            v-model:value="hmacKey"
            size="small"
            placeholder="密钥"
            style="min-width: 220px"
          />
        </a-flex>
        <a-input
          :value="hmacResult"
          size="small"
          readonly
          placeholder="先在上面填文本与密钥"
          style="margin-top: 10px"
          @dblclick="copy(hmacResult)"
        />
        <div class="tip-font">
          Tip：双击结果框复制；输出格式跟随「文本哈希」页的 Hex/Base64 开关
        </div>
      </a-tab-pane>

      <a-tab-pane key="cipher" tab="对称加解密">
        <a-flex gap="small" align="center" wrap="wrap">
          <a-select
            v-model:value="cipher.cipher"
            size="small"
            :options="CIPHERS.map((v) => ({ value: v, label: v }))"
            style="min-width: 120px"
          />
          <a-select
            v-if="!streamCipher"
            v-model:value="cipher.mode"
            size="small"
            :options="CIPHER_MODES.map((v) => ({ value: v as CipherMode, label: v }))"
            style="min-width: 100px"
          />
          <a-select
            v-if="!streamCipher"
            v-model:value="cipher.padding"
            size="small"
            :options="CIPHER_PADDINGS.map((v) => ({ value: v as CipherPadding, label: v }))"
            style="min-width: 120px"
          />
          <a-select
            v-model:value="cipher.keyBits"
            size="small"
            :options="KEY_BITS.map((v) => ({ value: v as KeyBits, label: `${v} bit` }))"
            style="min-width: 110px"
          />
          <span class="tip-font">密文</span>
          <a-segmented v-model:value="cipherEnc" :options="encOptions" size="small" />
        </a-flex>
        <a-row :gutter="10" style="margin-top: 10px">
          <a-col :span="12">
            <a-input
              v-model:value="cipher.key"
              size="small"
              placeholder="密钥（UTF-8，超长截断/不足补零）"
            >
              <template #addonAfter>
                <ActionLink label="随机" @click="fillRandomKey">随机</ActionLink>
              </template>
            </a-input>
          </a-col>
          <a-col :span="12">
            <a-input
              v-model:value="cipher.iv"
              size="small"
              :disabled="streamCipher || cipher.mode === 'ECB'"
              placeholder="IV（16 字节，ECB 不需要）"
            >
              <template #addonAfter>
                <ActionLink label="随机" @click="fillRandomIv">随机</ActionLink>
              </template>
            </a-input>
          </a-col>
        </a-row>
        <a-row :gutter="10" style="margin-top: 10px">
          <a-col :xs="24" :md="12">
            <a-textarea
              v-model:value="plain"
              :auto-size="{ minRows: 6, maxRows: 14 }"
              allowClear
              placeholder="明文"
            />
          </a-col>
          <a-col :xs="24" :md="12">
            <a-textarea
              v-model:value="cipherText"
              :auto-size="{ minRows: 6, maxRows: 14 }"
              allowClear
              placeholder="密文（按上方所选编码）"
            />
          </a-col>
        </a-row>
        <a-flex gap="small" style="margin-top: 10px">
          <a-button type="primary" size="small" @click="doEncrypt">加密 →</a-button>
          <a-button size="small" @click="doDecrypt">← 解密</a-button>
          <a-button size="small" @click="copy(cipherText)">复制密文</a-button>
        </a-flex>
        <div class="tip-font">
          Tip：报 Malformed UTF-8 data 一般是密钥/IV/模式对不上，或填充选了 NoPadding
          而明文不是分组整数倍
        </div>
      </a-tab-pane>

      <a-tab-pane key="kdf" tab="密钥派生">
        <a-row :gutter="[10, 10]">
          <a-col :xs="24" :md="12">
            <a-input v-model:value="kdf.password" size="small" placeholder="口令" />
          </a-col>
          <a-col :xs="24" :md="12">
            <a-input v-model:value="kdf.salt" size="small" placeholder="盐" />
          </a-col>
          <a-col :xs="12" :md="6">
            <a-input-number
              v-model:value="kdf.iterations"
              size="small"
              :min="1"
              :max="200000"
              style="width: 100%"
            />
          </a-col>
          <a-col :xs="12" :md="6">
            <a-select
              v-model:value="kdf.keyBits"
              size="small"
              :options="KEY_BITS.map((v) => ({ value: v as KeyBits, label: `${v} bit` }))"
              style="width: 100%"
            />
          </a-col>
          <a-col :xs="12" :md="6">
            <a-select
              v-model:value="kdf.algo"
              size="small"
              :options="HMAC_ALGOS.map((v) => ({ value: v, label: v }))"
              style="width: 100%"
            />
          </a-col>
        </a-row>
        <a-input
          :value="kdfResult"
          size="small"
          readonly
          style="margin-top: 10px"
          @dblclick="copy(kdfResult)"
        />
        <div class="tip-font">PBKDF2 迭代次数高时会卡住输入，先按需调低；结果按 Hex 输出</div>
      </a-tab-pane>

      <a-tab-pane key="file" tab="文件哈希">
        <a-alert
          type="info"
          show-icon
          message="文件只在本机读取计算，不会上传；超过 256MB 请改用命令行工具"
        />
        <a-flex
          class="file-drop"
          align="center"
          justify="center"
          vertical
          gap="small"
          @drop.prevent="onDropFile"
          @dragover.prevent
        >
          <a-spin :spinning="fileBusy">
            <div v-if="file" class="tip-font">{{ file.name }}（{{ formatSize(file.size) }}）</div>
            <div v-else class="tip-font">点击选择文件，或把文件拖进来</div>
            <a-button size="small" type="primary" :loading="fileBusy" @click="chooseFile">
              选择文件
            </a-button>
          </a-spin>
        </a-flex>
        <a-table
          v-if="fileDigests.length"
          size="small"
          row-key="algo"
          :pagination="false"
          :data-source="fileDigests"
          :columns="[
            { title: '算法', dataIndex: 'algo', width: 110 },
            { title: '摘要', dataIndex: 'value' }
          ]"
        >
          <template #bodyCell="{ column, record }">
            <a-space v-if="column.dataIndex === 'value'" :size="4">
              <span class="wrap-mono">{{ record.value }}</span>
              <ActionLink label="复制" @click="copy(record.value)">复制</ActionLink>
            </a-space>
          </template>
        </a-table>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<style scoped>
.wrap-mono {
  font-family: 'SFMono-Regular', Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.file-drop {
  margin-top: 12px;
  padding: 24px;
  border: 1px dashed var(--af-border);
  border-radius: 8px;
  background-color: var(--af-fill-weak);
  text-align: center;
}
</style>
