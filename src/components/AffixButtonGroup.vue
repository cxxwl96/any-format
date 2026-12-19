<script setup lang="ts">
defineProps({
  top: {type: Number, required: false, default: 20}
})
</script>

<template>
  <div :style="{ paddingTop: top + 'px' }">
    <a-affix :offset-bottom="50">
      <a-space :size="[8, 16]" wrap class="bottom-button-group">
        <slot name="default"/>
      </a-space>
    </a-affix>
  </div>
</template>

<style scoped>
/* 吸底时 antd 把行内width 撑成整行，右边大片透明区会吞掉编辑器右下角状态条的点击 */
:deep(.ant-affix) {
  pointer-events: none;
}

.bottom-button-group {
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid var(--af-border);
  background-color: var(--af-glass-bg);
  backdrop-filter: blur(2px);
  pointer-events: auto;
}

:global(.ant-dropdown .ant-dropdown-menu) {
  padding: 0 !important;
  border-radius: 3px !important;
}

:global(.ant-dropdown .ant-dropdown-menu .ant-dropdown-menu-item) {
  padding: 0 10px !important;
}
</style>