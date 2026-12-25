<script setup lang="ts">
import { BarsOutlined } from '@ant-design/icons-vue'
</script>

<template>
  <button type="button" class="sider-trigger un-select" aria-label="打开工具菜单">
    <BarsOutlined />
  </button>
</template>

<style scoped lang="scss">
/* 只画按钮本体，定位和卡片底色由宿主决定：页头里走常规流，浮在内容上由外层容器垫底 */
.sider-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--af-text);
  font-size: 16px;
  cursor: pointer;

  &:hover {
    background: var(--af-surface-hover);
    color: var(--af-primary);
  }
}
</style>
