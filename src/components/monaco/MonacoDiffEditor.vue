<script setup lang="ts">
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import './languages'

import {computed, onBeforeUnmount, onMounted, type PropType, ref, watch} from 'vue'
import {handleToggleFullScreen} from '@/utils/FullScreen'
import {
  addCursorPositionWidget,
  addEmptyHintWidget,
  bindResponsiveMinimap,
  defaultDiffOptions,
  defaultHeight,
  dragFileInEditorHandler,
  initMonacoEnvironment,
  LANGUAGES,
  linkifyHint,
  openLanguageMenu,
  openThemeMenu,
  replaceAllText,
  type HintPart,
  type Language,
  type Theme
} from './data'
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CheckCircleFilled,
  DeleteOutlined,
  FullscreenOutlined,
  SwapOutlined,
  WarningFilled
} from '@ant-design/icons-vue'
import { Modal } from 'ant-design-vue'
import { useClipboard } from '@/utils/Clipboard'
import ActionLink from '@/components/ActionLink.vue'
import ShortcutHelp from '@/components/monaco/ShortcutHelp.vue'

const props = defineProps({
  originValue: {type: String, required: false, default: ''},
  modifiedValue: {type: String, required: false, default: ''},
  language: {type: String as PropType<Language>, required: false, default: 'plaintext'},
  theme: {type: String as PropType<Theme>, required: false, default: 'vs'},
  showTool: {type: Boolean, required: false, default: true},
  wordWrap: {type: Boolean, required: false, default: false},
  height: {type: String || 'auto', required: false, default: 'auto'},
  options: {type: Object as PropType<monaco.editor.IStandaloneDiffEditorConstructionOptions>, required: false}
})
const emits = defineEmits(['update:originValue', 'update:modifiedValue', 'originChange', 'modifiedChange', 'originDblClick', 'modifiedDblClick', 'update:language', 'update:theme'])

const editorRef = ref()
const shortcutHelpRef = ref<InstanceType<typeof ShortcutHelp>>()
let editor: monaco.editor.IStandaloneDiffEditor
let originModel: monaco.editor.ITextModel
let modifiedModel: monaco.editor.ITextModel
const showDiff = ref<boolean>(false) // 是否只显示差异
const side = ref<boolean>(window.innerWidth >= 768) // 窄屏默认上下对比，避免两栏各占一半宽度
const wordWrap = ref(props.wordWrap) // 是否自动换行
const theme = ref<Theme>(props.theme) // 状态条就地切主题时，props 不会变，本地存一份
const diffCount = ref<number>(0) // 差异个数
const focusedSide = ref<'original' | 'modified'>('modified') // 快捷键说明按当前聚焦的一侧取键位
const currentDiffIndex = ref<number>(0) // 当前差异索引（从1开始）
let lineChanges: monaco.editor.ILineChange[] = [] // 差异行信息
let disposeResponsiveMinimap: (() => void) | undefined
// 两侧状态条都要跟着刷新：语言和主题是一次改两侧的
let refreshStatusBars: (() => void)[] = []
const currentDiffLabel = computed(() => diffCount.value > 0 ? `${currentDiffIndex.value}/${diffCount.value}` : '')

// 快捷键说明按当前聚焦的那一侧取键位：差异编辑器两侧的命令集不同
const getFocusedEditor = () =>
  focusedSide.value === 'original' ? editor.getOriginalEditor() : editor.getModifiedEditor()

// 空内容提示：粘贴写回所在侧，快捷键说明也按所在侧取键位
const buildHintLines = (side: monaco.editor.IStandaloneCodeEditor) => {
  const shortcuts: HintPart[] = props.showTool
    ? [
      { text: '查看' },
      { text: '快捷键', action: () => { side.focus(); shortcutHelpRef.value?.open() } },
      { text: '、选择' }
    ]
    : [{ text: '选择' }]
  return [
    linkifyHint(defaultDiffOptions.placeholder || '', '粘贴文本', () => {
      useClipboard().pasteTextTo((value) => {
        replaceAllText(side, value)
        side.focus()
      })
    }),
    [
      ...shortcuts,
      { text: '语言', action: (el: HTMLElement) => openLanguageMenu(el, LANGUAGES, currentLanguage(side), (lang) => {
          // 菜单打开后焦点在搜索框里，选完要还给当前侧
          handlePickLanguage(lang)
          side.focus()
        }) },
      { text: '、切换' },
      { text: '主题', action: (el: HTMLElement) => openThemeMenu(el, theme.value, handlePickTheme) }
    ]
  ]
}

