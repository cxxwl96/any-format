<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { SearchOutlined } from '@ant-design/icons-vue'
import { groupMenus, type MenuItem } from '@/router/menu'
import { Icon } from '@/components/icon'
import { isMacOs } from '@/utils/is'

const props = defineProps<{ menus: MenuItem[]; recent: MenuItem[] }>()
const open = defineModel<boolean>('open', { default: false })

const keyword = ref('')
const activeIndex = ref(0)
const inputRef = ref()
const listRef = ref<HTMLElement>()
const searchKey = isMacOs() ? '⌘K' : 'Ctrl+K'
const MAX_RECENT = 5

interface Row {
  menu: MenuItem
  /** 分组标题；与上一行不同才渲染标题，搜索态一律留空 */
  section: string
  /** 组名标签：只有行本身不在分组标题下时才需要，否则和左边的标题重复 */
  showGroup: boolean
}

const normalize = (value: string) => value.trim().toLowerCase()

const isSubsequence = (text: string, query: string) => {
  let index = 0
  for (const char of text) {
    if (char === query[index]) index++
    if (index === query.length) return true
  }
  return index === query.length
}

/** 精确 > 前缀 > 包含 > 子序列，按字段可靠度加权；工具名比别名和组名说了算 */
const scoreItem = (menu: MenuItem, query: string) => {
  let best = 0
  const rank = (text: string, weight: number) => {
    if (!text) return
    if (text === query) best = Math.max(best, weight * 4)
    else if (text.startsWith(query)) best = Math.max(best, weight * 3)
    else if (text.includes(query)) best = Math.max(best, weight * 2)
    else if (isSubsequence(text, query)) best = Math.max(best, weight)
  }
  rank(normalize(menu.label), 100)
  rank(normalize(menu.key), 80)
  menu.keywords?.forEach((word) => rank(normalize(word), 50))
  rank(normalize(menu.group ?? ''), 10)
  return best
}

const rows = computed<Row[]>(() => {
  const visible = props.menus.filter((menu) => !menu.hide)
  const query = normalize(keyword.value)
  if (query) {
    return visible
      .map((menu) => ({ menu, score: scoreItem(menu, query) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ menu }) => ({ menu, section: '', showGroup: true }))
  }
  const recent = props.recent.slice(0, MAX_RECENT)
  const all: Row[] = groupMenus(visible).flatMap((group) =>
    group.items.map((menu) => ({ menu, section: group.name || '工具', showGroup: false }))
  )
  if (!recent.length) return all
  // 最近使用单独一节排在前面，下面按组列全量时把它挑过的去掉，避免同一个工具出现两次
  const recentKeys = new Set(recent.map((menu) => menu.key))
  return [
    ...recent.map((menu) => ({ menu, section: '最近使用', showGroup: true })),
    ...all.filter((row) => !recentKeys.has(row.menu.key))
  ]
})

watch(rows, () => {
  activeIndex.value = 0
  scrollActiveIntoView()
})
watch(open, (value) => {
  if (!value) return
  keyword.value = ''
  activeIndex.value = 0
  nextTick(() => inputRef.value?.focus())
})

