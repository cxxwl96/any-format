import * as monaco from 'monaco-editor/editor/editor.api'
import editorWorker from 'monaco-editor/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { registerBrowserSafeKeybindings } from './shortcuts'
import './monaco.css'

export type Theme = 'vs' | 'islands-dark' | 'vs-dark' | 'hc-light' | 'hc-black'
// 视图模式：单编辑器 / 双栏对比 / 三栏合并（中栏是合并结果）
export type Mode = 'edit' | 'diff' | 'merge'
// 内容分栏的键：单编辑器只有 value，diff 有 value/modified，merge 额外有 result
export type PaneKey = 'value' | 'modified' | 'result'
// Monaco 独立版内置主题 + 自定义 Islands Dark（hc-* 是高对比），右下角状态条的"切换主题"用它
export const THEMES: { value: Theme; label: string }[] = [
  { value: 'vs', label: '浅色' },
  { value: 'islands-dark', label: 'Islands 深色' },
  { value: 'vs-dark', label: '深色' },
  { value: 'hc-light', label: '高对比浅色' },
  { value: 'hc-black', label: '高对比深色' }
]
export const themeLabel = (theme: Theme) =>
  THEMES.find((item) => item.value === theme)?.label || theme
export const isDarkTheme = (theme: Theme) =>
  theme === 'islands-dark' || theme === 'vs-dark' || theme === 'hc-black'
// 全局深浅色设置映射到 Monaco 主题（高对比主题留给用户在状态条里手选）
export const themeByDark = (dark: boolean): Theme => (dark ? 'islands-dark' : 'vs')

// IDEA Islands Dark（JetBrains 新 UI 深色）：岛屿表面 #191A1C、控件表面 #27282B、
// 悬停 #2B2D30、正文 #BCBEC4；语法色取自 JetBrains Islands Dark 配色——
// 关键字橙 #CF8E6D、字符串绿 #6AAB73、数字青 #2AACB8、函数蓝 #56A8F5、常量紫 #C77DBB、注释灰 #7A7E85
monaco.editor.defineTheme('islands-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '7a7e85' },
    { token: 'comment.block.documentation', foreground: '5f826b', fontStyle: 'italic' },
    { token: 'string', foreground: '6aab73' },
    { token: 'regexp', foreground: '42c3d4' },
    { token: 'number', foreground: '2aacb8' },
    { token: 'constant.numeric', foreground: '2aacb8' },
    { token: 'constant.character.escape', foreground: 'cf8e6d' },
    { token: 'constant.language', foreground: 'cf8e6d' },
    { token: 'keyword', foreground: 'cf8e6d' },
    { token: 'storage.type', foreground: 'cf8e6d' },
    { token: 'storage.modifier', foreground: 'cf8e6d' },
    { token: 'keyword.operator', foreground: 'bcbec4' },
    { token: 'entity.name.function', foreground: '56a8f5' },
    { token: 'support.function', foreground: '56a8f5' },
    { token: 'entity.name.type', foreground: 'bcbec4' },
    { token: 'entity.name.tag', foreground: 'd5b778' },
    { token: 'entity.other.attribute-name', foreground: 'bcbec4' },
    { token: 'meta.decorator', foreground: 'b3ae60' },
    { token: 'variable', foreground: 'bcbec4' },
    { token: 'variable.other.constant', foreground: 'c77dbb', fontStyle: 'italic' },
    { token: 'variable.other.property', foreground: 'c77dbb' },
    { token: 'constant.other', foreground: 'c77dbb' }
  ],
  colors: {
    'editor.background': '#191a1c',
    'editor.foreground': '#bcbec4',
    'editorLineNumber.foreground': '#4b5059',
    'editorLineNumber.activeForeground': '#a1a3ab',
    'editor.lineHighlightBackground': '#1f2024',
    'editorCursor.foreground': '#ced0d6',
    'editor.selectionBackground': '#373b39',
    'editor.inactiveSelectionBackground': '#373b3960',
    'editorWhitespace.foreground': '#6f737a',
    'editorBracketMatch.background': '#43454a',
    'editorBracketMatch.border': '#00000000',
    'editorGutter.background': '#191a1c',
    'minimap.background': '#191a1c',
    'editorWidget.background': '#27282b',
    'input.background': '#27282b',
    'dropdown.background': '#27282b',
    'scrollbarSlider.background': '#ffffff26',
    'scrollbarSlider.hoverBackground': '#ffffff4d',
    'scrollbarSlider.activeBackground': '#ffffff66',
    'diffEditor.insertedTextBackground': '#5491592e',
    'diffEditor.removedTextBackground': '#db5c5c2e'
  }
})
// 语言清单不手抄：Monaco 0.53 起把 monaco-languages 并进了 VS Code 的语言定义，
// coffee/protobuf/solidity/sophia 都改了 id，写死的快照只会在升级后静默退化成纯文本
export type Language = string

