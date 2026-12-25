<script setup lang="ts">
import { computed, ref } from 'vue'
import { SettingOutlined } from '@ant-design/icons-vue'
import SettingDialog from '@/views/setting/SettingDialog.vue'
import { getEnv } from '@/data/env'
import type { MenuItem } from '@/router/menu'
import { Icon } from '@/components/icon'

const props = defineProps<{ menus: MenuItem[]; activeKey: string; collapsed: boolean }>()
const emit = defineEmits<{ navigate: [] }>()

const showSetting = ref(false)
const menus = computed(() => props.menus.filter((menu) => !menu.hide))
const selectedKeys = computed(() => [props.activeKey])
</script>

<template>
  <div class="app-sider-content un-select" :class="{ 'is-collapsed': collapsed }">
    <div class="app-sider-brand">
      <img class="app-sider-logo" src="/favicon.png" alt="" />
      <span v-if="!collapsed" class="app-sider-name">{{ getEnv('VITE_APP_NAME') }}</span>
    </div>
    <nav class="app-sider-menu">
      <a-menu theme="light" mode="inline" :selected-keys="selectedKeys">
        <a-menu-item v-for="item in menus" :key="item.key" :title="collapsed ? item.label : false">
          <template #icon v-if="item.icon">
            <icon v-if="typeof item.icon === 'string'" :icon="item.icon" />
            <component v-else :is="item.icon" />
          </template>
          <a :href="`#/${item.key}`" @click="emit('navigate')">{{ item.label }}</a>
        </a-menu-item>
      </a-menu>
    </nav>
    <div class="app-sider-actions">
      <a-menu theme="light" mode="inline" :selected-keys="[]">
        <a-menu-item key="setting" :title="collapsed ? '设置' : false" @click="showSetting = true">
          <template #icon>
            <SettingOutlined />
          </template>
          设置
        </a-menu-item>
      </a-menu>
    </div>
    <SettingDialog v-model:open="showSetting" />
  </div>
</template>

<style scoped lang="scss">
.app-sider-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.app-sider-brand {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 56px;
  padding: 0 16px;
  border-bottom: 1px solid var(--af-divider);
}

/* 原 logo 的黑色部分在浅色底上才完整，深色底换提亮变体 */
.app-sider-logo {
  width: 24px;
  height: 24px;
  object-fit: contain;

  :root[data-theme='dark'] & {
    content: url('/favicon-dark.png');
  }
}

/* 侧栏能拖到比品牌名还窄，nowrap 的 flex 项默认不缩到 min-content 以下，
   不给 min-width:0 名字就会溢出边界压在内容上 */
.app-sider-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
}

.app-sider-menu {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 8px 0;

  :deep(.ant-menu) {
    background: transparent;
    border-inline-end: none;
  }

  /* 选中态收回到自有令牌：浅色与 ant 默认一致，深色换成 IDEA 灰底亮字，
     否则 ant 的暗蓝底配蓝字对比度只有约 3:1 */
  :deep(.ant-menu-item-selected) {
    background-color: var(--af-tree-selected-bg);
    color: var(--af-active-text);
  }
}

.app-sider-actions {
  flex: none;
  overflow-x: hidden;
  padding: 4px 0 8px;
  border-top: 1px solid var(--af-divider);

  :deep(.ant-menu) {
    background: transparent;
    border-inline-end: none;
  }
}

.app-sider-content.is-collapsed {
  .app-sider-brand {
    justify-content: center;
    padding: 0;
  }
}
</style>