function scrollActiveIntoView() {
  nextTick(() => {
    listRef.value
      ?.querySelector<HTMLElement>(`[data-idx="${activeIndex.value}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })
}

const move = (step: number) => {
  const total = rows.value.length
  if (!total) return
  activeIndex.value = (activeIndex.value + step + total) % total
  scrollActiveIntoView()
}

const choose = (menu: MenuItem) => {
  // 与侧栏 <a href="#/Key"> 走同一条 hashchange 通路，不额外引入路由依赖
  window.location.hash = `/${menu.key}`
  open.value = false
}

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const row = rows.value[activeIndex.value]
    if (row) choose(row.menu)
  }
}
</script>

<template>
  <a-modal
    v-model:open="open"
    :footer="null"
    :closable="false"
    width="600px"
    wrap-class-name="af-cmd-wrap"
    :body-style="{ padding: 0 }"
    :style="{ top: '12vh' }"
  >
    <div class="af-cmd" @keydown="onKeydown">
      <div class="af-cmd-input">
        <SearchOutlined class="af-cmd-input-icon" />
        <a-input
          ref="inputRef"
          v-model:value="keyword"
          :bordered="false"
          placeholder="搜索工具，支持中文名与关键词"
        />
        <kbd class="af-cmd-kbd">{{ searchKey }}</kbd>
      </div>
      <div ref="listRef" class="af-cmd-list">
        <template v-for="(row, index) in rows" :key="row.menu.key">
          <div
            v-if="row.section && row.section !== rows[index - 1]?.section"
            class="af-cmd-section"
          >
            {{ row.section }}
          </div>
          <div
            class="af-cmd-row"
            :class="{ 'is-active': index === activeIndex }"
            :data-idx="index"
            @click="choose(row.menu)"
            @mouseenter="activeIndex = index"
          >
            <span class="af-cmd-row-icon">
              <icon v-if="typeof row.menu.icon === 'string'" :icon="row.menu.icon" />
              <component v-else-if="row.menu.icon" :is="row.menu.icon" />
            </span>
            <span class="af-cmd-row-label">{{ row.menu.label }}</span>
            <span v-if="row.showGroup && row.menu.group" class="af-cmd-row-group">{{
                row.menu.group
              }}</span>
          </div>
        </template>
        <div v-if="!rows.length" class="af-cmd-empty">没有匹配的工具</div>
      </div>
      <div class="af-cmd-hints">
        <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
        <span
        ><kbd>{{ isMacOs() ? '⏎' : 'Enter' }}</kbd> 跳转</span
        >
        <span><kbd>Esc</kbd> 关闭</span>
      </div>
    </div>
  </a-modal>
</template>

<style scoped lang="scss">
.af-cmd {
  display: flex;
  flex-direction: column;
}

.af-cmd-input {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--af-divider);

  :deep(.ant-input) {
    font-size: 15px;
    background: transparent;
    padding-inline: 0;
  }

  :deep(.ant-input::placeholder) {
    color: var(--af-text-secondary);
  }
}

.af-cmd-input-icon {
  color: var(--af-text-secondary);
  font-size: 15px;
}

.af-cmd-kbd,
.af-cmd-hints kbd {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--af-border);
  border-radius: 4px;
  background: var(--af-fill-weak);
  color: var(--af-text-secondary);
  font-family: inherit;
  font-size: 11px;
  line-height: 18px;
}

.af-cmd-list {
  max-height: 52vh;
  overflow-y: auto;
  padding: 6px 8px 8px;
}

.af-cmd-section {
  padding: 8px 8px 4px;
  color: var(--af-text-secondary);
  font-size: 12px;
}

.af-cmd-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  height: 34px;
  border-radius: 6px;
  cursor: pointer;

  &.is-active {
    background: var(--af-tree-selected-bg);

    .af-cmd-row-label {
      color: var(--af-active-text);
    }
  }
}

.af-cmd-row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  color: var(--af-text-secondary);
}

.af-cmd-row-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--af-text);
}

.af-cmd-row-group {
  flex: none;
  color: var(--af-text-secondary);
  font-size: 12px;
}

.af-cmd-empty {
  padding: 28px 0;
  color: var(--af-text-secondary);
  text-align: center;
}

.af-cmd-hints {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 16px;
  border-top: 1px solid var(--af-divider);
  background: var(--af-fill-weak);
  color: var(--af-text-secondary);
  font-size: 12px;

  span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
}
</style>

<style lang="scss">
/* 面板挂在 body 上，作用域样式盖不到 Modal 自己的盒子，只能按 wrap 类名全局写 */
.af-cmd-wrap {
  .ant-modal-content {
    padding: 0;
    overflow: hidden;
    box-shadow: 0 12px 32px var(--af-shadow);
  }
}
</style>
