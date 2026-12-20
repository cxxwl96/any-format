import type { Ref } from "vue"
import { reactive, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { Language, Mode } from '@/components/monaco/data'

const Storage = {
  Local: localStorage,
  Session: sessionStorage,
}
type StorageMode = keyof typeof Storage

const commonCache = (mode: StorageMode, key: string, subKey?: string) => {
  const storage = Storage[mode]
  const read = () => {
    if (!subKey) {
      return storage.getItem(key)
    }
    try {
      return JSON.parse(storage.getItem(key) || '{}')
    } catch (e) {
      // 缓存内容损坏时丢弃，避免读取处直接抛错导致页面白屏
      storage.removeItem(key)
      return {}
    }
  }
  const write = (value: { [subKey: string]: any } | any) => {
    try {
      storage.setItem(key, JSON.stringify(value))
    } catch (e) {
      // 超出配额或隐私模式下不可写时只放弃缓存，不打断当前操作
      message.warning('内容过大或存储不可用，本次结果未能缓存')
    }
  }
  return {
    cache: (value: any) => {
      if (typeof value === 'boolean' || value || value === '') {
        if (subKey) {
          const data = read()
          data[subKey] = value
          write(data)
        } else {
          write(value)
        }
      }
    },
    load: (model?: Ref<any>): any => {
      let value: any
      if (subKey) {
        const readValue = read()[subKey]
        value = typeof readValue === 'boolean' ? readValue : readValue || null
      } else {
        value = read()
      }
      if (model) {
        model.value = value
      }
      return value
    },
    clear: () => {
      if (!subKey) {
        storage.removeItem(key)
        return
      }
      const data = read()
      delete data[subKey]
      write(data)
    }
  }
}

export const useSession = (key: string, subKey?: string) => {
  return commonCache('Session', key, subKey);
}

export const useLocal = (key: string, subKey?: string) => {
  return commonCache('Local', key, subKey);
}

export const useSessionCache = (subKey: string) => {
  return commonCache('Session', 'CacheData', subKey);
}

export const useLocalCache = (subKey: string) => {
  return commonCache('Local', 'CacheData', subKey);
}

// 页面编辑器数据的统一缓存格式：视图模式、语言、三栏内容；左右栏内容仅 diff/merge 视图需要，页面私有字段用 & EditCacheData 追加
export type EditCacheData = {
  mode: Mode
  language: Language
  value: string
  modifiedValue?: string
  mergedValue?: string
}

/**
 * 页面数据统一缓存入口：载入时用 defaults 兜底，任何字段变化自动回写 sessionStorage
 *
 * 泛型显式传入数据类型（EditCacheData & 页面私有字段），defaults 字面量才有正确的上下文类型，
 * mode 不会被推导成字面量导致 v-model 写回报错
 *
 * @param page 缓存键，一个页面一个键
 * @param defaults 字段默认值，页面私有字段也放这里
 */
export const useEditCache = <T extends EditCacheData & Record<string, any>>(page: string, defaults: T): T => {
  const saved = useSessionCache(page).load()
  const data = reactive({ ...defaults, ...saved }) as T
  watch(data, (value) => useSessionCache(page).cache(value), { deep: true })
  return data
}