<script setup lang="ts">
import PackageJson from '../../../package.json'
import { appSetting, type ThemeMode } from '@/views/setting/appSetting'

const open = defineModel<boolean>('open', { default: false })

const themeOptions: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' }
]

</script>

<template>
  <a-modal v-model:open="open" title="设置" :footer="null" width="420px">
    <div class="a-setting-item">
      <span>主题</span>
      <a-radio-group v-model:value="appSetting.theme" size="small" button-style="solid">
        <a-radio-button v-for="option in themeOptions" :key="option.value" :value="option.value">
          {{ option.label }}
        </a-radio-button>
      </a-radio-group>
    </div>
    <div class="a-setting-item">
      <span>版本</span>
      <span class="a-setting-secondary">{{ PackageJson.version }}</span>
    </div>
  </a-modal>
</template>

<style scoped>
.a-setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.a-setting-item + .a-setting-item {
  margin-top: 12px;
}

.a-setting-secondary {
  color: var(--af-text-secondary);
}
</style>
