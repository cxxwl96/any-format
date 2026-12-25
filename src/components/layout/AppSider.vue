<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CaretLeftOutlined, CaretRightOutlined, SplitCellsOutlined } from '@ant-design/icons-vue'
import SiderContent from './SiderContent.vue'
import { useLocalCache } from '@/utils/CacheData'
import { useResponsive } from '@/utils/Responsive'
import type { MenuItem } from '@/router/menu'

// 抽屉宽度按手机屏定，不参与拖拽；展开宽度够放图标+文案，图标轨只留图标
const DRAWER_WIDTH = 150
const DEFAULT_WIDTH = 150
const RAIL_WIDTH = 56
const MAX_WIDTH = 360
// 拖拽档距统一取 15px：离图标轨右边界只剩 15px 才收起，从图标轨拖出也要多走 15px 才展开，
// 这段错峰让临界处不会来回抖；展开态最窄就是收起线，指针能一路贴着走不出现空转区间
const DRAG_MARGIN = 15
const COLLAPSE_AT = RAIL_WIDTH + DRAG_MARGIN
const EXPAND_AT = COLLAPSE_AT + DRAG_MARGIN
const MIN_WIDTH = COLLAPSE_AT

defineProps<{ menus: MenuItem[]; activeKey: string }>()
const open = defineModel<boolean>('open', { default: false })

const { mobile, tablet, hoverable } = useResponsive()
// 宽度和折叠态是同一份侧栏偏好，合并存在 localStorage 的 CacheData.sider 下
const siderCache = useLocalCache('sider')
const savedSider = siderCache.load() || {}
const clampWidth = (value: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value))
const savedWidth = Number(savedSider.siderWidth)
const siderWidth = ref(
  savedWidth >= MIN_WIDTH && savedWidth <= MAX_WIDTH ? savedWidth : DEFAULT_WIDTH
)
// 平板宽度一律收成图标轨；a-layout-sider 自带的 breakpoint 会在回到宽屏时反向把 collapsed 置 false，
// 用户上次手动折叠的选择会被它冲掉，所以断点自己判，只有手动点击才落缓存
const collapsed = ref<boolean>(tablet.value || savedSider.siderCollapsed === true)
const resizing = ref(false)
watch(tablet, (isTablet) => {
  collapsed.value = isTablet
})

// 悬停展开：收起态下鼠标移到侧栏上就把菜单浮到内容之上，移开收回，展开宽度不参与布局
const peek = ref(savedSider.siderPeek === true)
const peeking = ref(false)
// 只有真的收着才谈悬停；触屏的 mouseenter 是点出来的，浮层会收不回去，所以非悬停指针不给这个能力
const peekable = computed(() => peek.value && collapsed.value && hoverable.value)
// 悬停时让 a-layout-sider 按展开渲染（菜单注入的是它的 collapsed，才会出文字），
// 根元素的宽度再由 CSS 钉回图标轨，内容区就不会被推开
const siderCollapsed = computed(() => collapsed.value && !peeking.value)
// 图标轨宽和展开宽都从 JS 常量出，CSS 里不再抄一份 56/150
const siderVars = computed(() => ({
  '--sider-rail-width': `${RAIL_WIDTH}px`,
  '--sider-expanded-width': `${siderWidth.value}px`
}))
const startPeek = () => {
  if (peekable.value) {
    peeking.value = true
  }
}
const endPeek = () => {
  peeking.value = false
}

const persistSider = () =>
  siderCache.cache({
    siderWidth: siderWidth.value,
    siderCollapsed: collapsed.value,
    siderPeek: peek.value
  })
const setCollapsed = (value: boolean) => {
  collapsed.value = value
  persistSider()
}
const toggleCollapse = () => setCollapsed(!collapsed.value)
const togglePeek = () => {
  peek.value = !peek.value
  endPeek()
  // 开启即收起：菜单还展开着的话，悬停展开无从谈起
  if (peek.value) {
    collapsed.value = true
  }
  persistSider()
}

// 起拖时的宽度：贴脸拖成收起后，再点胶囊展开要回到起拖那一档，而不是停在收起线上那点宽度
let dragFromWidth = DEFAULT_WIDTH

