import CryptoJS from 'crypto-js'

// crypto-js 的类型把 CipherHelper/Padding 等放在模块作用域里，全局命名空间取不到，只能从值反推
type HashFn = (msg: string) => CryptoJS.lib.WordArray
type HmacFn = (msg: string, key: string) => CryptoJS.lib.WordArray
type HasherStatic = typeof CryptoJS.algo.SHA256
type CipherHelper = typeof CryptoJS.AES
type BlockMode = typeof CryptoJS.mode.CBC
type Padding = typeof CryptoJS.pad.Pkcs7
type CipherOption = NonNullable<Parameters<CipherHelper['encrypt']>[2]>

export type OutEnc = 'hex' | 'base64'

export const TEXT_HASHES = [
  'MD5',
  'SHA-1',
  'SHA-224',
  'SHA-256',
  'SHA-384',
  'SHA-512',
  'RIPEMD160'
] as const
export type TextHashAlgo = (typeof TEXT_HASHES)[number]

export const HMAC_ALGOS = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512'] as const
export type HmacAlgo = (typeof HMAC_ALGOS)[number]

// crypto-js 的入口名大小写不统一（SHA1 而不是 SHA-1），只能逐个映射
const textHashers: Record<TextHashAlgo, HashFn> = {
  MD5: CryptoJS.MD5,
  'SHA-1': CryptoJS.SHA1,
  'SHA-224': CryptoJS.SHA224,
  'SHA-256': CryptoJS.SHA256,
  'SHA-384': CryptoJS.SHA384,
  'SHA-512': CryptoJS.SHA512,
  RIPEMD160: CryptoJS.RIPEMD160
}
const hmacers: Record<HmacAlgo, HmacFn> = {
  MD5: CryptoJS.HmacMD5,
  'SHA-1': CryptoJS.HmacSHA1,
  'SHA-224': CryptoJS.HmacSHA224,
  'SHA-256': CryptoJS.HmacSHA256,
  'SHA-384': CryptoJS.HmacSHA384,
  'SHA-512': CryptoJS.HmacSHA512
}
const hashers: Record<HmacAlgo, HasherStatic> = {
  MD5: CryptoJS.algo.MD5,
  'SHA-1': CryptoJS.algo.SHA1,
  'SHA-224': CryptoJS.algo.SHA224,
  'SHA-256': CryptoJS.algo.SHA256,
  'SHA-384': CryptoJS.algo.SHA384,
  'SHA-512': CryptoJS.algo.SHA512
}

export const stringifyWord = (word: CryptoJS.lib.WordArray, enc: OutEnc) =>
  enc === 'base64' ? CryptoJS.enc.Base64.stringify(word) : word.toString(CryptoJS.enc.Hex)

export const hashText = (text: string, algo: TextHashAlgo, enc: OutEnc) =>
  stringifyWord(textHashers[algo](text), enc)

export const hashHmac = (text: string, key: string, algo: HmacAlgo, enc: OutEnc) =>
  stringifyWord(hmacers[algo](text, key), enc)

/** keySize 按比特给，crypto-js 内部按 32 位字算 */
export const derivePbkdf2 = (
  password: string,
  salt: string,
  iterations: number,
  keyBits: number,
  algo: HmacAlgo
) => {
  const derived = CryptoJS.PBKDF2(password, salt, {
    keySize: keyBits / 32,
    iterations,
    hasher: hashers[algo]
  })
  return CryptoJS.enc.Hex.stringify(derived)
}

// DES/Blowfish 已不推荐，密钥长度约束也不同；Rabbit 在 crypto-js 4.x 里解密必抛
// Malformed UTF-8 data，实测无解，这里都不暴露
export const CIPHERS = ['AES', 'TripleDES', 'RC4'] as const
export type CipherName = (typeof CIPHERS)[number]
export const CIPHER_MODES = ['CBC', 'ECB', 'CFB', 'OFB', 'CTR'] as const
export type CipherMode = (typeof CIPHER_MODES)[number]
export const CIPHER_PADDINGS = ['Pkcs7', 'AnsiX923', 'ZeroPadding', 'NoPadding'] as const
export type CipherPadding = (typeof CIPHER_PADDINGS)[number]
// RC4 是流密码，不接受 IV 与分组填充
export const isStreamCipher = (cipher: CipherName) => cipher === 'RC4'
export const KEY_BITS = [128, 192, 256] as const
export type KeyBits = (typeof KEY_BITS)[number]

