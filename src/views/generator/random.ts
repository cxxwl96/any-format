/** 随机源统一走 crypto.getRandomValues，拒绝采样消掉取模偏置，不用 Math.random */
const randomUint32 = () => {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return buf[0]
}

const randomInt = (max: number) => {
  if (max <= 0) {
    return 0
  }
  // 2^32 不是 max 的整数倍时，直接取模会让小数字出现得更频繁，超出对齐部分的随机数重取
  const limit = 0x100000000 - (0x100000000 % max)
  let value = randomUint32()
  while (value >= limit) {
    value = randomUint32()
  }
  return value % max
}

export const pickOne = <T>(list: readonly T[]): T => list[randomInt(list.length)]

export const randomBytesHex = (bytes: number) => {
  const buf = new Uint8Array(Math.max(0, bytes))
  crypto.getRandomValues(buf)
  return Array.from(buf, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const randomBytesBase64 = (bytes: number) => {
  const buf = new Uint8Array(Math.max(0, bytes))
  crypto.getRandomValues(buf)
  let binary = ''
  buf.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

/** 老 Safari 没有 randomUUID，按 RFC 4122 自己拼版本位和变体位 */
export const uuid = () => {
  if (crypto.randomUUID) {
    return crypto.randomUUID()
  }
  const hex = randomBytesHex(16).split('')
  hex[12] = '4'
  hex[16] = ['8', '9', 'a', 'b'][randomInt(4)]
  const raw = hex.join('')
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`
}

export const UUID_STYLES = ['hyphen', 'plain', 'upper', 'urn', 'braces'] as const
export type UuidStyle = (typeof UUID_STYLES)[number]

export const formatUuid = (value: string, style: UuidStyle) => {
  switch (style) {
    case 'plain':
      return value.replace(/-/g, '')
    case 'upper':
      return value.replace(/-/g, '').toUpperCase()
    case 'urn':
      return `urn:uuid:${value}`
    case 'braces':
      return `{${value.toUpperCase()}}`
    default:
      return value
  }
}

export const CHAR_CLASS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digit: '0123456789',
  symbol: '!@#$%^&*()-_=+[]{};:,.<>?'
} as const
export type CharClass = keyof typeof CHAR_CLASS
/** 肉眼易混字符，人机输出口令里默认剔掉 */
export const AMBIGUOUS = '01IlOo|`\'"{[]};:,.<>/\\'

export type StringOptions = {
  length: number
  count: number
  classes: CharClass[]
  custom: string
  dropAmbiguous: boolean
  requireEach: boolean
  separator: string
}

const buildPool = (options: StringOptions) => {
  let pool = options.custom
  options.classes.forEach((name) => {
    pool += CHAR_CLASS[name]
  })
  if (options.dropAmbiguous) {
    pool = [...pool].filter((ch) => !AMBIGUOUS.includes(ch)).join('')
  }
  return [...new Set(pool)].join('')
}

/** 每组至少一个：先按类各抽一个再整体洗牌，避免「随机不出符号」 */
const shuffle = (chars: string[]) => {
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars
}

export const randomString = (options: StringOptions): string => {
  const pool = buildPool(options)
  if (!pool || options.length <= 0) {
    return ''
  }
  const chars: string[] = []
  if (options.requireEach) {
    const groups = options.classes
      .map((name) => [...CHAR_CLASS[name]].filter((ch) => pool.includes(ch)))
      .filter((group) => group.length > 0)
    if (groups.length > options.length) {
      return ''
    }
    groups.forEach((group) => {
      chars.push(pickOne(group))
    })
  }
  while (chars.length < options.length) {
    chars.push(pool[randomInt(pool.length)])
  }
  return shuffle(chars.slice(0, options.length)).join('')
}

export const randomStrings = (options: StringOptions): string[] => {
  const each = randomString(options)
  if (!each) {
    return []
  }
  return Array.from({ length: options.count }, () => randomString(options))
}

export const poolSizeOf = (options: StringOptions) => buildPool(options).length

/** 口令强度按熵近似：长度 × log2(字符集)，忽略「至少一个」带来的微小增益 */
export const strengthOf = (password: string, options: StringOptions) => {
  const pool = poolSizeOf(options)
  const entropy = password && pool > 1 ? password.length * Math.log2(pool) : 0
  const level = entropy >= 100 ? '很强' : entropy >= 75 ? '够用' : entropy >= 50 ? '偏弱' : '很弱'
  const percent = Math.min(100, Math.round((entropy / 128) * 100))
  // 按 1e11 次/秒的离线爆破速率估算，只给量级不给保证
  const seconds = entropy > 1 ? Math.pow(2, Math.min(entropy - 1, 400)) / 1e11 : 0.01
  return { entropy, level, percent, seconds }
}

/** 熵换算出来的时间跨 0.01 秒到上亿年，moment.humanize 撑不住这个跨度，自己按量级切 */
const TIME_STEPS: [number, string][] = [
  [60, '秒'],
  [60, '分钟'],
  [24, '小时'],
  [365, '天'],
  [10, '年'],
  [100, '千年'],
  [Number.POSITIVE_INFINITY, '百万年']
]

export const humanizeSeconds = (seconds: number) => {
  if (!Number.isFinite(seconds)) {
    return '无法计算'
  }
  if (seconds < 1) {
    return '1 秒内'
  }
  let value = seconds
  let unit = '秒'
  for (const [divisor, name] of TIME_STEPS) {
    unit = name
    if (value < divisor) {
      break
    }
    value /= divisor
  }
  const digits = value >= 1000 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} ${unit}`
}

/** 整数随机：不重复时上限受区间长度约束 */
export const randomInts = (min: number, max: number, count: number, unique: boolean) => {
  const low = Math.ceil(Math.min(min, max))
  const high = Math.floor(Math.max(min, max))
  const span = high - low + 1
  if (span <= 0) {
    return []
  }
  if (!unique) {
    return Array.from({ length: count }, () => low + randomInt(span))
  }
  const size = Math.min(count, span)
  const picked = new Set<number>()
  while (picked.size < size) {
    picked.add(low + randomInt(span))
  }
  return [...picked]
}