const startResize = (e: PointerEvent) => {
  e.preventDefault()
  dragFromWidth = siderWidth.value
  resizing.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
const onResize = (e: PointerEvent) => {
  if (!resizing.value) return
  // 侧栏紧贴视口左边，指针横坐标就是目标宽度
  const target = e.clientX
  if (collapsed.value) {
    if (target >= EXPAND_AT) {
      siderWidth.value = clampWidth(target)
      setCollapsed(false)
    }
    return
  }
  if (target < COLLAPSE_AT) {
    siderWidth.value = dragFromWidth
    setCollapsed(true)
    return
  }
  siderWidth.value = clampWidth(target)
}
const stopResize = () => {
  if (!resizing.value) return
  resizing.value = false
  persistSider()
}
// 回到平板/桌面宽度时抽屉已经卸载，但 open 会留在 true，下次转回手机会白闪出抽屉
watch(mobile, (isMobile) => {
  if (!isMobile) {
    open.value = false
  }
  // 切到手机宽度侧栏整个换成抽屉，浮层状态不能留到下次挂载
  endPeek()
})
</script>

<template>
  <a-drawer
    v-if="mobile"
    v-model:open="open"
    placement="left"
    :width="DRAWER_WIDTH"
    :closable="false"
    root-class-name="app-sider-drawer"
  >
    <SiderContent
      :menus="menus"
      :active-key="activeKey"
      :collapsed="false"
      @navigate="open = false"
    />
  </a-drawer>
  <a-layout-sider
    v-else
    class="app-sider"
    :class="{ 'is-resizing': resizing, 'is-peeking': peeking }"
    :style="siderVars"
    theme="light"
    collapsible
    :trigger="null"
    :collapsed="siderCollapsed"
    :width="siderWidth"
    :collapsed-width="RAIL_WIDTH"
    @mouseenter="startPeek"
    @mouseleave="endPeek"
    @click="endPeek"
  >
    <SiderContent :menus="menus" :active-key="activeKey" :collapsed="siderCollapsed" />
    <a-tooltip :title="collapsed ? '展开菜单' : '收起菜单'" placement="right">
      <button
        type="button"
        class="app-sider-fold"
        :aria-label="collapsed ? '展开菜单' : '收起菜单'"
        @click="toggleCollapse"
      >
        <CaretRightOutlined v-if="collapsed" />
        <CaretLeftOutlined v-else />
      </button>
    </a-tooltip>
    <a-tooltip :title="peek ? '关闭悬停展开菜单' : '开启悬停展开菜单'" placement="right">
      <button
        v-if="hoverable"
        type="button"
        class="app-sider-fold app-sider-peek"
        :class="{ 'is-on': peek }"
        :aria-pressed="peek"
        :aria-label="peek ? '关闭悬停展开菜单' : '开启悬停展开菜单'"
        :title="peek ? '已开启：鼠标移到菜单上自动展开' : '鼠标移到菜单上自动展开'"
        @click="togglePeek"
      >
        <SplitCellsOutlined />
      </button>
    </a-tooltip>
    <!-- 分隔线本身就是拖拽热区，收起态也能拖回来；平板宽度是断点强制收的，不给拖回宽侧 -->
    <span
      v-if="!tablet"
      class="app-sider-resizer"
      aria-hidden="true"
      @pointerdown="startResize"
      @pointermove="onResize"
      @pointerup="stopResize"
      @pointercancel="stopResize"
    />
  </a-layout-sider>
</template>

<style scoped lang="scss">
.app-sider {
  position: sticky;
  top: 0;
  align-self: flex-start;
  height: 100vh;
  z-index: 20;
  background: var(--af-fill-weak);
  border-inline-end: 1px solid var(--af-divider);

  :deep(.ant-layout-sider-children) {
    display: flex;
    flex-direction: column;
  }
}

/* ant 给 sider 上了 all 过渡，拖拽时宽度会跟不上指针 */
.app-sider.is-resizing {
  transition: none;
  cursor: col-resize;
}

/* 悬停展开：菜单浮到内容之上，不推开布局。a-layout-sider 按展开态把
   width/min-width/max-width/flex 全写成行内样式，四个都要钉回图标轨，
   只压 width 会被 min-width 撑回去；children 容器本身没有行内宽度，
   浮层要多宽得自己声明，根元素只有图标轨的盒子所以背景、边框、阴影都得重画 */
.app-sider.is-peeking {
  width: var(--sider-rail-width) !important;
  min-width: var(--sider-rail-width) !important;
  max-width: var(--sider-rail-width) !important;
  flex: 0 0 var(--sider-rail-width) !important;

  :deep(.ant-layout-sider-children) {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--sider-expanded-width);
    background: var(--af-fill-weak);
    border-inline-end: 1px solid var(--af-divider);
    box-shadow: 4px 0 12px var(--af-shadow);
  }

  /* 拖拽热区压在浮层底下，悬停期间先收起来 */
  .app-sider-resizer {
    display: none;
  }
}

/* 收起按钮骑在右侧分隔线上，鼠标进侧栏才现身 */
.app-sider-fold {
  position: absolute;
  top: 72px;
  inset-inline-end: -6px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 10px;
  height: 40px;
  padding: 0;
  border: 1px solid var(--af-border);
  border-radius: 9px;
  background: var(--af-surface);
  color: var(--af-text-secondary);
  font-size: 11px;
  cursor: pointer;
  opacity: 0;
  transition:
    opacity 0.2s,
    color 0.2s;

  &:hover {
    color: var(--af-primary);
  }
}

.app-sider:hover .app-sider-fold,
.app-sider-fold:focus-visible {
  opacity: 1;
}

/* 悬停展开开关：骑在同一根分隔线上，排在收起按钮下面；开着的时候常显并染成开关选中色 */
.app-sider-peek {
  top: 124px;
  font-size: 10px;

  &.is-on {
    opacity: 1;
    background: var(--af-toggle-on-bg);
    color: var(--af-toggle-on-text);
  }
}

/* 触屏没有 hover，按钮得常显，否则平板宽度下再也展不开 */
@media (hover: none) {
  .app-sider-fold {
    opacity: 1;
  }
}

.app-sider-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  inset-inline-end: -3px;
  z-index: 1;
  width: 7px;
  cursor: col-resize;
  /* 触屏上手指横向移动会被当成页面滚动 */
  touch-action: none;
}
</style>

<style lang="scss">
/* 抽屉通过 teleport 挂到 body 上，作用域样式盖不到，只能按 rootClassName 全局写 */
.app-sider-drawer {
  .ant-drawer-body {
    display: flex;
    flex-direction: column;
    padding: 0;
    background: var(--af-fill-weak);
  }
}
</style>