// 页面写死的语言 id 收在这份清单里：配合 usedLang() 把拼错挡在编译期（注册表清单仍由 Monaco 决定，不手抄）
export const USED_LANGUAGES = [
  'plaintext',
  'json',
  'xml',
  'yaml',
  'kotlin',
  'javascript',
  'typescript'
] as const
export type UsedLanguage = (typeof USED_LANGUAGES)[number]
// 返回值仍是宽类型：菜单选出来的任意注册语言都能直接喂给 language 属性
export const usedLang = <T extends UsedLanguage>(lang: T): Language => lang

// 带点的 id 是同一语言的配置变体（freemarker2.tag-angle.interpolation-dollar 之类），不进选择菜单
const LANGUAGE_VARIANT = /\./

/** Monaco 注册了什么语言就列什么，新版本新增的语言不用手动补；keywords 挂上别名，搜 solidity 也能找到 sol */
export const listLanguages = (): { value: Language; keywords: string }[] =>
  monaco.languages
    .getLanguages()
    .filter((item) => !LANGUAGE_VARIANT.test(item.id))
    .map((item) => ({ value: item.id, keywords: item.aliases?.join(' ') || '' }))
    .sort((a, b) => a.value.localeCompare(b.value))

/** 页面写死的 id 拼错时 Monaco 一声不吭，开发态在这里补一条能定位的告警 */
export const warnUnknownLanguage = (lang: Language) => {
  if (import.meta.env.DEV && lang && !listLanguages().some((item) => item.value === lang)) {
    console.warn(`[monaco] 未注册的语言「${lang}」，编辑器会按纯文本渲染`)
  }
}

// USED_LANGUAGES 是手抄的，语言 id 会随 Monaco 版本改名，导入时自检一次，别让清单悄悄失效
if (import.meta.env.DEV) {
  const drifted = USED_LANGUAGES.filter(
    (lang) => !listLanguages().some((item) => item.value === lang)
  )
  if (drifted.length) {
    console.warn(
      `[monaco] USED_LANGUAGES 中的「${drifted.join('、')}」当前未注册，需按新版语言 id 更正`
    )
  }
}

