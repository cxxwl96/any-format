import Papa from 'papaparse'

export type Cell = string | number | boolean | null | undefined
export type Table = { columns: string[]; rows: Cell[][] }

export type CsvOptions = {
  delimiter: string
  header: boolean
  dynamicTyping: boolean
  skipEmptyLines: boolean
}

export const DEFAULT_CSV_OPTIONS: CsvOptions = {
  delimiter: '',
  header: true,
  dynamicTyping: false,
  skipEmptyLines: true
}

/** 输入是 JSON 还是分隔符文本，按首个非空字符判 */
export const detectKind = (text: string): 'json' | 'csv' => {
  const head = text.trim().charAt(0)
  return head === '[' || head === '{' ? 'json' : 'csv'
}

const cellText = (value: Cell) => {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

const tableFromJson = (data: unknown): Table => {
  if (Array.isArray(data)) {
    if (data.length && Array.isArray(data[0])) {
      const width = Math.max(...(data as unknown[][]).map((row) => row.length))
      return {
        columns: Array.from({ length: width }, (_, index) => `列${index + 1}`),
        rows: (data as unknown[][]).map((row) =>
          row.map((cell) => (typeof cell === 'object' ? JSON.stringify(cell) : (cell as Cell)))
        )
      }
    }
    const columns: string[] = []
    ;(data as Record<string, unknown>[]).forEach((row) => {
      if (row && typeof row === 'object') {
        Object.keys(row).forEach((key) => {
          if (!columns.includes(key)) {
            columns.push(key)
          }
        })
      }
    })
    if (!columns.length) {
      return {
        columns: ['值'],
        rows: (data as unknown[]).map((item) => [
          typeof item === 'object' ? JSON.stringify(item) : (item as Cell)
        ])
      }
    }
    return {
      columns,
      rows: (data as Record<string, unknown>[]).map((row) =>
        columns.map((key) => {
          const value = row?.[key]
          return typeof value === 'object' && value !== null
            ? JSON.stringify(value)
            : (value as Cell)
        })
      )
    }
  }
  if (data && typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>)
    return {
      columns: ['key', 'value'],
      rows: entries.map(([key, value]) => [
        key,
        typeof value === 'object' && value !== null ? JSON.stringify(value) : (value as Cell)
      ])
    }
  }
  return { columns: [], rows: [] }
}

const tableFromCsv = (text: string, options: CsvOptions) => {
  const result = Papa.parse<Record<string, string> | string[]>(text, {
    delimiter: options.delimiter,
    header: options.header,
    dynamicTyping: options.dynamicTyping,
    skipEmptyLines: options.skipEmptyLines
  })
  // 表头字段在 meta.fields 上（header 模式才有），直接放 result 顶层是拿不到的
  const fields = ((result.meta.fields ?? []) as unknown[]).map((field) => String(field))
  const rows = result.data.map((row) => {
    if (Array.isArray(row)) {
      return row.map((cell) => (typeof cell === 'object' ? JSON.stringify(cell) : (cell as Cell)))
    }
    return fields.map((field) => {
      const value = (row as Record<string, unknown>)[field]
      return typeof value === 'object' && value !== null ? JSON.stringify(value) : (value as Cell)
    })
  })
  const width = Math.max(fields.length, ...rows.map((row) => row.length))
  const columns = fields.length
    ? fields
    : Array.from({ length: width }, (_, index) => `列${index + 1}`)
  return {
    table: {
      columns,
      rows: rows.map(
        (row) => [...row, ...Array(Math.max(0, columns.length - row.length)).fill('')] as Cell[]
      )
    },
    errors: result.errors.map((error) => error.message)
  }
}

export const toTable = (text: string, options: CsvOptions): { table: Table; errors: string[] } => {
  if (!text.trim()) {
    return { table: { columns: [], rows: [] }, errors: [] }
  }
  if (detectKind(text) === 'json') {
    try {
      return { table: tableFromJson(JSON.parse(text)), errors: [] }
    } catch (e) {
      return { table: { columns: [], rows: [] }, errors: [(e as Error).message] }
    }
  }
  return tableFromCsv(text, options)
}

export const tableToCsv = (table: Table, delimiter: string) =>
  Papa.unparse(
    { fields: table.columns, data: table.rows.map((row) => row.map((cell) => cellText(cell))) },
    delimiter && delimiter !== ',' ? { delimiter } : {}
  )

/** 表头模式给对象数组，否则给二维数组，和解析选项保持对称 */
export const tableToJson = (table: Table, header: boolean) => {
  const data = header
    ? table.rows.map((row) =>
      Object.fromEntries(table.columns.map((column, index) => [column, row[index] ?? '']))
    )
    : table.rows
  return JSON.stringify(data, null, 2)
}

const escapeCell = (value: Cell) => cellText(value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')

/** Markdown 表格无法表达合并和空表头，缺列时补空串 */
export const tableToMarkdown = (table: Table) => {
  if (!table.columns.length) {
    return ''
  }
  const head = `| ${table.columns.map((column) => escapeCell(column) || ' ').join(' | ')} |`
  const divider = `| ${table.columns.map(() => '---').join(' | ')} |`
  const body = table.rows.map(
    (row) => `| ${table.columns.map((_, index) => escapeCell(row[index])).join(' | ')} |`
  )
  return [head, divider, ...body].join('\n')
}

/** 表格里按列排序需要稳定的空值处理 */
export const sortCells = (a: Cell, b: Cell) => {
  const an = a === null || a === undefined || a === ''
  const bn = b === null || b === undefined || b === ''
  if (an && bn) {
    return 0
  }
  if (an) {
    return -1
  }
  if (bn) {
    return 1
  }
  const numeric = typeof a === 'number' && typeof b === 'number'
  if (numeric) {
    return (a as number) - (b as number)
  }
  return cellText(a).localeCompare(cellText(b), 'zh-Hans-CN')
}

export const SAMPLE_CSV = `name,lang,stars
any-format,vue,128
monaco-editor,typescript,95000
papaparse,javascript,20000`
