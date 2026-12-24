<script setup lang="ts">
import JsonEditor, {
  type Color,
  type MenuItem,
  type MenuItemNode,
  type SelectionPosition,
  type SerializableNode
} from 'jsoneditor'
import 'jsoneditor/dist/jsoneditor.min.css'
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Nullable } from '@/data'
import { useClipboard } from '@/utils/Clipboard'

const props = defineProps({
  // 双重绑定一定要modelValue，更新时使用emit('update:modelValue')更新
  modelValue: {
    type: [Object, Number, Array, String]
  },
  options: Object,
  // https://github.com/josdejong/jsoneditor/blob/master/docs/api.md#configuration-options
  indentation: {
    type: Number,
    default: 4
  },
  mode: {
    type: String,
    default: 'tree'
  },
  modes: {
    type: Array,
    default: () => ['tree', 'form', 'view', 'code', 'text']
  },
  // en, es zh-CN, pt-BR, tr, ja, fr-FR, de, ru, ko
  language: {
    type: String,
    default: 'en'
  }
})
const emits = defineEmits([
  'change',
  'focus',
  'blur',
  'event',
  'update:modelValue',
  'textSelectionChange',
  'selectionChange',
  'colorPicker',
  'validationError'
])

const jsonEditorRef = ref()
let editor: Nullable<JsonEditor>

let internalChange = false
let json = parseValue(props.modelValue)
const expandedModes = ['tree', 'form', 'view']

function init() {
  const onChange = () => {
    const setJson = (val: any) => {
      json = val
      emits('update:modelValue', setValue(val)) // 双重绑定
      emits('change', setValue(val))
      internalChange = true
      nextTick(() => {
        internalChange = false
      })
    }

    // 兼容一次性删除所有内容
    const text = editor?.getText()
    if (!text) {
      setJson('')
      return
    }

    try {
      const json = editor?.get()
      setJson(json)
    } catch (error) {
      // ignore
    }
  }
  const onFocus = (event: Event) => {
    emits('focus', editor, event)
  }
  const onBlur = (event: Event) => {
    emits('blur', editor, event)
  }
  const onEvent = (event: Event) => {
    emits('event', editor, event)
  }
  const onModeChange = () => {
    expandAll()
  }
  const onTextSelectionChange = (
    start: SelectionPosition,
    end: SelectionPosition,
    text: string
  ) => {
    emits('textSelectionChange', editor, start, end, text)
  }
  const onSelectionChange = (start: SerializableNode, end: SerializableNode) => {
    emits('selectionChange', editor, start, end)
  }
  const onColorPicker = (parent: HTMLElement, color: string, onChange: (color: Color) => void) => {
    emits('colorPicker', editor, parent, color, onChange)
  }
  const onValidationError = (errors: any) => {
    emits('validationError', editor, errors)
  }
  const onCreateMenu = (menuItems: MenuItem[], node: MenuItemNode): MenuItem[] => {
    const menus: MenuItem[] = [...menuItems]
    // 添加复制JSONPath菜单
    if (node && node.type === 'single') {
      const menu: MenuItem = {
        text: 'CopyPath',
        title: 'Copy the json path',
        className: 'jsoneditor-duplicate',
        click: () => {
          if (node.path) {
            let path = '$'
            for (let p of node.path) {
              if (typeof p === 'number') {
                path += '[' + p + ']'
              } else {
                path += '.' + p
              }
            }
            useClipboard().copyText(path)
          }
        }
      }
      menus.splice(Math.max(menus.length - 1, 0), 0, menu)
    }
    return menus
  }
  const finalOptions = {
    indentation: props.indentation,
    mode: props.mode,
    modes: props.modes,
    language: props.language,
    colorPicker: true,
    ...props.options,
    onChange,
    onFocus,
    onBlur,
    onEvent,
    onModeChange,
    onTextSelectionChange,
    onSelectionChange,
    onColorPicker,
    onValidationError,
    onCreateMenu
  }
  editor = new JsonEditor(
    jsonEditorRef.value,
    // @ts-ignore
    finalOptions,
    json
  )
}

function expandAll() {
  if (editor?.getMode() && expandedModes.includes(editor?.getMode())) {
    editor?.expandAll()
  }
}

function setEditorContent(value: any) {
  editor?.set(value)
}

function parseValue(value: any) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value as string)
    } catch (e) {
      return value
    }
  }
  return value
}

