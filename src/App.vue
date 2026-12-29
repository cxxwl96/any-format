<script setup lang="ts">
import { computed, type Component, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { menus } from '@/router/menu'
import type { MenuItem } from '@/router/menu'
import { useLocal, useLocalCache, useSessionCache } from '@/utils/CacheData'
import { siderDrawerOpen, useResponsive } from '@/utils/Responsive'
import AppSider from '@/components/layout/AppSider.vue'
import SiderTrigger from '@/components/layout/SiderTrigger.vue'
import CommandPalette from '@/components/layout/CommandPalette.vue'
import { defineAsyncView } from '@/components/AsyncView'
import PackageJson from '../package.json'
import { getEnv } from '@/data/env'
import { antTheme } from '@/views/setting/appSetting'

const activeMenu = ref<MenuItem>(menus[0])
const activeComponent = shallowRef<Component>()
const componentRef = ref()
const { mobile } = useResponsive()
const paletteOpen = ref(false)

// 最近使用存够面板取用的量即可，多留几条是为了以后调整面板展示条数不用重新积累
const MAX_RECENT_TOOLS = 8
const recentCache = useLocalCache('recentTools')
const savedRecent = recentCache.load()
const recentKeys = ref<string[]>(Array.isArray(savedRecent) ? savedRecent : [])
const recentMenus = computed(() =>
  recentKeys.value
    .map((key) => menus.find((menu) => menu.key === key))
    .filter((menu): menu is MenuItem => !!menu)
)
const recordRecent = (key: string) => {
  const next = [key, ...recentKeys.value.filter((item) => item !== key)].slice(0, MAX_RECENT_TOOLS)
  if (next.join('|') === recentKeys.value.join('|')) return
  recentKeys.value = next
  recentCache.cache(next)
}

/**
 * 更新激活菜单
 */
const updateActiveMenu = () => {
  const currentPath = window.location.hash?.slice(2) || menus[0].key
  const matched = menus.find((menu) => menu.key.toLowerCase() === currentPath.toLowerCase())
  activeMenu.value = matched || {
    label: 'NotFound',
    key: 'NotFound',
    component: () => import('@/components/pages/NotFound.vue')
  }
  if (matched) {
    recordRecent(matched.key)
  }
  activeComponent.value = defineAsyncView(() => {
    return activeMenu.value.component().catch(() => {
      return { template: '<div>加载组件失败</div>' }
    })
  })
  // 设置标题
  document.title = `${activeMenu.value.label} - ${getEnv('VITE_APP_NAME')}`
}
window.addEventListener('hashchange', () => updateActiveMenu())
updateActiveMenu()

// ⌘K / Ctrl+K 唤起工具面板。它确实在 shortcuts.ts 的浏览器占用表里（聚焦地址栏），
// 但和已占用的 ⌘S 一样属于页面可拦截的一档；绑在 window 上而不是编辑器容器里，全站都生效
const onGlobalKeydown = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    paletteOpen.value = !paletteOpen.value
  }
}

/**
 * 标签被激活时执行组件初始化方法
 */
const handleVisibilitychange = async () => {
  if (document.visibilityState === 'visible') {
    componentRef.value?.init?.()
  }
}
document.addEventListener('visibilitychange', handleVisibilitychange)

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
  // 系统更新
  const localCache = useLocal('app', 'version')
  if (localCache.load() !== PackageJson.version) {
    useSessionCache('').clear()
    useLocalCache('').clear()
    localCache.cache(PackageJson.version)
    window.location.reload()
  }
})
onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>

