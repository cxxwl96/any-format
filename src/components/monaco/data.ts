import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import { handleReadDragFileEvent } from '@/utils/Event'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import { handleToggleFullScreen } from '@/utils/FullScreen'
import './monaco.css'

export type Theme = 'vs' | 'vs-dark' | 'hs-light' | 'hs-black'
// 只允许 languages.ts 里已注册的语言，新增语言时同步补充对应 contribution
export type Language =
  'plaintext'
  | 'json'
  | 'xml'
  | 'yaml'
  | 'javascript'
  | 'typescript'
export const defaultDiffOptions: monaco.editor.IStandaloneDiffEditorConstructionOptions = {
  theme: 'vs', // 主题，'vs','vs-dark','hc-black','hc-light'
  renderSideBySide: true, // 是否side模式
  originalEditable: true, // 是否允许修改原始文本
  enableSplitViewResizing: true, // 允许调整“差异编辑器”拆分视图的大小Defaults to true.
  ignoreTrimWhitespace: false, // 忽略空白
  renderIndicators: true, // 为添加/删除的更改呈现+/-指示器.Defaults to true.
  hideUnchangedRegions: { // 隐藏未变更区域
    enabled: false,
    revealLineCount: 1,
    minimumLineCount: 1,
    contextLineCount: 1
  },
  onlyShowAccessibleDiffViewer: false, //只显示差异审查模式。
  columnSelection: false, // 列选择模式，是否启用列编辑
  placeholder: `粘贴文本或拖拽文件...

      Ctrl/Cmd + Shift + F: 查找
      Ctrl/Cmd + Shift + R: 替换
      Ctrl/Cmd + Shift + S: 全屏
      Ctrl/Cmd + Shift + D: 列选择模式切换`,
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
}

// 拖拽文件到编辑器内
export const dragFileInEditorHandler = (codeEditor: monaco.editor.IStandaloneCodeEditor) => {
  const node = codeEditor.getDomNode()
  node?.addEventListener('dragover', e => {
    e.preventDefault() // 阻止默认行为
    e.stopPropagation() // 阻止事件冒泡
  })
  node?.addEventListener('drop', e => {
    e.preventDefault() // 阻止默认行为
    e.stopPropagation() // 阻止事件冒泡
    // 读取文件内容
    handleReadDragFileEvent(e, value => replaceAllText(codeEditor, value as string))
  })
}

// 整体替换内容（setValue 会清空撤销栈）
export const replaceAllText = (codeEditor: monaco.editor.IStandaloneCodeEditor, text: string) => {
  const model = codeEditor.getModel()
  if (!model) {
    return
  }
  codeEditor.executeEdits('replace', [{ range: model.getFullModelRange(), text, forceMoveMarkers: true }])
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

// Monaco 无内置状态栏，用 overlay widget 在编辑区右下角显示光标行列
export const addCursorPositionWidget = (codeEditor: monaco.editor.IStandaloneCodeEditor, theme: Theme) => {
  const node = document.createElement('div')
  node.className = 'a-monaco-cursor-position'
  node.dataset.theme = theme === 'vs-dark' || theme === 'hs-black' ? 'dark' : 'light'
  codeEditor.addOverlayWidget({
    getId: () => 'a-monaco-cursor-position',
    getDomNode: () => node,
    getPosition: () => ({
      preference: monaco.editor.OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER
    })
  })
  const updateCursorPosition = () => {
    const position = codeEditor.getPosition()
    if (!position) {
      return
    }
    const selection = codeEditor.getSelection()
    const selectedLength = selection && !selection.isEmpty() ? codeEditor.getModel()?.getValueInRange(selection).length || 0 : 0
    node.textContent = `行 ${position.lineNumber}，列 ${position.column}` + (selectedLength ? `，选中 ${selectedLength} 字符` : '')
  }
  codeEditor.onDidChangeCursorPosition(updateCursorPosition)
  codeEditor.onDidChangeCursorSelection(updateCursorPosition)
  updateCursorPosition()

  // 宿主过窄（如上下对比时左侧只剩行号栏）时隐藏浮层，避免溢出到相邻区域
  const host = codeEditor.getDomNode()
  if (host) {
    const observer = new ResizeObserver(() => {
      node.style.visibility = host.clientWidth >= 200 ? '' : 'hidden'
    })
    observer.observe(host)
    node.style.visibility = host.clientWidth >= 200 ? '' : 'hidden'
  }
}

export const bindKey = (editor: monaco.editor.IStandaloneCodeEditor, node: HTMLElement) => {
  // 1、Ctrl/Cmd + Shift + F: 查找
  // 2、Ctrl/Cmd + Shift + R: 替换
  node.addEventListener('keydown', e => {
    // 在 Windows 系统中，metaKey 通常对应 Windows 键（徽标键）。在 Mac 系统中，metaKey 对应 Command 键（⌘）。
    // 查找
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'f') {
      editor?.getAction('actions.find')?.run()
      e.preventDefault()
      e.stopPropagation()
    }
    // 替换
    else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'r') {
      editor?.getAction('editor.action.startFindReplaceAction')?.run()
      e.preventDefault()
      e.stopPropagation()
    }
  })
  editor.onKeyDown((e) => {
    // 阻止 Monaco 编辑器默认的按键处理
    // 查找
    if ((e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyF && !e.shiftKey && !e.altKey) {
      e.stopPropagation()
    }
    // 替换
    if (e.altKey && (e.ctrlKey || e.metaKey) && e.keyCode === monaco.KeyCode.KeyF) {
      e.stopPropagation()
    }
  })

  // 3、Ctrl/Cmd + Shift + S: 全屏
  editor.addCommand(
    monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyS,
    () => {
      handleToggleFullScreen(node || undefined)
    }
  )

  // 4、Ctrl/Cmd + Shift + D: 列选择模式切换
  editor.addCommand(
    monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyD,
    () => {
      editor.updateOptions({
        columnSelection: !editor.getRawOptions().columnSelection
      })
    }
  )
}
