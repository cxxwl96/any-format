<script setup lang="ts">
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import './languages'
import { onBeforeUnmount, onMounted, type PropType, ref, watch } from 'vue'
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
} from '@/components/monaco/data'
import { handleToggleFullScreen } from '@/utils/FullScreen'
import { DeleteOutlined, FullscreenOutlined, CopyOutlined, SnippetsOutlined } from '@ant-design/icons-vue'
import { useClipboard } from '@/utils/Clipboard'
import { Modal } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'
import ShortcutHelp from '@/components/monaco/ShortcutHelp.vue'

const props = defineProps({
  modelValue: { type: String, required: false, default: '' },
  language: { type: String as PropType<Language>, required: false, default: 'plaintext' },
  theme: { type: String as PropType<Theme>, required: false, default: 'vs' },
  readOnly: { type: Boolean, required: false, default: false },
  showTool: { type: Boolean, required: false, default: true },
  wordWrap: { type: Boolean, required: false, default: false },
  minimap: { type: Boolean, required: false, default: true },
  lineNumbers: { type: Boolean, required: false, default: true },
  height: { type: String || 'auto', required: false, default: 'auto' },
  placeholder: { type: String, required: false },
  options: { type: Object as PropType<monaco.editor.IStandaloneEditorConstructionOptions>, required: false }
})
const emits = defineEmits(['update:modelValue', 'change', 'dblClick', 'update:language', 'update:theme'])

const editorRef = ref()
const shortcutHelpRef = ref<InstanceType<typeof ShortcutHelp>>()
let editor: monaco.editor.IStandaloneCodeEditor
let model: monaco.editor.ITextModel
let disposeResponsiveMinimap: (() => void) | undefined
let refreshStatusBar: (() => void) | undefined
const wordWrap = ref(props.wordWrap)
// 状态条就地切主题时，props 不会变，本地存一份当前主题
const theme = ref<Theme>(props.theme)
watch(() => props.modelValue, value => {
  if (model?.getValue() != value) {
    model?.setValue(value)
  }
})
watch(() => props.language, value => {
  if (model) {
    monaco.editor.setModelLanguage(model, value)
    refreshStatusBar?.()
  }
})
watch(() => props.theme, value => {
  theme.value = value
})
watch(theme, value => {
  editor?.updateOptions({
    theme: value
  })
  refreshStatusBar?.()
})
watch(() => wordWrap.value, value => {
  editor?.updateOptions({
    wordWrap: value ? 'on' : 'off'
  })
})

// 空内容提示：粘贴写回编辑器；快捷键弹窗挂在工具栏上，隐藏工具栏时不留死链接
const buildHintLines = () => {
  if (props.readOnly) {
    return []
  }
  const shortcuts: HintPart[] = props.showTool
    ? [{ text: '查看' }, { text: '快捷键', action: () => shortcutHelpRef.value?.open() }, { text: '、选择' }]
    : [{ text: '选择' }]
  return [
    linkifyHint(props.placeholder || defaultDiffOptions.placeholder || '', '粘贴文本', handlePaste),
    [
      ...shortcuts,
      { text: '语言', action: (el: HTMLElement) => openLanguageMenu(el, LANGUAGES, currentLanguage(), handlePickLanguage) },
      { text: '、切换' },
      { text: '主题', action: (el: HTMLElement) => openThemeMenu(el, theme.value, handlePickTheme) }
    ]
  ]
}

// 以模型为准：页面没接 update:language 时 props.language 会停在初始值
const currentLanguage = (): Language => (model?.getLanguageId() || props.language) as Language
// 菜单打开后焦点在搜索框里，选完要还给编辑器
const handlePickLanguage = (lang: Language) => {
  if (model) {
    monaco.editor.setModelLanguage(model, lang)
  }
  emits('update:language', lang)
  // 改语言不会触发 Monaco 的任何编辑器事件，状态条只能手动刷
  refreshStatusBar?.()
  editor?.focus()
}
const handlePickTheme = (value: Theme) => {
  theme.value = value
  emits('update:theme', value)
}

