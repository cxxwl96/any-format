<script setup lang="ts">
import * as monaco from 'monaco-editor/editor/editor.api'
import './languages'
import { computed, onBeforeUnmount, onMounted, type PropType, ref, watch } from 'vue'
import {
  addCursorPositionWidget,
  addEmptyHintWidget,
  bindResponsiveMinimap,
  defaultDiffOptions,
  defaultHeight,
  dragFileInEditorHandler,
  initMonacoEnvironment,
  isDarkTheme,
  linkifyHint,
  openLanguageMenu,
  openThemeMenu,
  replaceAllText,
  themeByDark,
  usedLang,
  warnUnknownLanguage,
  type HintPart,
  type Language,
  type Theme
} from '@/components/monaco/data'
import { handleToggleFullScreen as requestToggleFullScreen } from '@/utils/FullScreen'
import { useClipboard } from '@/utils/Clipboard'
import { StrUtil } from '@/utils/StrUtil'
import { Modal } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import ShortcutHelp from '@/components/monaco/ShortcutHelp.vue'
import { TOGGLE_COLUMN_SELECTION_HINT, TOGGLE_WORD_WRAP_HINT, WORD_WRAP_TOGGLE_EVENT } from '@/components/monaco/shortcuts'
import { Icon } from '@/components/icon'
import { isDark } from '@/views/setting/appSetting'

type Mode = 'editor' | 'diff'
// value 是单编辑器内容，也就是对比模式的左侧；modified 只在对比模式存在。
// 两侧接线一模一样，统一按 pane 处理，切换模式只是换一次挂载
type PaneKey = 'value' | 'modified'
type Pane = { key: PaneKey; editor: monaco.editor.IStandaloneCodeEditor; model: monaco.editor.ITextModel }
// 组件能改的选项：单编辑器和对比两侧的公共项，加上会转发给两侧的对比项
type PaneOptions = monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions & monaco.editor.IDiffEditorBaseOptions

// 页面传的 class 只该落在编辑区上：根节点再吃一遍 max-height 会把标题行挤出盒子，
// 后面的内容就会盖住编辑区底部，右下角状态条点不动
defineOptions({ inheritAttrs: false })

const props = defineProps({
  modelValue: { type: String, required: false, default: '' },
  modifiedValue: { type: String, required: false, default: '' },
  mode: { type: String as PropType<Mode>, required: false, default: 'editor' },
  language: { type: String, required: false, default: usedLang('plaintext') },
  // 不给默认值才能分辨“页面没指定”和“页面指定了浅色”：前者跟随全局主题，后者以页面为准
  theme: { type: String as PropType<Theme>, required: false, default: undefined as Theme | undefined },
  readOnly: { type: Boolean, required: false, default: false },
  showTool: { type: Boolean, required: false, default: true },
  wordWrap: { type: Boolean, required: false, default: false },
  minimap: { type: Boolean, required: false, default: true },
  lineNumbers: { type: Boolean, required: false, default: true },
  height: { type: String || 'auto', required: false, default: 'auto' },
  placeholder: { type: String, required: false },
  options: {
    type: Object as PropType<monaco.editor.IStandaloneEditorConstructionOptions & monaco.editor.IStandaloneDiffEditorConstructionOptions>,
    required: false
  }
})
const emits = defineEmits([
  'update:modelValue',
  'update:modifiedValue',
  'update:mode',
  'change',
  'modifiedChange',
  'dblClick',
  'modifiedDblClick',
  'update:language',
  'update:theme'
])

const rootRef = ref<HTMLElement>()
const editorRef = ref<HTMLElement>()
const shortcutHelpRef = ref<InstanceType<typeof ShortcutHelp>>()
const mode = ref<Mode>(props.mode)
// 状态条就地切主题时 props 不会变，本地存一份当前主题；页面没指定就跟随全局主题
const theme = ref<Theme>(props.theme ?? themeByDark(isDark.value))
const wordWrap = ref(props.wordWrap)
// 列选择和自动换行一样是编辑器选项，本地存一份喂给工具栏开关（初值跟创建选项一致）
const columnSelection = ref(Boolean(defaultDiffOptions.columnSelection))
const isFullscreen = ref(false)
const showDiff = ref(false) // 是否只显示差异
const sideBySide = ref(window.innerWidth >= 768) // 窄屏默认上下对比，避免两栏各占一半宽度
const diffCount = ref(0) // 差异个数
const currentDiffIndex = ref(0) // 当前差异索引（从1开始）
const focusedKey = ref<PaneKey>('value') // 快捷键说明和选项转发都按当前聚焦的一侧取
const valueText = ref(props.modelValue)
const modifiedText = ref(props.modifiedValue)

