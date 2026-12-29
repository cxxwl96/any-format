<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { message } from 'ant-design-vue'
import lightCss from 'github-markdown-css/github-markdown-light.css?raw'
import darkCss from 'github-markdown-css/github-markdown-dark.css?raw'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import { useClipboard } from '@/utils/Clipboard'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import ActionLink from '@/components/ActionLink.vue'

type MarkdownData = EditCacheData & {
  // 预览开关/GFM 选项/大纲开关是本页私有字段
  gfm: boolean
  breaks: boolean
  showPreview: boolean
  outline: boolean
}

const data = useEditCache<MarkdownData>('MarkdownFormat', {
  mode: 'edit',
  language: usedLang('markdown'),
  value: '',
  modifiedValue: '',
  mergedValue: '',
  gfm: true,
  breaks: false,
  showPreview: true,
  outline: true
})
const value = toRef(data, 'value')
// 左右两栏同高：编辑器给固定高度，预览区跟着滚动，避免长文档把整页撑到几千 px
const paneHeight = 'calc(100vh - 300px)'
const formatting = ref(false)

// GitHub 官方预览样式（VS Code 同款观感）。dark 文件的选择器挂到 [data-theme='dark'] 下，
// 跟全局换肤走而不是跟系统 prefers-color-scheme 走
let styleEl: HTMLStyleElement | null = null
const ensureGithubStyles = () => {
  if (styleEl) {
    return
  }
  styleEl = document.createElement('style')
  styleEl.dataset.afMarkdown = ''
  styleEl.textContent =
    lightCss + darkCss.replace(/^\.markdown-body/gm, "[data-theme='dark'] .markdown-body")
  document.head.appendChild(styleEl)
}
ensureGithubStyles()

const html = computed(() => {
  const source = data.value
  if (!source) {
    return ''
  }
  // marked 只负责转 HTML，任何脚本/事件属性一律交给 DOMPurify 兜底，否则预览就是 XSS 入口
  const raw = marked.parse(source, {
    gfm: data.gfm,
    breaks: data.breaks,
    async: false
  })
  const doc = new DOMParser().parseFromString(DOMPurify.sanitize(raw), 'text/html')
  doc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((el, index) => {
    el.id = `af-md-h-${index}`
  })
  doc.querySelectorAll('a[href]').forEach((el) => {
    el.setAttribute('target', '_blank')
    el.setAttribute('rel', 'noopener noreferrer')
  })
  return doc.body.innerHTML
})

// computed 里不能写别的 ref，目录从最终 HTML 再扫一遍
const headings = computed(() => {
  const doc = new DOMParser().parseFromString(html.value, 'text/html')
  return Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((el) => ({
    id: el.id,
    text: el.textContent || '',
    level: Number(el.tagName.slice(1))
  }))
})

const previewRef = ref<HTMLElement>()
const activeHeading = ref('')
let boundEl: HTMLElement | null = null

/** 滚动时把最后一个越过顶部的标题标为当前项，大纲跟着亮 */
const syncActiveHeading = () => {
  const host = previewRef.value
  if (!host) {
    return
  }
  const tops = headings.value
    .map((item) => {
      const el = host.querySelector(`#${item.id}`)
      return el ? { id: item.id, top: (el as HTMLElement).offsetTop } : null
    })
    .filter((item): item is { id: string; top: number } => !!item)
  const offset = host.scrollTop + 24
  let current = tops[0]?.id ?? ''
  for (const item of tops) {
    if (item.top <= offset) {
      current = item.id
    } else {
      break
    }
  }
  activeHeading.value = current
}
const bindPreviewScroll = () => {
  const host = previewRef.value
  if (!host || host === boundEl) {
    return
  }
  boundEl?.removeEventListener('scroll', syncActiveHeading)
  host.addEventListener('scroll', syncActiveHeading, { passive: true })
  boundEl = host
  syncActiveHeading()
}
onBeforeUnmount(() => {
  boundEl?.removeEventListener('scroll', syncActiveHeading)
  boundEl = null
})
onMounted(bindPreviewScroll)
// 预览首次出现/切换后重挂滚动监听
watch(
  () => [html.value, data.showPreview, data.outline],
  () => nextTick(bindPreviewScroll)
)

const formatMarkdown = async () => {
  if (!data.value) {
    message.info('请输入内容')
    return
  }
  formatting.value = true
  try {
    const [{ format }, markdown] = await Promise.all([
      import('prettier/standalone'),
      import('prettier/plugins/markdown')
    ])
    data.value = await format(data.value, { parser: 'markdown', plugins: [markdown] })
    message.success('已格式化')
  } catch (e) {
    message.error((e as Error).message || 'Markdown 格式化失败')
  } finally {
    formatting.value = false
  }
}

