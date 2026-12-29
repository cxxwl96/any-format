import * as monaco from 'monaco-editor/editor/editor.api'

const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent)

/** 列选择模式开关：Monaco 内置没有这个命令（VS Code 放在 workbench 层且没配默认键），由本项目补上 */
const TOGGLE_COLUMN_SELECTION = 'editor.action.toggleColumnSelection'
const TOGGLE_COLUMN_SELECTION_LABEL = '切换列选择模式'
/** 工具栏开关的提示和 addEditorAction 里的键位同源，免得两处各写一遍写歪 */
export const TOGGLE_COLUMN_SELECTION_HINT = isMac ? '⌃⌥C' : 'Ctrl+Alt+C'
/** 自动换行开关：和列选择一样，只有 VS Code workbench 层有这个命令，Monaco 内置既无命令也无键位 */
const TOGGLE_WORD_WRAP = 'editor.action.toggleWordWrap'
const TOGGLE_WORD_WRAP_LABEL = '切换自动换行'
export const TOGGLE_WORD_WRAP_HINT = isMac ? '⌃⌥W' : 'Ctrl+Alt+W'
/** 差异编辑器里 wordWrap 被 wordWrapOverride1 盖住，命令改不动，只能通知组件自己翻两侧 */
export const WORD_WRAP_TOGGLE_EVENT = 'a-monaco-toggle-word-wrap'
/** 保存当前聚焦栏：有文件句柄写回来源文件，没有句柄弹另存为；⌘/Ctrl+S 在编辑器聚焦时会被 Monaco 拦下，不触发浏览器保存网页 */
const SAVE_PANE_SOURCE = 'editor.action.savePaneSource'
const SAVE_PANE_SOURCE_LABEL = '保存当前栏到文件'
/** 保存要组件协作（聚焦栏、来源句柄、磁盘基线都在组件侧），动作里只发通知 */
export const SAVE_PANE_SOURCE_EVENT = 'a-monaco-save-pane-source'

/** 浏览器快捷键里代表 CtrlCmd 的令牌：Mac 上是 ⌘，其它平台上 Monaco 已解析为 ctrl */
const CMD = 'cmd'
const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta']
const MOD_SYMBOL: { [key: string]: string } = { ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' }
const MOD_LABEL: { [key: string]: string } = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Win'
}
const KEY_LABEL: { [key: string]: string } = {
  UpArrow: '↑',
  DownArrow: '↓',
  LeftArrow: '←',
  RightArrow: '→',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Escape: 'Esc',
  Enter: isMac ? '⏎' : 'Enter',
  Tab: 'Tab',
  Space: 'Space',
  Home: 'Home',
  End: 'End',
  Backspace: isMac ? '⌫' : 'Backspace',
  Delete: isMac ? '⌦' : 'Delete'
}

/**
 * 浏览器自己占用的组合键
 *
 * 这些键由浏览器（或系统）优先处理，页面即便 preventDefault 也未必拦得住，Monaco 的默认键位会失效，
 * 因此 BROWSER_SAFE_KEYBINDINGS 为高价值命令另配了一组替代键。
 */
const BROWSER_RESERVED: { [chord: string]: string } = {
  'cmd+D': '浏览器：收藏此页',
  'cmd+E': '浏览器：聚焦搜索框',
  'cmd+G': '浏览器：查找下一个',
  'cmd+K': '本应用：工具面板（浏览器原本是聚焦地址栏，页面可拦截）',
  'cmd+L': '浏览器：聚焦地址栏',
  'cmd+U': '浏览器：查看网页源代码',
  'cmd+J': '浏览器：下载内容',
  'cmd+P': '浏览器：打印',
  'cmd+S': '浏览器：保存网页',
  'cmd+O': '浏览器：打开文件',
  'cmd+I': '浏览器：检查元素（部分版本）',
  'cmd+[': '浏览器：后退',
  'cmd+]': '浏览器：前进',
  'cmd+Space': 'macOS：聚焦 Spotlight',
  'cmd+Comma': '浏览器：偏好设置（无法拦截）',
  'cmd+N': '浏览器：新建窗口（无法拦截）',
  'cmd+T': '浏览器：新建标签页（无法拦截）',
  'cmd+W': '浏览器：关闭标签页（无法拦截）',
  'cmd+M': '浏览器：最小化窗口（无法拦截）',
  'cmd+H': '浏览器：隐藏窗口（无法拦截）',
  'cmd+Q': '浏览器：退出（无法拦截）',
  'shift+cmd+N': '浏览器：新建隐身窗口（无法拦截）',
  'shift+cmd+P': '浏览器：新建隐身窗口（无法拦截）',
  'shift+cmd+T': '浏览器：重新打开标签页',
  'shift+cmd+W': '浏览器：重新关闭窗口',
  'shift+cmd+J': '浏览器：下载内容面板',
  'ctrl+cmd+F': 'macOS：进入全屏（无法拦截）'
}

