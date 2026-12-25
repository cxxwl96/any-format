import { readonly, ref, type Ref } from 'vue'

// 断点取 antd 的响应式栅格值（layout/Sider.js 的 dimensionMaxMap）：<576 手机，<992 平板。
// 不用 a-layout-sider 自带的 breakpoint：它会在回到宽屏时反过来抛 collapsed=false，
// 把手动折叠的偏好冲掉，所以断点自己判。
const bind = (media: string): Readonly<Ref<boolean>> => {
  const query = window.matchMedia(media)
  const matches = ref(query.matches)
  query.addEventListener('change', (event) => {
    matches.value = event.matches
  })
  return readonly(matches)
}
const mobile = bind('(max-width: 575.98px)')
const tablet = bind('(max-width: 991.98px)')
// 指针能不能稳定 hover：触屏上 mouseenter 是点出来的，靠 hover 触发的交互（侧栏悬停展开）在这种设备上会卡住不收回
const hoverable = bind('(hover: hover)')

/**
 * 视口断点：模块级单例，页头汉堡、侧栏抽屉形态和双栏堆叠共用一份状态。
 *
 * - mobile：手机，侧栏改为抽屉，双栏纵向堆叠
 * - tablet：平板，侧栏收成图标轨，双栏保持并排
 * - hoverable：有鼠标等可持续悬停的指针，不是宽度断点
 */
export const useResponsive = () => ({ mobile, tablet, hoverable })

// 手机抽屉的开关：页头汉堡和对比页导航栏都要能拉开它，跨组件共享只能放模块级
export const siderDrawerOpen = ref(false)
