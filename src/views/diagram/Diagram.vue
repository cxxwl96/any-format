<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { EyeOutlined, ExpandOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons-vue'
import type { MermaidConfig } from 'mermaid'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import { isDark } from '@/views/setting/appSetting'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { useClipboard } from '@/utils/Clipboard'
import { useLocalCache } from '@/utils/CacheData'

type Engine = 'plantuml' | 'mermaid' | 'flowchart' | 'graphviz'

const ENGINE_OPTIONS: { label: string; value: Engine }[] = [
  { label: 'PlantUML', value: 'plantuml' },
  { label: 'Mermaid', value: 'mermaid' },
  { label: 'Flowchart', value: 'flowchart' },
  { label: 'Graphviz', value: 'graphviz' }
]

// 各引擎的官方主题；空数组 = 该引擎没有主题体系（选择器隐藏）
const THEME_OPTIONS: Record<Engine, { label: string; value: string }[]> = {
  mermaid: [
    { label: '默认', value: '' },
    { label: 'Default', value: 'default' },
    { label: 'Neutral', value: 'neutral' },
    { label: 'Dark', value: 'dark' },
    { label: 'Forest', value: 'forest' },
    { label: 'Base', value: 'base' },
    { label: 'Neo', value: 'neo' },
    { label: 'Neo Dark', value: 'neo-dark' },
    { label: 'Redux', value: 'redux' },
    { label: 'Redux Dark', value: 'redux-dark' },
    { label: 'Redux Color', value: 'redux-color' },
    { label: 'Redux Dark Color', value: 'redux-dark-color' },
    { label: 'Classic', value: 'classic' },
    { label: 'Classic Dark', value: 'classic-dark' }
  ],
  plantuml: [
    { label: '默认', value: '' },
    { label: 'Materia', value: 'materia' },
    { label: 'Cerulean', value: 'cerulean' },
    { label: 'Minty', value: 'minty' },
    { label: 'Spacelab', value: 'spacelab' },
    { label: 'Sketchy', value: 'sketchy' },
    { label: 'Superhero', value: 'superhero' },
    { label: 'Cyborg', value: 'cyborg' },
    { label: 'Hacker', value: 'hacker' }
  ],
  flowchart: [],
  graphviz: []
}

// ---- 各引擎的模板：下拉一键写入编辑器 ----
const TEMPLATES: Record<Engine, { label: string; code: string }[]> = {
  plantuml: [
    {
      label: '时序图',
      code: `@startuml
actor 用户
participant 前端
participant 服务端
database 数据库

用户 -> 前端: 发起请求
前端 -> 服务端: 调用接口
服务端 -> 数据库: 读写数据
数据库 --> 服务端: 返回结果
服务端 --> 前端: 响应数据
前端 --> 用户: 展示结果
@enduml
`
    },
    {
      label: '用例图',
      code: `@startuml
left to right direction
actor 用户
actor 管理员

rectangle 系统 {
  用户 -- (登录)
  用户 -- (查看报表)
  管理员 -- (管理用户)
  管理员 -- (配置参数)
}
@enduml
`
    },
    {
      label: '类图',
      code: `@startuml
class Animal {
  +String name
  +eat()
}
class Dog {
  +bark()
}
class Cat {
  +meow()
}

Animal <|-- Dog
Animal <|-- Cat
@enduml
`
    },
    {
      label: '活动图',
      code: `@startuml
start
:接收请求;
if (参数合法?) then (是)
  :处理业务;
  :返回结果;
else (否)
  :返回错误提示;
endif
stop
@enduml
`
    }
  ],
  mermaid: [
    {
      label: '流程图',
      code: `flowchart LR
  A[输入文本] --> B{语法合法?}
  B -- 是 --> C[渲染 SVG]
  B -- 否 --> D[提示错误]
  C --> E[下载 SVG / PNG]
`
    },
    {
      label: '时序图',
      code: `sequenceDiagram
  participant U as 用户
  participant F as 前端
  participant S as 服务端
  U->>F: 点击按钮
  F->>S: 请求接口
  S-->>F: 返回数据
  F-->>U: 展示结果
`
    },
    {
      label: '甘特图',
      code: `gantt
  title 项目排期
  dateFormat YYYY-MM-DD
  section 开发
  需求分析 :a1, 2026-01-01, 7d
  编码实现 :a2, after a1, 14d
  section 测试
  功能测试 :a3, after a2, 7d
`
    },
    {
      label: '状态图',
      code: `stateDiagram-v2
  [*] --> 待支付
  待支付 --> 已支付 : 付款成功
  已支付 --> 已发货 : 商家发货
  已支付 --> 已退款 : 申请退款
  已发货 --> 已完成 : 确认收货
  已完成 --> [*]
`
    },
    {
      label: '饼图',
      code: `pie title 工时占比
  "开发" : 50
  "测试" : 30
  "文档" : 20
`
    }
  ],
  flowchart: [
    {
      label: '基础流程',
      code: `st=>start: 开始
op=>operation: 处理请求
cond=>condition: 参数合法?
err=>operation: 返回错误
e=>end: 结束

st->op->cond
cond(yes)->e
cond(no)->err
err->e
`
    },
    {
      label: '循环处理',
      code: `st=>start: 开始
op=>operation: 取下一条
cond=>condition: 还有数据?
work=>operation: 处理
e=>end: 结束

st->op->cond
cond(yes)->work->op
cond(no)->e
`
    }
  ],
  graphviz: [
    {
      label: '有向图',
      code: `digraph G {
  rankdir=LR;
  A [label="开始"];
  B [label="处理"];
  C [label="结束"];
  A -> B -> C;
}
`
    },
    {
      label: '无向图',
      code: `graph G {
  A -- B;
  B -- C;
  C -- D;
  D -- A;
}
`
    },
    {
      label: '子图分组',
      code: `digraph G {
  rankdir=LR;
  subgraph cluster_0 {
    label="前端";
    A [label="页面"]; B [label="组件"];
  }
  subgraph cluster_1 {
    label="服务端";
    C [label="接口"];
  }
  A -> B [label="渲染"];
  B -> C [label="请求"];
}
`
    }
  ]
}

// ---- 引擎与文本：每个引擎各留一份内容，切换互不覆盖 ----
const pageCache = useLocalCache('Diagram')
const saved = pageCache.load() as {
  engine?: Engine
  texts?: Partial<Record<Engine, string>>
  themes?: Partial<Record<Engine, string>>
} | null
const engine = ref<Engine>(saved?.engine ?? 'plantuml')
const texts = ref<Record<Engine, string>>({
  plantuml: TEMPLATES.plantuml[0].code,
  mermaid: TEMPLATES.mermaid[0].code,
  flowchart: TEMPLATES.flowchart[0].code,
  graphviz: TEMPLATES.graphviz[0].code,
  ...(saved?.texts || {})
})
// ---- 官方主题：mermaid 用内置主题，PlantUML 用官方 stdlib 的 !theme 指令；空值 = 默认（mermaid 跟随明暗）----
const themes = ref<Record<Engine, string>>({
  plantuml: '',
  mermaid: '',
  flowchart: '',
  graphviz: '',
  ...(saved?.themes || {})
})
watch(
  [engine, texts, themes],
  () => pageCache.cache({ engine: engine.value, texts: texts.value, themes: themes.value }),
  { deep: true }
)

const editCache = useEditCache<EditCacheData>('Diagram', {
  mode: 'edit',
  language: usedLang('plaintext'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})
const value = computed({
  get: () => texts.value[engine.value],
  set: (v) => (texts.value[engine.value] = v)
})
// 左右两栏同高：编辑器给固定高度，预览区跟着滚动
const paneHeight = 'calc(100vh - 300px)'

// ---- 渲染：mermaid/graphviz/flowchart 本地渲染，PlantUML 走官方服务器 ----
const svg = ref('')
const svgSize = ref({ w: 0, h: 0 })
const errorText = ref('')
const rendering = ref(false)
const previewOpen = ref(false)
let renderSeq = 0

const measureSvg = (text: string) => {
  const el = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement
  const read = (name: string) => parseFloat(el.getAttribute(name) || '')
  const vb = (el.getAttribute('viewBox') || '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
  return { w: read('width') || vb[2] || 0, h: read('height') || vb[3] || 0 }
}

// Raphael 画出的 svg 只有 width/height 没有 viewBox，补上才能被 CSS 等比缩放
const ensureViewBox = (text: string, w: number, h: number) => {
  if (!w || !h || /<svg[^>]*viewBox\s*=/.test(text)) {
    return text
  }
  return text.replace(/<svg([^>]*)>/, `<svg$1 viewBox="0 0 ${w} ${h}">`)
}

// PlantUML ~1 编码：zlib deflate + 自定义 base64 字母表
const encodePlantUml = async (text: string) => {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'))
  const data = new Uint8Array(await new Response(stream).arrayBuffer())
  const alpha = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
  let out = ''
  for (let i = 0; i < data.length; i += 3) {
    const b1 = data[i]
    const b2 = data[i + 1]
    const b3 = data[i + 2]
    out += alpha[b1 >> 2]
    out += alpha[((b1 & 3) << 4) | ((b2 ?? 0) >> 4)]
    out += alpha[(((b2 ?? 0) & 15) << 2) | ((b3 ?? 0) >> 6)]
    out += alpha[(b3 ?? 0) & 63]
  }
  return out
}

const renderEngine = async (kind: Engine, code: string) => {
  switch (kind) {
    case 'mermaid': {
      const mermaid = (await import('mermaid')).default
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: (themes.value.mermaid ||
          (isDark.value ? 'dark' : 'neutral')) as MermaidConfig['theme']
      })
      await mermaid.parse(code)
      const result = await mermaid.render(`af-diagram-${renderSeq}`, code)
      const { w, h } = measureSvg(result.svg)
      return { text: result.svg, width: result.width || w, height: result.height || h }
    }
    case 'graphviz': {
      const { instance } = await import('@viz-js/viz')
      const viz = await instance()
      const text = viz.renderSVGElement(code).outerHTML
      const { w, h } = measureSvg(text)
      return { text: ensureViewBox(text, w, h), width: w, height: h }
    }
    case 'flowchart': {
      const FlowChart = (await import('flowchart.js')).default
      const chart = FlowChart.parse(code)
      const box = document.createElement('div')
      box.style.cssText = 'position:fixed;left:-99999px;top:0'
      document.body.appendChild(box)
      try {
        chart.drawSVG(box, {})
        const el = box.querySelector('svg')
        if (!el) {
          throw new Error('流程图渲染失败')
        }
        const text = el.outerHTML
        const { w, h } = measureSvg(text)
        return { text: ensureViewBox(text, w, h), width: w, height: h }
      } finally {
        box.remove()
      }
    }
    case 'plantuml': {
      // 官方 stdlib 主题由服务器经 !theme 指令应用，指令须插在 @startuml 之后
      const themeName = themes.value.plantuml
      const themed = themeName ? code.replace(/@startuml/i, `@startuml\n!theme ${themeName}`) : code
      const res = await fetch(
        `https://www.plantuml.com/plantuml/svg/~1${await encodePlantUml(themed)}`
      )
      if (!res.ok) {
        throw new Error(`PlantUML 服务返回 ${res.status}，请检查语法或网络`)
      }
      const text = await res.text()
      const { w, h } = measureSvg(text)
      return { text: ensureViewBox(text, w, h), width: w, height: h }
    }
  }
}

const render = async () => {
  const code = value.value.trim()
  const seq = ++renderSeq
  if (!code) {
    svg.value = ''
    errorText.value = ''
    return
  }
  rendering.value = true
  try {
    const { text, width, height } = await renderEngine(engine.value, code)
    if (seq !== renderSeq) {
      return
    }
    svg.value = text
    svgSize.value = { w: width, h: height }
    errorText.value = ''
  } catch (e) {
    if (seq !== renderSeq) {
      return
    }
    errorText.value = (e as Error).message || '渲染失败，请检查语法'
    svg.value = ''
  } finally {
    if (seq === renderSeq) {
      rendering.value = false
    }
  }
}

// ---- 缩放：Ctrl/⌘+滚轮；自适应 = 在容器内等比放到最大且不裁剪 ----
const stageRef = ref<HTMLElement | null>(null)
const stageSize = ref({ w: 0, h: 0 })
const isFit = ref(true)
const zoom = ref(1)
const fitScale = computed(() => {
  const { w, h } = svgSize.value
  if (!w || !h || !stageSize.value.w || !stageSize.value.h) {
    return 1
  }
  return Math.min(stageSize.value.w / w, stageSize.value.h / h)
})
const scale = computed(() => (isFit.value ? fitScale.value : zoom.value))
const stepZoom = (delta: number) => {
  const start = isFit.value ? scale.value : zoom.value
  isFit.value = false
  zoom.value = Math.min(Math.max(start + delta, 0.25), 4)
}
const zoomIn = () => stepZoom(0.25)
const zoomOut = () => stepZoom(-0.25)
const fitZoom = () => {
  isFit.value = true
}
const holderStyle = computed(() => {
  const { w, h } = svgSize.value
  if (!w || !h) {
    return undefined
  }
  return { width: `${Math.round(w * scale.value)}px`, height: `${Math.round(h * scale.value)}px` }
})
// Ctrl/⌘+滚轮缩放；元素级 wheel 监听默认非 passive，可以直接 preventDefault 拦掉浏览器整页缩放
const handleWheel = (e: WheelEvent) => {
  if (!e.ctrlKey && !e.metaKey) {
    return
  }
  e.preventDefault()
  stepZoom(e.deltaY < 0 ? 0.1 : -0.1)
}

let resizeObserver: ResizeObserver | null = null
watch(
  stageRef,
  (el) => {
    resizeObserver?.disconnect()
    if (el) {
      resizeObserver = new ResizeObserver(([entry]) => {
        stageSize.value = { w: entry.contentRect.width, h: entry.contentRect.height }
      })
      resizeObserver.observe(el)
    }
  },
  { immediate: true, flush: 'post' }
)

// 右栏总高实时对齐左栏编辑器根元素的实际高度（Monaco 的 height 只作用在内部编辑区，外层还有工具栏和 Tip）
const editorWrapRef = ref<HTMLElement | null>(null)
const editorHeight = ref('')
let editorResizeObserver: ResizeObserver | null = null
watch(
  editorWrapRef,
  (el) => {
    editorResizeObserver?.disconnect()
    if (el) {
      editorResizeObserver = new ResizeObserver(([entry]) => {
        const h = entry.contentRect.height
        if (h > 100) {
          editorHeight.value = `${Math.round(h)}px`
        }
      })
      editorResizeObserver.observe(el)
    }
  },
  { immediate: true, flush: 'post' }
)

let timer = 0
watch(value, () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(render, 400)
})
onMounted(render)
watch(engine, () => {
  window.clearTimeout(timer)
  render()
})
watch(
  themes,
  () => {
    window.clearTimeout(timer)
    render()
  },
  { deep: true }
)
watch(isDark, render)
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  resizeObserver?.disconnect()
  editorResizeObserver?.disconnect()
})

