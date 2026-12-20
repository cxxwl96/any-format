<script setup lang="ts">
import * as monaco from 'monaco-editor/editor/editor.api'
import './languages'
import { computed, h, onBeforeUnmount, onMounted, type PropType, ref, watch } from 'vue'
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
  type Mode,
  type Theme
} from '@/components/monaco/data'
import { handleToggleFullScreen as requestToggleFullScreen } from '@/utils/FullScreen'
import { bindDiffAccept } from '@/components/monaco/diffAccept'
import {
  bindMergeScrollSync,
  createMergeController,
  type MergeController,
  type Stats
} from '@/components/monaco/merge'
import { useClipboard } from '@/utils/Clipboard'
import { StrUtil } from '@/utils/StrUtil'
import { Modal, Tooltip } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import ShortcutHelp from '@/components/monaco/ShortcutHelp.vue'
import {
  TOGGLE_COLUMN_SELECTION_HINT,
  TOGGLE_WORD_WRAP_HINT,
  WORD_WRAP_TOGGLE_EVENT
} from '@/components/monaco/shortcuts'
import { Icon } from '@/components/icon'
import { isDark } from '@/views/setting/appSetting'

// value 是单编辑器/合并视图左侧内容，modified 是对比右侧；result 只在合并模式存在（中栏合并结果）。
// 两侧接线一模一样，统一按 pane 处理，切换模式只是换一次挂载
type PaneKey = 'value' | 'modified' | 'result'
type Pane = {
  key: PaneKey
  editor: monaco.editor.IStandaloneCodeEditor
  model: monaco.editor.ITextModel
}
// 组件能改的选项：单编辑器和对比两侧的公共项，加上会转发给两侧的对比项
type PaneOptions = monaco.editor.IEditorOptions &
  monaco.editor.IGlobalEditorOptions &
  monaco.editor.IDiffEditorBaseOptions

// 页面传的 class 只该落在编辑区上：根节点再吃一遍 max-height 会把标题行挤出盒子，
// 后面的内容就会盖住编辑区底部，右下角状态条点不动
defineOptions({ inheritAttrs: false })