/** 命令语义：括号内是 Monaco 默认键位，浏览器占用时由替代键接手 */
const COMMAND_LABEL: { [command: string]: string } = {
  // 光标移动
  cursorUp: '上移一行',
  cursorDown: '下移一行',
  cursorLeft: '左移一个字符',
  cursorRight: '右移一个字符',
  cursorWordLeft: '左移一个单词',
  cursorWordEndRight: '右移到单词末尾',
  cursorWordPartLeft: '左移一段单词（驼峰分段）',
  cursorWordPartRight: '右移一段单词（驼峰分段）',
  cursorHome: '移到行首',
  cursorEnd: '移到行尾',
  cursorLineStart: '移到行首',
  cursorLineEnd: '移到行尾',
  cursorTop: '移到文件开头',
  cursorBottom: '移到文件末尾',
  cursorPageUp: '上翻一页',
  cursorPageDown: '下翻一页',
  cursorUndo: '撤销上一次光标移动',
  // 选择
  cursorUpSelect: '向上选择',
  cursorDownSelect: '向下选择',
  cursorLeftSelect: '向左选择',
  cursorRightSelect: '向右选择',
  cursorWordLeftSelect: '向左按单词选择',
  cursorWordEndRightSelect: '向右按单词选择',
  cursorWordPartLeftSelect: '向左按词段选择',
  cursorWordPartRightSelect: '向右按词段选择',
  cursorHomeSelect: '选择到行首',
  cursorEndSelect: '选择到行尾',
  cursorTopSelect: '选择到文件开头',
  cursorBottomSelect: '选择到文件末尾',
  cursorPageUpSelect: '向上选择一页',
  cursorPageDownSelect: '向下选择一页',
  'editor.action.selectAll': '全选',
  expandLineSelection: '选区扩展到整行',
  'editor.action.smartSelect.expand': '扩大智能选区',
  'editor.action.smartSelect.shrink': '缩小智能选区',
  'editor.action.setSelectionAnchor': '设置选区锚点',
  'editor.action.selectFromAnchorToCursor': '从锚点选择到光标',
  'editor.action.cancelSelectionAnchor': '取消选区锚点',
  [TOGGLE_COLUMN_SELECTION]: TOGGLE_COLUMN_SELECTION_LABEL,
  cancelSelection: '取消选择',
  // 多光标与列选择
  'editor.action.addSelectionToNextFindMatch': '选中下一个相同内容',
  'editor.action.moveSelectionToNextFindMatch': '移动选区到下一个相同内容',
  'editor.action.insertCursorAbove': '在上方添加光标',
  'editor.action.insertCursorBelow': '在下方添加光标',
  'editor.action.insertCursorAtEndOfEachLineSelected': '在每行行尾添加光标',
  'editor.action.selectHighlights': '选中所有相同内容',
  'editor.action.changeAll': '选中所有相同内容并一起修改',
  'editor.action.linkedEditing': '切换关联编辑',
  removeSecondaryCursors: '合并到单一光标',
  cursorColumnSelectUp: '列选择：向上扩展',
  cursorColumnSelectDown: '列选择：向下扩展',
  cursorColumnSelectLeft: '列选择：向左扩展',
  cursorColumnSelectRight: '列选择：向右扩展',
  cursorColumnSelectPageUp: '列选择：向上翻一页',
  cursorColumnSelectPageDown: '列选择：向下翻一页',
  // 编辑
  tab: '缩进',
  outdent: '减少缩进',
  'editor.action.indentLines': '增加缩进',
  'editor.action.outdentLines': '减少缩进',
  'editor.action.insertLineAfter': '在下方插入空行',
  'editor.action.insertLineBefore': '在上方插入空行',
  lineBreakInsert: '插入换行但光标不移动',
  'editor.action.joinLines': '合并到下一行',
  'editor.action.transposeLetters': '交换前后字符',
  'editor.action.deleteLines': '删除整行',
  deleteLeft: '删除左侧字符',
  deleteRight: '删除右侧字符',
  deleteWordLeft: '删除左侧单词',
  deleteWordRight: '删除右侧单词',
  deleteWordPartLeft: '删除左侧词段',
  deleteWordPartRight: '删除右侧词段',
  deleteAllLeft: '删除到行首',
  deleteAllRight: '删除到行尾',
  'editor.action.copyLinesUpAction': '向上复制行',
  'editor.action.copyLinesDownAction': '向下复制行',
  'editor.action.moveLinesUpAction': '上移行',
  'editor.action.moveLinesDownAction': '下移行',
  'editor.action.commentLine': '切换行注释',
  'editor.action.blockComment': '切换块注释',
  'editor.action.addCommentLine': '添加行注释',
  'editor.action.removeCommentLine': '移除行注释',
  'editor.action.removeBrackets': '删除配对方括号',
  'editor.action.trimTrailingWhitespace': '删除行尾空白',
  'editor.action.inPlaceReplace.up': '用上一个值替换',
  'editor.action.inPlaceReplace.down': '用下一个值替换',
  undo: '撤销',
  redo: '重做',
  // 查找与替换
  'actions.find': '查找',
  'actions.findWithSelection': '查找选中内容',
  'editor.action.startFindReplaceAction': '替换',
  closeFindWidget: '关闭查找面板',
  'editor.action.nextMatchFindAction': '查找下一个',
  'editor.action.previousMatchFindAction': '查找上一个',
  'editor.action.nextSelectionMatchFindAction': '跳到下一个相同内容',
  'editor.action.previousSelectionMatchFindAction': '跳到上一个相同内容',
  'editor.action.selectAllMatches': '选中查找到的全部匹配',
  'editor.action.replaceAll': '全部替换',
  'editor.action.replaceOne': '替换当前一处',
  toggleFindCaseSensitive: '区分大小写',
  toggleFindRegex: '正则表达式',
  toggleFindWholeWord: '全词匹配',
  toggleFindInSelection: '限定在选区内查找',
  togglePreserveCase: '保留大小写',
  // 折叠
  'editor.fold': '折叠当前区域',
  'editor.unfold': '展开当前区域',
  'editor.foldRecursively': '递归折叠',
  'editor.unfoldRecursively': '递归展开',
  'editor.toggleFold': '切换折叠当前区域',
  'editor.toggleFoldRecursively': '递归切换折叠',
  'editor.foldAll': '折叠全部',
  'editor.unfoldAll': '展开全部',
  'editor.foldAllBlockComments': '折叠所有块注释',
  'editor.foldAllMarkerRegions': '折叠所有 region',
  'editor.unfoldAllMarkerRegions': '展开所有 region',
  'editor.foldAllExcept': '折叠选中区域以外',
  'editor.unfoldAllExcept': '展开选中区域以外',
  'editor.foldLevel1': '折叠到第 1 级',
  'editor.foldLevel2': '折叠到第 2 级',
  'editor.foldLevel3': '折叠到第 3 级',
  'editor.foldLevel4': '折叠到第 4 级',
  'editor.foldLevel5': '折叠到第 5 级',
  'editor.foldLevel6': '折叠到第 6 级',
  'editor.foldLevel7': '折叠到第 7 级',
  'editor.createFoldingRangeFromSelection': '用选区创建折叠',
  'editor.removeManualFoldingRanges': '删除手动折叠',
  // 导航与问题
  'editor.action.gotoLine': '跳转到指定行列',
  'editor.action.jumpToBracket': '跳到配对方括号',
  'editor.action.marker.next': '本文件下一个问题',
  'editor.action.marker.prev': '本文件上一个问题',
  'editor.action.marker.nextInFiles': '下一个问题（跨文件）',
  'editor.action.marker.prevInFiles': '上一个问题（跨文件）',
  'editor.action.wordHighlight.next': '下一个相同引用',
  'editor.action.wordHighlight.prev': '上一个相同引用',
  'editor.action.accessibleDiffViewer.next': '差异视图：下一处',
  'editor.action.accessibleDiffViewer.prev': '差异视图：上一处',
  'editor.action.revealDefinition': '转到定义',
  'editor.action.peekDefinition': '窥视定义',
  'editor.action.revealDefinitionAside': '在侧边转到定义',
  'editor.action.goToImplementation': '转到实现',
  'editor.action.peekImplementation': '窥视实现',
  'editor.action.goToReferences': '查找引用',
  'editor.action.quickOutline': '按符号跳转',
  scrollPageUp: '向上滚动一页',
  scrollPageDown: '向下滚动一页',
  scrollLineUp: '向上一行',
  scrollLineDown: '向下一行',
  // 语言功能与格式化
  'editor.action.formatDocument': '格式化文档',
  'editor.action.formatSelection': '格式化选区',
  'editor.action.organizeImports': '整理导入',
  'editor.action.quickFix': '快速修复',
  'editor.action.autoFix': '自动修复',
  'editor.action.refactor': '重构',
  'editor.action.rename': '重命名符号',
  'editor.action.triggerSuggest': '触发代码建议',
  'editor.action.triggerParameterHints': '参数提示',
  'editor.action.showHover': '显示悬停提示',
  'editor.action.quickCommand': '命令面板',
  'editor.action.showContextMenu': '编辑器上下文菜单',
  'editor.action.toggleTabFocusMode': '切换 Tab 焦点模式',
  'editor.action.inlineSuggest.acceptNextWord': '接受内联建议下一个词',
  'editor.action.inlineSuggest.commit': '接受内联建议',
  'editor.action.inlineSuggest.hide': '关闭内联建议',
  'editor.action.inlineSuggest.showNext': '下一个内联建议',
  'editor.action.inlineSuggest.showPrevious': '上一个内联建议',
  // 面板内
  hideSuggestWidget: '关闭建议列表',
  acceptSelectedSuggestion: '接受建议',
  acceptAlternativeSelectedSuggestion: '以替代方式接受建议',
  focusSuggestion: '聚焦建议列表',
  toggleSuggestionDetails: '展开或收起建议详情',
  toggleSuggestionFocus: '在建议列表与编辑器间切换焦点',
  selectNextSuggestion: '下一个建议',
  selectPrevSuggestion: '上一个建议',
  selectNextPageSuggestion: '下一页建议',
  selectPrevPageSuggestion: '上一页建议',
  insertBestCompletion: '插入最佳补全',
  insertNextSuggestion: '插入下一个建议',
  insertPrevSuggestion: '插入上一个建议',
  jumpToNextSnippetPlaceholder: '跳到下一个片段占位符',
  jumpToPrevSnippetPlaceholder: '跳到上一个片段占位符',
  leaveSnippet: '退出片段',
  showNextParameterHint: '下一个参数提示',
  showPrevParameterHint: '上一个参数提示',
  closeParameterHints: '关闭参数提示',
  acceptRenameInput: '确认重命名',
  acceptRenameInputWithPreview: '带预览确认重命名',
  cancelRenameInput: '取消重命名',
  focusNextRenameSuggestion: '下一个重命名建议',
  focusPreviousRenameSuggestion: '上一个重命名建议',
  cancelLinkedEditingInput: '取消关联编辑输入',
  acceptSelectedCodeAction: '接受快速修复',
  previewSelectedCodeAction: '预览快速修复',
  selectNextCodeAction: '下一个快速修复',
  selectPrevCodeAction: '上一个快速修复',
  hideCodeActionWidget: '关闭快速修复列表',
  openReferenceToSide: '在侧边打开引用',
  revealReference: '转到引用',
  goToNextReference: '下一个引用',
  goToPreviousReference: '上一个引用',
  closeReferenceSearch: '关闭引用面板',
  'editor.gotoNextSymbolFromResult': '转到下一个符号结果',
  'editor.gotoNextSymbolFromResult.cancel': '取消符号结果预览',
  'editor.action.goToTopHover': '悬停：滚到顶部',
  'editor.action.goToBottomHover': '悬停：滚到底部',
  'editor.action.pageUpHover': '悬停：上翻一页',
  'editor.action.pageDownHover': '悬停：下翻一页',
  'editor.action.scrollUpHover': '悬停：向上滚动',
  'editor.action.scrollDownHover': '悬停：向下滚动',
  'editor.action.scrollLeftHover': '悬停：向左滚动',
  'editor.action.scrollRightHover': '悬停：向右滚动',
  'editor.action.togglePeekWidgetFocus': '在编辑器与预览面板间切换焦点',
  'editor.action.inlineEdit.trigger': '触发内联编辑',
  'editor.action.inlineEdit.accept': '接受内联编辑',
  'editor.action.inlineEdit.reject': '拒绝内联编辑',
  'editor.action.inlineEdit.jumpTo': '跳到下一处内联编辑',
  'editor.action.inlineEdit.jumpBack': '跳到上一处内联编辑',
  'editor.action.inlineEdits.accept': '接受全部内联编辑',
  'editor.action.inlineEdits.hide': '关闭内联编辑',
  'editor.action.inlineEdits.showNext': '下一个内联编辑',
  'editor.action.inlineEdits.showPrevious': '上一个内联编辑',
  'editor.cancelOperation': '取消当前操作',
  'history.showNext': '输入历史：下一条',
  'history.showPrevious': '输入历史：上一条',
  toggleExplainMode: '切换说明模式',
  'diffEditor.exitCompareMove': '退出移动对比',
  // 本项目自己补的显示开关
  [TOGGLE_WORD_WRAP]: TOGGLE_WORD_WRAP_LABEL,
  [SAVE_PANE_SOURCE]: SAVE_PANE_SOURCE_LABEL
}