function setValue(value: any) {
  if (typeof props.modelValue === 'string') {
    return typeof value === 'object' ? JSON.stringify(value) : value
  }
  return typeof value === 'string' ? JSON.parse(value) : value
}

watch(
  () => props.modelValue,
  (val) => {
    // 内容变化赋值
    if (!internalChange) {
      setEditorContent(parseValue(val))
      nextTick(() => expandAll())
    }
  },
  {
    immediate: true,
    deep: true
  }
)
onMounted(() => {
  init()
})
onUnmounted(() => {
  editor?.destroy()
  editor = null
})
</script>

<template>
  <div ref="jsonEditorRef" class="json-editor-vue" />
</template>

<style>
/* jsoneditor v10 把颜色写死在类名上（v9 的 jsoneditor-dark 随 Svelte 重写一起删了），暗色只能逐类覆盖。
   右键菜单和弹窗挂在 body 上，所以选择器一律从 :root 起，不吃组件作用域 */
:root[data-theme='dark'] .jsoneditor {
  color: var(--af-text);
}

:root[data-theme='dark'] div.jsoneditor-tree,
:root[data-theme='dark'] textarea.jsoneditor-text,
:root[data-theme='dark'] .jsoneditor-frame,
:root[data-theme='dark'] div.jsoneditor.busy pre.jsoneditor-preview,
:root[data-theme='dark'] .jsoneditor-modal .jsoneditor-transform-preview {
  background-color: #191a1c;
}

:root[data-theme='dark'] .jsoneditor-modal,
:root[data-theme='dark'] .jsoneditor-contextmenu .jsoneditor-menu,
:root[data-theme='dark'] .jsoneditor .autocomplete.dropdown,
:root[data-theme='dark'] .selectr-selected,
:root[data-theme='dark'] .selectr-options-container,
:root[data-theme='dark'] .selectr-notice {
  background-color: #27282b;
}

/* 顶部工具条和整框是库的品牌蓝，深底上太跳，压成面板色/描边色 */
:root[data-theme='dark'] .jsoneditor,
:root[data-theme='dark'] .jsoneditor-menu {
  border-color: #393b40;
}

:root[data-theme='dark'] .jsoneditor-menu {
  background-color: #27282b;
}

:root[data-theme='dark'] .jsoneditor-contextmenu .jsoneditor-menu,
:root[data-theme='dark'] .jsoneditor-contextmenu .jsoneditor-separator,
:root[data-theme='dark'] .jsoneditor-navigation-bar,
:root[data-theme='dark'] .jsoneditor-statusbar,
:root[data-theme='dark'] .jsoneditor .autocomplete.dropdown,
:root[data-theme='dark'] .jsoneditor-modal #query,
:root[data-theme='dark'] .jsoneditor-modal input[type='search'].selectr-input,
:root[data-theme='dark'] .selectr-selected,
:root[data-theme='dark'] .selectr-options-container,
:root[data-theme='dark'] .selectr-input,
:root[data-theme='dark'] div.jsoneditor-empty {
  border-color: #393b40;
}

:root[data-theme='dark'] .jsoneditor-navigation-bar,
:root[data-theme='dark'] .jsoneditor-statusbar,
:root[data-theme='dark'] .jsoneditor .jsoneditor-additional-errors,
:root[data-theme='dark'] div.jsoneditor-tree div.jsoneditor-show-more,
:root[data-theme='dark'] .jsoneditor-treepath.show-all,
:root[data-theme='dark'] .jsoneditor-treepath .jsoneditor-treepath-show-all-btn {
  background-color: #27282b;
  color: var(--af-text-secondary);
}

:root[data-theme='dark'] div.jsoneditor-tree div.jsoneditor-show-more a,
:root[data-theme='dark'] div.jsoneditor-readonly,
:root[data-theme='dark'] div.jsoneditor td.jsoneditor-separator,
:root[data-theme='dark'] div.jsoneditor-default,
:root[data-theme='dark'] div.jsoneditor-field,
:root[data-theme='dark'] div.jsoneditor-value,
:root[data-theme='dark'] .jsoneditor-modal,
:root[data-theme='dark'] .jsoneditor-modal table td,
:root[data-theme='dark'] .jsoneditor-modal #query,
:root[data-theme='dark'] .jsoneditor-search input,
:root[data-theme='dark'] .jsoneditor-contextmenu .jsoneditor-menu button,
:root[data-theme='dark'] .jsoneditor .autocomplete.dropdown .item {
  color: var(--af-text);
}