let panes: Pane[] = []
let diffHost: monaco.editor.IStandaloneDiffEditor | undefined
let lineChanges: monaco.editor.ILineChange[] = []
// 两侧状态条都要跟着刷新：语言和主题是一次改两侧的
let refreshStatusBars: (() => void)[] = []
let disposeResponsiveMinimap: (() => void) | undefined
let measureAutoHeight: (() => void) | undefined

const isDiff = computed(() => mode.value === 'diff')
const currentDiffLabel = computed(() => (diffCount.value > 0 ? `${currentDiffIndex.value}/${diffCount.value}` : '0/0'))
const hasContent = computed(() => !!(valueText.value || modifiedText.value))
const paneOf = (key: PaneKey) => panes.find((pane) => pane.key === key)
const editors = () => panes.map((pane) => pane.editor)
const getFocusedEditor = () => paneOf(focusedKey.value)?.editor
// 选项一次改两侧：差异编辑器会把选项转发给内部两个编辑器
const applyOptions = (options: PaneOptions) => {
  if (diffHost) {
    diffHost.updateOptions(options)
  } else {
    paneOf('value')?.editor.updateOptions(options)
  }
}
// 键位动作只把通知发到这里：翻 ref 才能同时带动工具栏开关和 updateOptions
const toggleWordWrap = () => (wordWrap.value = !wordWrap.value)

const emitContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
    emits('update:modelValue', value)
    emits('change', value)
  } else {
    modifiedText.value = value
    emits('update:modifiedValue', value)
    emits('modifiedChange', value)
  }
}
// 单编辑器模式下没有右侧，先记账，切到对比再建模型
const setContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
  } else {
    modifiedText.value = value
  }
  const pane = paneOf(key)
  if (pane && pane.model.getValue() !== value) {
    pane.model.setValue(value)
  }
}

watch(() => props.modelValue, (value) => {
  if (value !== valueText.value) {
    setContent('value', value)
  }
})
watch(() => props.modifiedValue, (value) => {
  if (value !== modifiedText.value) {
    setContent('modified', value)
  }
})
watch([() => props.theme, isDark], ([propTheme, dark]) => {
  theme.value = propTheme ?? themeByDark(dark)
})
// 语言绑了 v-model 就要跟着 props 走，否则页面改了 props 编辑器无感
watch(() => props.language, (value) => applyLanguage(value))
watch(wordWrap, (value) => {
  applyOptions({ wordWrap: value ? 'on' : 'off', diffWordWrap: value ? 'on' : 'off' })
})
watch(columnSelection, (value) => {
  applyOptions({ columnSelection: value })
})
// 主题作用于两侧：差异编辑器上改一次即可，改单个 side 的 theme 是不生效的
watch(theme, (value) => {
  applyOptions({ theme: value })
  refreshStatusBars.forEach((refresh) => refresh())
})
// 重算差异后 Monaco 会把未变更区域留成全展开态，而库只在 hideUnchangedRegions 发生 true→false 时才复位折叠状态。
// 选项本来就是 false 时再写 false 不算变更、复位不会跑，所以开启要走 true→false→true 三步（同一 tick，中间态
// 不会绘制），最终停在开启态。
function applyShowDiff() {
  const write = (enabled: boolean) => {
    diffHost?.updateOptions({ hideUnchangedRegions: { ...defaultDiffOptions.hideUnchangedRegions, enabled } })
  }
  if (!showDiff.value) {
    write(false)
    return
  }
  write(true)
  write(false)
  write(true)
}
watch(showDiff, applyShowDiff)
watch(sideBySide, (value) => {
  diffHost?.updateOptions({ renderSideBySide: value })
})
watch(
  () => props.mode,
  (value) => setMode(value)
)

