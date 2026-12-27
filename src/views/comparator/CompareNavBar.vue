<script setup lang="ts">
import { computed, h } from 'vue'
import { Icon } from '@/components/icon'
import {
  COMPARE_MODES,
  backHome,
  state,
  switchCompare,
  type CompareAction,
  type CompareTarget
} from './state'

const modeKey = (target: CompareTarget, action: CompareAction) => `${target}:${action}`
const current = computed(() => modeKey(state.target, state.action))
const toOption = (mode: (typeof COMPARE_MODES)[number]) => ({
  value: modeKey(mode.target, mode.action),
  title: mode.label,
  label: () =>
    h('span', { class: 'compare-nav-option' }, [h(Icon, { icon: mode.icon }), mode.label])
})
// 编辑不吃对比来源，和对比/合并分两组各占一行；一组一个分段器，选中值只在自己这组命中，
// 另一组传空串就是都不选中
const editOptions = COMPARE_MODES.filter((mode) => mode.action === 'edit').map(toOption)
const compareOptions = COMPARE_MODES.filter((mode) => mode.action !== 'edit').map(toOption)
const isEdit = computed(() => state.action === 'edit')
const editValue = computed(() => (isEdit.value ? current.value : ''))
const compareValue = computed(() => (isEdit.value ? '' : current.value))
const onModeChange = (value: string | number) => {
  const mode = COMPARE_MODES.find((item) => modeKey(item.target, item.action) === value)
  if (mode) {
    switchCompare(mode.target, mode.action)
  }
}
</script>

<template>
  <!-- 一行放得下就全在一行；放不下时对比/合并组是最后一个 flex 项，整组折到第二行，
       不会出现返回+编辑被拆散、也不会有半个组孤悬 -->
  <div class="compare-nav">
    <a-button @click="backHome()" type="link">
      <icon icon="ant-design:rollback-outlined" />
      <span class="compare-nav-back">返回</span>
    </a-button>
    <a-segmented
      class="compare-nav-modes"
      :value="editValue"
      :options="editOptions"
      @change="onModeChange"
    />
    <a-segmented
      class="compare-nav-modes"
      :value="compareValue"
      :options="compareOptions"
      @change="onModeChange"
    />
  </div>
  <a-divider class="divider-10" />
</template>

<style scoped>
.compare-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.compare-nav-back {
  margin-left: 4px;
}
/* 分组靠整组换行隔开，分段器自己窄到装不下时横向滚动，不再把整页撑出滚动条：
   flex 子项的 min-width 默认是 auto，不钉 0 就缩不动 */
.compare-nav-modes {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}
.compare-nav-modes :deep(.compare-nav-option) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
</style>
