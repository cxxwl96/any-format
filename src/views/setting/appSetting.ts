import { computed, reactive, ref, watch } from 'vue'
import { theme } from 'ant-design-vue'
import { useLocal } from '@/utils/CacheData'

export type ThemeMode = 'system' | 'light' | 'dark'

export interface AppSetting {
  theme: ThemeMode
}

const settingCache = useLocal('app', 'setting')

export const appSetting = reactive<AppSetting>({ theme: 'system', ...settingCache.load() })
watch(appSetting, (value) => settingCache.cache({ ...value }))

// 选“跟随系统”时，系统偏好改了要立刻生效，不能只在设置变化时算
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)')
const systemDark = ref(darkMedia.matches)
darkMedia.addEventListener('change', (e) => {
  systemDark.value = e.matches
})

/** 当前究竟是浅色还是深色 */
export const isDark = computed(() => appSetting.theme === 'dark' || (appSetting.theme === 'system' && systemDark.value))

// ant 组件靠 CSS-in-JS 算法换肤，自有样式靠 data-theme + CSS 变量，两条路都要接上
export const antTheme = computed(() => ({ algorithm: isDark.value ? theme.darkAlgorithm : theme.defaultAlgorithm }))

watch(
  isDark,
  (dark) => {
    const root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    // 滚动条、表单自动填充等原生绘制部分跟着明暗走
    root.style.colorScheme = dark ? 'dark' : 'light'
  },
  { immediate: true }
)