const PANEL_COMMANDS = new Set([
  'acceptAlternativeSelectedSuggestion',
  'acceptRenameInput',
  'acceptRenameInputWithPreview',
  'acceptSelectedCodeAction',
  'acceptSelectedSuggestion',
  'cancelLinkedEditingInput',
  'cancelRenameInput',
  'closeFindWidget',
  'closeMarkersNavigation',
  'closeParameterHints',
  'closeReferenceSearch',
  'diffEditor.exitCompareMove',
  'editor.action.cancelOperation',
  'editor.action.goToBottomHover',
  'editor.action.goToTopHover',
  'editor.action.inlineEdit.accept',
  'editor.action.inlineEdit.jumpBack',
  'editor.action.inlineEdit.jumpTo',
  'editor.action.inlineEdits.accept',
  'editor.action.inlineEdits.hide',
  'editor.action.inlineEdits.showNext',
  'editor.action.inlineEdits.showPrevious',
  'editor.action.pageDownHover',
  'editor.action.pageUpHover',
  'editor.action.scrollDownHover',
  'editor.action.scrollLeftHover',
  'editor.action.scrollRightHover',
  'editor.action.scrollUpHover',
  'editor.action.togglePeekWidgetFocus',
  'editor.cancelOperation',
  'editor.gotoNextSymbolFromResult',
  'editor.gotoNextSymbolFromResult.cancel',
  'focusNextRenameSuggestion',
  'focusPreviousRenameSuggestion',
  'focusSuggestion',
  'goToNextReference',
  'goToPreviousReference',
  'hideCodeActionWidget',
  'hideSuggestWidget',
  'history.showNext',
  'history.showPrevious',
  'insertBestCompletion',
  'insertNextSuggestion',
  'insertPrevSuggestion',
  'jumpToNextSnippetPlaceholder',
  'jumpToPrevSnippetPlaceholder',
  'leaveSnippet',
  'openReferenceToSide',
  'previewSelectedCodeAction',
  'revealReference',
  'selectNextCodeAction',
  'selectNextPageSuggestion',
  'selectNextSuggestion',
  'selectPrevCodeAction',
  'selectPrevPageSuggestion',
  'selectPrevSuggestion',
  'showNextParameterHint',
  'showPrevParameterHint',
  'toggleExplainMode',
  'toggleSuggestionDetails',
  'toggleSuggestionFocus'
])

