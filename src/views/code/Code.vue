<script setup lang="ts">
import { MonacoDiffEditor, MonacoEditor } from '@/components/monaco'
import { ref, watch } from 'vue'
import { useSessionCache } from '@/utils/CacheData'
import { SwapOutlined } from '@ant-design/icons-vue'
import type { Language, Theme } from '@/components/monaco/data'
import AffixButtonGroup from '@/components/AffixButtonGroup.vue'

const sessionCache = useSessionCache('Code')

const data = ref<{
  view: 'MonacoEditor' | 'MonacoDiffEditor'
  originValue: string
  modifyValue: string
  language: Language
  theme: Theme
}>(
  sessionCache.load() || {
    view: 'MonacoEditor',
    originValue: '',
    modifyValue: '',
    language: 'kotlin',
    theme: 'vs'
  }
)

// 单编辑器写的内容就是对比的左侧，切模式不用搬文本
watch(data, (value) => sessionCache.cache(value), { deep: true })

const switchEditor = () => {
  if (data.value.view == 'MonacoEditor') {
    data.value.view = 'MonacoDiffEditor'
  } else {
    data.value.view = 'MonacoEditor'
  }
}
</script>

<template>
  <MonacoEditor
    v-if="data.view === 'MonacoEditor'"
    v-model="data.originValue"
    v-model:language="data.language"
    v-model:theme="data.theme"
    class="any-monaco-editor"
  />
  <MonacoDiffEditor
    v-else
    v-model:origin-value="data.originValue"
    v-model:modified-value="data.modifyValue"
    v-model:language="data.language"
    v-model:theme="data.theme"
    class="any-monaco-editor"
  />
  <a-row>
    <a-col :span="data.view === 'MonacoDiffEditor' ? 12 : 24">
      <AffixButtonGroup>
        <a-button type="primary" @click="switchEditor" size="small">
          <template #icon>
            <SwapOutlined />
          </template>
          {{ data.view === 'MonacoEditor' ? '文本对比' : '返回' }}
        </a-button>
      </AffixButtonGroup>
    </a-col>
  </a-row>
</template>

<style scoped></style>
