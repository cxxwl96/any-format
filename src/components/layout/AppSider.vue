<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CaretLeftOutlined, CaretRightOutlined, SplitCellsOutlined } from '@ant-design/icons-vue'
import SiderContent from './SiderContent.vue'
import { useLocalCache } from '@/utils/CacheData'
import { useResponsive } from '@/utils/Responsive'
import type { MenuItem } from '@/router/menu'

// 抽屉宽度按手机屏定，不参与拖拽；展开宽度够放图标+文案，图标轨只留图标
const DRAWER_WIDTH = 160
const DEFAULT_WIDTH = 160
const RAIL_WIDTH = 56
const MAX_WIDTH = 360
// 拖拽档距统一取 15px：离图标轨右边界只剩 15px 才收起，从图标轨拖出也要多走 15px 才展开，
// 这段错峰让临界处不会来回抖；展开态最窄就是收起线，指针能一路贴着走不出现空转区间
const DRAG_MARGIN = 15
const COLLAPSE_AT = RAIL_WIDTH + DRAG_MARGIN
const EXPAND_AT = COLLAPSE_AT + DRAG_MARGIN
const MIN_WIDTH = COLLAPSE_AT
// 悬停展开浮层的动画档距，跟 ant 给 sider 根上的 all .2s 同档，改一处 CSS 要同步这里
const PEEK_MOTION_MS = 200

defineProps<{ menus: MenuItem[]; activeKey: string }>()
const open = defineModel<boolean>('open', { default: false })
// 搜索面板挂在 App 上，抽屉和常规侧栏两条路径都要能把请求递出去
const emit = defineEmits<{ search: [] }>()
// 抽屉里点搜索要先关抽屉再开面板（多语句内联写法会被模板解析器拒掉，只能收成方法）
const onDrawerSearch = () => {
  open.value = false
  emit('search')
}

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
// 悬停中：决定菜单展开态和浮层的目标宽度
const peeking = ref(false)
// 浮层还挂着：离开后要多留一个动画时长，否则类一撤浮层就掉回常规流，宽度瞬间变窄
const peekShown = ref(false)
let peekTimer: ReturnType<typeof setTimeout> | undefined
// 只有真的收着才谈悬停；触屏的 mouseenter 是点出来的，浮层会收不回去，所以非悬停指针不给这个能力
const peekable = computed(() => peek.value && collapsed.value && hoverable.value)
// 悬停时让 a-layout-sider 按展开渲染（菜单注入的是它的 collapsed，才会出文字），
// 根元素的宽度再由 CSS 钉回图标轨，内容区就不会被推开
const siderCollapsed = computed(() => collapsed.value && !peeking.value)
// 图标轨宽和浮层目标宽都从 JS 常量出，CSS 里不抄具体数值
const siderVars = computed(() => ({
  '--sider-rail-width': `${RAIL_WIDTH}px`,
  // 浮层目标宽度：悬停中撑到展开宽，离开收回图标轨，中间由 CSS 过渡
  '--sider-peek-width': `${peeking.value ? siderWidth.value : RAIL_WIDTH}px`
}))
const clearPeekTimer = () => {
  if (peekTimer !== undefined) {
    clearTimeout(peekTimer)
    peekTimer = undefined
  }
}
const startPeek = () => {
  if (!peekable.value || peeking.value) return
  clearPeekTimer()
  peeking.value = true
  peekShown.value = true
}
// 胶囊按钮有一半探到内容区，鼠标从右边过来先落在按钮上；这时候展开浮层会把按钮推到指针外，
// 落空又触发收回，来回抖到根本点不着。指针压在胶囊上时不展开，挪进菜单再展开
const onSiderHover = (e: MouseEvent) => {
  const hit = document.elementFromPoint(e.clientX, e.clientY)
  if (hit?.closest('.app-sider-fold')) return
  startPeek()
}
const endPeek = () => {
  peeking.value = false
  clearPeekTimer()
  peekTimer = setTimeout(() => {
    peekShown.value = false
  }, PEEK_MOTION_MS)
}
// 不做动画地撤掉浮层：手动展开、关开关、换断点都得立刻交回常规流
const dropPeek = () => {
  peeking.value = false
  clearPeekTimer()
  peekShown.value = false
}

const persistSider = () =>
  siderCache.cache({
    siderWidth: siderWidth.value,
    siderCollapsed: collapsed.value,
    siderPeek: peek.value
  })
const setCollapsed = (value: boolean) => {
  collapsed.value = value
  // 手动展开就是把浮层变成真的展开态，浮层得立刻撤，否则根元素还被钉在图标轨上
  if (!value) {
    dropPeek()
  }
  persistSider()
}
const toggleCollapse = () => setCollapsed(!collapsed.value)
const togglePeek = () => {
  peek.value = !peek.value
  dropPeek()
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
  dropPeek()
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
      @search="onDrawerSearch"
    />
  </a-drawer>
  <a-layout-sider
    v-else
    class="app-sider"
    :class="{ 'is-resizing': resizing, 'is-peeking': peekShown }"
    :style="siderVars"
    theme="light"
    collapsible
    :trigger="null"
    :collapsed="siderCollapsed"
    :width="siderWidth"
    :collapsed-width="RAIL_WIDTH"
    @mouseenter="onSiderHover"
    @mousemove="onSiderHover"
    @mouseleave="endPeek"
    @click="endPeek"
  >
    <SiderContent
      :menus="menus"
      :active-key="activeKey"
      :collapsed="siderCollapsed"
      @search="emit('search')"
    />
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
    /* 常规流里跟着根元素走；显式写成百分比是为了让浮层进出有可插值的起点（auto 只能跳变），
       过渡挂在这条而不是浮层那条，收起方向才有动画 */
    width: 100%;
    transition: width 0.2s;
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
   浮层要多宽得自己声明（--sider-peek-width 由 JS 给，从左往右推），
   根元素只有图标轨的盒子所以背景、边框、阴影都得重画 */
.app-sider.is-peeking {
  width: var(--sider-rail-width) !important;
  min-width: var(--sider-rail-width) !important;
  max-width: var(--sider-rail-width) !important;
  flex: 0 0 var(--sider-rail-width) !important;

  :deep(.ant-layout-sider-children) {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: var(--sider-peek-width);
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
