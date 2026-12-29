import { format, type KeywordCase, type SqlLanguage } from 'sql-formatter'
import { message } from 'ant-design-vue'
import { type Ref, unref } from 'vue'

// 直接吃页面缓存对象（useEditCache 返回 reactive）：改 keywordCase 会被页面的 deep watch 存下来，
// 不需要页面再传回调同步一份状态
export type SqlOptions = {
  dialect: SqlLanguage
  keywordCase: KeywordCase
  useTabs: boolean
  // 默认剥注释；勾选后格式化保留注释、压缩不压掉注释
  keepComments: boolean
}

type SqlSegment = { type: 'code' | 'line' | 'block'; text: string }

/** 把 SQL 切成代码段与注释段，字符串、引号标识符、$tag$ 美元引号里的 -- 和 /* 都不算注释 */
const tokenizeSql = (sql: string): SqlSegment[] => {
  const segments: SqlSegment[] = []
  let buffer = ''
  let i = 0
  const pushCode = () => {
    if (buffer) {
      segments.push({ type: 'code', text: buffer })
      buffer = ''
    }
  }
  while (i < sql.length) {
    const ch = sql[i]
    const next = sql[i + 1]
    if (ch === '-' && next === '-') {
      pushCode()
      const end = sql.indexOf('\n', i)
      const stop = end === -1 ? sql.length : end
      segments.push({ type: 'line', text: sql.slice(i, stop) })
      i = stop
      continue
    }
    if (ch === '/' && next === '*') {
      pushCode()
      const end = sql.indexOf('*/', i + 2)
      const stop = end === -1 ? sql.length : end + 2
      segments.push({ type: 'block', text: sql.slice(i, stop) })
      i = stop
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      // 'it''s' 的双写引号和 MySQL 的反斜杠转义都不能提前断
      const quote = ch
      buffer += ch
      i++
      while (i < sql.length) {
        const cur = sql[i]
        if (cur === '\\' && quote !== '`') {
          buffer += sql.slice(i, i + 2)
          i += 2
          continue
        }
        if (cur === quote) {
          if (sql[i + 1] === quote) {
            buffer += quote + quote
            i += 2
            continue
          }
          buffer += cur
          i++
          break
        }
        buffer += cur
        i++
      }
      continue
    }
    const dollar = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))
    if (dollar) {
      const tag = dollar[0]
      const end = sql.indexOf(tag, i + tag.length)
      const stop = end === -1 ? sql.length : end + tag.length
      buffer += sql.slice(i, stop)
      i = stop
      continue
    }
    buffer += ch
    i++
  }
  pushCode()
  return segments
}

/** 去掉全部注释，格式化/压缩的默认前置 */
const stripSqlComments = (sql: string) =>
  tokenizeSql(sql)
    .filter((part) => part.type === 'code')
    .map((part) => part.text)
    .join('')

/** 压缩成一语句一行：语句间换行保留，语句内空白压成单空格 */
const minifySql = (sql: string) =>
  sql
    .replace(/\s+/g, ' ')
    .replace(/\s*;\s*/g, ';\n')
    .trim()
    .replace(/\n$/, '')

/** 压缩但保留注释：代码照常压缩，注释独立成行，语句间保持换行 */
const minifyKeepingComments = (sql: string) => {
  let out = ''
  for (const part of tokenizeSql(sql)) {
    if (part.type === 'code') {
      const text = part.text.replace(/\s+/g, ' ').trim()
      if (!text) {
        continue
      }
      if (out && !out.endsWith('\n')) {
        out += ' '
      }
      out += text
      continue
    }
    const comment = part.text.replace(/\s+/g, ' ').trim()
    if (!comment) {
      continue
    }
    // 注释独立成行，别缀在代码后面
    if (out && !out.endsWith('\n')) {
      out = out.trimEnd() + '\n'
    }
    out += comment + '\n'
  }
  return out
    .replace(/;\s*\n/g, ';\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

class SqlUtil {
  private readonly sql: Ref<string>
  private readonly options: SqlOptions

  constructor(sql: Ref<string>, options: SqlOptions) {
    this.sql = sql
    this.options = options
  }

  private write = (value: string) => {
    this.sql.value = value
    return value
  }

  private guard = () => {
    if (!unref(this.sql)) {
      message.info('请输入内容')
      return false
    }
    return true
  }

  /** 按当前方言/关键字大小写/缩进重排，语法错误只提示不改内容 */
  private reformat = (source: string) => {
    const { dialect, keywordCase, useTabs } = this.options
    try {
      return this.write(
        format(source, {
          language: dialect,
          keywordCase,
          useTabs,
          indentStyle: 'standard',
          linesBetweenQueries: 1
        })
      )
    } catch (e) {
      message.error((e as Error).message || 'SQL 解析失败')
      return unref(this.sql)
    }
  }

  format = (): string => {
    if (!this.guard()) {
      return unref(this.sql)
    }
    // sql-formatter 本来就保留注释，去注释要先剥再排
    const source = this.options.keepComments ? unref(this.sql) : stripSqlComments(unref(this.sql))
    return this.reformat(source)
  }

  compress = (): string => {
    if (!this.guard()) {
      return unref(this.sql)
    }
    const source = unref(this.sql)
    if (this.options.keepComments) {
      return this.write(minifyKeepingComments(source))
    }
    return this.write(minifySql(stripSqlComments(source)))
  }

  /** 切关键字大小写并立即重排，选择同时落到缓存 */
  setKeywordCase = (keywordCase: KeywordCase): string => {
    if (!this.guard()) {
      return unref(this.sql)
    }
    this.options.keywordCase = keywordCase
    return this.reformat(
      this.options.keepComments ? unref(this.sql) : stripSqlComments(unref(this.sql))
    )
  }
}

export const useSqlUtil = (sql: Ref<string>, options: SqlOptions): SqlUtil =>
  new SqlUtil(sql, options)
