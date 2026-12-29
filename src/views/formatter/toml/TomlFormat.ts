import { parse, stringify, TomlError } from 'smol-toml'
import { message } from 'ant-design-vue'
import { type Ref, unref } from 'vue'

export type TomlOptions = {
  // 勾选后格式化/压缩会把源文件里的注释按锚点带回来；smol-toml 的 parse→stringify 本身会丢注释
  keepComments: boolean
}

/** 找第一个不在引号里的 =，多行字符串开始行除外 */
const findTopLevelEqual = (line: string) => {
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '=') {
      return i
    }
  }
  return -1
}

/** 找行内第一个不在引号里的 #，把它从内容里拆出来 */
const splitInlineComment = (line: string) => {
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === '\\') {
        i++
        continue
      }
      if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#') {
      return { text: line.slice(0, i).trimEnd(), comment: line.slice(i).trim() }
    }
  }
  return { text: line.trimEnd(), comment: '' }
}

/** a."b.c" 这类键写法拆成路径，引号里的点不当分隔符 */
const parseKeyName = (part: string): string[] => {
  const keys: string[] = []
  let quote: string | null = null
  let current = ''
  for (let i = 0; i < part.length; i++) {
    const ch = part[i]
    if (quote) {
      if (ch === '\\' && quote === '"') {
        current += ch + (part[i + 1] ?? '')
        i++
        continue
      }
      if (ch === quote) {
        quote = null
        continue
      }
      current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '.') {
      keys.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  keys.push(current.trim())
  return keys.filter(Boolean)
}

const TABLE_HEADER = /^\s*\[\[?([^\]]+)\]+\s*(?:#.*)?$/
const MULTILINE_DELIMITER = /("""|''')/

type Anchor = { before: string[]; inline: string; blanks: number }

const pathKey = (path: string[]) => path.join('\u0001')

/**
 * 把源文本里的注释按「表头 / 键」锚点收集起来。
 * 多行字符串内部的 # 是内容不是注释，先跳过整段再继续。
 */
const collectAnchors = (text: string) => {
  const anchors = new Map<string, Anchor>()
  const occurrence = new Map<string, number>()
  const lines = text.split(/\r?\n/)
  let path: string[] = []
  let pending: string[] = []
  let pendingBlanks = 0
  let multiline: string | null = null
  const bump = (key: string) => {
    const index = occurrence.get(key) ?? 0
    occurrence.set(key, index + 1)
    return index
  }
  const setAnchor = (key: string, inline: string) => {
    anchors.set(`${key}#${bump(key)}`, {
      before: [...pending],
      inline,
      blanks: pendingBlanks
    })
    pending = []
    pendingBlanks = 0
  }
  for (const line of lines) {
    if (multiline) {
      if (line.includes(multiline)) {
        multiline = null
      }
      continue
    }
    const trimmed = line.trim()
    if (!trimmed) {
      pendingBlanks++
      continue
    }
    if (trimmed.startsWith('#')) {
      pending.push(trimmed)
      continue
    }
    if (TABLE_HEADER.test(line)) {
      const name = (TABLE_HEADER.exec(line)?.[1] ?? '').trim()
      path = name ? parseKeyName(name) : []
      const { comment } = splitInlineComment(line)
      setAnchor(pathKey(path), comment)
      continue
    }
    const eq = findTopLevelEqual(line)
    if (eq >= 0) {
      const value = line.slice(eq + 1)
      const key = pathKey([...path, ...parseKeyName(line.slice(0, eq))])
      const { comment } = splitInlineComment(line)
      setAnchor(key, comment)
      // 多行字符串：跳过字符串体，别把正文里的 # 当成注释
      const open = MULTILINE_DELIMITER.exec(value)?.[1]
      if (open && !value.slice(value.indexOf(open) + 3).includes(open)) {
        multiline = open
      }
    }
  }
  return { anchors, leftovers: pending }
}

/** 把收集到的注释按锚点注回 stringify 结果；锚不上的追加到文件末尾 */
const applyAnchors = (formatted: string, anchors: Map<string, Anchor>, leftovers: string[]) => {
  const lines = formatted.split('\n')
  const out: string[] = []
  const consumed = new Set<string>()
  const occurrence = new Map<string, number>()
  let path: string[] = []
  let multiline: string | null = null
  const bump = (key: string) => {
    const index = occurrence.get(key) ?? 0
    occurrence.set(key, index + 1)
    return index
  }
  const placeAnchor = (rawLine: string, key: string) => {
    const anchorKey = `${key}#${bump(key)}`
    const anchor = anchors.get(anchorKey)
    if (!anchor) {
      out.push(rawLine)
      return
    }
    consumed.add(anchorKey)
    if (anchor.blanks && out.length) {
      out.push('')
    }
    out.push(...anchor.before)
    out.push(anchor.inline ? `${rawLine} ${anchor.inline}` : rawLine)
  }
  for (const line of lines) {
    if (multiline) {
      if (line.includes(multiline)) {
        multiline = null
      }
      out.push(line)
      continue
    }
    if (TABLE_HEADER.test(line)) {
      const name = (TABLE_HEADER.exec(line)?.[1] ?? '').trim()
      path = name ? parseKeyName(name) : []
      placeAnchor(line, pathKey(path))
      continue
    }
    const eq = findTopLevelEqual(line)
    if (eq >= 0) {
      const value = line.slice(eq + 1)
      placeAnchor(line, pathKey([...path, ...parseKeyName(line.slice(0, eq))]))
      const open = MULTILINE_DELIMITER.exec(value)?.[1]
      if (open && !value.slice(value.indexOf(open) + 3).includes(open)) {
        multiline = open
      }
      continue
    }
    out.push(line)
  }
  const missed: string[] = []
  for (const [key, anchor] of anchors) {
    if (!consumed.has(key)) {
      missed.push(...anchor.before)
      if (anchor.inline) {
        missed.push(anchor.inline)
      }
    }
  }
  if (missed.length || leftovers.length) {
    if (out.length && out[out.length - 1] !== '') {
      out.push('')
    }
    out.push(...missed, ...leftovers)
  }
  return out.join('\n')
}

class TomlUtil {
  private readonly text: Ref<string>
  private readonly options: TomlOptions

  constructor(text: Ref<string>, options: TomlOptions) {
    this.text = text
    this.options = options
  }

  private write = (value: string) => {
    this.text.value = value
    return value
  }

  private guard = () => {
    if (!unref(this.text)) {
      message.info('请输入内容')
      return false
    }
    return true
  }

  private parseToml = () => {
    try {
      return parse(unref(this.text))
    } catch (e) {
      message.error(e instanceof TomlError ? e.message : 'TOML 解析失败')
      return undefined
    }
  }

  /** stringify 会重排注释，勾了保留注释就把源注释按锚点注回来 */
  private stringifyToml = (data: object) => {
    const body = stringify(data).replace(/\n{2,}/g, '\n')
    if (!this.options.keepComments) {
      return body
    }
    const { anchors, leftovers } = collectAnchors(unref(this.text))
    if (!anchors.size && !leftovers.length) {
      return body
    }
    return applyAnchors(body, anchors, leftovers)
  }

  format = (): string => {
    if (!this.guard()) {
      return unref(this.text)
    }
    const data = this.parseToml()
    if (!data) {
      return unref(this.text)
    }
    return this.write(this.stringifyToml(data))
  }

  compress = (): string => {
    if (!this.guard()) {
      return unref(this.text)
    }
    const data = this.parseToml()
    if (!data) {
      return unref(this.text)
    }
    // TOML 没有单行形态，压到底只去掉空行
    return this.write(this.stringifyToml(data))
  }

  validate = (): boolean => {
    if (!this.guard()) {
      return false
    }
    if (!this.parseToml()) {
      return false
    }
    message.success('TOML 合法')
    return true
  }

  /** 给「转 JSON」弹窗用：只读结果，不动编辑器内容 */
  toJson = (): string => {
    const data = this.parseToml()
    if (!data) {
      throw new Error('TOML 解析失败')
    }
    return JSON.stringify(data, null, 4)
  }
}

export const useTomlUtil = (text: Ref<string>, options: TomlOptions): TomlUtil =>
  new TomlUtil(text, options)