// 两侧语言保持一致：只改一侧会让 diff 按不同语法渲染
const applyLanguage = (lang: Language) => {
  originModel && monaco.editor.setModelLanguage(originModel, lang)
  modifiedModel && monaco.editor.setModelLanguage(modifiedModel, lang)
  refreshStatusBars.forEach(refresh => refresh())
}
const handlePickLanguage = (lang: Language) => {
  applyLanguage(lang)
  emits('update:language', lang)
}
const currentLanguage = (side: monaco.editor.IStandaloneCodeEditor): Language =>
  (side.getModel()?.getLanguageId() || props.language) as Language
const handlePickTheme = (value: Theme) => {
  theme.value = value
  emits('update:theme', value)
}

watch(() => props.originValue, value => {
  if (originModel?.getValue() != value) {
    originModel?.setValue(value)
  }
})
watch(() => props.modifiedValue, value => {
  if (modifiedModel?.getValue() != value) {
    modifiedModel?.setValue(value)
  }
})
watch(() => wordWrap.value, value => editor?.updateOptions({
  diffWordWrap: value ? 'on' : 'off',
  wordWrap: value ? 'on' : 'off'
}))
watch(() => showDiff.value, value => editor?.updateOptions({hideUnchangedRegions: {enabled: value}}))
watch(() => side.value, value => editor?.updateOptions({renderSideBySide: value}))
watch(() => props.theme, value => {
  theme.value = value
})
// 语言绑了 v-model 就要跟着 props 走，否则页面改了 props 编辑器无感
watch(() => props.language, applyLanguage)
// 主题作用于两侧：差异编辑器上改一次即可，改单个 side 的 theme 是不生效的
watch(theme, value => {
  editor?.updateOptions({ theme: value } as monaco.editor.IStandaloneDiffEditorConstructionOptions)
  refreshStatusBars.forEach(refresh => refresh())
})