// 以模型为准：页面没接 update:language 时 props.language 会停在初始值
function currentLanguage(key: PaneKey): Language {
  return paneOf(key)?.model.getLanguageId() || props.language
}
// 对比模式两侧语言要一致，只改一侧会让同一份文本左右按两种语法渲染
function applyLanguage(lang: Language) {
  warnUnknownLanguage(lang)
  panes.forEach((pane) => monaco.editor.setModelLanguage(pane.model, lang))
  // 改语言不会触发 Monaco 的任何编辑器事件，状态条只能手动刷
  refreshStatusBars.forEach((refresh) => refresh())
}
// 菜单打开后焦点在搜索框里，选完要还给触发它的那一侧
function handlePickLanguage(key: PaneKey, lang: Language) {
  applyLanguage(lang)
  emits('update:language', lang)
  paneOf(key)?.editor.focus()
}
function handlePickTheme(value: Theme) {
  theme.value = value
  emits('update:theme', value)
}

// 空内容提示：粘贴写回所在侧；快捷键弹窗挂在工具栏上，隐藏工具栏时不留死链接
function buildHintLines(key: PaneKey): HintPart[][] {
  if (props.readOnly) {
    return []
  }
  const shortcuts: HintPart[] = props.showTool
    ? [{ text: '查看' }, { text: '快捷键', action: () => openShortcutHelp(key) }, { text: '、选择' }]
    : [{ text: '选择' }]
  return [
    linkifyHint(props.placeholder || defaultDiffOptions.placeholder || '', '粘贴文本', () => handlePaste(key)),
    [
      ...shortcuts,
      { text: '语言', action: (el: HTMLElement) => openLanguageMenu(el, currentLanguage(key), (lang) => handlePickLanguage(key, lang)) },
      { text: '、切换' },
      { text: '主题', action: (el: HTMLElement) => openThemeMenu(el, theme.value, handlePickTheme) }
    ]
  ]
}
const openShortcutHelp = (key: PaneKey) => {
  paneOf(key)?.editor.focus()
  shortcutHelpRef.value?.open()
}

// 差异导航：光标落在哪一段就显示第几处，落在两段之间取最近的一处
function updateCurrentDiffIndex(key: PaneKey) {
  if (lineChanges.length === 0) {
    currentDiffIndex.value = 0
    return
  }
  const position = paneOf(key)?.editor.getPosition()
  if (!position) {
    return
  }
  const line = position.lineNumber
  const startOf = (change: monaco.editor.ILineChange) => (key === 'modified' ? change.modifiedStartLineNumber : change.originalStartLineNumber)
  const endOf = (change: monaco.editor.ILineChange) =>
    (key === 'modified' ? change.modifiedEndLineNumber : change.originalEndLineNumber) || startOf(change)
  if (line < startOf(lineChanges[0])) {
    currentDiffIndex.value = 1
    return
  }
  for (let i = 0; i < lineChanges.length; i++) {
    const end = endOf(lineChanges[i])
    if (line <= end) {
      currentDiffIndex.value = i + 1
      return
    }
    const next = lineChanges[i + 1]
    if (!next) {
      currentDiffIndex.value = lineChanges.length
      return
    }
    const nextStart = startOf(next)
    if (line < nextStart) {
      currentDiffIndex.value = line - end < nextStart - line ? i + 1 : i + 2
      return
    }
  }
}

// 每个内容区都要挂的接线：内容/双击事件、列选回显、焦点、拖拽、状态条、空内容提示
function mountPane(pane: Pane) {
  panes.push(pane)
  const { key, editor, model } = pane
  model.onDidChangeContent(() => emitContent(key, model.getValue()))
  editor.onMouseDown((e) => {
    if (e.event.detail === 2) {
      emits(key === 'value' ? 'dblClick' : 'modifiedDblClick', model.getValue())
    }
  })
  // 快捷键只作用于当前聚焦的一侧，开关回显后会把两侧拉回同一种模式
  editor.onDidChangeConfiguration((e) => {
    if (e.hasChanged(monaco.editor.EditorOption.columnSelection)) {
      columnSelection.value = !!editor.getOption(monaco.editor.EditorOption.columnSelection)
    }
  })
  editor.onDidFocusEditorText(() => (focusedKey.value = key))
  if (!props.readOnly) {
    dragFileInEditorHandler(editor)
  }
  refreshStatusBars.push(
    addCursorPositionWidget(editor, {
      getTheme: () => theme.value,
      getLanguage: () => currentLanguage(key),
      onPickLanguage: (lang) => handlePickLanguage(key, lang),
      onPickTheme: handlePickTheme
    })
  )
  addEmptyHintWidget(editor, buildHintLines(key))
}

