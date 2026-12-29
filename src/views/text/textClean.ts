/** 会被用来做文本欺骗或让编译器抽风的字符，按码点列出，检测时逐个统计 */
export type SpecialRisk = 'rtl' | 'zero' | 'space' | 'control'
export type SpecialChar = { code: number; name: string; risk: SpecialRisk }

export const SPECIAL_CHARS: SpecialChar[] = [
  { code: 0x200b, name: '零宽空格 ZWSP', risk: 'zero' },
  { code: 0x200c, name: '零宽不连字 ZWNJ', risk: 'zero' },
  { code: 0x200d, name: '零宽连接符 ZWJ', risk: 'zero' },
  { code: 0x2060, name: '词连接符 Word Joiner', risk: 'zero' },
  { code: 0xfeff, name: 'BOM / 零宽不换行空格', risk: 'zero' },
  { code: 0x202a, name: 'LTR 嵌入', risk: 'rtl' },
  { code: 0x202b, name: 'RTL 嵌入', risk: 'rtl' },
  { code: 0x202c, name: '方向格式终止 PDF', risk: 'rtl' },
  { code: 0x202d, name: 'LTR 覆盖', risk: 'rtl' },
  { code: 0x202e, name: 'RTL 覆盖（Trojan Source 常用）', risk: 'rtl' },
  { code: 0x2066, name: 'LTR 隔离', risk: 'rtl' },
  { code: 0x2067, name: 'RTL 隔离', risk: 'rtl' },
  { code: 0x2068, name: '一方向隔离 FSI', risk: 'rtl' },
  { code: 0x2069, name: '方向隔离终止 PDI', risk: 'rtl' },
  { code: 0x00a0, name: '不换行空格 NBSP', risk: 'space' },
  { code: 0x2000, name: 'en 空格', risk: 'space' },
  { code: 0x2001, name: 'em 空格', risk: 'space' },
  { code: 0x2002, name: '窄空格', risk: 'space' },
  { code: 0x2003, name: '宽空格', risk: 'space' },
  { code: 0x2009, name: '细空格', risk: 'space' },
  { code: 0x3000, name: '全角空格', risk: 'space' },
  { code: 0x2028, name: '行分隔符 LS', risk: 'control' },
  { code: 0x2029, name: '段分隔符 PS', risk: 'control' }
]

const RISK_LABEL: Record<SpecialRisk, string> = {
  rtl: '方向控制',
  zero: '零宽',
  space: '特殊空格',
  control: '行/段分隔'
}

export const specialCharLabel = (char: SpecialChar) =>
  `${String.fromCharCode(char.code)}（U+${char.code.toString(16).toUpperCase().padStart(4, '0')} ${RISK_LABEL[char.risk]}）`

export type SpecialHit = SpecialChar & { count: number; first: number }

/** 常规不可见控制字符（0x00-0x08、0x0b、0x0c、0x0e-0x1f、0x7f）单独归一类统计 */
export const detectSpecial = (text: string): SpecialHit[] => {
  const hits: SpecialHit[] = SPECIAL_CHARS.map((char) => ({ ...char, count: 0, first: -1 }))
  const index = new Map<number, SpecialHit>()
  hits.forEach((hit) => index.set(hit.code, hit))
  let controlCount = 0
  let controlFirst = -1
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const hit = index.get(code)
    if (hit) {
      hit.count++
      if (hit.first === -1) {
        hit.first = i
      }
      continue
    }
    const isControl = code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d
    if (isControl || code === 0x7f) {
      controlCount++
      if (controlFirst === -1) {
        controlFirst = i
      }
    }
  }
  if (controlCount) {
    hits.push({
      code: 0x00,
      name: 'C0/C1 控制字符',
      risk: 'control',
      count: controlCount,
      first: controlFirst
    })
  }
  return hits.filter((hit) => hit.count > 0)
}

export const countText = (text: string) => ({
  chars: [...text].length,
  charsNoSpace: [...text].filter((ch) => !/\s/.test(ch)).length,
  words: text.trim() ? text.trim().split(/\s+/).length : 0,
  cjk: (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) ?? []).length,
  lines: text ? text.split(/\r\n|\r|\n/).length : 0,
  bytes: new TextEncoder().encode(text).length
})

/** 全角 → 半角：FF01~FF5E 平移，全角空格另算；日文半点片假名不管，避免误伤 */
export const toHalf = (text: string) =>
  text
    .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')

export const toFull = (text: string) =>
  text
    .replace(/[\u0021-\u007e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0))
    .replace(/ /g, '\u3000')

