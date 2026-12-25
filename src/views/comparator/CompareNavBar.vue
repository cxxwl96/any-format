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
const options = COMPARE_MODES.map((mode) => ({
  value: modeKey(mode.target, mode.action),
  title: mode.label,
  label: () =>
    h('span', { class: 'compare-nav-option' }, [h(Icon, { icon: mode.icon }), mode.label])
}))
const onModeChange = (value: string | number) => {
  const mode = COMPARE_MODES.find((item) => modeKey(item.target, item.action) === value)
  if (mode) {
    switchCompare(mode.target, mode.action)
  }
}
</script>

<template>
  <a-space :size="10" wrap style="width: 100%; margin-bottom: unset">
    <a-button @click="backHome()" type="link">
      <icon icon="ant-design:rollback-outlined" />
      <span class="compare-nav-back">返回</span>
    </a-button>
    <a-segmented
      class="compare-nav-modes"
      :value="current"
      :options="options"
      @change="onModeChange"
    />
  </a-space>
  <a-divider class="divider-10" />
</template>

<style scoped>
@media (max-width: 575.98px) {
  /* Space 的 .ant-space-item 是内容宽，segmented 的 max-width:100% 相对它解析等于没写，
     整条导航会把页面撑出横向滚动；允许收缩后它才落到行宽并自己横滑 */
  :deep(.ant-space-item) {
    min-width: 0;
  }

  .compare-nav-modes {
    max-width: 100%;
    overflow-x: auto;
  }
}

.compare-nav-back {
  margin-left: 4px;
}
.compare-nav-modes :deep(.compare-nav-option) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
</style>