<template>
  <a-config-provider :theme="antTheme">
    <a-layout class="app-layout">
      <AppSider
        v-model:open="siderDrawerOpen"
        :menus="menus"
        :active-key="activeMenu.key"
        @search="paletteOpen = true"
      />
      <a-layout class="app-main">
        <a-layout-header class="app-header un-select" v-if="!activeMenu.hideHeader">
          <SiderTrigger v-if="mobile" class="app-header-trigger" @click="siderDrawerOpen = true" />
          <div class="app-header-title glitch text-3D neon">{{ activeMenu.label }}</div>
          <div class="app-header-bottom-border-line" />
        </a-layout-header>
        <!-- 无页头的页面（如画板）没有地方放汉堡，只能浮在内容角上 -->
        <SiderTrigger
          v-else-if="mobile"
          class="app-float-trigger un-select"
          @click="siderDrawerOpen = true"
        />
        <a-layout-content
          :class="{ 'app-content': true, 'app-content-padding': !activeMenu.fullContent }"
        >
          <component ref="componentRef" :is="activeComponent" />
        </a-layout-content>
        <a-layout-footer class="app-footer un-select" v-if="!activeMenu.hideFooter">
          <p>
            CopyRight &copy; 2023 - {{ new Date().getFullYear() }} By cxxwl96 All Rights Reserved.
            黔ICP备2023015771号
          </p>
          <p>PowerBy cxxwl96@sina.com</p>
        </a-layout-footer>
      </a-layout>
    </a-layout>
    <CommandPalette v-model:open="paletteOpen" :menus="menus" :recent="recentMenus" />
    <a-back-top />
  </a-config-provider>
</template>

<style scoped lang="scss">
body {
  background-color: var(--af-bg);
  color: var(--af-text);
}

/* 侧栏与内容共页，layout 自己那套 colorBgLayout 会比 --af-bg 更灰，交回自有令牌 */
.app-layout {
  min-height: 100vh;
  background: var(--af-bg);
}
.app-main {
  background-color: var(--af-bg);
}

.app-header {
  /* 页头钉住：长页面滚下去也随时知道自己在哪个工具，且汉堡不会跟着滚走 */
  position: sticky;
  top: 0;
  z-index: 19;
  background-color: var(--af-bg);
  padding: unset;
  height: unset;
  /* 标题的 glitch 每 2s 把盒子里推 2px、再左跳 3px，而标题盒正好铺满内容区宽，
     于是文档多出 1~2px 横向溢出。用 clip 而不是 hidden：hidden 会把 overflow-y 一起变成 auto，
     标题下方那条装饰线（bottom:-1px + box-shadow）就被裁掉了 */
  overflow-x: clip;
}

/* 汉堡绝对定位在页头里，不进常规流：标题下方那条装饰线靠兄弟节点撑满整行，
   页头改成 flex 会把它挤到标题右边、线也就断了 */
.app-header-trigger {
  position: absolute;
  left: 8px;
  top: 50%;
  transform: translateY(-50%);
  /* 标题的 3D 字效果带 transform，自己也成了定位元素，盒子铺满整行会压在汉堡上面把点击吃掉，
     实测按钮中心 elementFromPoint 命中的是标题，必须抬一层 */
  z-index: 1;
}
.app-float-trigger {
  position: fixed;
  top: 12px;
  inset-inline-end: 12px;
  z-index: 20;
  background: var(--af-surface);
  border: 1px solid var(--af-border);
}

.app-header > .app-header-title {
  font-family: 'Arial Black', 'sans-serif';
  line-height: 55px;
  font-size: 1.5rem;
  font-weight: bold;
  color: var(--af-title);
  padding: 0 20px;
}
.app-header > .app-header-bottom-border-line {
  position: relative;
}
.app-header > .app-header-bottom-border-line::before,
.app-header > .app-header-bottom-border-line::after {
  content: '';
  position: absolute;
  left: 0;
  bottom: -1px;
  width: 100%;
  height: 1px;
  background-color: #4a5568;
}
.app-header > .app-header-bottom-border-line::after {
  box-shadow: 0 2px 0 #4a5568;
  transform: translateY(1px);
}
.app-content {
  font-size: 14px;
  font-family: sans-serif;
  line-height: 1.15;
}
.app-content-padding {
  padding: 10px 20px;
}
.app-footer {
  padding: 24px;
  margin-top: 24px;
  background: transparent;
  border-top: 1px solid var(--af-divider);
  color: var(--af-text-secondary);
  font-size: 0.8rem;
  text-align: center;
}

/* 手机宽度（同 utils/Responsive.ts 的 mobile 断点）：页头压扁、留白收紧，把高度让给内容 */
@media (max-width: 575.98px) {
  .app-header > .app-header-title {
    line-height: 44px;
    font-size: 1.25rem;
    padding: 0 12px 0 48px;
  }
  .app-content-padding {
    padding: 8px 12px;
  }
  .app-footer {
    padding: 16px 12px;
    margin-top: 16px;
  }
}
</style>
