<script setup lang="ts">
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Icon } from '@/components/icon'
import {
  COMPARE_MODES,
  dragPlan,
  droppedToSlot,
  state,
  startCompare,
  setSide,
  syncTargetWith,
  type SideKey
} from './state'
import { inspectDrag, readDropItems } from './fs'
import FileEditor from './FileEditor.vue'
import FileCompare from './FileCompare.vue'
import FolderCompare from './FolderCompare.vue'

const chooseCard = (card: (typeof COMPARE_MODES)[number]) => {
  startCompare(card.target, card.action)
}

const isHome = computed(() => state.phase === 'home')
// 首页分组线画在「编辑」之后：对比/合并共用来源，编辑不吃来源
const compareGroupStart = COMPARE_MODES.findIndex((mode) => mode.action !== 'edit')

// ---------- 整页拖拽：1 个来源分左右、2 个整块接收、3 个及以上或混拖不支持 ----------

const comparatorRef = ref<HTMLElement>()

const hoverSide = ref<SideKey>('left')
const busy = ref(false)
// dragenter/dragleave 在子元素间来回触发，用深度计数判断是否真的离开了页面
let dragDepth = 0

const endDrag = () => {
  dragDepth = 0
  dragPlan.value = null
}

// Monaco 分栏自己的 drop 处理会 stopPropagation，冒泡的 onDrop 收不到；
// 落点在编辑器组件内时由它接管，捕获阶段先复位整页状态并挡掉浏览器默认打开；
// 其余落点（首页、页面空隙）的 plan 要留给冒泡的 onDrop 处理
const onDropCapture = (e: DragEvent) => {
  if ((e.target as HTMLElement | null)?.closest?.('.any-monaco-editor')) {
    e.preventDefault()
    endDrag()
  }
}

const onDragEnter = (e: DragEvent) => {
  dragDepth += 1
  const plan = inspectDrag(e)
  if (plan) {
    dragPlan.value = plan
    updateHoverSide(e)
  }
}

const onDragOver = (e: DragEvent) => {
  if (!dragPlan.value) {
    return
  }
  // 允许在页面任意位置释放，具体去向由 drop 处理器决定
  e.preventDefault()
  updateHoverSide(e)
}

const onDragLeave = () => {
  dragDepth = Math.max(dragDepth - 1, 0)
  if (dragDepth === 0) {
    endDrag()
  }
}

const updateHoverSide = (e: DragEvent) => {
  if (dragPlan.value?.kind !== 'single') {
    return
  }
  const rect = comparatorRef.value?.getBoundingClientRect()
  if (rect) {
    hoverSide.value = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right'
  }
}