const applyTemplate = ({ key }: { key: string | number }) => {
  const tpl = TEMPLATES[engine.value][Number(key)]
  if (tpl) {
    texts.value[engine.value] = tpl.code
  }
}

const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

const downloadSvg = () => {
  if (!svg.value) {
    message.info('先渲染出图')
    return
  }
  saveBlob(new Blob([svg.value], { type: 'image/svg+xml;charset=utf-8' }), 'diagram.svg')
}

const downloadPng = () => {
  if (!svg.value) {
    message.info('先渲染出图')
    return
  }
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth * 2
    canvas.height = img.naturalHeight * 2
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      message.error('当前浏览器不支持导出 PNG')
      return
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => blob && saveBlob(blob, 'diagram.png'), 'image/png')
  }
  img.onerror = () => message.error('SVG 转 PNG 失败')
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.value)}`
}

const copySvg = () => {
  if (!svg.value) {
    message.info('先渲染出图')
    return
  }
  useClipboard().copyText(svg.value)
}
</script>

<template>
  <div>
    <a-row :gutter="20">
      <a-col :xs="24" :sm="24" :md="12">
        <div ref="editorWrapRef">
          <MonacoEditor
            v-model="value"
            v-model:mode="editCache.mode"
            v-model:language="editCache.language"
            :modes="['edit']"
            :height="paneHeight"
            class="any-monaco-editor"
            placeholder="输入图表定义，可在顶部切换 PlantUML / Mermaid / Flowchart / Graphviz"
          >
            <template #title>
              <div class="tip-font">
                Tip：输入自动渲染；PlantUML 由官方服务器在线渲染，其余本地渲染
              </div>
            </template>
          </MonacoEditor>
        </div>
      </a-col>
      <a-col :xs="24" :sm="24" :md="12">
        <div class="preview-col" :style="{ height: editorHeight || paneHeight }">
          <div class="diagram-toolbar">
            <a-flex gap="small" align="center" wrap="wrap">
              <span class="toolbar-title">文本绘图</span>
              <a-select
                v-if="THEME_OPTIONS[engine].length"
                v-model:value="themes[engine]"
                :options="THEME_OPTIONS[engine]"
                size="small"
                style="width: 130px"
              />
            </a-flex>
            <a-flex gap="small" align="center" wrap="wrap">
              <a-select
                v-model:value="engine"
                :options="ENGINE_OPTIONS"
                size="small"
                style="width: 120px"
              />
              <a-dropdown>
                <a-button size="small">模板</a-button>
                <template #overlay>
                  <a-menu @click="applyTemplate">
                    <a-menu-item v-for="(t, i) in TEMPLATES[engine]" :key="i">{{
                        t.label
                      }}</a-menu-item>
                  </a-menu>
                </template>
              </a-dropdown>
              <a-tooltip title="预览" placement="topRight">
                <a-button
                  size="small"
                  :disabled="!svg"
                  aria-label="预览"
                  @click="previewOpen = true"
                >
                  <template #icon><EyeOutlined /></template>
                </a-button>
              </a-tooltip>
              <a-tooltip title="缩小" placement="topRight">
                <a-button
                  size="small"
                  :disabled="!svg || scale <= 0.25"
                  aria-label="缩小"
                  @click="zoomOut"
                >
                  <template #icon><ZoomOutOutlined /></template>
                </a-button>
              </a-tooltip>
              <span class="zoom-label">{{ Math.round(scale * 100) }}%</span>
              <a-tooltip title="放大" placement="topRight">
                <a-button
                  size="small"
                  :disabled="!svg || scale >= 4"
                  aria-label="放大"
                  @click="zoomIn"
                >
                  <template #icon><ZoomInOutlined /></template>
                </a-button>
              </a-tooltip>
              <a-tooltip title="自适应（铺满容器）" placement="topRight">
                <a-button
                  size="small"
                  :disabled="!svg || isFit"
                  aria-label="自适应"
                  @click="fitZoom"
                >
                  <template #icon><ExpandOutlined /></template>
                </a-button>
              </a-tooltip>
            </a-flex>
          </div>
          <a-alert v-if="errorText" type="error" show-icon :message="errorText" />
          <div
            v-else
            ref="stageRef"
            class="diagram-stage"
            :class="{ 'is-empty': !svg }"
            @wheel="handleWheel"
          >
            <a-spin :spinning="rendering">
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div v-if="svg" class="diagram-holder" :style="holderStyle" v-html="svg" />
              <div v-else class="tip-font diagram-empty">图表会渲染在这里</div>
            </a-spin>
          </div>
        </div>
      </a-col>
    </a-row>

    <AffixButtonGroup>
      <a-button type="primary" size="small" :disabled="!svg" @click="downloadSvg"
      >下载 SVG</a-button
      >
      <a-button size="small" :disabled="!svg" @click="downloadPng">下载 PNG</a-button>
      <a-button size="small" :disabled="!svg" @click="copySvg">复制 SVG</a-button>
    </AffixButtonGroup>

    <a-modal v-model:open="previewOpen" title="预览" :footer="null" width="860px" centered>
      <div class="preview-body">
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-if="svg" class="preview-holder" v-html="svg" />
      </div>
    </a-modal>
  </div>
</template>

<style scoped>
/* 右栏 = 工具栏 + 预览区，总高与左栏编辑器一致；预览区吃掉剩余高度 */
.preview-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.diagram-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-bottom: 6px;
}

.preview-col .ant-alert-error {
  margin-bottom: 12px;
}

.toolbar-title {
  font-weight: 600;
  white-space: nowrap;
}

.diagram-stage {
  flex: 1;
  min-height: 0;
  padding: 16px;
  border: 1px solid var(--af-border);
  border-radius: 8px;
  background-color: var(--af-surface);
  display: flex;
  justify-content: center;
  align-items: safe center;
  overflow: auto;
}

.diagram-stage.is-empty {
  align-items: center;
}

/* 尺寸由 holderStyle 按缩放比例给出；margin:auto 在留白时居中、超出时钉在起点让滚动条可滚到全部 */
.diagram-holder {
  flex: 0 0 auto;
  margin: auto;
}

/* PlantUML 服务端 svg 自带内联 width/height，!important 才能压过它按容器缩放 */
.diagram-holder :deep(svg) {
  max-width: none !important;
  width: 100% !important;
  height: 100% !important;
}

.diagram-empty {
  padding: 24px;
}

.zoom-label {
  min-width: 44px;
  text-align: center;
  font-size: 12px;
  color: var(--af-text-secondary);
}

.preview-body {
  max-height: 70vh;
  overflow: auto;
  text-align: center;
}

.preview-holder {
  display: inline-block;
}

.preview-holder :deep(svg) {
  max-width: 100% !important;
  height: auto !important;
}
</style>