const props = defineProps({
  modelValue: { type: String, required: false, default: '' },
  modifiedValue: { type: String, required: false, default: '' },
  mergedValue: { type: String, required: false, default: '' },
  mode: { type: String as PropType<Mode>, required: false, default: 'editor' },
  language: { type: String, required: false, default: usedLang('plaintext') },
  // 不给默认值才能分辨“页面没指定”和“页面指定了浅色”：前者跟随全局主题，后者以页面为准
  theme: {
    type: String as PropType<Theme>,
    required: false,
    default: undefined as Theme | undefined
  },
  readOnly: { type: Boolean, required: false, default: false },
  showTool: { type: Boolean, required: false, default: true },
  // 顶部是否显示视图切换（编辑器/文本对比/文本合并）的分段选择器
  switchable: { type: Boolean, required: false, default: true },
  wordWrap: { type: Boolean, required: false, default: false },
  minimap: { type: Boolean, required: false, default: true },
  lineNumbers: { type: Boolean, required: false, default: true },
  height: { type: String || 'auto', required: false, default: 'auto' },
  placeholder: { type: String, required: false },
  options: {
    type: Object as PropType<
      monaco.editor.IStandaloneEditorConstructionOptions &
      monaco.editor.IStandaloneDiffEditorConstructionOptions
    >,
    required: false
  }
})
const emits = defineEmits([
  'update:modelValue',
  'update:modifiedValue',
  'update:mergedValue',
  'update:mode',
  'update:language',
  'update:theme',
  'change',
  'mergedChange',
  'modifiedChange',
  'dblClick',
  'mergedDblClick',
  'modifiedDblClick'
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
const sideBySide = ref(window.innerWidth >= 768) // 窄屏默认统一对比，避免两栏各占一半宽度
const diffCount = ref(0) // 差异个数
const currentDiffIndex = ref(0) // 当前差异索引（从1开始）
const focusedKey = ref<PaneKey>('value') // 快捷键说明和选项转发都按当前聚焦的一侧取
const valueText = ref(props.modelValue)
const modifiedText = ref(props.modifiedValue)
const resultText = ref(props.mergedValue)

let panes: Pane[] = []
let diffHost: monaco.editor.IStandaloneDiffEditor | undefined
let mergeHost: MergeController | undefined
const mergeStats = ref<Stats>({ pending: 0, total: 0 })
const currentBlockIndex = ref(0) // 当前差异块索引（从1开始）
let lineChanges: monaco.editor.ILineChange[] = []
// 两侧状态条都要跟着刷新：语言和主题是一次改两侧的
let refreshStatusBars: (() => void)[] = []
let disposeResponsiveMinimap: (() => void) | undefined
let measureAutoHeight: (() => void) | undefined
let unbindDiffAccept: (() => void) | undefined
let unbindMergeScroll: (() => void) | undefined

const isDiff = computed(() => mode.value === 'diff')
const isMerge = computed(() => mode.value === 'merge')
const withModeTip = (title: string, icon: string) => () =>
  h(
    Tooltip,
    { title },
    {
      default: () =>
        // 负 margin + 同值 padding 把 tooltip 热区从图标扩到整个 item（antd 默认 item padding 0 11px、高 28px），图标位置不变
        h(
          'span',
          {
            style:
              'display: inline-flex; vertical-align: middle; margin: -6px -11px; padding: 6px 11px'
          },
          [h(Icon, { icon })]
        )
    }
  )
const modeOptions = [
  { value: 'editor', label: withModeTip('编辑器', 'tabler:edit') },
  { value: 'diff', label: withModeTip('文本对比', 'ix:compare') },
  { value: 'merge', label: withModeTip('文本合并', 'uix-sharp:merge') }
]
const currentDiffLabel = computed(() =>
  diffCount.value > 0 ? `${currentDiffIndex.value}/${diffCount.value}` : '0/0'
)
const currentBlockLabel = computed(() =>
  mergeStats.value.total > 0 ? `${currentBlockIndex.value}/${mergeStats.value.total}` : '0/0'
)
const hasContent = computed(() => !!(valueText.value || modifiedText.value))
const paneOf = (key: PaneKey) => panes.find((pane) => pane.key === key)
const editors = () => panes.map((pane) => pane.editor)
const getFocusedEditor = () => paneOf(focusedKey.value)?.editor
// 选项一次改两侧：差异编辑器会把选项转发给内部两个编辑器；合并模式三个编辑器都改
const applyOptions = (options: PaneOptions) => {
  if (diffHost) {
    diffHost.updateOptions(options)
  } else {
    panes.forEach((pane) => pane.editor.updateOptions(options))
  }
}
// 键位动作只把通知发到这里：翻 ref 才能同时带动工具栏开关和 updateOptions
const toggleWordWrap = () => (wordWrap.value = !wordWrap.value)

const emitContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
    emits('update:modelValue', value)
    emits('change', value)
  } else if (key === 'modified') {
    modifiedText.value = value
    emits('update:modifiedValue', value)
    emits('modifiedChange', value)
  } else {
    resultText.value = value
    emits('update:mergedValue', value)
    emits('mergedChange', value)
  }
}
// 单编辑器模式下没有右侧，先记账，切到对比再建模型
const setContent = (key: PaneKey, value: string) => {
  if (key === 'value') {
    valueText.value = value
  } else if (key === 'modified') {
    modifiedText.value = value
  } else {
    resultText.value = value
  }
  const pane = paneOf(key)
  if (pane && pane.model.getValue() !== value) {
    pane.model.setValue(value)
  }
}

