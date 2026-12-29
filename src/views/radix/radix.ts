export const RADIX_PRESETS = [2, 8, 10, 16, 36] as const

/** 允许 2~36 任意进制；36 以内都能用 0-9a-z 表示 */
export const isRadixSupported = (base: number) => Number.isInteger(base) && base >= 2 && base <= 36

const DIGIT_MAP = new Map<string, number>()
for (let i = 0; i < 36; i++) {
  DIGIT_MAP.set(i.toString(36), i)
}

/**
 * 按 base 解析成 BigInt，支持 0x/0b/0o 前缀和负号、下划线分隔
 *
 * @returns 解析结果与识别出的进制，非法输入返回 null
 */
export const parseRadix = (raw: string, base: number): { value: bigint; radix: number } | null => {
  if (!isRadixSupported(base)) {
    return null
  }
  let text = raw
    .trim()
    .replace(/[_,\s]/g, '')
    .toLowerCase()
  let radix = base
  if (/^0[xbo]/.test(text)) {
    const prefix = text[1]
    radix = prefix === 'x' ? 16 : prefix === 'b' ? 2 : 8
    text = text.slice(2)
  }
  const negative = text.startsWith('-')
  if (negative) {
    text = text.slice(1)
  }
  if (!text) {
    return null
  }
  let value = 0n
  for (const ch of text) {
    const digit = DIGIT_MAP.get(ch)
    if (digit === undefined || digit >= radix) {
      return null
    }
    value = value * BigInt(radix) + BigInt(digit)
  }
  return { value: negative ? -value : value, radix }
}

export const toRadix = (value: bigint, base: number) =>
  isRadixSupported(base) ? value.toString(base) : ''

/** 二进制按 4 位一组分开，长串好读 */
export const groupBinary = (binary: string) => {
  const negative = binary.startsWith('-')
  const body = negative ? binary.slice(1) : binary
  const padded = body.padStart(Math.ceil(body.length / 4) * 4, '0')
  const grouped = padded.replace(/(.{4})/g, '$1 ').trim()
  return negative ? `-${grouped}` : grouped
}

/** 十进制按 3 位分组给读数用 */
export const groupDecimal = (decimal: string) => decimal.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 最小能装下该数的位宽（含符号位），0 按 1 位算 */
export const bitLength = (value: bigint) => {
  const abs = value < 0n ? -value : value
  let bits = 0n
  let rest = abs
  while (rest > 0n) {
    rest >>= 1n
    bits++
  }
  return Number(bits) || 1
}

export type Unit = { key: string; label: string; factor: number }
export type UnitCategory = { key: string; label: string; units: Unit[] }

const BINARY_NAMES = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']
const DECIMAL_NAMES = ['kB', 'MB', 'GB', 'TB', 'PB', 'EB']
const byteUnits: Unit[] = [
  { key: 'b', label: '字节 B', factor: 1 },
  ...BINARY_NAMES.slice(1).map((label, i) => ({
    key: label,
    label,
    factor: Math.pow(1024, i + 1)
  })),
  ...DECIMAL_NAMES.map((label, i) => ({
    key: `d${label}`,
    label: `${label} (1000)`,
    factor: Math.pow(1000, i + 1)
  }))
]

const angleUnits: Unit[] = [
  { key: 'deg', label: '度 °', factor: 1 },
  { key: 'rad', label: '弧度 rad', factor: 180 / Math.PI },
  { key: 'grad', label: '百分度 grad', factor: 0.9 },
  { key: 'arcmin', label: '角分 ′', factor: 1 / 60 },
  { key: 'arcsec', label: '角秒 ″', factor: 1 / 3600 },
  { key: 'turn', label: '圈 turn', factor: 360 }
]

const lengthUnits: Unit[] = [
  { key: 'nm', label: '纳米 nm', factor: 1e-9 },
  { key: 'um', label: '微米 μm', factor: 1e-6 },
  { key: 'mm', label: '毫米 mm', factor: 0.001 },
  { key: 'cm', label: '厘米 cm', factor: 0.01 },
  { key: 'm', label: '米 m', factor: 1 },
  { key: 'km', label: '千米 km', factor: 1000 },
  { key: 'mil', label: '密尔 mil', factor: 0.0000254 },
  { key: 'in', label: '英寸 in', factor: 0.0254 },
  { key: 'ft', label: '英尺 ft', factor: 0.3048 },
  { key: 'yd', label: '码 yd', factor: 0.9144 },
  { key: 'mi', label: '英里 mi', factor: 1609.344 },
  { key: 'nmi', label: '海里 nmi', factor: 1852 },
  { key: 'ly', label: '光年 ly', factor: 9.4607304725808e15 }
]

export const UNIT_CATEGORIES: UnitCategory[] = [
  { key: 'byte', label: '字节', units: byteUnits },
  { key: 'angle', label: '角度', units: angleUnits },
  { key: 'length', label: '长度', units: lengthUnits }
]

export const categoryOf = (key: string) =>
  UNIT_CATEGORIES.find((category) => category.key === key) ?? UNIT_CATEGORIES[0]

/** factor 是「1 该单位 = 多少基本单位」，先归一到基本单位再铺开 */
export const convertUnits = (value: number, from: Unit, category: UnitCategory) =>
  category.units.map((unit) => ({
    unit,
    result: (value * from.factor) / unit.factor
  }))

export const formatNumber = (value: number) => {
  if (!Number.isFinite(value)) {
    return '—'
  }
  if (value === 0) {
    return '0'
  }
  const abs = Math.abs(value)
  if (abs >= 1e21 || abs < 1e-6) {
    return value.toExponential(6)
  }
  return Number(value.toPrecision(12)).toString()
}