// 高度：auto 跟随内容，固定值则按容器宽度收放小地图
function applyHeight() {
  measureAutoHeight = undefined
  const el = editorRef.value
  if (!el) {
    return
  }
  if (String(props.height) === 'auto') {
    const measure = () => {
      const height = Math.max(defaultHeight, ...editors().map((editor) => editor.getContentHeight()))
      el.style.height = `${height}px`
    }
    editors().forEach((editor) => editor.onDidContentSizeChange(measure))
    // 不显示小地图
    applyOptions({ minimap: { enabled: false } })
    measure()
    measureAutoHeight = measure
    return
  }
  el.style.height = props.height
  // 窄容器隐藏小地图，避免遮挡光标位置浮层
  disposeResponsiveMinimap = bindResponsiveMinimap({ updateOptions: applyOptions }, el, props.minimap)
}

function mount() {
  const el = editorRef.value
  if (!el) {
    return
  }
  initMonacoEnvironment()
  warnUnknownLanguage(props.language)
  const baseOptions = {
    ...defaultDiffOptions,
    ...props.options,
    theme: theme.value,
    readOnly: props.readOnly,
    wordWrap: wordWrap.value ? ('on' as const) : ('off' as const),
    minimap: { enabled: props.minimap },
    lineNumbers: props.lineNumbers ? ('on' as const) : ('off' as const),
    columnSelection: columnSelection.value,
    // 空内容提示由 addEmptyHintWidget 自绘，Monaco 内置的纯文本 placeholder 会重叠
    placeholder: ''
  }
  diffCount.value = 0
  currentDiffIndex.value = 0
  lineChanges = []
  if (isDiff.value) {
    diffHost = monaco.editor.createDiffEditor(el, {
      ...baseOptions,
      renderSideBySide: sideBySide.value,
      originalEditable: !props.readOnly,
      hideUnchangedRegions: { ...defaultDiffOptions.hideUnchangedRegions, enabled: showDiff.value }
    })
    // 单编辑器写的内容就是对比的左侧，切模式不用搬文本
    const original = monaco.editor.createModel(valueText.value, props.language)
    const modified = monaco.editor.createModel(modifiedText.value, props.language)
    diffHost.setModel({ original, modified })
    mountPane({ key: 'value', editor: diffHost.getOriginalEditor(), model: original })
    mountPane({ key: 'modified', editor: diffHost.getModifiedEditor(), model: modified })
    // 差异编辑器只认 originalEditable，右侧的只读要在两侧编辑器上单独设
    if (props.readOnly) {
      editors().forEach((editor) => editor.updateOptions({ readOnly: true }))
    }
    diffHost.onDidUpdateDiff(() => {
      lineChanges = diffHost?.getLineChanges() || []
      diffCount.value = lineChanges.length
      updateCurrentDiffIndex(focusedKey.value)
      // 差异重算会把折叠状态冲掉，开关还开着就重新收缩一次
      if (showDiff.value) {
        applyShowDiff()
      }
    })
    // 光标位置变化决定当前是第几处差异
    panes.forEach((pane) => pane.editor.onDidChangeCursorPosition(() => updateCurrentDiffIndex(pane.key)))
  } else {
    const editor = monaco.editor.create(el, {
      ...baseOptions,
      renderLineHighlight: props.readOnly ? 'none' : 'all'
    })
    const model = monaco.editor.createModel(valueText.value, props.language)
    editor.setModel(model)
    if (valueText.value) {
      // 解决创建Model时传入的value与placeholder重叠问题
      model.setValue(valueText.value)
    }
    mountPane({ key: 'value', editor, model })
  }
  applyHeight()
}

function unmount() {
  disposeResponsiveMinimap?.()
  disposeResponsiveMinimap = undefined
  measureAutoHeight = undefined
  refreshStatusBars = []
  const models = panes.map((pane) => pane.model)
  if (diffHost) {
    // 两侧编辑器归差异编辑器管，它自己会销毁
    diffHost.dispose()
    diffHost = undefined
  } else {
    // 单编辑器的实例是我们建的，不销毁就会一直挂在 monaco 的编辑器注册表里
    panes.forEach((pane) => pane.editor.dispose())
  }
  panes = []
  // 编辑器只回收自己创建的模型，setModel 换进去的要手动销毁，否则每次切模式都漏一个
  models.forEach((model) => model.dispose())
  if (editorRef.value) {
    editorRef.value.style.height = ''
  }
}