const HIDDEN_COMMANDS = new Set([
  'editor.action.hideColorPicker',
  'editor.action.insertColorWithStandaloneColorPicker',
  'editor.action.goToFocusedStickyScrollLine',
  'editor.action.selectNextStickyScrollLine',
  'editor.action.selectPreviousStickyScrollLine',
  'editor.action.selectEditor',
  'editor.changeDropType',
  'editor.changePasteType',
  'editor.hideDropWidget',
  'editor.hidePasteWidget',
  'leaveEditorMessage',
  'closeMarkersNavigation'
])

const CATEGORIES = [
  '光标移动',
  '选择',
  '多光标与列选择',
  '编辑',
  '撤销重做',
  '查找与替换',
  '折叠',
  '导航与问题',
  '语言功能与格式化',
  '面板内',
  '其他'
]

const CATEGORY_RULES: { [category: string]: RegExp } = {
  光标移动: /^(cursor(?!.*Select)|scroll(Line|Page)(Up|Down)$)/,
  选择: /(Select$|^expandLineSelection|^editor\.action\.selectAll$|smartSelect|SelectionAnchor|^cancelSelection$)/,
  多光标与列选择:
    /(toggleColumnSelection|insertCursor|ColumnSelect|SelectionToNextFindMatch|selectHighlights|changeAll|linkedEditing|removeSecondaryCursors)/,
  编辑: /^(tab$|outdent$|lineBreakInsert|delete|editor\.action\.(indentLines|outdentLines|insertLine|joinLines|transposeLetters|deleteLines|copyLines|moveLines|commentLine|blockComment|addCommentLine|removeCommentLine|removeBrackets|trimTrailingWhitespace|inPlaceReplace))/,
  撤销重做: /^(undo|redo|cursorUndo)$/,
  查找与替换: /(find|Find|replace|Replace|PreserveCase)/,
  折叠: /^editor\.(fold|unfold|toggleFold|createFoldingRange|removeManualFolding)/,
  导航与问题:
    /(marker|WordHighlight|Definition|Implementation|References|Bracket|gotoLine|quickOutline|accessibleDiffViewer)/,
  语言功能与格式化:
    /^(editor\.action\.(format|organizeImports|quickFix|autoFix|refactor|rename|trigger|showHover|quickCommand|showContextMenu|toggleTabFocusMode|inlineSuggest)|editor\.action\.inlineEdit)/
}