const cipherLib: Record<CipherName, CipherHelper> = {
  AES: CryptoJS.AES,
  TripleDES: CryptoJS.TripleDES,
  RC4: CryptoJS.RC4
}
const modeLib: Record<CipherMode, BlockMode> = {
  CBC: CryptoJS.mode.CBC,
  ECB: CryptoJS.mode.ECB,
  CFB: CryptoJS.mode.CFB,
  OFB: CryptoJS.mode.OFB,
  CTR: CryptoJS.mode.CTR
}
const paddingLib: Record<CipherPadding, Padding> = {
  Pkcs7: CryptoJS.pad.Pkcs7,
  AnsiX923: CryptoJS.pad.AnsiX923,
  ZeroPadding: CryptoJS.pad.ZeroPadding,
  NoPadding: CryptoJS.pad.NoPadding
}

/** 字节序转 WordArray：crypto-js 的字是大端，不能直接套 Uint32Array（本机是小端） */
export const bytesToWordArray = (bytes: Uint8Array) => {
  const words: number[] = []
  bytes.forEach((byte, i) => {
    words[i >>> 2] |= byte << (24 - (i % 4) * 8)
  })
  return CryptoJS.lib.WordArray.create(words, bytes.length)
}

/** 密钥/IV 长度由用户决定，不够补零、超了截断，避免 crypto-js 直接抛错 */
const fitKey = (text: string, bytes: number) => {
  const raw = new TextEncoder().encode(text)
  const fitted = new Uint8Array(bytes)
  fitted.set(raw.subarray(0, bytes))
  return bytesToWordArray(fitted)
}

export type CipherConfig = {
  cipher: CipherName
  mode: CipherMode
  padding: CipherPadding
  key: string
  keyBits: KeyBits
  iv: string
}

const buildOption = (config: CipherConfig): CipherOption => {
  if (isStreamCipher(config.cipher)) {
    return {}
  }
  const option: CipherOption = {
    mode: modeLib[config.mode],
    padding: paddingLib[config.padding]
  }
  if (config.mode !== 'ECB' && config.iv) {
    option.iv = fitKey(config.iv, 16)
  }
  return option
}

export const encryptText = (
  plain: string,
  config: CipherConfig,
  enc: OutEnc = 'base64'
): string => {
  const key = fitKey(config.key, config.keyBits / 8)
  const params = cipherLib[config.cipher].encrypt(plain, key, buildOption(config))
  return stringifyWord(params.ciphertext, enc)
}

/** 密文默认按本工具产出的 Base64 处理，纯十六进制串也认 */
export const decryptText = (cipher: string, config: CipherConfig, enc: OutEnc): string => {
  const key = fitKey(config.key, config.keyBits / 8)
  const text = cipher.trim()
  // 解密入参必须是 CipherParams，直接塞 WordArray 会被当成口令再次走 KDF，结果恒为空
  const input =
    enc === 'hex' && /^[\da-f]+$/i.test(text)
      ? CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Hex.parse(text) })
      : text
  return cipherLib[config.cipher]
    .decrypt(input, key, buildOption(config))
    .toString(CryptoJS.enc.Utf8)
}

export const randomHex = (bytes: number) => {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// crypto.subtle 只能整块摘要，文件先整体进内存，体积上限要在页面上说清楚
export const FILE_HASH_LIMIT = 256 * 1024 * 1024
export const SUBTLE_ALGOS = ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'] as const

/** 原生 WebCrypto 出 SHA 系列，MD5 只有 crypto-js 有，一次读文件算全套 */
export const hashFile = async (file: File): Promise<Record<string, string>> => {
  const buffer = await file.arrayBuffer()
  const result: Record<string, string> = {}
  await Promise.all(
    SUBTLE_ALGOS.map(async (algo) => {
      const digest = await crypto.subtle.digest(algo, buffer)
      result[algo] = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0')
      ).join('')
    })
  )
  result.MD5 = CryptoJS.MD5(bytesToWordArray(new Uint8Array(buffer))).toString(CryptoJS.enc.Hex)
  return result
}
