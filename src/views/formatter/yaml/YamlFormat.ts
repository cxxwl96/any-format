import YAML from 'js-yaml'
import { message } from 'ant-design-vue'
import { type Ref, unref } from 'vue'
import { parseDocument, visit, YAMLMap, YAMLSeq, type Document } from 'yaml'

export type YamlOptions = {
  indent: number
  sortKeys: boolean
  // 勾选后走 eemeli/yaml 的 Document 通道：js-yaml 的 load→dump 本身保不住注释
  keepComments: boolean
}

class YamlUtil {
  private readonly yaml: Ref<string>
  private readonly options: YamlOptions

  constructor(yaml: Ref<string>, options: YamlOptions) {
    this.yaml = yaml
    this.options = options
  }

  private write = (value: string) => {
    this.yaml.value = value
    return value
  }

  private guard = () => {
    if (!unref(this.yaml)) {
      message.info('请输入内容')
      return false
    }
    return true
  }

  /** 解析失败时把 js-yaml 带行列的报错原文提示出来，不改内容 */
  private load = () => {
    try {
      return YAML.load(unref(this.yaml)) as unknown
    } catch (e) {
      message.error((e as Error).message || 'YAML 解析失败')
      return undefined
    }
  }

  /** Document 通道：注释会跟着 AST 走，报错取第一条 */
  private parseDocument = (): Document.Parsed | undefined => {
    try {
      const doc = parseDocument(unref(this.yaml))
      if (doc.errors.length) {
        throw doc.errors[0]
      }
      return doc
    } catch (e) {
      message.error((e as Error).message || 'YAML 解析失败')
      return undefined
    }
  }

  format = (): string => {
    if (!this.guard()) {
      return unref(this.yaml)
    }
    if (this.options.keepComments) {
      const doc = this.parseDocument()
      if (!doc) {
        return unref(this.yaml)
      }
      try {
        return this.write(doc.toString({ indent: this.options.indent, lineWidth: 0 }))
      } catch (e) {
        message.error((e as Error).message || 'YAML 序列化失败')
        return unref(this.yaml)
      }
    }
    const data = this.load()
    if (data === undefined) {
      return unref(this.yaml)
    }
    return this.write(
      YAML.dump(data, {
        indent: this.options.indent,
        lineWidth: -1,
        sortKeys: this.options.sortKeys
      })
    )
  }

  /** 压缩：所有层级内联成 flow；勾保留注释时同样内联，注释仍挂在集合前后 */
  compress = (): string => {
    if (!this.guard()) {
      return unref(this.yaml)
    }
    if (this.options.keepComments) {
      const doc = this.parseDocument()
      if (!doc) {
        return unref(this.yaml)
      }
      visit(doc, (_key, node) => {
        if (node instanceof YAMLMap || node instanceof YAMLSeq) {
          node.flow = true
        }
      })
      try {
        return this.write(doc.toString({ lineWidth: 0 }))
      } catch (e) {
        message.error((e as Error).message || 'YAML 序列化失败')
        return unref(this.yaml)
      }
    }
    const data = this.load()
    if (data === undefined) {
      return unref(this.yaml)
    }
    return this.write(YAML.dump(data, { flowLevel: 0, lineWidth: -1 }))
  }

  validate = (): boolean => {
    if (!this.guard()) {
      return false
    }
    if (this.options.keepComments) {
      if (!this.parseDocument()) {
        return false
      }
      message.success('YAML 合法')
      return true
    }
    const data = this.load()
    if (data === undefined) {
      return false
    }
    message.success('YAML 合法')
    return true
  }
}

export const useYamlUtil = (yaml: Ref<string>, options: YamlOptions): YamlUtil =>
  new YamlUtil(yaml, options)