export const defaultDiffOptions: monaco.editor.IStandaloneDiffEditorConstructionOptions = {
  theme: 'vs', // 主题，'vs','vs-dark','hc-black','hc-light'
  renderSideBySide: true, // 是否side模式
  originalEditable: true, // 是否允许修改原始文本
  enableSplitViewResizing: true, // 允许调整“差异编辑器”拆分视图的大小Defaults to true.
  ignoreTrimWhitespace: false, // 忽略空白
  renderIndicators: true, // 为添加/删除的更改呈现+/-指示器.Defaults to true.
  hideUnchangedRegions: {
    // 隐藏未变更区域
    enabled: false,
    revealLineCount: 1,
    minimumLineCount: 1,
    contextLineCount: 1
  },
  onlyShowAccessibleDiffViewer: false, //只显示差异审查模式。
  columnSelection: false, // 列选择模式，是否启用列编辑
  placeholder: '粘贴文本、选择文件 或 拖拽文件到此处',
  find: {
    cursorMoveOnType: true
  },

  autoIndent: 'keep', // 自动缩进
  readOnly: false, // 是否只读  只影响右侧
  diffWordWrap: 'off', // 自动换行
  wordWrap: 'off', // 自动换行
  fontSize: 14, // 字体大小
  roundedSelection: true, // 圆角文本选择
  colorDecorators: true, // 颜色装饰器
  dropIntoEditor: {
    enabled: true // 能否把文字拖拽进编辑器
  },
  minimap: {
    enabled: true // 是否启用代码缩略图
  },
  automaticLayout: true, // 控制编辑器是否自动调整布局以适应容器大小的变化
  overviewRulerBorder: false, // 滚动是否有边框
  cursorBlinking: 'phase', // 光标动画样式
  cursorSmoothCaretAnimation: 'explicit', // 控制光标平滑动画的开启与关闭。当开启时，光标移动会有平滑的动画效果。
  mouseWheelZoom: true, //设置是否开启鼠标滚轮缩放功能
  folding: true, // 是否折叠
  foldingHighlight: true, // 折叠等高线
  foldingStrategy: 'auto', // 折叠方式
  showFoldingControls: 'always', // 是否一直显示折叠
  diffCodeLens: true,
  scrollbar: {
    verticalScrollbarSize: 5, // 垂直滚动条宽度，默认px
    horizontalScrollbarSize: 5, // 水平滚动条高度
    alwaysConsumeMouseWheel: false // 始终使用鼠标滚轮事件（始终在浏览器事件上调用preventDefault（）和stopPropagation()）
  },
  scrollBeyondLastLine: false, // 启用该功能，滚动可以在最后一行之后增加一个屏幕大小，默认值为 true
  stickyScroll: {
    enabled: false // 取消顶部吸附
  },
  renderLineHighlight: 'all', // 启用当前行高亮显示的呈现
  contextmenu: false, // 右键菜单
  copyWithSyntaxHighlighting: true, // 是否应将语法突出显示复制到剪贴板中 即 当你复制到word中是否保持文字高亮颜色
  links: true, // 是否点击链接
  selectionHighlight: true,
  lineNumbers: 'on', // 显示行号
  autoClosingBrackets: 'languageDefined', // 自动闭合括号功能
  suggestOnTriggerCharacters: false, // 用于控制是否在输入触发字符时显示建议
  glyphMargin: false, // 设置是否显示装饰符号边距
  unicodeHighlight: {
    ambiguousCharacters: false // 禁用 unicode 字符的高亮显示
  }
}
export const defaultHeight = 200

// 初始化环境
export const initMonacoEnvironment = () => {
  self.MonacoEnvironment = {
    getWorker(_, label) {
      if (label === 'json') {
        return new jsonWorker()
      }
      if (label === 'typescript' || label === 'javascript') {
        return new tsWorker()
      }
      return new editorWorker()
    }
  }
  // 键位以 Monaco 自带为准，只补充浏览器会抢走的键
  registerBrowserSafeKeybindings()
}

// 整体替换内容（setValue 会清空撤销栈）
export const replaceAllText = (codeEditor: monaco.editor.IStandaloneCodeEditor, text: string) => {
  const model = codeEditor.getModel()
  if (!model) {
    return
  }
  codeEditor.executeEdits('replace', [
    { range: model.getFullModelRange(), text, forceMoveMarkers: true }
  ])
}

/**
 * 窄容器下隐藏小地图：小地图会挤占编辑区宽度，并遮挡右下角的光标位置浮层
 *
 * @param target 编辑器或对比编辑器
 * @param el 编辑器容器
 * @param enabled 是否允许显示小地图
 * @param threshold 显示小地图的最小宽度
 * @return 取消监听
 */
