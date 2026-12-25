import { type AsyncComponentLoader, defineAsyncComponent } from 'vue'
import AsyncLoading from './AsyncLoading.vue'

// 项目里动态加载的视图一律从这里出，未加载出来时统一用 AsyncLoading 占位。
// defineAsyncComponent 的 loadingComponent 不收 props，所以文案与占位高度都写在 AsyncLoading 自己身上
export const defineAsyncView = (loader: AsyncComponentLoader) =>
  defineAsyncComponent({ loader, loadingComponent: AsyncLoading })