/** 固定排在所属分组第一行的命令 */
const PINNED_COMMANDS = new Set([TOGGLE_COLUMN_SELECTION, TOGGLE_WORD_WRAP])
const pinnedRank = (command: string): number => (PINNED_COMMANDS.has(command) ? 0 : 1)

export type ShortcutRow = {
  /** 命令 id，作为行唯一键 */
  command: string
  /** 功能说明 */
  desc: string
  /** 键位写法，同一命令可能有多个绑定 */
  keys: string[]
  /** 命中的浏览器占用说明，为空表示该键位由编辑器正常接管 */
  reserved: string[]
  /** 搜索用文本：说明、命令 id、键位符号与英文别名合并后的小写串 */
  search: string
  /** 只含键位的搜索文本，用于单字母和修饰键这类容易和命令 id 撞车的关键词 */
  keySearch: string
}

export type ShortcutGroup = {
  title: string
  note?: string
  rows: ShortcutRow[]
}

/** Monaco 的键位串（ctrl+shift+RightArrow / meta+K meta+C）转成本平台可读写法 */
const formatChord = (chord: string): string => {
  return chord
    .split(' ')
    .map((part) => {
      const tokens = part.split('+')
      const mods = MODIFIERS.filter((mod) => tokens.includes(mod)).map((mod) =>
        isMac ? MOD_SYMBOL[mod] : MOD_LABEL[mod]
      )
      const keys = tokens
        .filter((token) => !MODIFIERS.includes(token))
        .map((token) => KEY_LABEL[token] || (token.length === 1 ? token.toUpperCase() : token))
      return isMac ? `${mods.join('')}${keys.join('')}` : [...mods, ...keys].join(' + ')
    })
    .join(isMac ? ' ' : ' + ')
}

