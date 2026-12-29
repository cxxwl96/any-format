export type UrlPart = { label: string; value: string }

/** 用户常粘贴没有协议头的链接，补 http:// 才进得了 URL 解析器 */
export const normalizeUrl = (raw: string) => {
  const text = raw.trim().replace(/\s+/g, '')
  if (!text) {
    return ''
  }
  return /^[a-z][a-z0-9+.-]*:/i.test(text) || text.startsWith('//') ? text : `http://${text}`
}

export const parseUrl = (raw: string): URL | null => {
  try {
    return new URL(normalizeUrl(raw))
  } catch (e) {
    return null
  }
}

export const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '))
  } catch (e) {
    return text
  }
}

export const safeEncode = (text: string) => encodeURIComponent(text)

export type Param = { id: number; key: string; value: string }

let paramSeed = 0
export const nextParamId = () => ++paramSeed

export const paramsFromSearch = (search: string): Param[] =>
  search
    .replace(/^[?#&]/, '')
    .split('&')
    .filter((pair) => pair.length > 0)
    .map((pair) => {
      const index = pair.indexOf('=')
      const rawKey = index === -1 ? pair : pair.slice(0, index)
      const rawValue = index === -1 ? '' : pair.slice(index + 1)
      return { id: nextParamId(), key: safeDecode(rawKey), value: safeDecode(rawValue) }
    })

export const searchFromParams = (params: Param[]) => {
  const pairs = params
    .filter((param) => param.key !== '')
    .map((param) =>
      param.value === ''
        ? safeEncode(param.key)
        : `${safeEncode(param.key)}=${safeEncode(param.value)}`
    )
  return pairs.length ? `?${pairs.join('&')}` : ''
}

export const buildUrl = (base: URL, params: Param[]) => {
  const clone = new URL(base.href)
  clone.search = searchFromParams(params)
  return clone.toString()
}

/** a、a[]、a[0]、a[b] 四种写法拆成路径 token，空 token 表示追加 */
type PathToken = string | number | null
const splitKey = (key: string): PathToken[] => {
  const head = key.slice(0, key.indexOf('[') === -1 ? key.length : key.indexOf('['))
  const tokens: PathToken[] = head ? [head] : []
  for (const match of key.matchAll(/\[([^[\]]*)\]/g)) {
    const raw = match[1]
    if (raw === '') {
      tokens.push(null)
    } else if (/^\d+$/.test(raw)) {
      tokens.push(Number(raw))
    } else {
      tokens.push(safeDecode(raw))
    }
  }
  return tokens
}

const isArrayToken = (token: PathToken) => token === null || typeof token === 'number'

/** query 按 PHP/jQuery 的方括号语法还原成嵌套对象，重名键自动收成数组 */
export const nestParams = (params: Param[]) => {
  const root: Record<string, any> = {}
  for (const { key, value } of params) {
    if (!key) {
      continue
    }
    const path = splitKey(key)
    if (!path.length) {
      continue
    }
    let cursor: any = root
    for (let i = 0; i < path.length; i++) {
      const token = path[i]
      const last = i === path.length - 1
      if (token === null) {
        if (!Array.isArray(cursor)) {
          break
        }
        if (last) {
          cursor.push(value)
        } else {
          const next: any[] = []
          cursor.push(next)
          cursor = next
        }
        continue
      }
      const name = String(token)
      const exists = Array.isArray(cursor)
        ? false
        : Object.prototype.hasOwnProperty.call(cursor, name)
      if (last) {
        if (exists && !Array.isArray(cursor[name])) {
          cursor[name] = [cursor[name], value]
        } else if (exists) {
          cursor[name].push(value)
        } else {
          cursor[name] = value
        }
        break
      }
      if (!exists) {
        cursor[name] = isArrayToken(path[i + 1]) ? [] : {}
      } else if (typeof cursor[name] !== 'object' || cursor[name] === null) {
        cursor[name] = isArrayToken(path[i + 1]) ? [] : {}
      }
      cursor = cursor[name]
    }
  }
  return root
}

export type CurlOptions = {
  method: string
  url: string
  headers: Param[]
  body: string
  compressed: boolean
  insecure: boolean
}

/** 单引号包裹并把内部的单引号按 shell 规则转义，避免复制出去就把用户的 shell 打断 */
const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

export const buildCurl = (options: CurlOptions) => {
  const lines = ['curl']
  if (options.method.toUpperCase() !== 'GET') {
    lines.push(`-X ${options.method.toUpperCase()}`)
  }
  if (options.compressed) {
    lines.push('--compressed')
  }
  if (options.insecure) {
    lines.push('-k')
  }
  options.headers
    .filter((header) => header.key)
    .forEach((header) => lines.push(`-H ${shellQuote(`${header.key}: ${header.value}`)}`))
  if (options.body) {
    lines.push(`--data-raw ${shellQuote(options.body)}`)
  }
  lines.push(shellQuote(options.url))
  return lines.join(' \\\n  ')
}

/** 参数值像 Base64 就顺手给个解码预览，省去来回切页 */
export const tryBase64 = (text: string): string => {
  const body = text.trim()
  if (body.length < 8 || !/^[A-Za-z0-9+/_-]+=*$/.test(body)) {
    return ''
  }
  try {
    const decoded = decodeURIComponent(
      [...atob(body.replace(/-/g, '+').replace(/_/g, '/'))]
        .map((ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join('')
    )
    return /^[\x20-\x7e\u4e00-\u9fa5]+$/.test(decoded) ? decoded : ''
  } catch (e) {
    return ''
  }
}