// 初始化编辑器
onMounted(() => {
  // 初始化环境
  initMonacoEnvironment()

  // 创建对比编辑器
  editor = monaco.editor.createDiffEditor(editorRef.value, {
    ...props.options,
    ...defaultDiffOptions,
    theme: props.theme, // 主题
    renderSideBySide: side.value, // 是否side模式
    hideUnchangedRegions: { // 隐藏未变更区域
      enabled: showDiff.value,
      revealLineCount: 1,
      minimumLineCount: 1,
      contextLineCount: 1
    },
    placeholder: '', // 空内容提示由 addEmptyHintWidget 自绘，Monaco 内置的纯文本 placeholder 会重叠
  })

  editor.setModel({
    original: (originModel = monaco.editor.createModel(props.originValue, props.language)),
    modified: (modifiedModel = monaco.editor.createModel(props.modifiedValue, props.language))
  })

  // change事件
  originModel.onDidChangeContent(() => {
    emits('update:originValue', originModel.getValue())
    emits('originChange', originModel.getValue())
  })
  modifiedModel.onDidChangeContent(() => {
    emits('update:modifiedValue', modifiedModel.getValue())
    emits('modifiedChange', modifiedModel.getValue())
  })
  // dblclick事件
  editor.getOriginalEditor().onMouseDown(e => {
    if (e.event.detail === 2) {
      emits('originDblClick', originModel.getValue())
    }
  })
  editor.getModifiedEditor().onMouseDown(e => {
    if (e.event.detail === 2) {
      emits('modifiedDblClick', modifiedModel.getValue())
    }
  })
  // drag事件
  dragFileInEditorHandler(editor.getOriginalEditor())
  dragFileInEditorHandler(editor.getModifiedEditor())

  // 更新事件
  editor.onDidUpdateDiff(() => {
    lineChanges = editor.getLineChanges() || []
    diffCount.value = lineChanges.length
    updateCurrentDiffIndex(true)
  })

  // 监听光标位置变化，更新当前diff索引
  const updateCurrentDiffIndex = (isModified: boolean) => {
    if (lineChanges.length === 0) {
      currentDiffIndex.value = 0
      return
    }
    // 使用触发事件的编辑器，若均无焦点则用最后聚焦的编辑器
    const useModified = isModified
    const activeEditor = useModified ? editor.getModifiedEditor() : editor.getOriginalEditor()
    const position = activeEditor.getPosition()
    if (!position) return
    const line = position.lineNumber
    // 光标在第一个diff之前
    const firstStart = useModified ? lineChanges[0].modifiedStartLineNumber : lineChanges[0].originalStartLineNumber
    if (line < firstStart) {
      currentDiffIndex.value = 1
      return
    }
    for (let i = 0; i < lineChanges.length; i++) {
      const change = lineChanges[i]
      const start = useModified ? change.modifiedStartLineNumber : change.originalStartLineNumber
      const end = useModified
        ? (change.modifiedEndLineNumber || change.modifiedStartLineNumber)
        : (change.originalEndLineNumber || change.originalStartLineNumber)
      if (line >= start && line <= end) {
        currentDiffIndex.value = i + 1
        return
      }
      // 如果光标在两个diff之间，定位到最近的一个
      if (i < lineChanges.length - 1) {
        const nextStart = useModified ? lineChanges[i + 1].modifiedStartLineNumber : lineChanges[i + 1].originalStartLineNumber
        if (line > end && line < nextStart) {
          currentDiffIndex.value = (line - end) < (nextStart - line) ? i + 1 : i + 2
          return
        }
      }
    }
    // 光标在最后一个diff之后
    const lastEnd = useModified
      ? (lineChanges[lineChanges.length - 1].modifiedEndLineNumber || lineChanges[lineChanges.length - 1].modifiedStartLineNumber)
      : (lineChanges[lineChanges.length - 1].originalEndLineNumber || lineChanges[lineChanges.length - 1].originalStartLineNumber)
    if (line > lastEnd) {
      currentDiffIndex.value = lineChanges.length
    }
  }
  editor.getModifiedEditor().onDidChangeCursorPosition(() => updateCurrentDiffIndex(true))
  editor.getOriginalEditor().onDidChangeCursorPosition(() => updateCurrentDiffIndex(false))

  // 右下角状态条：行列、字数、语言、主题
  const addStatusBar = (sideEditor: monaco.editor.IStandaloneCodeEditor) => {
    refreshStatusBars.push(addCursorPositionWidget(sideEditor, {
      languages: LANGUAGES,
      getTheme: () => theme.value,
      getLanguage: () => currentLanguage(sideEditor),
      onPickLanguage: (lang) => {
        handlePickLanguage(lang)
        sideEditor.focus()
      },
      onPickTheme: handlePickTheme
    }))
  }
  addStatusBar(editor.getOriginalEditor())
  addStatusBar(editor.getModifiedEditor())

  // 空内容提示
  addEmptyHintWidget(editor.getOriginalEditor(), buildHintLines(editor.getOriginalEditor()))
  addEmptyHintWidget(editor.getModifiedEditor(), buildHintLines(editor.getModifiedEditor()))

  // 记录当前聚焦的一侧，快捷键说明据此取该编辑器的键位
  editor.getOriginalEditor().onDidFocusEditorText(() => (focusedSide.value = 'original'))
  editor.getModifiedEditor().onDidFocusEditorText(() => (focusedSide.value = 'modified'))

  // 高度设置
  if (String(props.height) === 'auto') {
    // contentSizeChange事件
    const handleContentSizeChange = () => {
      const maxContentHeight = Math.max(editor.getOriginalEditor().getContentHeight(), editor.getModifiedEditor().getContentHeight())
      editorRef.value.style.height = Math.max(maxContentHeight, defaultHeight) + 'px'
    }
    editor.getOriginalEditor().onDidContentSizeChange(handleContentSizeChange)
    editor.getModifiedEditor().onDidContentSizeChange(handleContentSizeChange)
    // 不显示小地图
    editor.updateOptions({
      minimap: {
        enabled: false
      }
    })
  } else {
    editorRef.value.style.height = props.height
    disposeResponsiveMinimap = bindResponsiveMinimap(editor, editorRef.value)
  }
})

