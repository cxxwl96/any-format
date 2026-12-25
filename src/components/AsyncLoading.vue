<template>
  <div class="af-async-loading" role="status">
    <a-spin />
    <span>正在加载…</span>
  </div>
</template>

<style scoped>
/* 动态加载的组件到位之前先占住这块区域：宿主给得出高度就撑满，给不出也有 240 下限，
   免得加载前后内容区高度突变；转圈交给 a-spin，颜色跟 ConfigProvider 的主题走，
   文案色用自有令牌，深浅两套都只改令牌不改这里 */
.af-async-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 100%;
  min-height: 240px;
  color: var(--af-text-secondary);
}
</style>