export const bindResponsiveMinimap = (
  target: { updateOptions: (options: { minimap?: { enabled: boolean } }) => void },
  el: HTMLElement,
  enabled: boolean = true,
  threshold: number = 640
): (() => void) => {
  let lastEnabled: boolean | undefined
  const update = () => {
    const next = enabled && el.clientWidth >= threshold
    if (next === lastEnabled) {
      return
    }
    lastEnabled = next
    target.updateOptions({ minimap: { enabled: next } })
  }
  const observer = new ResizeObserver(update)
  observer.observe(el)
  update()
  return () => observer.disconnect()
}

// Monaco 无内置状态栏，用 overlay widget 在编辑区右下角做状态条：行列可点着跳，语言/主题可点着切
export type StatusBarOptions = {
  getTheme: () => Theme
  getLanguage: () => Language
  onPickLanguage: (lang: Language) => void
  onPickTheme: (theme: Theme) => void
}

// 输入法组词中的回车/ESC 是候选框的按键，这时提交或销毁输入框，未上屏的组词会跟着焦点漏进编辑器
const isComposing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229

export const addCursorPositionWidget = (
  codeEditor: monaco.editor.IStandaloneCodeEditor,
  options: StatusBarOptions
) => {
  const node = document.createElement('div')
  node.className = 'a-monaco-cursor-position'
  const makeButton = (title: string) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'a-monaco-cursor-btn'
    btn.title = title
    // 不抢编辑器焦点，点完还能接着打字
    btn.addEventListener('mousedown', (e) => e.preventDefault())
    return btn
  }
  const jump = makeButton('点击跳转到指定行列')
  const count = document.createElement('span')
  count.className = 'a-monaco-cursor-count'
  const langBtn = makeButton('切换语言')
  const themeBtn = makeButton('切换主题')
  const badge = document.createElement('span')
  badge.className = 'a-monaco-cursor-badge'
  badge.textContent = '列选择模式'
  node.append(jump, count, langBtn, themeBtn)
  codeEditor.addOverlayWidget({
    getId: () => 'a-monaco-cursor-position',
    getDomNode: () => node,
    getPosition: () => ({
      preference: monaco.editor.OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER
    })
  })

  const render = () => {
    const model = codeEditor.getModel()
    const position = codeEditor.getPosition()
    const selection = codeEditor.getSelection()
    const theme = options.getTheme()
    node.dataset.theme = isDarkTheme(theme) ? 'dark' : 'light'
    jump.textContent = position ? `${position.lineNumber}:${position.column}` : '1:1'
    const selectedLength =
      selection && !selection.isEmpty() ? model?.getValueInRange(selection).length || 0 : 0
    count.textContent = `${selectedLength}/${model?.getValueLength() || 0}`
    langBtn.textContent = options.getLanguage()
    themeBtn.textContent = themeLabel(theme)
    // 列选择模式没有光标形状变化，只能靠这里提示，否则用户分不清模式是否开启
    const columnSelection = codeEditor.getOption(monaco.editor.EditorOption.columnSelection)
    if (columnSelection && !badge.isConnected) {
      node.appendChild(badge)
    } else if (!columnSelection && badge.isConnected) {
      badge.remove()
    }
    // 顺带重算浮层可见性：换文件/换主题都会走到这里，宽度误锁 hidden 时就地自愈
    scheduleVisibility()
  }

  const gotoPosition = (text: string) => {
    const model = codeEditor.getModel()
    const matched = /^(\d+)(?:\s*[:：,]\s*(\d+))?$/.exec(text.trim())
    if (!model || !matched) {
      return
    }
    const lineNumber = Math.min(Math.max(Number(matched[1]), 1), model.getLineCount())
    const column = Math.min(
      Math.max(Number(matched[2] || 1), 1),
      model.getLineMaxColumn(lineNumber)
    )
    codeEditor.setPosition({ lineNumber, column })
    // 必须用 revealPosition：revealLine 只处理纵向，跳到长行后半段时光标仍在屏幕外
    codeEditor.revealPositionInCenterIfOutsideViewport({ lineNumber, column })
    codeEditor.focus()
  }

  // 点行列就地变成输入框，回车跳转、Esc 取消
  jump.addEventListener('click', () => {
    const input = document.createElement('input')
    input.className = 'a-monaco-cursor-input'
    input.value = jump.textContent || ''
    input.setAttribute('aria-label', '跳转到行列')
    node.replaceChild(input, jump)
    input.focus()
    input.select()
    let closed = false
    const finish = (apply: boolean) => {
      if (closed) {
        return
      }
      closed = true
      if (apply) {
        gotoPosition(input.value)
      }
      node.replaceChild(jump, input)
      render()
    }
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (isComposing(e)) {
        return
      }
      if (e.key === 'Enter') {
        // 回车会把焦点还给编辑器，不挡默认动作的话换行会打进文档
        e.preventDefault()
        finish(true)
      } else if (e.key === 'Escape') {
        finish(false)
      }
    })
    input.addEventListener('blur', () => finish(true))
  })
  langBtn.addEventListener('click', () =>
    openLanguageMenu(langBtn, options.getLanguage(), (lang) => {
      options.onPickLanguage(lang)
      render()
    })
  )
  themeBtn.addEventListener('click', () =>
    openThemeMenu(themeBtn, options.getTheme(), (theme) => {
      options.onPickTheme(theme)
      render()
    })
  )

  codeEditor.onDidChangeCursorPosition(render)
  codeEditor.onDidChangeCursorSelection(render)
  codeEditor.onDidChangeModelContent(render)
  codeEditor.onDidChangeModel(render)
  codeEditor.onDidChangeConfiguration((e) => {
    if (e.hasChanged(monaco.editor.EditorOption.columnSelection)) {
      render()
    }
  })

  // 宿主过窄（如上下对比时左侧只剩行号栏）时隐藏浮层，避免溢出到相邻区域。
  // 测量走 rAF 且换模型/内容/光标都会重算：宽度误锁 hidden 时能就地自愈
  const host = codeEditor.getDomNode()
  let visFrame = 0
  const applyVisibility = () => {
    visFrame = 0
    // 换文件时 Monaco 会把内部编辑器 DOM 短暂摘下再挂回，此刻 clientWidth 恒为 0。
    // 摘离期间测量会把 hidden 锁死，而重新挂回后宽度与摘除前相同，RO 因尺寸无变化
    // 不会再投递，错误状态永远解不开——所以摘离期间直接跳过，保留原有可见状态
    if (!host || !host.isConnected) {
      return
    }
    node.style.visibility = host.clientWidth >= 200 ? '' : 'hidden'
  }
  const scheduleVisibility = () => {
    if (!visFrame) {
      visFrame = requestAnimationFrame(applyVisibility)
    }
  }
  if (host) {
    const observer = new ResizeObserver(scheduleVisibility)
    observer.observe(host)
    scheduleVisibility()
  }

  render()

  // 主题不在 Monaco 公开的 EditorOption 里，外部改了主题只能回来手动刷新
  return render
}