// 销毁编辑器
onBeforeUnmount(() => {
  disposeResponsiveMinimap?.()
  editor?.dispose()
  // 两侧模型是自己 createModel 出来的，差异编辑器不会替我们回收
  originModel?.dispose()
  modifiedModel?.dispose()
  refreshStatusBars = []
})

// 交换内容
const handleSwitch = () => {
  const value = originModel.getValue()
  replaceAllText(editor.getOriginalEditor(), modifiedModel.getValue())
  replaceAllText(editor.getModifiedEditor(), value)
}

// 清空编辑器内容
const handleClearText = () => {
  if (originModel.getValueLength() === 0 && modifiedModel.getValueLength() === 0) {
    return
  }
  Modal.confirm({
    title: '确定清空两侧内容？',
    content: '清空后可用 Ctrl/Cmd + Z 撤销',
    okText: '清空',
    cancelText: '取消',
    onOk: () => {
      replaceAllText(editor.getOriginalEditor(), '')
      replaceAllText(editor.getModifiedEditor(), '')
    }
  })
}

// editor刚初始化时第一次点击不会收缩相同的行，模拟点击两次按钮
let showDiffClickNum = 0
const handleShowDiffHandler = () => {
  if (showDiff.value && showDiffClickNum == 0) {
    setTimeout(() => {
      showDiff.value = false
      setTimeout(() => showDiff.value = true, 100)
    }, 100)
    showDiffClickNum++
  }
}
</script>

<template>
  <a-flex vertical gap="small">
    <a-row align="middle">
      <a-col>
        <slot name="title"/>
      </a-col>
      <a-col v-if="showTool" flex="auto" align="right">
        <a-space>
          <a-space v-if="diffCount > 0 || props.originValue || props.modifiedValue">
            <ActionLink label="上一处差异" @click="editor.goToDiff('previous')">
              <ArrowLeftOutlined/>
            </ActionLink>
            <span class="un-select" :class="diffCount > 0 ? 'diff-exist' : 'diff-none'">
              <WarningFilled v-if="diffCount > 0" />
              <CheckCircleFilled v-else />
              {{ diffCount > 0 ? '存在' + diffCount + '处差异' + (currentDiffLabel ? ' (' + currentDiffLabel + ')' : '') : '完全相同' }}
            </span>
            <ActionLink label="下一处差异" @click="editor.goToDiff('next')">
              <ArrowRightOutlined/>
            </ActionLink>
            <a-divider type="vertical"/>
          </a-space>
          <a-tooltip title="交换左右内容">
            <ActionLink label="交换内容" @click="handleSwitch()">
              <SwapOutlined />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="清空两侧内容">
            <ActionLink label="清空" @click="handleClearText()">
              <DeleteOutlined/>
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="全屏">
            <ActionLink label="全屏" @click="handleToggleFullScreen(editorRef)">
              <FullscreenOutlined/>
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="只显示差异行">
            <a-switch v-model:checked="showDiff"
                      @change="handleShowDiffHandler"
                      aria-label="只显示差异行"
                      checked-children="差异"
                      un-checked-children="全部"
                      size="small"
            />
          </a-tooltip>
          <a-tooltip title="左右并排对比">
            <a-switch v-model:checked="side"
                      aria-label="左右并排对比"
                      checked-children="并排"
                      un-checked-children="上下"
                      size="small"
            />
          </a-tooltip>
          <a-tooltip title="自动换行">
            <a-switch v-model:checked="wordWrap"
                      aria-label="自动换行"
                      checked-children="开"
                      un-checked-children="关"
                      size="small"
            />
          </a-tooltip>
          <ShortcutHelp ref="shortcutHelpRef" :get-editor="getFocusedEditor" />
        </a-space>
      </a-col>
    </a-row>
    <div class="a-monaco-editor-area">
      <div ref="editorRef" v-bind="$attrs" class="a-monaco-editor"/>
    </div>
  </a-flex>
</template>

<style scoped>
.diff-exist {
  color: #cf1322;
}

.diff-none {
  color: #389e0d;
}
</style>