watch(
  () => props.modelValue,
  (value) => {
    if (value !== valueText.value) {
      setContent('value', value)
    }
  }
)
watch(
  () => props.modifiedValue,
  (value) => {
    if (value !== modifiedText.value) {
      setContent('modified', value)
    }
  }
)
watch(
  () => props.mergedValue,
  (value) => {
    if (value !== resultText.value) {
      setContent('result', value)
    }
  }
)
watch([() => props.theme, isDark], ([propTheme, dark]) => {
  theme.value = propTheme ?? themeByDark(dark)
})
// 语言绑了 v-model 就要跟着 props 走，否则页面改了 props 编辑器无感
watch(
  () => props.language,
  (value) => applyLanguage(value)
)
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
    diffHost?.updateOptions({
      hideUnchangedRegions: { ...defaultDiffOptions.hideUnchangedRegions, enabled }
    })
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
watch(showDiff, (value) => {
  mergeHost?.setHideUnchanged(value)
})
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
    ? [
      { text: '查看' },
      { text: '快捷键', action: () => openShortcutHelp(key) },
      { text: '、选择' }
    ]
    : [{ text: '选择' }]
  return [
    linkifyHint(props.placeholder || defaultDiffOptions.placeholder || '', '粘贴文本', () =>
      handlePaste(key)
    ),
    [
      ...shortcuts,
      {
        text: '语言',
        action: (el: HTMLElement) =>
          openLanguageMenu(el, currentLanguage(key), (lang) => handlePickLanguage(key, lang))
      },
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
  const startOf = (change: monaco.editor.ILineChange) =>
    key === 'modified' ? change.modifiedStartLineNumber : change.originalStartLineNumber
  const endOf = (change: monaco.editor.ILineChange) =>
    (key === 'modified' ? change.modifiedEndLineNumber : change.originalEndLineNumber) ||
    startOf(change)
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

// 合并视图的差异块导航：只看中栏光标（块的行窗口都是中栏坐标）
function updateCurrentBlockIndex() {
  const position = paneOf('result')?.editor.getPosition()
  if (!position) {
    return
  }
  currentBlockIndex.value = mergeHost?.getBlockIndexAtLine(position.lineNumber) ?? 0
}

// 每个内容区都要挂的接线：内容/双击事件、列选回显、焦点、拖拽、状态条、空内容提示
function mountPane(pane: Pane) {
  panes.push(pane)
  const { key, editor, model } = pane
  model.onDidChangeContent(() => emitContent(key, model.getValue()))
  editor.onMouseDown((e) => {
    if (e.event.detail === 2) {
      const event =
        key === 'value' ? 'dblClick' : key === 'result' ? 'mergedDblClick' : 'modifiedDblClick'
      emits(event, model.getValue())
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
      const height = Math.max(
        defaultHeight,
        ...editors().map((editor) => editor.getContentHeight())
      )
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
  disposeResponsiveMinimap = bindResponsiveMinimap(
    { updateOptions: applyOptions },
    el,
    props.minimap
  )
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
  currentBlockIndex.value = 0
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
    // 差异块上的“接受右侧”按钮靠 uri 找回这两个实例，模型建好才能登记
    unbindDiffAccept = bindDiffAccept(diffHost)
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
    panes.forEach((pane) =>
      pane.editor.onDidChangeCursorPosition(() => updateCurrentDiffIndex(pane.key))
    )
  } else if (isMerge.value) {
    // 三栏合并：Monaco 独立版没有合并编辑器，布局自己拼；三栏都可编辑
    const wrap = document.createElement('div')
    wrap.className = 'merge-panes'
    el.appendChild(wrap)
    const paneEl = () => {
      const pane = document.createElement('div')
      pane.className = 'merge-pane'
      wrap.appendChild(pane)
      return pane
    }
    const leftModel = monaco.editor.createModel(valueText.value, props.language)
    const rightModel = monaco.editor.createModel(modifiedText.value, props.language)
    // 中栏用缓存的历史结果初始化，控制器首算时据此恢复已解决的差异块；为空时走正常重算
    const resultModel = monaco.editor.createModel(resultText.value || '', props.language)
    const leftEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    const centerEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    const rightEditor = monaco.editor.create(paneEl(), { ...baseOptions })
    leftEditor.setModel(leftModel)
    centerEditor.setModel(resultModel)
    rightEditor.setModel(rightModel)
    unbindMergeScroll = bindMergeScrollSync([leftEditor, centerEditor, rightEditor])
    // 控制器构造时会立刻重算差异并填中栏，之后 mountPane 的内容监听才能接住结果回传
    mergeHost = createMergeController(
      leftEditor,
      centerEditor,
      rightEditor,
      leftModel,
      resultModel,
      rightModel
    )
    mergeStats.value = mergeHost.getStats()
    mergeHost.onDidChange(() => {
      if (mergeHost) {
        mergeStats.value = mergeHost.getStats()
        updateCurrentBlockIndex()
      }
    })
    // 与 diff 视图共用「只显示差异行」开关，进视图时按当前开关收起未变更行
    mergeHost.setHideUnchanged(showDiff.value)
    mountPane({ key: 'value', editor: leftEditor, model: leftModel })
    mountPane({ key: 'result', editor: centerEditor, model: resultModel })
    mountPane({ key: 'modified', editor: rightEditor, model: rightModel })
    // 当前块序号跟随中栏光标
    paneOf('result')?.editor.onDidChangeCursorPosition(() => updateCurrentBlockIndex())
    updateCurrentBlockIndex()
    // 控制器在 mountPane 注册内容监听前就填好了中栏，这里把结果手动对齐并回传给页面
    emitContent('result', resultModel.getValue())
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
  unbindDiffAccept?.()
  unbindDiffAccept = undefined
  disposeResponsiveMinimap?.()
  disposeResponsiveMinimap = undefined
  measureAutoHeight = undefined
  refreshStatusBars = []
  const models = panes.map((pane) => pane.model)
  // 合并视图的三个编辑器是自己建的，走下面的 panes 分支；控制器和拼出来的三栏容器要单独收
  unbindMergeScroll?.()
  unbindMergeScroll = undefined
  mergeHost?.dispose()
  mergeHost = undefined
  editorRef.value?.querySelector('.merge-panes')?.remove()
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
// 复制合并结果：中栏编辑过以后以中栏实际内容为准
const handleCopyResult = () => {
  const value = paneOf('result')?.model.getValue() || resultText.value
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
    title: isMerge.value
      ? '确定清空三栏内容？'
      : isDiff.value
        ? '确定清空两侧内容？'
        : '确定清空编辑器内容？',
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
// 置顶/置底：滚当前聚焦的编辑器，没聚焦过就滚第一栏。
// Monaco 的 setScrollTop 本身没有动画，这里用 rAF 缓动做过渡；同编辑器连点时旧动画按代数失效，最新一次生效
const scrollGenerations = new WeakMap<monaco.editor.IStandaloneCodeEditor, number>()
const handleScrollEdge = (edge: 'top' | 'bottom') => {
  const editor = getFocusedEditor() ?? panes[0]?.editor
  if (!editor) {
    return
  }
  const from = editor.getScrollTop()
  const to = edge === 'top' ? 0 : editor.getContentHeight()
  if (from === to) {
    return
  }
  const generation = (scrollGenerations.get(editor) ?? 0) + 1
  scrollGenerations.set(editor, generation)
  const start = performance.now()
  const duration = 200
  const step = (now: number) => {
    if (scrollGenerations.get(editor) !== generation) {
      return
    }
    const p = Math.min((now - start) / duration, 1)
    editor.setScrollTop(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))))
    if (p < 1) {
      requestAnimationFrame(step)
    }
  }
  requestAnimationFrame(step)
}
</script>

<template>
  <div
    ref="rootRef"
    class="a-monaco-editor-root"
    :class="{ 'is-fullscreen': isFullscreen }"
    :data-theme="isDarkTheme(theme) ? 'dark' : 'light'"
  >
    <a-flex gap="middle" align="center" justify="space-between">
      <a-space v-if="showTool">
        <!-- 公共按钮：两种模式通用 -->
        <a-segmented
          v-if="switchable"
          :value="mode"
          :options="modeOptions"
          @change="(value) => setMode(value as Mode)"
        />
        <a-tooltip :title="`自动换行（${TOGGLE_WORD_WRAP_HINT}）`">
          <ActionLink label="自动换行" :aria-pressed="wordWrap" @click="wordWrap = !wordWrap">
            <icon icon="mdi:wrap" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip :title="`列选择模式（${TOGGLE_COLUMN_SELECTION_HINT}）`">
          <ActionLink
            label="列选择模式"
            :aria-pressed="columnSelection"
            @click="columnSelection = !columnSelection"
          >
            <icon icon="uix:column-select" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip
          v-if="!readOnly"
          :title="isMerge ? '清空三栏内容' : isDiff ? '清空两侧内容' : '清除编辑器内容'"
        >
          <ActionLink :label="isMerge || isDiff ? '清空' : '清除'" @click="handleClearText()">
            <icon icon="lucide:trash" />
          </ActionLink>
        </a-tooltip>
        <a-tooltip :title="isFullscreen ? '退出全屏' : '全屏'">
          <ActionLink
            :label="isFullscreen ? '退出全屏' : '全屏'"
            :aria-pressed="isFullscreen"
            @click="handleToggleFullScreen()"
          >
            <icon icon="bx:expand" />
          </ActionLink>
        </a-tooltip>
        <ShortcutHelp ref="shortcutHelpRef" :get-editor="getFocusedEditor" />
        <a-divider
          type="vertical"
          :style="{
            borderInlineStart: isDark
              ? '1px solid rgba(255, 255, 255, 0.3)'
              : '1px solid rgba(5, 5, 5, 0.3)'
          }"
        />
        <!-- editor 按钮：只作用于单编辑器的内容 -->
        <template v-if="mode === 'editor'">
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
        <template v-else-if="isDiff">
          <a-space v-if="diffCount > 0 || hasContent" :size="2">
            <a-tooltip title="上一处差异">
              <ActionLink label="上一处差异" @click="diffHost?.goToDiff('previous')">
                <icon icon="material-symbols:chevron-left" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="差异个数">
              <span class="un-select" :class="diffCount > 0 ? 'diff-exist' : 'diff-none'">
                <icon icon="struq:warning" v-if="diffCount > 0" />
                <icon icon="struq:check" v-else />
                {{ currentDiffLabel }}
              </span>
            </a-tooltip>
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
          <a-tooltip :title="sideBySide ? '统一视图' : '并排视图'">
            <ActionLink
              label="并排视图"
              :aria-pressed="sideBySide"
              @click="sideBySide = !sideBySide"
            >
              <icon icon="rivet-icons:sidebyside" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="交换内容">
            <ActionLink label="交换内容" @click="handleSwitch()">
              <icon icon="tabler:replace" />
            </ActionLink>
          </a-tooltip>
        </template>
        <!-- merge 按钮：差异块导航与未决计数，批量决策，逐块决策按钮在行内悬停区 -->
        <template v-else>
          <template v-if="mergeStats.total > 0 || hasContent">
            <a-space :size="2">
              <a-tooltip title="上一处差异">
                <ActionLink label="上一处差异" @click="mergeHost?.goToBlock('previous')">
                  <icon icon="material-symbols:chevron-left" />
                </ActionLink>
              </a-tooltip>
              <a-tooltip title="差异个数">
                <span class="un-select" :class="mergeStats.total > 0 ? 'diff-exist' : 'diff-none'">
                  <icon icon="struq:warning" v-if="mergeStats.total > 0" />
                  <icon icon="struq:check" v-else />
                  {{ currentBlockLabel }}
                </span>
              </a-tooltip>
              <a-divider type="vertical" />
              <a-tooltip title="待合并个数">
                <span
                  class="un-select"
                  :class="mergeStats.pending > 0 ? 'diff-exist' : 'diff-none'"
                >
                  <a-tag :color="mergeStats.pending > 0 ? 'error' : 'success'" :bordered="false">
                    {{ mergeStats.pending }}
                  </a-tag>
                </span>
              </a-tooltip>
              <a-tooltip title="下一处差异">
                <ActionLink label="下一处差异" @click="mergeHost?.goToBlock('next')">
                  <icon icon="material-symbols:chevron-right" />
                </ActionLink>
              </a-tooltip>
            </a-space>
            <a-tooltip title="接受左侧">
              <ActionLink label="全部取左" @click="mergeHost?.resolveAll('left')">
                <icon icon="material-symbols:keyboard-double-arrow-right" />
              </ActionLink>
            </a-tooltip>
            <a-tooltip title="接受右侧">
              <ActionLink label="全部取右" @click="mergeHost?.resolveAll('right')">
                <icon icon="material-symbols:keyboard-double-arrow-left" />
              </ActionLink>
            </a-tooltip>
          </template>
          <a-tooltip :title="showDiff ? '显示全部行' : '显示差异行'">
            <ActionLink label="只显示差异行" :aria-pressed="showDiff" @click="showDiff = !showDiff">
              <icon icon="material-symbols:collapse-all" />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="复制合并结果">
            <ActionLink label="复制结果" @click="handleCopyResult()">
              <icon icon="tabler:copy" />
            </ActionLink>
          </a-tooltip>
        </template>
      </a-space>
      <slot name="title" />
    </a-flex>
    <div class="a-monaco-editor-area">
      <div ref="editorRef" v-bind="$attrs" class="a-monaco-editor" />
      <!-- 右下角悬浮按钮：置顶/置底，默认半透明悬浮不透明 -->
      <div class="a-monaco-jump-btns">
        <button
          class="a-monaco-jump-btn"
          type="button"
          title="置顶"
          @click="handleScrollEdge('top')"
        >
          <icon icon="material-symbols:vertical-align-top" />
        </button>
        <button
          class="a-monaco-jump-btn"
          type="button"
          title="置底"
          @click="handleScrollEdge('bottom')"
        >
          <icon icon="material-symbols:vertical-align-bottom" />
        </button>
      </div>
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
/* 视图切换分段选择器：选中项文字用主题蓝 */
.a-monaco-editor-root :deep(.ant-segmented-item-selected .ant-segmented-item-label) {
  color: var(--af-primary);
}
</style>
