<script setup lang="ts">
import { SettingOutlined } from '@ant-design/icons-vue'
import { type Ref, ref, toRaw, unref, watch } from 'vue'
import useFormat from './Format'
import LogFormatSetting from '@/views/log/LogFormatSetting.vue'
import { useSessionCache } from '@/utils/CacheData'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { message } from 'ant-design-vue'

const sessionCacheOrigin = useSessionCache('LogFormat_Origin')
const sessionCacheModified = useSessionCache('LogFormat_Modified')
const sessionCacheShowDiff = useSessionCache('LogFormat_ShowDiff')

const settingRef = ref()
const showSetting = ref<boolean>(false)
const showDiff = ref<boolean>(sessionCacheShowDiff.load() || false)
const originValue = ref<string>(sessionCacheOrigin.load() || '')
const modifiedValue = ref<string>(sessionCacheModified.load() || '')

watch(() => showDiff.value, (value) => sessionCacheShowDiff.cache(value))

// 双击格式化
function originDblClickHandler(value: string) {
  dblClickHandler(value, originValue)
}

function modifiedDblClickHandler(value: string) {
  dblClickHandler(value, modifiedValue)
}

function dblClickHandler(value: string, target: Ref<string>) {
  const config = settingRef.value?.getConfig?.()
  if (!config) {
    message.warn('格式化配置尚未就绪，请稍后重试')
    return
  }
  const format = useFormat({ ...toRaw(config) }).anyFormat(unref(value))
  if (format !== value) {
    target.value = format
  }
}
</script>

<template>
  <MonacoEditor :mode="showDiff ? 'diff' : 'editor'"
                @update:mode="(value) => (showDiff = value === 'diff')"
                v-model="originValue"
                v-model:modified-value="modifiedValue"
                @dblClick="originDblClickHandler"
                @modifiedDblClick="modifiedDblClickHandler"
                @change="sessionCacheOrigin.cache"
                @modifiedChange="sessionCacheModified.cache"
                :language="usedLang('kotlin')"
                class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">Tip：双击格式化</div>
    </template>
  </MonacoEditor>
  <AffixButtonGroup>
    <a-button type="ghost" @click="showSetting=true" size="small">
      <template #icon>
        <SettingOutlined />
      </template>
      设置
    </a-button>
  </AffixButtonGroup>
  <LogFormatSetting ref="settingRef" v-model:show="showSetting" />
</template>

<style scoped></style>