<script setup lang="ts">
import { computed, ref } from 'vue'
import { SearchOutlined, SettingOutlined } from '@ant-design/icons-vue'
import SettingDialog from '@/views/setting/SettingDialog.vue'
import { getEnv } from '@/data/env'
import { groupMenus, type MenuItem } from '@/router/menu'
import { isMacOs } from '@/utils/is'
import { Icon } from '@/components/icon'
import { useSessionCache } from '@/utils/CacheData'

const props = defineProps<{ menus: MenuItem[]; activeKey: string; collapsed: boolean }>()
const emit = defineEmits<{ navigate: []; search: [] }>()

// 点品牌回 Formatter 的 LogFormat：Formatter 的子视图由这份缓存决定，先写 log 再走 hashchange
const goLogFormat = () => {
  useSessionCache('Formatter').cache({ format: 'log' })
  window.location.hash = '/Formatter'
  emit('navigate')
}

const showSetting = ref(false)
const menus = computed(() => props.menus.filter((menu) => !menu.hide))
const groups = computed(() => groupMenus(menus.value))
const selectedKeys = computed(() => [props.activeKey])
const searchKey = isMacOs() ? '⌘K' : 'Ctrl+K'
</script>

<template>
  <div class="app-sider-content un-select" :class="{ 'is-collapsed': collapsed }">
    <div
      class="app-sider-brand"
      role="button"
      tabindex="0"
      title="回到 LogFormat"
      @click="goLogFormat"
      @keydown.enter.prevent="goLogFormat"
    >
      <img class="app-sider-logo" src="/favicon.png" alt="" />
      <span v-if="!collapsed" class="app-sider-name">{{ getEnv('VITE_APP_NAME') }}</span>
    </div>
    <div class="app-sider-search">
      <button
        type="button"
        :aria-label="collapsed ? '搜索工具' : undefined"
        @click="emit('search')"
      >
        <SearchOutlined />
        <span v-if="!collapsed" class="app-sider-search-text">搜索工具</span>
        <kbd v-if="!collapsed" class="app-sider-search-kbd">{{ searchKey }}</kbd>
      </button>
    </div>
    <nav class="app-sider-menu">
      <!-- 一组一个 a-menu：往 a-menu 里塞裸 li 会被它自己的子节点解析吃掉。
           图标轨态没有地方放组名，退化成组间一条分隔线 -->
      <template v-for="(group, groupIndex) in groups" :key="group.name || `group-${groupIndex}`">
        <div v-if="group.name && !collapsed" class="app-sider-group">{{ group.name }}</div>
        <div v-else-if="group.name && collapsed && groupIndex" class="app-sider-group-line" />
        <a-menu theme="light" mode="inline" :selected-keys="selectedKeys">
          <a-menu-item
            v-for="item in group.items"
            :key="item.key"
            :title="collapsed ? item.label : false"
          >
            <template #icon v-if="item.icon">
              <icon v-if="typeof item.icon === 'string'" :icon="item.icon" />
              <component v-else :is="item.icon" />
            </template>
            <a :href="`#/${item.key}`" @click="emit('navigate')">{{ item.label }}</a>
          </a-menu-item>
        </a-menu>
      </template>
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
  cursor: pointer;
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

.app-sider-search {
  flex: none;
  padding: 10px 12px 0;

  button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--af-border);
    border-radius: 6px;
    background: var(--af-bg);
    color: var(--af-text-secondary);
    font-size: 13px;
    cursor: pointer;
    transition:
      border-color 0.2s,
      color 0.2s;

    &:hover {
      border-color: var(--af-primary);
      color: var(--af-primary);
    }
  }
}

.app-sider-search-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-align: start;
  white-space: nowrap;
}

.app-sider-search-kbd {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--af-border);
  border-radius: 4px;
  color: var(--af-text-secondary);
  font-family: inherit;
  font-size: 11px;
  line-height: 16px;
}

.app-sider-group {
  padding: 10px 16px 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--af-text-secondary);
  font-size: 12px;
  line-height: 18px;
}

.app-sider-group-line {
  margin: 6px 12px;
  height: 1px;
  background: var(--af-divider);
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

  /* 图标轨放不下文字，搜索按钮收成一颗居中的放大镜 */
  .app-sider-search {
    padding: 10px 10px 0;

    button {
      justify-content: center;
      padding: 0;
    }
  }
}
</style>
