import type { Component } from 'vue'

export interface MenuItem {
  label: string
  key: string
  component: any
  icon?: Component | string
  /** 侧栏分组名；数组里同一组的项必须相邻，分组按相邻项聚合 */
  group?: string
  /** ⌘K 搜索别名：中英文叫法、常见关键词，只在面板里参与匹配，不进侧栏 */
  keywords?: string[]
  hideHeader?: boolean
  hideFooter?: boolean
  hide?: boolean
  fullContent?: boolean
}

// 分组顺序即数组顺序，工具变多时按组插进去就行；menus[0] 是默认页
const menus: MenuItem[] = [
  {
    label: 'Formatter',
    key: 'Formatter',
    group: '格式化',
    icon: 'fluent-mdl2:format-painter',
    keywords: [
      '格式化',
      '美化',
      '压缩',
      'json',
      'xml',
      'yaml',
      'toml',
      'sql',
      'markdown',
      'log',
      '日志',
      'jsonpath'
    ],
    component: () => import('@/views/formatter/Formatter.vue')
  },
  {
    label: '表格',
    key: 'Table',
    group: '格式化',
    icon: 'tabler:table',
    keywords: ['csv', 'tsv', 'json', 'markdown', '表格', '互转', 'excel', '分隔符'],
    component: () => import('@/views/table/TableView.vue')
  },
  {
    label: 'Comparator',
    key: 'Comparator',
    group: '对比与编辑',
    icon: 'ix:compare',
    keywords: ['对比', '比较', '合并', 'diff', 'merge', '文件夹', '文件编辑', '编辑器'],
    component: () => import('@/views/comparator/Comparator.vue')
  },
  {
    label: 'Encoder',
    key: 'Encoder',
    group: '编码与加密',
    icon: 'material-symbols:security',
    keywords: ['编码', '解码', 'base64', 'url', 'unicode', 'md5', 'hash'],
    component: () => import('@/views/encode/Encoder.vue')
  },
  {
    label: 'JWT',
    key: 'Jwt',
    group: '编码与加密',
    icon: 'material-symbols:token',
    keywords: ['jwt', 'token', '令牌', 'claims', 'payload', 'header', '解码'],
    component: () => import('@/views/jwt/Jwt.vue')
  },
  {
    label: '哈希/加密',
    key: 'Crypto',
    group: '编码与加密',
    icon: 'tabler:hash',
    keywords: [
      'hash',
      'sha',
      'md5',
      'hmac',
      'aes',
      'des',
      '加密',
      '解密',
      'pbkdf2',
      '派生',
      '文件哈希',
      '校验'
    ],
    component: () => import('@/views/crypto/Crypto.vue')
  },
  {
    label: 'URL',
    key: 'UrlWorkbench',
    group: '编码与加密',
    icon: 'tabler:link',
    keywords: ['url', 'uri', 'query', '参数', '拆解', '拼接', 'curl', '转义', '编码'],
    component: () => import('@/views/url/UrlWorkbench.vue')
  },
  {
    label: '简/繁',
    key: 'OpenCC',
    group: '文本',
    icon: 'material-symbols:translate',
    keywords: ['简体', '繁体', '转换', '中文', 'opencc'],
    component: () => import('@/views/opencc/OpenCCTransfer.vue')
  },
  {
    label: 'RegExp',
    key: 'RegExp',
    group: '文本',
    icon: 'bi:regex',
    keywords: ['正则', '表达式', '匹配', '替换', '测试'],
    component: () => import('@/views/regexp/RegExp.vue')
  },
  {
    label: '文本清洗',
    key: 'TextClean',
    group: '文本',
    icon: 'material-symbols:cleaning-services',
    keywords: [
      '去重',
      '排序',
      '计数',
      '大小写',
      '全角',
      '半角',
      '零宽',
      '不可见字符',
      'trojan source',
      '空白'
    ],
    component: () => import('@/views/text/TextClean.vue')
  },
  {
    label: '时间戳',
    key: 'Timestamp',
    group: '时间与数据',
    icon: 'tabler:calendar-time',
    keywords: ['时间戳', '日期', 'unix', 'timestamp', '时区', '毫秒', '秒', '倒计时', '相差'],
    component: () => import('@/views/timestamp/Timestamp.vue')
  },
  {
    label: 'Cron',
    key: 'Cron',
    group: '时间与数据',
    icon: 'tabler:clock',
    keywords: ['定时', '表达式', '调度', '计划任务', '下次执行'],
    component: () => import('@/views/cron/Cron.vue')
  },
  {
    label: '生成器',
    key: 'Generator',
    group: '生成与换算',
    icon: 'tabler:numbers',
    keywords: ['uuid', 'guid', '随机', '口令', '密码', '强度', '随机数', 'hex', '字节'],
    component: () => import('@/views/generator/Generator.vue')
  },
  {
    label: '进制/单位',
    key: 'Radix',
    group: '生成与换算',
    icon: 'tabler:binary',
    keywords: ['进制', '二进制', '十六进制', 'oct', 'hex', '单位', '字节', '角度', '长度', '换算'],
    component: () => import('@/views/radix/Radix.vue')
  },
  {
    label: '文本绘图',
    key: 'Diagram',
    group: '图像',
    icon: 'tabler:sitemap',
    keywords: [
      '文本绘图',
      'plantuml',
      'mermaid',
      'flowchart',
      'graphviz',
      '流程图',
      '时序图',
      '甘特图',
      '图表',
      '架构图',
      '状态图',
      '类图',
      '用例图',
      '渲染'
    ],
    component: () => import('@/views/diagram/Diagram.vue')
  },
  {
    label: '画板',
    key: 'Excalidraw',
    group: '图像',
    icon: 'ant-design:highlight-twotone',
    keywords: [
      '画板',
      '白板',
      '手绘',
      '涂鸦',
      '画图',
      '绘图',
      'excalidraw',
      'board',
      '流程图',
      '草图'
    ],
    component: () => import('@/views/excalidraw/Excalidraw.vue'),
    hideHeader: true,
    hideFooter: true,
    fullContent: true
  },
  {
    label: '二维码/条形码',
    key: 'QRCode',
    group: '图像',
    icon: 'tabler:qrcode',
    keywords: ['二维码', '扫码', '解码', '识别', '条码', '条形码', 'barcode', 'code128', 'ean'],
    component: () => import('@/views/qrcode/QrCode.vue')
  },
  {
    label: '颜色',
    key: 'ColorTool',
    group: '图像',
    icon: 'tabler:palette',
    keywords: [
      '颜色',
      '色值',
      'hex',
      'rgb',
      'hsl',
      'oklch',
      '对比度',
      'wcag',
      '色阶',
      '主题令牌',
      '取色'
    ],
    component: () => import('@/views/color/ColorTool.vue')
  }
]

export interface MenuGroup {
  name: string
  items: MenuItem[]
}

/** 按相邻同组聚合成分组列表；无 group 的项自成一节，供侧栏分组渲染使用 */
export const groupMenus = (items: MenuItem[]): MenuGroup[] => {
  const groups: MenuGroup[] = []
  items.forEach((item) => {
    const name = item.group ?? ''
    const last = groups[groups.length - 1]
    if (last && last.name === name) {
      last.items.push(item)
    } else {
      groups.push({ name, items: [item] })
    }
  })
  return groups
}

export { menus }