// Monaco 的 placeholder 只能是纯文本，空内容提示改用自绘浮层，好挂可点击片段
export type HintPart = { text: string; action?: (el: HTMLElement) => void }

/** 把文案里出现的指定词依次换成可点击片段，其余保持纯文本 */
export const linkifyHint = (
  text: string,
  labels: { label: string; action: (el: HTMLElement) => void }[]
): HintPart[] => {
  const split = (part: string, label: string, action: (el: HTMLElement) => void): HintPart[] => {
    const start = part.indexOf(label)
    if (start < 0) {
      return [{ text: part }]
    }
    return [
      { text: part.slice(0, start) },
      { text: label, action },
      { text: part.slice(start + label.length) }
    ]
  }
  let parts: HintPart[] = [{ text }]
  for (const { label, action } of labels) {
    parts = parts.flatMap((part) => (part.action ? [part] : split(part.text, label, action)))
  }
  return parts.filter((part) => part.text)
}

export const addEmptyHintWidget = (
  codeEditor: monaco.editor.IStandaloneCodeEditor,
  lines: HintPart[][]
) => {
  if (!lines.length) {
    return
  }
  const node = document.createElement('div')
  node.className = 'a-monaco-empty-hint'
  lines.forEach((parts) => {
    const row = document.createElement('div')
    parts.forEach((part) => {
      if (!part.action) {
        row.appendChild(document.createTextNode(part.text))
        return
      }
      const link = document.createElement('button')
      link.type = 'button'
      link.className = 'a-monaco-empty-hint-link'
      link.textContent = part.text
      // 阻止默认行为，点链接不会让编辑器失焦、也不会把光标挪走
      link.addEventListener('mousedown', (e) => e.preventDefault())
      link.addEventListener('click', () => part.action?.(link))
      row.appendChild(link)
    })
    node.appendChild(row)
  })
  codeEditor.addOverlayWidget({
    getId: () => 'a-monaco-empty-hint',
    getDomNode: () => node,
    // 返回 null 表示自己定位，和 Monaco 内置 placeholder 用同一套坐标，保证和首行文字对齐
    getPosition: () => null
  })
  const update = () => {
    const model = codeEditor.getModel()
    if (!model || model.getValueLength() > 0) {
      node.style.display = 'none'
      return
    }
    const info = codeEditor.getLayoutInfo()
    node.style.display = ''
    node.style.left = `${info.contentLeft}px`
    node.style.top = `${codeEditor.getTopForLineNumber(1)}px`
    node.style.width = `${info.contentWidth - info.verticalScrollbarWidth}px`
    node.style.fontFamily = String(codeEditor.getOption(monaco.editor.EditorOption.fontFamily))
    node.style.fontSize = `${codeEditor.getOption(monaco.editor.EditorOption.fontSize)}px`
    node.style.lineHeight = `${codeEditor.getOption(monaco.editor.EditorOption.lineHeight)}px`
  }
  codeEditor.onDidLayoutChange(update)
  codeEditor.onDidChangeModelContent(update)
  // 整体换模型（setModel）不走 content 事件，漏了会残留空内容提示
  codeEditor.onDidChangeModel(update)
  update()
}

