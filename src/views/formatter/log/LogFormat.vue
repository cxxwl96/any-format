<script setup lang="ts">
import { SettingOutlined } from '@ant-design/icons-vue'
import { ref, toRaw } from 'vue'
import useFormat from './Format.ts'
import LogFormatSetting from '@/views/formatter/log/LogFormatSetting.vue'
import { useEditCache, type EditCacheData } from '@/utils/CacheData.ts'
import { MonacoEditor } from '@/components/monaco'
import { usedLang } from '@/components/monaco/data.ts'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'
import { message } from 'ant-design-vue'

const data = useEditCache<EditCacheData>('LogFormat', {
  mode: 'edit',
  language: usedLang('kotlin'),
  value: '',
  modifiedValue: '',
  mergedValue: ''
})

const settingRef = ref()
const showSetting = ref<boolean>(false)

// 双击格式化：field 是栏目字段名，格式化结果写回对应栏
function dblClickHandler(value: string, field: 'value' | 'modifiedValue' | 'mergedValue') {
  const config = settingRef.value?.getConfig?.()
  if (!config) {
    message.warn('格式化配置尚未就绪，请稍后重试')
    return
  }
  const format = useFormat({ ...toRaw(config) }).anyFormat(value)
  if (format !== value) {
    data[field] = format
  }
}
</script>

<template>
  <MonacoEditor
    :modes="['edit', 'diff']"
    v-model:mode="data.mode"
    v-model="data.value"
    v-model:modified-value="data.modifiedValue"
    v-model:merged-value="data.mergedValue"
    v-model:language="data.language"
    @dblClick="(value) => dblClickHandler(value, 'value')"
    @modifiedDblClick="(value) => dblClickHandler(value, 'modifiedValue')"
    @mergedDblClick="(value) => dblClickHandler(value, 'mergedValue')"
    class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">Tip：双击编辑器格式化</div>
    </template>
  </MonacoEditor>
  <AffixButtonGroup>
    <a-button type="ghost" @click="showSetting = true" size="small">
      <template #icon>
        <SettingOutlined />
      </template>
      设置
    </a-button>
  </AffixButtonGroup>
  <LogFormatSetting ref="settingRef" v-model:show="showSetting" />
</template>

<style scoped></style>