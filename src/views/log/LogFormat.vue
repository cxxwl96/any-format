<script setup lang="ts">
import { SettingOutlined, SwapOutlined } from '@ant-design/icons-vue'
import { type Ref, ref, toRaw, unref, watch } from 'vue'
import useFormat from './Format'
import LogFormatSetting from '@/views/log/LogFormatSetting.vue'
import { useSessionCache } from '@/utils/CacheData'
import { MonacoDiffEditor, MonacoEditor } from '@/components/monaco'
import { useClipboard } from '@/utils/Clipboard'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { StrUtil } from '@/utils/StrUtil'
import { message } from 'ant-design-vue'
import ActionLink from '@/components/ActionLink.vue'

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
  <MonacoEditor v-if="!showDiff"
                v-model="originValue"
                @dblClick="originDblClickHandler"
                @change="sessionCacheOrigin.cache"
                class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">
        Tip：
        <ActionLink @click="useClipboard().pasteTextTo(val => originValue = val)">粘贴文本</ActionLink>
        ，双击格式化
      </div>
    </template>
  </MonacoEditor>
  <MonacoDiffEditor v-else
                    v-model:origin-value="originValue"
                    v-model:modified-value="modifiedValue"
                    @originChange="sessionCacheOrigin.cache"
                    @modifiedChange="sessionCacheModified.cache"
                    @originDblClick="originDblClickHandler"
                    @modifiedDblClick="modifiedDblClickHandler"
                    class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">
        Tip：
        <ActionLink @click="useClipboard().pasteTextTo(val => originValue = val)">粘贴左边</ActionLink>
        ，双击格式化；
        <ActionLink
          @click="useClipboard().pasteTextTo(val => modifiedValue = val)">粘贴右边
        </ActionLink>
        ，双击格式化。
      </div>
    </template>
  </MonacoDiffEditor>
  <AffixButtonGroup>
    <a-button type="ghost" @click="showSetting=true" size="small">
      <template #icon>
        <SettingOutlined />
      </template>
      设置
    </a-button>
    <a-divider type="vertical" />
    <a-button v-if="!showDiff" @click="originValue = StrUtil.compress(originValue, 'start')" size="small">文本压缩
    </a-button>
    <a-button type="primary" @click="showDiff=!showDiff" size="small">
      <template #icon>
        <SwapOutlined />
      </template>
      {{ showDiff ? '返回' : '文本对比' }}
    </a-button>
  </AffixButtonGroup>
  <LogFormatSetting ref="settingRef" v-model:show="showSetting" />
</template>

<style scoped></style>