// Monaco 独立版没有 VS Code 的 ⌘K M 语言选择器，这里自绘一个下拉
const openMenus = new WeakMap<HTMLElement, () => void>()

type PickItem = { value: string; label?: string; keywords?: string }

/**
 * 在锚点旁弹出单选菜单（候选多时带搜索），再次点击同一个锚点则收起
 *
 * @param anchor 触发菜单的元素
 * @param items 候选项，label 缺省用 value，keywords 只参与搜索不显示
 * @param current 当前值
 * @param onPick 选中回调
 * @param title 菜单种类，用于搜索框占位和无匹配文案
 */
const openPickMenu = (
  anchor: HTMLElement,
  items: PickItem[],
  current: string,
  onPick: (value: string) => void,
  title: string
) => {
  const closeExisting = openMenus.get(anchor)
  if (closeExisting) {
    closeExisting()
    return
  }
  const host = anchor.closest('.monaco-editor')
  if (!host) {
    return
  }
  const menu = document.createElement('div')
  menu.className = 'a-monaco-hint-menu'
  const search = document.createElement('input')
  search.className = 'a-monaco-hint-menu-search'
  search.placeholder = `搜索${title}`
  const list = document.createElement('div')
  list.className = 'a-monaco-hint-menu-list'
  const empty = document.createElement('div')
  empty.className = 'a-monaco-hint-menu-empty'
  empty.textContent = `无匹配${title}`
  const rows = items.map((item) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'a-monaco-hint-menu-item'
    if (item.value === current) {
      el.classList.add('is-active')
    }
    el.textContent = item.label || item.value
    // 不抢搜索框的焦点，连着打字能继续筛
    el.addEventListener('mousedown', (e) => e.preventDefault())
    el.addEventListener('click', () => {
      onPick(item.value)
      close()
    })
    list.appendChild(el)
    return { text: `${item.value} ${item.label || ''} ${item.keywords || ''}`.toLowerCase(), el }
  })
  const filter = () => {
    const keyword = search.value.trim().toLowerCase()
    const matched = rows.filter((row) => {
      const hit = row.text.includes(keyword)
      row.el.style.display = hit ? '' : 'none'
      return hit
    })
    empty.style.display = matched.length ? 'none' : ''
    return matched
  }
  search.addEventListener('input', filter)
  search.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter' && !isComposing(e)) {
      e.preventDefault()
      filter()[0]?.el.click()
    }
  })
  const close = () => {
    openMenus.delete(anchor)
    menu.remove()
    document.removeEventListener('mousedown', onDocMouseDown, true)
    document.removeEventListener('keydown', onKeyDown, true)
  }
  const onDocMouseDown = (e: MouseEvent) => {
    if (e.target !== anchor && !menu.contains(e.target as Node)) {
      close()
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !isComposing(e)) {
      e.stopPropagation()
      close()
    }
  }
  // 主题只有 4 个，不值得给搜索框
  const searchable = items.length > 8
  if (!searchable) {
    search.style.display = 'none'
  }
  menu.appendChild(search)
  menu.appendChild(list)
  menu.appendChild(empty)
  host.appendChild(menu)
  const hostRect = host.getBoundingClientRect()
  const anchorRect = anchor.getBoundingClientRect()
  // 状态条贴着右下角，下方放不下就往上翻，列表高度按那一侧的剩余空间收
  const belowSpace = hostRect.bottom - anchorRect.bottom - 8
  const aboveSpace = anchorRect.top - hostRect.top - 8
  const placeBelow = belowSpace >= aboveSpace
  const room = Math.max(placeBelow ? belowSpace : aboveSpace, 120)
  const base = Math.max(60, Math.min(240, room - (searchable ? 52 : 12)))
  list.style.maxHeight = `${base}px`
  // 搜索框和内边距按实测校正，别让菜单压到状态条或溢出编辑器
  const overflow = menu.getBoundingClientRect().height - room
  if (overflow > 0) {
    list.style.maxHeight = `${Math.max(40, base - overflow)}px`
  }
  const menuRect = menu.getBoundingClientRect()
  const left = Math.min(
    Math.max(anchorRect.left - hostRect.left, 4),
    Math.max(4, hostRect.width - menuRect.width - 4)
  )
  const top = placeBelow
    ? anchorRect.bottom - hostRect.top + 4
    : anchorRect.top - hostRect.top - menuRect.height - 4
  menu.style.left = `${left}px`
  menu.style.top = `${Math.min(Math.max(4, top), Math.max(4, hostRect.height - menuRect.height - 4))}px`
  openMenus.set(anchor, close)
  document.addEventListener('mousedown', onDocMouseDown, true)
  document.addEventListener('keydown', onKeyDown, true)
  if (searchable) {
    // 内置语言有 83 个，滚着翻不如直接敲
    search.focus()
  }
}

export const openLanguageMenu = (
  anchor: HTMLElement,
  current: Language,
  onPick: (lang: Language) => void
) => {
  openPickMenu(anchor, listLanguages(), current, onPick, '语言')
}

export const openThemeMenu = (
  anchor: HTMLElement,
  current: Theme,
  onPick: (theme: Theme) => void
) => {
  openPickMenu(anchor, THEMES, current, (value) => onPick(value as Theme), '主题')
}