function setMode(value: Mode) {
  if (value === mode.value) {
    return
  }
  mode.value = value
  emits('update:mode', value)
  unmount()
  mount()
}

// 全屏整个组件：全屏 editorRef 会把右上角工具栏甩到屏幕外，按钮全点不动
function syncFullscreenState() {
  const active = document.fullscreenElement === rootRef.value
  if (active === isFullscreen.value) {
    return
  }
  isFullscreen.value = active
  // automaticLayout 靠 ResizeObserver 轮询，这里立刻重排一次，免得工具栏和状态条错位
  editors().forEach((editor) => editor.layout())
  measureAutoHeight?.()
}
const handleToggleFullScreen = () => requestToggleFullScreen(rootRef.value)

onMounted(() => {
  mount()
  // 自动换行没有内置命令，shortcuts 里的动作只发通知，由组件翻 ref 让开关和编辑器一起动。
  // 监听挂在自建容器上：两侧内部编辑器都会把通知冒泡到这里，切换模式重挂也不会丢
  editorRef.value?.addEventListener(WORD_WRAP_TOGGLE_EVENT, toggleWordWrap)
  document.addEventListener('fullscreenchange', syncFullscreenState)
})

onBeforeUnmount(() => {
  editorRef.value?.removeEventListener(WORD_WRAP_TOGGLE_EVENT, toggleWordWrap)
  document.removeEventListener('fullscreenchange', syncFullscreenState)
  unmount()
})

// 粘贴
const handlePaste = (key: PaneKey = 'value') => {
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  useClipboard().pasteTextTo((value) => {
    replaceAllText(pane.editor, value)
    pane.editor.focus()
  })
}
// 复制
const handleCopy = () => {
  const value = paneOf('value')?.model.getValue() || valueText.value
  if (value) {
    useClipboard().copyText(value)
  }
}
// 文本压缩：逐行去掉首尾空白后拼成一行
const handleCompress = (key: PaneKey = 'value') => {
  const pane = paneOf(key)
  if (!pane) {
    return
  }
  const value = pane.model.getValue()
  const compressed = StrUtil.compress(value)
  if (compressed !== value) {
    replaceAllText(pane.editor, compressed)
  }
  pane.editor.focus()
}
// 清除：对比模式两侧一起清，单编辑器只有当前这一侧
const handleClearText = () => {
  if (!panes.some((pane) => pane.model.getValueLength() > 0)) {
    return
  }
  Modal.confirm({
    title: isDiff.value ? '确定清空两侧内容？' : '确定清空编辑器内容？',
    content: '清空后可用 Ctrl/Cmd + Z 撤销',
    okText: '清空',
    cancelText: '取消',
    onOk: () => editors().forEach((editor) => replaceAllText(editor, ''))
  })
}
// 交换内容
const handleSwitch = () => {
  const original = paneOf('value')
  const modified = paneOf('modified')
  if (!original || !modified) {
    return
  }
  const value = original.model.getValue()
  replaceAllText(original.editor, modified.model.getValue())
  replaceAllText(modified.editor, value)
}
</script>