/** 搜索时的键位别名：让 cmd/command、↑/UpArrow、esc/Escape 这些写法互相命中 */
const CHORD_ALIAS: { [token: string]: string } = {
  meta: 'cmd command',
  ctrl: 'control',
  alt: 'option',
  shift: '⇧',
  UpArrow: 'up ↑',
  DownArrow: 'down ↓',
  LeftArrow: 'left ←',
  RightArrow: 'right →',
  PageUp: 'pgup',
  PageDown: 'pgdn pgdown',
  Escape: 'esc',
  Enter: 'return ⏎',
  Backspace: '⌫',
  Delete: '⌦',
  Space: 'spacebar'
}

/** 一条 Monaco 键位串展开成可搜索文本：原始令牌 + 别名，空格分隔 */
const chordSearchText = (chord: string): string => {
  const tokens: string[] = []
  chord.split(/[\s+]+/).forEach((token) => {
    tokens.push(token.toLowerCase())
    if (CHORD_ALIAS[token]) {
      tokens.push(CHORD_ALIAS[token])
    }
  })
  return tokens.join(' ')
}

/** e.code 里非字母数字键对应的 Monaco 令牌名 */
const CODE_TOKEN: { [code: string]: string } = {
  ArrowUp: 'UpArrow',
  ArrowDown: 'DownArrow',
  ArrowLeft: 'LeftArrow',
  ArrowRight: 'RightArrow',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Home: 'Home',
  End: 'End',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Escape',
  Tab: 'Tab',
  Space: 'Space',
  Backspace: 'Backspace',
  Delete: 'Delete',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`'
}

/** 输入框里要保留原生行为的单修饰键：复制、粘贴、剪切、全选 */
const NATIVE_KEYS = new Set(['C', 'V', 'X', 'A'])

/**
 * 把键盘事件翻译成键位写法，供搜索框"按下即搜"使用
 *
 * 只认带修饰键的组合和 F1-F12：裸键（含方向键）留给输入框移动光标，中文输入法组字时也不会误触发。
 *
 * @param e 输入框里的 keydown 事件
 * @return label 与列表同款的键位文本；prevent 是否该拦掉浏览器默认行为
 */
export const captureChord = (e: KeyboardEvent): { label: string; prevent: boolean } | undefined => {
  const mods = [
    e.ctrlKey && 'ctrl',
    e.altKey && 'alt',
    e.shiftKey && 'shift',
    isMac && e.metaKey && 'meta'
  ].filter(Boolean) as string[]
  const token =
    CODE_TOKEN[e.code] ||
    (/^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : '') ||
    (/^Digit[0-9]$/.test(e.code) ? e.code.slice(5) : '') ||
    (/^F([1-9]|1[0-2])$/.test(e.code) ? e.code : '')
  if (!token || (!mods.length && !/^F/.test(token))) {
    return undefined
  }
  return {
    label: formatChord([...mods, token].join('+')),
    prevent: !(NATIVE_KEYS.has(token) && mods.length === 1)
  }
}

/** 键位的浏览器占用判定：meta 在 Mac 上代表 ⌘，其它平台 Monaco 已把 CtrlCmd 解析成 ctrl */
const reservedReason = (chord: string): string | undefined => {
  for (const part of chord.split(' ')) {
    const tokens = part.split('+')
    const normalized = tokens
      .filter((token) => MODIFIERS.includes(token))
      .map((token) => (token === 'meta' || (!isMac && token === 'ctrl') ? CMD : token))
    const key = tokens.find((token) => !MODIFIERS.includes(token))
    if (!key) {
      continue
    }
    const logical = [...normalized, key].join('+')
    const reason = BROWSER_RESERVED[logical]
    if (reason) {
      return reason
    }
    if (key.length === 1 && key >= '1' && key <= '9' && normalized.length === 1) {
      return '浏览器：切换到第 N 个标签页'
    }
  }
  return undefined
}

const categoryOf = (command: string): string => {
  if (PANEL_COMMANDS.has(command) || command.startsWith('quickInput.')) {
    return '面板内'
  }
  return (
    Object.keys(CATEGORY_RULES).find((category) => CATEGORY_RULES[category].test(command)) || '其他'
  )
}

type KeybindingItem = { chords?: string[]; command?: string }
type KeybindingSource = {
  _standaloneKeybindingService?: { getKeybindings: () => KeybindingItem[] }
}

/**
 * 读取编辑器当前真实生效的键位，按分类返回
 *
 * 键位来自 Monaco 键位服务本身，项目再增删绑定都会自动反映出来，不需要维护第二份清单。
 *
 * @param editor 编辑器实例
 */
export const collectShortcuts = (editor?: monaco.editor.IStandaloneCodeEditor): ShortcutGroup[] => {
  const bindings =
    (
      editor as unknown as KeybindingSource | undefined
    )?._standaloneKeybindingService?.getKeybindings() || []
  const grouped = new Map<
    string,
    { desc: string; keys: Set<string>; reserved: Set<string>; search: string[] }
  >()
  bindings.forEach((item) => {
    const command = item.command
    if (!command || HIDDEN_COMMANDS.has(command) || !item.chords?.length) {
      return
    }
    const entry = grouped.get(command) || {
      desc: COMMAND_LABEL[command] || editor?.getAction(command)?.label || command,
      keys: new Set<string>(),
      reserved: new Set<string>(),
      search: []
    }
    item.chords.forEach((chord) => {
      const reason = reservedReason(chord)
      if (reason) {
        entry.reserved.add(reason)
      }
      entry.keys.add(formatChord(chord))
      entry.search.push(chordSearchText(chord))
    })
    grouped.set(command, entry)
  })

  return CATEGORIES.map((title) => ({
    title,
    note:
      title === '面板内'
        ? '需对应面板（补全、悬停、重命名、快速输入等）获得焦点时才生效'
        : title === '多光标与列选择'
          ? '列选择模式下的方向键选择，可先用 ⌃⇧⌥ 方向键直接进入列选区'
          : undefined,
    rows: [...grouped.entries()]
      .filter(([command]) => categoryOf(command) === title)
      .map(([command, entry]) => {
        const keySearch = [...entry.keys, ...entry.search].join(' ').toLowerCase()
        return {
          desc: entry.desc,
          keys: [...entry.keys],
          reserved: [...entry.reserved],
          keySearch,
          search: [entry.desc, command, keySearch].join(' ').toLowerCase(),
          command
        }
      })
      .sort(
        (a, b) =>
          pinnedRank(a.command) - pinnedRank(b.command) ||
          a.reserved.length - b.reserved.length ||
          a.desc.localeCompare(b.desc, 'zh-CN')
      )
  })).filter((group) => group.rows.length > 0)
}

/**
 * 明确指向键位的关键词：ASCII 单字符和修饰键只在键位里找，避免 k 命中 quickFix 这类命令 id。
 * 中文单字（查、折）是说明文字而非键位，不参与该判定。
 */
const KEY_WORDS = new Set([
  'cmd',
  'ctrl',
  'alt',
  'shift',
  'meta',
  'win',
  'option',
  'command',
  'control',
  '⌘',
  '⌃',
  '⌥',
  '⇧'
])
const isKeyWord = (word: string): boolean =>
  KEY_WORDS.has(word) || (word.length === 1 && word.charCodeAt(0) < 128)

/**
 * 整段键位写法（含修饰键符号且带主键）：按整词匹配，避免 ⌘F 命中 ⌘F2 这类同前缀键位
 */
const isChordWord = (word: string): boolean => /[⌘⌃⌥⇧]/.test(word) && !/^[⌘⌃⌥⇧]+$/.test(word)

/**
 * 按关键词过滤分组结果：功能说明、命令 id、键位（符号或英文名）任一命中即保留
 *
 * 关键词按空格、逗号、加号等切成多个词，需全部命中，因此 cmd k、⌘K、折叠 fold 都能收敛到同一批行。
 *
 * @param groups collectShortcuts 的结果
 * @param keyword 搜索关键词，为空时原样返回
 */
export const filterShortcuts = (groups: ShortcutGroup[], keyword: string): ShortcutGroup[] => {
  const words = keyword
    .toLowerCase()
    .split(/[\s+,/;、-]+/)
    .filter(Boolean)
  if (!words.length) {
    return groups
  }
  const matched = (row: ShortcutRow, word: string) => {
    if (isChordWord(word)) {
      return row.keySearch.split(' ').includes(word)
    }
    return (isKeyWord(word) ? row.keySearch : row.search).includes(word)
  }
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => words.every((word) => matched(row, word)))
    }))
    .filter((group) => group.rows.length > 0)
}

const CTRL_ALT = monaco.KeyMod.WinCtrl | monaco.KeyMod.Alt

/** 浏览器占用 ⌘ 组合键时的替代键位：⌃⌥ 前缀（Windows/Linux 上是 Ctrl+Alt），浏览器基本不占用 */
export const BROWSER_SAFE_KEYBINDINGS: monaco.editor.IKeybindingRule[] = [
  {
    command: 'editor.action.addSelectionToNextFindMatch',
    keybinding: CTRL_ALT | monaco.KeyCode.KeyD
  },
  {
    command: 'editor.action.moveSelectionToNextFindMatch',
    keybinding: CTRL_ALT | monaco.KeyMod.Shift | monaco.KeyCode.KeyD
  },
  { command: 'expandLineSelection', keybinding: CTRL_ALT | monaco.KeyCode.KeyL },
  { command: 'editor.action.formatSelection', keybinding: CTRL_ALT | monaco.KeyCode.KeyF },
  {
    command: 'editor.foldAll',
    keybinding: CTRL_ALT | monaco.KeyMod.Shift | monaco.KeyCode.BracketLeft
  },
  {
    command: 'editor.unfoldAll',
    keybinding: CTRL_ALT | monaco.KeyMod.Shift | monaco.KeyCode.BracketRight
  }
]

let browserSafeKeybindingsRegistered = false

/** 注册补充键位（浏览器占用的替代键 + 列选择、自动换行开关），多次调用只生效一次 */
export const registerBrowserSafeKeybindings = () => {
  if (browserSafeKeybindingsRegistered) {
    return
  }
  browserSafeKeybindingsRegistered = true
  monaco.editor.addKeybindingRules(BROWSER_SAFE_KEYBINDINGS)
  // addEditorAction 一次注册命令、键位和 label，快捷键弹窗读得到的就是这份
  monaco.editor.addEditorAction({
    id: TOGGLE_COLUMN_SELECTION,
    label: TOGGLE_COLUMN_SELECTION_LABEL,
    precondition: 'editorTextFocus',
    keybindings: [CTRL_ALT | monaco.KeyCode.KeyC],
    run: (editor) =>
      editor.updateOptions({
        columnSelection: !editor.getOption(monaco.editor.EditorOption.columnSelection)
      })
  })
  monaco.editor.addEditorAction({
    id: TOGGLE_WORD_WRAP,
    label: TOGGLE_WORD_WRAP_LABEL,
    precondition: 'editorTextFocus',
    keybindings: [CTRL_ALT | monaco.KeyCode.KeyW],
    // 只通知，真正改选项交给组件：差异编辑器里组件改的是一次作用两侧的 diffWordWrap
    run: (editor) => {
      editor
        .getContainerDomNode()
        .dispatchEvent(new CustomEvent(WORD_WRAP_TOGGLE_EVENT, { bubbles: true }))
    }
  })
  monaco.editor.addEditorAction({
    id: SAVE_PANE_SOURCE,
    label: SAVE_PANE_SOURCE_LABEL,
    precondition: 'editorTextFocus',
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
    run: (editor) => {
      editor
        .getContainerDomNode()
        .dispatchEvent(new CustomEvent(SAVE_PANE_SOURCE_EVENT, { bubbles: true }))
    }
  })
}
