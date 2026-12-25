import { computed, type Ref, ref } from 'vue'
import { stringify } from 'qs'
import { message, notification } from 'ant-design-vue'
// @ts-ignore
import { jsonlint } from '@/utils/jsonlint'
import { isArray, isBoolean, isJsonString, isObject, isString } from '@/utils/is.ts'

type ClearType = 'null' | 'string' | 'boolean' | 'object' | 'array' | 'valueRegExp' | 'keyRegExp'
export type ClearOption = {
  title: string;
  key: ClearType;
  checked: boolean;
  case: string[];
  value?: string;
  placeholder?: string;
}

type JsonType = string | object | any
type JsonResult = {
  value: JsonType;
  error: boolean;
  message: string;
}

const controlChars: { [key: string]: string } = {
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t'
}

/**
 * 转义字符串字面量内的裸控制字符
 *
 * 双引号文本解包一层后，内层常残留日志/toString 带出的裸换行，JSON 规范不允许其出现在字符串字面量中，
 * 直接 JSON.parse 会报 Bad control character。此处只处理字符串内部，结构空白保持原样。
 *
 * @param text 解包后的文本
 */
export const escapeControlChars = (text: string): string => {
  let result = ''
  let inString = false
  let escaped = false
  for (const char of text) {
    if (escaped) {
      escaped = false
    } else if (inString && char === '\\') {
      escaped = true
    } else if (char === '"') {
      inString = !inString
    } else if (inString && char.charCodeAt(0) < 0x20) {
      result += controlChars[char] || `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
      continue
    }
    result += char
  }
  return result
}

/**
 * JSONUtil
 *
 * @param json JSON
 */
class JSONUtil {

  /**
   * 原始JSON
   */
  private originJson: Ref<JsonType>

  /**
   * 计算结果
   */
  private result = computed<JsonResult>(() => {
    return { value: this.originJson, error: false, message: '' }
  })

  constructor(json: Ref<JsonType>) {
    this.originJson = json
  }

  /**
   * 获取原始JSON
   */
  private getOriginJson(): JsonType {
    return this.originJson.value
  }

  /**
   * 获取结果
   */
  private getResult = (): JsonResult => {
    return this.result.value
  }

  /**
   * 设置结果值
   *
   * @param value 值
   */
  private setResultValue = (value: JsonType, updateOriginJson: boolean = true): void => {
    this.result.value.value = value
    // 更新入参值
    if (updateOriginJson) {
      this.originJson.value = value
    }
  }

  private error = (value: JsonType, message: string) => {
    this.result.value.value = value
    this.result.value.error = true
    this.result.value.message = message
    return this.result.value
  }

  private isError = () => {
    return this.result.value.error
  }

  /**
   * 格式化校验
   *
   * @param tip 是否提示
   * @param throwError 是否抛异常
   */
  public formatValidate = (tip: boolean = true, throwError?: boolean): JsonResult => {
    // result 无响应式依赖，computed 只求值一次，上次失败写入的 error/message 会残留，须先复位
    this.result.value.error = false
    this.result.value.message = ''
    const originValue = this.getOriginJson()
    if (!originValue || originValue === '') {
      if (tip) {
        message.info('请输入内容')
      }
      return this.error('', '请输入内容')
    }
    let formatValue
    try {
      const tabCount = 4;
      const lintValue = jsonlint.parse(originValue)

      if (isObject(lintValue) || isArray(lintValue)) {
        formatValue = JSON.stringify(lintValue, null, tabCount)
      } else if (isString(lintValue)) {
        formatValue = JSON.stringify(JSON.parse(escapeControlChars(lintValue)), null, tabCount)
      } else if (isObject(originValue) || isArray(originValue)) {
        formatValue = JSON.stringify(originValue, null, tabCount)
      } else {
        formatValue = JSON.stringify(JSON.parse(originValue), null, tabCount)
      }
    } catch (e: any) {
      if (e?.name === 'Error' || e?.name === 'SyntaxError' || e?.name === 'ReferenceError') {
        this.error(originValue as string, e?.message)
      }
      formatValue = originValue as string
    }
    if (tip) {
      if (this.isError()) {
        notification.error({
          message: 'JSON格式错误',
          description: this.getResult().message,
          placement: 'topRight'
        })
      } else if (formatValue !== this.originJson.value) {
        message.success('正确的JSON')
        this.setResultValue(formatValue)
      }
    }
    if (throwError && this.isError()) {
      throw new Error(this.getResult().message)
    }
    return this.getResult()
  }

  /**
   * 压缩
   */
  public compress = (): JsonResult => {
    this.formatValidate()
    if (!this.isError()) {
      const value = JSON.stringify(JSON.parse(this.getOriginJson()))
      this.setResultValue(value)
    }
    return this.getResult()
  }

  /**
   * 深度去除转义
   *
   * @param suffix 是否带' [@String]'后缀
   */
  public deepDelEscape = (suffix: boolean): JsonResult => {
    const deepJsonForDelEscape = (json: Ref<any>, suffix: boolean) => {
      if (isArray(json.value)) {
        for (const obj of json.value) {
          deepJsonForDelEscape(ref(obj), suffix)
        }
      } else if (isObject(json.value)) {
        const suffixStr = ' [@String]'
        for (let key in json.value) {
          const value = json.value[key]
          // 解包一层后内层常残留裸控制字符，isJsonString 会把它当非 JSON 静默跳过，故先转义再判定与解析
          const jsonText = isString(value) ? escapeControlChars(value) : value
          if (isJsonString(jsonText)) {
            delete json.value[key]
            key = suffix ? key + suffixStr : key
            json.value[key] = JSON.parse(jsonText)
            deepJsonForDelEscape(ref(json.value[key]), suffix)
          } else {
            if (!suffix && key.endsWith(suffixStr)) {
              deepJsonForDelEscape(ref(value), suffix)
              delete json.value[key]
              json.value[key.substring(0, key.length - suffixStr.length)] = value
            } else {
              deepJsonForDelEscape(ref(value), suffix)
            }
          }
        }
      }
    }
    this.formatValidate()
    if (!this.isError()) {
      const value = ref(JSON.parse(this.getOriginJson()))
      deepJsonForDelEscape(value, suffix)
      this.setResultValue(JSON.stringify(value.value))
      this.formatValidate(false)
    }
    return this.getResult()
  }


  /**
   * 整体是引号包裹的 JSON 文本时先解包一层
   *
   * 直接对 `"{\"a\":1}"` 替换 \" 会残留首尾引号，得到非法 JSON；内容本身不是 JSON 的引号文本（如 `"hello"`）保持原样。
   *
   * @param value 原始文本
   */
  private unwrapQuotedJson = (value: string): string => {
    if (!value.startsWith('"') || !value.endsWith('"')) {
      return value
    }
    try {
      // 内层同样可能残留裸控制字符，解包后再转义一次，保证结果仍是合法 JSON
      const text = escapeControlChars(JSON.parse(escapeControlChars(value)))
      return isJsonString(text) ? text : value
    } catch (e) {
      return value
    }
  }

  /**
   * 去除转义
   */
  public delEscape = (): JsonResult => {
    const value = this.getOriginJson() || ''
    this.setResultValue(this.unwrapQuotedJson(value).replace(/\\"/g, '"'))
    return this.getResult()
  }

  /**
   * 转义
   */
  public escape = (): JsonResult => {
    const value = this.getOriginJson() || ''
    this.setResultValue(value.replace(/"/g, '\\"'))
    return this.getResult()
  }

  /**
   * 字段排序
   *
   * @param asc 是否升序
   */
  public fieldSort = (asc: boolean): JsonResult => {
    const deepFieldSort = (json: any, asc: boolean): any => {
      if (isArray(json)) {
        // set types: 'string' | 'number' | 'bigint' | 'boolean' | 'symbol' | 'undefined' | 'object' | 'function'
        const set = new Set(json.map(item => typeof item))
        if (set.size > 1 || set.has('symbol') || set.has('undefined') || set.has('object') || set.has('function')) {
          const arr: any[] = []
          for (const item of json) {
            arr.push(deepFieldSort(item, asc))
          }
          return arr
        } else if (set.size === 1 && (set.has('string') || set.has('number') || set.has('bigint') || set.has('boolean'))) {
          return asc ? json.sort() : json.sort().reverse()
        }
      } else if (isObject(json)) {
        const sortedKeys = asc ? Object.keys(json).sort() : Object.keys(json).sort().reverse()
        const sortedObj: { [key: string]: any } = {}
        for (const key of sortedKeys) {
          if (isObject(json[key]) || isArray(json[key])) {
            sortedObj[key] = deepFieldSort(json[key], asc)
          } else {
            sortedObj[key] = json[key]
          }
        }
        return sortedObj
      }
      return json
    }
    this.formatValidate()
    if (!this.isError()) {
      const json = JSON.parse(this.getOriginJson())
      this.setResultValue(JSON.stringify(deepFieldSort(json, asc)))
      this.formatValidate(false)
    }
    return this.getResult()
  }

  /**
   * JSON清理
   *
   * @param options 清理选项
   */
  public clearJson = (options: ClearOption[]): JsonResult => {
    const deepClearJson = (json: any) => {
      if (isArray(json)) {
        for (const item of json) {
          deepClearJson(item)
          if (needDelete(null, item)) {
            delete json[item]
          }
        }
      } else if (isObject(json)) {
        for (const key in json) {
          deepClearJson(json[key])
          if (needDelete(key, json[key])) {
            delete json[key]
          }
        }
      }
      if (needDelete(null, json)) {
        return ''
      }
      return json
    }

    const clearChecked = (key: ClearType): boolean => {
      return (options.find(op => op.key === key)?.checked || false)
    }

    const clearValue = (key: ClearType): string => {
      return (options.find(op => op.key === key)?.value || '')
    }

    const needDelete = (key: string | null, value: any): boolean => {
      let del: boolean = false
      if (value === null || value === undefined) {
        del = del || clearChecked('null')
      } else if (isString(value)) {
        del = del || clearChecked('string') && value.trim().length === 0
      } else if (isBoolean(value)) {
        del = del || clearChecked('boolean') && !value
      } else if (isObject(value)) {
        del = del || clearChecked('object') && Object.keys(value).length === 0
      } else if (isArray(value)) {
        del = del || clearChecked('array') && value.length === 0
      }
      if (key !== null) {
        const match = key.match(clearValue('keyRegExp'))
        del = del || clearChecked('keyRegExp') && match !== null && match.length > 0
      }
      if (isString(value)) {
        const match = value.match(clearValue('valueRegExp'))
        del = del || clearChecked('valueRegExp') && match !== null && match.length > 0
      }
      return del
    }
    this.formatValidate()
    if (!this.isError()) {
      const val = deepClearJson(JSON.parse(this.getOriginJson()))
      this.setResultValue(val ? JSON.stringify(val) : val)
      this.formatValidate(false)
    }
    return this.getResult()
  }

  /**
   * 转GET请求字符串
   */
  public toGetParams = (): JsonResult => {
    this.formatValidate(true)
    if (this.isError()) {
      this.setResultValue('', false)
      return this.getResult()
    }
    this.setResultValue(stringify(JSON.parse(this.getOriginJson())), false)
    return this.getResult()
  }
}

export const useJSONUtil = (json: Ref<JsonType>): JSONUtil => {
  return new JSONUtil(json)
}