// 初始化编辑器
onMounted(() => {
  // 初始化环境
  initMonacoEnvironment()

  // 创建编辑器
  editor = monaco.editor.create(editorRef.value, {
    ...defaultDiffOptions,
    theme: props.theme, // 主题
    readOnly: props.readOnly,
    wordWrap: wordWrap.value ? 'on' : 'off', // 自动换行
    minimap: {
      enabled: props.minimap
    },
    renderLineHighlight: props.readOnly ? 'none' : 'all', // 启用当前行高亮显示的呈现
    lineNumbers: props.lineNumbers ? 'on' : 'off', // 显示行号
    placeholder: '', // 空内容提示由 addEmptyHintWidget 自绘，Monaco 内置的纯文本 placeholder 会重叠
    ...props.options
  })
  editor.setModel(model = monaco.editor.createModel(props.modelValue, props.language))
  if (props.modelValue) {
    // 解决创建Model时传入的value与placeholder重叠问题
    model.setValue(props.modelValue)
  }

  // 右下角状态条：行列、字数、语言、主题
  refreshStatusBar = addCursorPositionWidget(editor, {
    languages: LANGUAGES,
    getTheme: () => theme.value,
    getLanguage: currentLanguage,
    onPickLanguage: handlePickLanguage,
    onPickTheme: handlePickTheme
  })

  // 空内容提示
  addEmptyHintWidget(editor, buildHintLines())

  // change事件
  model.onDidChangeContent(() => {
    emits('update:modelValue', model.getValue())
    emits('change', model.getValue())
  })

  // dbClick事件
  editor.onMouseDown(e => {
    if (e.event.detail === 2) {
      emits('dblClick', model.getValue())
    }
  })

  if (!props.readOnly) {
    // drag事件
    dragFileInEditorHandler(editor)
  }

  // 高度设置
  if (String(props.height) === 'auto') {
    // contentSizeChange事件
    editor.onDidContentSizeChange(() => {
      editorRef.value.style.height = Math.max(editor.getContentHeight(), defaultHeight) + 'px'
    })
    // 不显示小地图
    editor.updateOptions({
      minimap: {
        enabled: false
      }
    })
  } else {
    editorRef.value.style.height = props.height
    // 窄容器隐藏小地图，避免遮挡光标位置浮层
    disposeResponsiveMinimap = bindResponsiveMinimap(editor, editorRef.value, props.minimap)
  }
})

// 销毁编辑器
onBeforeUnmount(() => {
  disposeResponsiveMinimap?.()
  editor?.dispose()
  // 编辑器只回收自己创建的模型，setModel 换进去的要手动销毁，否则每次切页都漏一个
  model?.dispose()
})

// 粘贴
const handlePaste = () => {
  useClipboard().pasteTextTo((value) => {
    replaceAllText(editor, value)
    editor.focus()
  })
}
// 复制
const handleCopy = async () => {
  const value = model.getValue()
  if (value) {
    useClipboard().copyText(value)
  }
}
// 清除
const handleClearText = () => {
  if (!model || model.getValueLength() === 0) {
    return
  }
  Modal.confirm({
    title: '确定清空编辑器内容？',
    content: '清空后可用 Ctrl/Cmd + Z 撤销',
    okText: '清空',
    cancelText: '取消',
    onOk: () => replaceAllText(editor, '')
  })
}
</script>

<template>
  <a-flex vertical gap="small">
    <a-row align="middle">
      <a-col>
        <slot name="title" />
      </a-col>
      <a-col v-if="showTool" flex="auto" align="right">
        <a-space>
          <a-tooltip title="粘贴">
            <ActionLink v-if="!readOnly" label="粘贴" @click="handlePaste()">
              <SnippetsOutlined />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="复制">
            <ActionLink label="复制" @click="handleCopy()">
              <CopyOutlined />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="清除">
            <ActionLink v-if="!readOnly" label="清除" @click="handleClearText()">
              <DeleteOutlined />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="全屏">
            <ActionLink label="全屏" @click="handleToggleFullScreen(editorRef)">
              <FullscreenOutlined />
            </ActionLink>
          </a-tooltip>
          <a-tooltip title="自动换行">
            <a-switch v-model:checked="wordWrap"
                      aria-label="自动换行"
                      checked-children="开"
                      un-checked-children="关"
                      size="small"
            />
          </a-tooltip>
          <ShortcutHelp ref="shortcutHelpRef" :get-editor="() => editor" />
        </a-space>
      </a-col>
    </a-row>
    <div class="a-monaco-editor-area">
      <div ref="editorRef" v-bind="$attrs" class="a-monaco-editor" />
    </div>
  </a-flex>
</template>