:root[data-theme='dark'] .jsoneditor-contextmenu .jsoneditor-menu button:focus,
:root[data-theme='dark'] .jsoneditor .autocomplete.dropdown .item.hover,
:root[data-theme='dark'] div.jsoneditor-tree button.jsoneditor-button:focus {
  background-color: rgba(255, 255, 255, 0.12);
  outline-color: #393b40;
  color: #fff;
}

:root[data-theme='dark'] .jsoneditor .autocomplete.hint,
:root[data-theme='dark'] .selectr-placeholder,
:root[data-theme='dark'] .selectr-container ::placeholder {
  color: rgba(255, 255, 255, 0.35);
}

/* 空节点占位符在浅底上是浅灰，深底上会亮得像真实内容 */
:root[data-theme='dark'] div.jsoneditor-field.jsoneditor-empty::after,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-empty::after {
  color: rgba(255, 255, 255, 0.25);
}

/* 选中/编辑态的荧光黄底配白字会糊掉，改成半透明琥珀，文字仍走浅色 */
:root[data-theme='dark'] div.jsoneditor-field.jsoneditor-highlight,
:root[data-theme='dark'] div.jsoneditor-field[contenteditable='true']:focus,
:root[data-theme='dark'] div.jsoneditor-field[contenteditable='true']:hover,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-highlight,
:root[data-theme='dark'] div.jsoneditor-value[contenteditable='true']:focus,
:root[data-theme='dark'] div.jsoneditor-value[contenteditable='true']:hover {
  background-color: rgba(250, 219, 20, 0.2);
  border-color: rgba(250, 219, 20, 0.45);
}

:root[data-theme='dark'] div.jsoneditor-field.jsoneditor-highlight-active,
:root[data-theme='dark'] div.jsoneditor-field.jsoneditor-highlight-active:focus,
:root[data-theme='dark'] div.jsoneditor-field.jsoneditor-highlight-active:hover,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-highlight-active,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-highlight-active:focus,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-highlight-active:hover {
  background-color: rgba(250, 219, 20, 0.35);
  border-color: rgba(250, 219, 20, 0.6);
}

/* 选中节点时整棵子树都会被标上 highlight，库里是浅灰带，这里用同档的亮灰带而不是琥珀色 */
:root[data-theme='dark'] tr.jsoneditor-highlight {
  background-color: rgba(255, 255, 255, 0.08);
}

/* 类型色整体提亮一档，深绿深红在新深色底上几乎读不出来 */
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-string,
:root[data-theme='dark'] a.jsoneditor-value.jsoneditor-url {
  color: #6aab73;
}

:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-number {
  color: #2aacb8;
}

:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-boolean {
  color: #cf8e6d;
}

:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-null {
  color: #c77dbb;
}

:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-color-value,
:root[data-theme='dark'] div.jsoneditor-value.jsoneditor-invalid {
  color: var(--af-text);
}

:root[data-theme='dark'] tr.jsoneditor-selected {
  background-color: rgba(53, 116, 240, 0.35);
}

:root[data-theme='dark'] .jsoneditor-modal input[disabled] {
  background-color: #2b2d30;
  color: var(--af-text-secondary);
}

:root[data-theme='dark'] .jsoneditor-modal a {
  color: #548af7;
}

/* 弹窗容器由库内联成白底，常规覆盖压不住；按钮组保持库的浅灰+蓝色选中态不动 */
:root[data-theme='dark'] .jsoneditor-modal {
  background-color: #27282b !important;
}

:root[data-theme='dark'] .jsoneditor-modal #query,
:root[data-theme='dark'] .jsoneditor-modal textarea,
:root[data-theme='dark'] .jsoneditor-modal select,
:root[data-theme='dark'] .jsoneditor-modal input[type='text'],
:root[data-theme='dark'] .jsoneditor-modal input[type='search'] {
  background-color: #191a1c;
  color: var(--af-text);
}
</style>

<style scoped>
.json-editor-vue {
  width: 100%;
  height: 100%;
}

code {
  background-color: #f5f5f5;
}

div.json-editor-vue > div > div.jsoneditor-menu {
  background-color: #ff0000;
  border-bottom: 1px solid #3883fa;
}
</style>