const onDrop = async (e: DragEvent) => {
  const plan = dragPlan.value
  if (!plan) {
    return
  }
  e.preventDefault()
  e.stopPropagation()
  endDrag()
  if (plan.kind === 'unsupported') {
    message.warning(plan.reason)
    return
  }
  busy.value = true
  try {
    const dropped = await readDropItems(e)
    if (plan.kind === 'single') {
      const first = dropped[0]
      if (!first) {
        message.error('未读取到有效内容')
        return
      }
      const rect = comparatorRef.value?.getBoundingClientRect()
      const side: SideKey = rect && e.clientX >= rect.left + rect.width / 2 ? 'right' : 'left'
      syncTargetWith(first.kind)
      const slot = await droppedToSlot(first)
      if (slot) {
        setSide(side, slot)
      }
      return
    }
    // pair：两条同类才成立；entry 探测不了的混拖在这里兜底校验
    if (dropped.length !== 2) {
      message.error('需要同时拖入两个来源')
      return
    }
    if (dropped[0].kind !== dropped[1].kind) {
      message.warning('文件和文件夹不能混合对比')
      return
    }
    syncTargetWith(dropped[0].kind)
    // 两条独立转换、独立落位：一侧校验失败（超限/二进制）不应把另一侧也一起丢掉
    const sides: SideKey[] = ['left', 'right']
    for (const [index, side] of sides.entries()) {
      const slot = await droppedToSlot(dropped[index])
      if (slot) {
        setSide(side, slot)
      }
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    ref="comparatorRef"
    class="comparator"
    :class="{ 'is-home': isHome }"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop.capture="onDropCapture"
    @drop="onDrop"
  >
    <template v-if="isHome">
      <div class="comparator-home un-select">
        <div class="comparator-tip">拖动文件/文件夹到这里或点击一个选项图标开始</div>
        <div class="comparator-modes">
          <div
            v-for="(card, index) in COMPARE_MODES"
            :key="card.label"
            class="comparator-mode-cell"
          >
            <a-divider
              v-if="index === compareGroupStart"
              type="vertical"
              class="comparator-mode-divider"
            />
            <button type="button" class="comparator-mode" @click="chooseCard(card)">
              <icon class="comparator-mode-icon" :icon="card.icon" :size="20" />
              <span class="comparator-mode-label">{{ card.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>

    <FileEditor v-else-if="state.action === 'edit'" />
    <FileCompare v-else-if="state.target === 'file'" />
    <FolderCompare v-else />

    <!-- 拖拽覆盖层：只在首页盖住整页；对比视图复用 Monaco 分栏自带的拖入覆盖层 -->
    <div v-if="dragPlan && isHome" class="comparator-drag-overlay" :data-kind="dragPlan.kind">
      <template v-if="dragPlan.kind === 'single'">
        <div class="drag-half" :class="{ 'is-hover': hoverSide === 'left' }">
          <icon icon="tabler:arrow-bar-to-left" :size="28" />
          <span>放到左侧（原文）</span>
        </div>
        <div class="drag-half" :class="{ 'is-hover': hoverSide === 'right' }">
          <icon icon="tabler:arrow-bar-to-right" :size="28" />
          <span>放到右侧（新文）</span>
        </div>
      </template>
      <div v-else-if="dragPlan.kind === 'pair'" class="drag-full">
        <icon icon="tabler:columns-2" :size="34" />
        <span>松开同时放入左右两侧</span>
      </div>
      <div v-else class="drag-full is-unsupported">
        <icon icon="tabler:alert-triangle" :size="34" />
        <span>{{ dragPlan.reason }}</span>
      </div>
    </div>

    <div v-if="busy" class="comparator-drag-busy">
      <a-spin />
      <span>正在读取拖入的来源…</span>
    </div>
  </div>
</template>

<style scoped>
.comparator {
  position: relative;
  display: flex;
  flex-direction: column;
}
/* 固定高度和虚线框只用于首页的拖放区观感；对比视图由内容自然撑开 */
.comparator.is-home {
  height: calc(100vh - 225px);
  border: 2px dashed var(--af-border);
  border-radius: 10px;
}
/* 首页内容水平垂直居中；margin:auto 在内容超高时自动退化为贴顶，不会裁剪 */
.comparator-home {
  margin: auto;
  width: min(640px, 100%);
}
.comparator-tip {
  margin-bottom: 24px;
  color: var(--af-text-secondary);
  font-size: 20px;
  text-align: center;
}
/* 手机宽度下这句话会换成三四行，收一号让它占一行半以内 */
@media (max-width: 575.98px) {
  .comparator-tip {
    font-size: 16px;
  }
}
.comparator-modes {
  /* 间隙同时是分组竖线的活动空间：竖线在正中，两侧各留 (gap-2)/2。
     20 来自「5×110+4×20=630 ≤ 640」仍一排五卡的下限预算 */
  --mode-gap: 20px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: var(--mode-gap);
}
/* 格子才是栅格项，卡片填满格子，分组线才能贴在格子左沿 */
.comparator-mode-cell {
  position: relative;
  display: flex;
}
/* 分组线落在 gap 正中：往左挪半个 gap。绝对定位是为了不占栅格轨道——
   当成第六个栅格项会让五卡一排的宽度预算塌成 4+2 */
.comparator-mode-divider {
  position: absolute;
  left: calc(var(--mode-gap) / -2 - 1px);
  top: 50%;
  height: 28px;
  margin: 0;
  /* antd 竖线只有 1px 边框，太细；加到 2px 后线体宽了 1px，left 同步补回保持居中 */
  border-inline-start-width: 2px;
  transform: translateY(-50%);
}
.comparator-mode {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 12px;
  border: 1px solid var(--af-border);
  border-radius: 10px;
  background-color: var(--af-fill-weak);
  cursor: pointer;
  color: var(--af-text);
  transition:
    border-color 0.2s,
    box-shadow 0.2s;
}
.comparator-mode:hover {
  border-color: var(--af-primary);
  box-shadow: 0 0 0 2px var(--af-toggle-on-bg);
}
.comparator-mode-icon {
  color: var(--af-primary);
}
.comparator-mode-label {
  font-size: 14px;
  font-weight: 500;
}
.comparator-drag-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  gap: 12px;
  background-color: var(--af-glass-bg);
  border-radius: 8px;
}
.drag-half {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 2px dashed var(--af-divider-strong);
  border-radius: 8px;
  color: var(--af-text-secondary);
  background-color: transparent;
}
.drag-half.is-hover {
  border-color: var(--af-primary);
  color: var(--af-primary);
  background-color: var(--af-toggle-on-bg);
}
.drag-full {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 2px dashed var(--af-primary);
  border-radius: 8px;
  color: var(--af-primary);
  background-color: var(--af-toggle-on-bg);
}
.drag-full.is-unsupported {
  border-color: var(--af-warning);
  color: var(--af-warning);
  background-color: transparent;
}
.comparator-drag-busy {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background-color: var(--af-glass-bg);
  color: var(--af-text-secondary);
}
</style>