<template>
  <div ref="rootRef"
       class="a-monaco-editor-root"
       :class="{ 'is-fullscreen': isFullscreen }"
       :data-theme="isDarkTheme(theme) ? 'dark' : 'light'"
  >
    <a-row align="middle">
      <a-col>
        <slot name="title" />
      </a-col>
      <a-col v-if="showTool" flex="auto" align="right">
        <a-space>
          <!-- editor 按钮：只作用于单编辑器的内容 -->
          <template v-if="!isDiff">
            <a-tooltip title="粘贴">
              <ActionLink v-if="!readOnly" label="粘贴" @click="handlePaste('value')">
                <icon icon="tabler:clipboard" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="复制">
              <ActionLink label="复制" @click="handleCopy()">
                <icon icon="tabler:copy" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="文本压缩">
              <ActionLink v-if="!readOnly" label="文本压缩" @click="handleCompress()">
                <icon icon="material-symbols:compress" />
              </ActionLink>
            </a-tooltip>
          </template>
          <!-- diffEditor 按钮：两侧对照才需要的导航与操作 -->
          <template v-else>
            <a-space v-if="diffCount > 0 || hasContent">
              <a-tooltip title="上一处差异">
                <ActionLink label="上一处差异" @click="diffHost?.goToDiff('previous')">
                  <icon icon="material-symbols:chevron-left" />
                </ActionLink>
              </a-tooltip>
              <span class="un-select" :class="diffCount > 0 ? 'diff-exist' : 'diff-none'">
                <icon icon="struq:warning" v-if="diffCount > 0" />
                <icon icon="struq:check" v-else />
                {{ currentDiffLabel }}
              </span>
              <a-tooltip title="下一处差异">
                <ActionLink label="下一处差异" @click="diffHost?.goToDiff('next')">
                  <icon icon="material-symbols:chevron-right" />
                </ActionLink>
              </a-tooltip>
            </a-space>
            <a-tooltip :title="showDiff ? '显示全部行' : '显示差异行'">
              <ActionLink label="只显示差异行" :aria-pressed="showDiff" @click="showDiff = !showDiff">
                <icon icon="material-symbols:collapse-all" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip :title="sideBySide ? '上下显示' : '并排显示'">
              <ActionLink label="并排显示" :aria-pressed="sideBySide" @click="sideBySide = !sideBySide">
                <icon icon="rivet-icons:sidebyside" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="交换内容">
              <ActionLink label="交换内容" @click="handleSwitch()">
                <icon icon="tabler:replace" />
              </ActionLink>
            </a-tooltip>
          </template>
          <a-divider type="vertical" :style="{borderInlineStart: isDark ? '1px solid rgba(255, 255, 255, 0.3)' : '1px solid rgba(5, 5, 5, 0.3)'}"/>
          <!-- 公共按钮：两种模式通用 -->
          <a-tooltip :title="isDiff ? '切回编辑器视图' : '切到文本对比视图'">
            <ActionLink :label="isDiff ? '编辑器视图' : '文本对比视图'" :aria-pressed="isDiff" @click="setMode(isDiff ? 'editor' : 'diff')">
              <icon icon="ix:compare" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip :title="`自动换行（${TOGGLE_WORD_WRAP_HINT}）`">
            <ActionLink label="自动换行" :aria-pressed="wordWrap" @click="wordWrap = !wordWrap">
              <icon icon="mdi:wrap" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip :title="`列选择模式（${TOGGLE_COLUMN_SELECTION_HINT}）`">
            <ActionLink label="列选择模式" :aria-pressed="columnSelection" @click="columnSelection = !columnSelection">
              <icon icon="uix:column-select" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip v-if="!readOnly" :title="isDiff ? '清空两侧内容' : '清除编辑器内容'">
            <ActionLink :label="isDiff ? '清空' : '清除'" @click="handleClearText()">
              <icon icon="lucide:trash" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip :title="isFullscreen ? '退出全屏' : '全屏'">
            <ActionLink :label="isFullscreen ? '退出全屏' : '全屏'" :aria-pressed="isFullscreen" @click="handleToggleFullScreen()">
              <icon icon="bx:expand" />
            </ActionLink>
          </a-tooltip>
          <ShortcutHelp ref="shortcutHelpRef" :get-editor="getFocusedEditor" />
        </a-space>
      </a-col>
    </a-row>
    <div class="a-monaco-editor-area">
      <div ref="editorRef" v-bind="$attrs" class="a-monaco-editor" />
    </div>
  </div>
</template>

<style scoped>
.diff-exist {
  color: var(--af-danger);
}

.diff-none {
  color: var(--af-success);
}

/* 工具栏里的开关型按钮：用选中态表达开/关，不再用 Switch */
.a-monaco-editor-root a[aria-pressed] {
  display: inline-flex;
  align-items: center;
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--af-text);
}
.a-monaco-editor-root a[aria-pressed]:hover {
  background-color: var(--af-surface-hover);
}
.a-monaco-editor-root a[aria-pressed='true'] {
  color: var(--af-toggle-on-text);
  background-color: var(--af-toggle-on-bg);
}
</style>