const gotoHeading = (id: string) => {
  const el = previewRef.value?.querySelector(`#${id}`)
  if (!el) {
    return
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
const copyHtml = () => {
  if (!html.value) {
    message.info('没有可复制的内容')
    return
  }
  useClipboard().copyText(html.value)
}
</script>

<template>
  <a-row :gutter="20">
    <a-col :xs="24" :sm="24" :md="data.showPreview ? 12 : 24">
      <MonacoEditor
        v-model="value"
        v-model:language="data.language"
        :modes="['edit']"
        :height="paneHeight"
        placeholder="输入或粘贴 Markdown 文本"
        @dblClick="formatMarkdown"
      >
        <template #title>
          <a-flex gap="small" align="center" wrap="wrap">
            <a-tooltip title="GFM：表格、删除线、任务列表等扩展语法">
              <a-switch
                v-model:checked="data.gfm"
                size="small"
                checked-children="GFM"
                un-checked-children="标准"
              />
            </a-tooltip>
            <a-tooltip title="单个换行也断行">
              <a-switch
                v-model:checked="data.breaks"
                size="small"
                checked-children="断行"
                un-checked-children="并段"
              />
            </a-tooltip>
            <a-tooltip :title="data.showPreview ? '隐藏预览' : '显示预览'">
              <a-switch
                v-model:checked="data.showPreview"
                size="small"
                checked-children="预览"
                un-checked-children="预览"
              />
            </a-tooltip>
            <div class="tip-font">Tip：双击编辑器格式化</div>
          </a-flex>
        </template>
      </MonacoEditor>
    </a-col>
    <a-col v-if="data.showPreview" :xs="24" :sm="24" :md="12">
      <div class="md-preview-head">
        <a-flex gap="small" align="center">
          <span class="tip-font">预览</span>
          <a-tooltip :title="data.outline ? '隐藏大纲' : '显示大纲'">
            <a-switch
              v-model:checked="data.outline"
              size="small"
              checked-children="大纲"
              un-checked-children="大纲"
            />
          </a-tooltip>
        </a-flex>
        <span v-if="headings.length" class="tip-font">{{ headings.length }} 个标题</span>
      </div>
      <div class="md-preview-area" :style="{ height: paneHeight }">
        <div v-if="data.outline" class="md-toc">
          <ActionLink
            v-for="item in headings"
            :key="item.id"
            :label="item.text"
            class="md-toc-item"
            :class="[`lv${item.level}`, item.id === activeHeading ? 'is-active' : '']"
            :style="{ paddingLeft: `${(item.level - 1) * 12 + 8}px` }"
            @click="gotoHeading(item.id)"
          >
            {{ item.text }}
          </ActionLink>
          <div v-if="!headings.length" class="tip-font md-toc-empty">没有标题</div>
        </div>
        <div ref="previewRef" class="md-preview markdown-body">
          <div v-if="!html" class="md-preview-empty">预览内容会显示在这里</div>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <div v-else class="md-preview-body" v-html="html" />
        </div>
      </div>
    </a-col>
  </a-row>
  <AffixButtonGroup>
    <a-button type="primary" size="small" :loading="formatting" @click="formatMarkdown">
      格式化
    </a-button>
    <a-button size="small" @click="copyHtml">复制 HTML</a-button>
    <a-button size="small" @click="data.value = ''">清空</a-button>
  </AffixButtonGroup>
</template>

<style scoped>
.md-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.md-preview-area {
  display: flex;
  gap: 8px;
  min-width: 0;
}

.md-toc {
  flex: none;
  width: 200px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--af-border);
  border-radius: 6px;
  background-color: var(--af-fill-weak);
  font-size: 12px;
}

.md-toc-item {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 4px;
  line-height: 22px;
  color: var(--af-text-secondary);
}

.md-toc-item.is-active {
  background-color: var(--af-tree-selected-bg);
  color: var(--af-active-text);
}

.md-toc-empty {
  padding: 4px 8px;
}

.md-preview {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 12px 16px;
  border: 1px solid var(--af-border);
  border-radius: 6px;
}

/* GitHub 主题的底色/前景色对齐本应用的令牌，免得两套皮 */
.md-preview.markdown-body {
  --bgColor-default: var(--af-surface);
  --fgColor-default: var(--af-text);
  color: var(--fgColor-default);
  background-color: var(--bgColor-default);
}

.md-preview-empty {
  color: var(--af-text-secondary);
}
</style>
