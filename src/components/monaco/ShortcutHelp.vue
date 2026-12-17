<script setup lang="ts">
import * as monaco from 'monaco-editor/editor/editor.api'
import { computed, nextTick, ref, type PropType } from 'vue'
import ActionLink from '@/components/ActionLink.vue'
import { captureChord, collectShortcuts, filterShortcuts, type ShortcutGroup } from './shortcuts'
import { Icon } from '@/components/icon'

const props = defineProps({
  // 取值函数而非实例：对话框要反映打开那一刻真正聚焦的那个编辑器
  getEditor: {
    type: Function as PropType<() => monaco.editor.IStandaloneCodeEditor | undefined>,
    required: true
  }
})

const open = ref(false)
const groups = ref<ShortcutGroup[]>([])
const keyword = ref('')
const searchRef = ref()
const shownGroups = computed(() => filterShortcuts(groups.value, keyword.value))
const countRows = (list: ShortcutGroup[]) => list.reduce((sum, group) => sum + group.rows.length, 0)
const matchedCount = computed(() => countRows(shownGroups.value))
const totalCount = computed(() => countRows(groups.value))

const handleOpen = () => {
  groups.value = collectShortcuts(props.getEditor())
  keyword.value = ''
  open.value = true
  nextTick(() => searchRef.value?.focus())
}

// 在搜索框里直接按组合键，等价于手敲这组键位
const handleKeydown = (e: KeyboardEvent) => {
  const chord = captureChord(e)
  if (!chord) {
    return
  }
  if (chord.prevent) {
    e.preventDefault()
  }
  keyword.value = chord.label
}

// 编辑器空内容提示里的“查看快捷键”链接要从外部打开弹窗
defineExpose({ open: handleOpen })
</script>

<template>
  <a-tooltip title="快捷键">
    <ActionLink label="快捷键" @click="handleOpen">
      <Icon icon="akar-icons:command" />
    </ActionLink>
  </a-tooltip>
  <a-modal
    v-model:open="open"
    title="编辑器快捷键"
    :footer="null"
    width="640px"
    :body-style="{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '62vh' }"
  >
    <a-input
      ref="searchRef"
      v-model:value="keyword"
      placeholder="搜索功能或键位，如 折叠、⌘K，也可直接按组合键"
      allow-clear
      @keydown="handleKeydown"
    >
      <template #suffix>
        <span class="a-shortcut-count">{{ matchedCount }}/{{ totalCount }}</span>
      </template>
    </a-input>
    <div class="a-shortcut-list">
      <section v-for="group in shownGroups" :key="group.title" class="a-shortcut-group">
        <h4 class="a-shortcut-title">
          {{ group.title }}
          <small v-if="group.note">{{ group.note }}</small>
        </h4>
        <div v-for="row in group.rows" :key="row.command" class="a-shortcut-row">
          <span class="a-shortcut-keys">
            <kbd v-for="key in row.keys" :key="key">{{ key }}</kbd>
          </span>
          <span class="a-shortcut-desc">
            {{ row.desc }}
            <em v-for="reason in row.reserved" :key="reason" class="a-shortcut-warn">{{
                reason
              }}</em>
          </span>
        </div>
      </section>
      <a-empty v-if="!shownGroups.length" :description="`没有匹配「${keyword}」的快捷键`" />
    </div>
  </a-modal>
</template>

<style scoped>
.a-shortcut-count {
  color: rgb(0 0 0 / 45%);
  font-size: 12px;
}

.a-shortcut-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 8px;
}

.a-shortcut-group + .a-shortcut-group {
  margin-top: 16px;
}

.a-shortcut-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  margin: 0 0 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgb(0 0 0 / 6%);
  font-size: 13px;
}

.a-shortcut-title small {
  color: rgb(0 0 0 / 45%);
  font-weight: normal;
}

.a-shortcut-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 3px 0;
  font-size: 13px;
}

.a-shortcut-keys {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 4px;
  width: 168px;
}

.a-shortcut-keys kbd {
  padding: 1px 5px;
  border: 1px solid var(--af-border);
  border-radius: 4px;
  background-color: var(--af-fill-weak);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
}

.a-shortcut-desc {
  flex: auto;
  min-width: 0;
}

.a-shortcut-warn {
  margin-left: 6px;
  color: #d46b08;
  font-size: 12px;
  font-style: normal;
}
</style>