export const CASE_TRANSFORMS = [
  'upper',
  'lower',
  'title',
  'sentence',
  'camel',
  'pascal',
  'snake',
  'kebab',
  'constant'
] as const
export type CaseTransform = (typeof CASE_TRANSFORMS)[number]

const CASE_LABEL: Record<CaseTransform, string> = {
  upper: '全大写',
  lower: '全小写',
  title: '单词首字母',
  sentence: '句首字母',
  camel: 'camelCase',
  pascal: 'PascalCase',
  snake: 'snake_case',
  kebab: 'kebab-case',
  constant: 'CONSTANT_CASE'
}

export const caseLabel = (name: CaseTransform) => CASE_LABEL[name]

/** 先按非字母数字和大小写切换拆词，再按目标风格拼接 */
const splitWords = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)

const capFirst = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()

export const transformCase = (text: string, name: CaseTransform) => {
  const words = splitWords(text)
  switch (name) {
    case 'upper':
      return text.toUpperCase()
    case 'lower':
      return text.toLowerCase()
    case 'title':
      return text.replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
    case 'sentence':
      return text
        .toLowerCase()
        .split(/(\.\s+|!\s+|\?\s+|(?<=[.!?])\s)/)
        .map((chunk, index) =>
          index % 2 === 0 ? chunk.replace(/^\s*[a-z]/, (m) => m.toUpperCase()) : chunk
        )
        .join('')
    case 'camel':
      return words.length ? words[0].toLowerCase() + words.slice(1).map(capFirst).join('') : text
    case 'pascal':
      return words.map(capFirst).join('') || text
    case 'snake':
      return words.map((word) => word.toLowerCase()).join('_') || text
    case 'constant':
      return words.map((word) => word.toUpperCase()).join('_') || text
    case 'kebab':
      return words.map((word) => word.toLowerCase()).join('-') || text
  }
}

export type LineOptions = {
  trim: boolean
  trimTail: boolean
  dropEmpty: boolean
  dedupe: boolean
  ignoreCase: boolean
  sort: 'none' | 'asc' | 'desc' | 'numeric' | 'length' | 'random'
  collapseSpace: boolean
  eol: 'none' | 'lf' | 'crlf' | 'cr'
}

export const DEFAULT_LINE_OPTIONS: LineOptions = {
  trim: false,
  trimTail: false,
  dropEmpty: false,
  dedupe: false,
  ignoreCase: true,
  sort: 'none',
  collapseSpace: false,
  eol: 'none'
}

/** 行处理按固定顺序执行：换行统一 → 逐行清理 → 去重 → 排序，保证结果可预期 */
export const processLines = (text: string, options: LineOptions) => {
  if (!text) {
    return ''
  }
  const newline = options.eol === 'crlf' ? '\r\n' : options.eol === 'cr' ? '\r' : '\n'
  let lines = text.split(/\r\n|\r|\n/)
  if (options.collapseSpace) {
    lines = lines.map((line) => line.replace(/[ \t]+/g, ' '))
  }
  if (options.trim) {
    lines = lines.map((line) => line.replace(/^[\s\u00a0\u3000]+/, ''))
  }
  if (options.trimTail) {
    lines = lines.map((line) => line.replace(/[\s\u00a0\u3000]+$/, ''))
  }
  if (options.dropEmpty) {
    lines = lines.filter((line) => line.trim().length > 0)
  }
  if (options.dedupe) {
    const seen = new Set<string>()
    lines = lines.filter((line) => {
      const key = options.ignoreCase ? line.toLowerCase() : line
      if (seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    })
  }
  switch (options.sort) {
    case 'asc':
      lines = [...lines].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      break
    case 'desc':
      lines = [...lines].sort((a, b) => b.localeCompare(a, 'zh-Hans-CN'))
      break
    case 'numeric':
      lines = [...lines].sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0))
      break
    case 'length':
      lines = [...lines].sort((a, b) => a.length - b.length)
      break
    case 'random':
      lines = [...lines].sort(() => Math.random() - 0.5)
      break
    default:
      break
  }
  return lines.join(newline)
}

/** 重复词/重复行统计，配合去重前先看清楚会少掉多少 */
export const duplicateLines = (text: string) => {
  const counter = new Map<string, number>()
  text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .forEach((line) => counter.set(line, (counter.get(line) ?? 0) + 1))
  return [...counter.entries()]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .map(([line, count]) => ({ line, count }))
}

/** 不可见字符一律剔掉，方向控制符和零宽符都在这批里 */
export const stripSpecial = (text: string) => {
  const codes = new Set(SPECIAL_CHARS.map((char) => char.code))
  return [...text]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0
      if (codes.has(code)) {
        return false
      }
      return !(code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) && code !== 0x7f
    })
    .join('')
}
