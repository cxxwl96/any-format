<script setup lang="ts">
import { MonacoDiffEditor } from '@/components/monaco'
import { ref } from 'vue'
import { useClipboard } from '@/utils/Clipboard'
import { useSession } from '@/utils/CacheData'
import ActionLink from '@/components/ActionLink.vue'

const originSessionCache = useSession('TextComparator', 'origin')
const modifySessionCache = useSession('TextComparator', 'modify')

const data = ref({
  originValue: originSessionCache.load() || '',
  modifiedValue: modifySessionCache.load() || ''
})
</script>

<template>
  <MonacoDiffEditor v-model:origin-value="data.originValue"
                    v-model:modified-value="data.modifiedValue"
                    @originChange="originSessionCache.cache(data.originValue)"
                    @modifiedChange="modifySessionCache.cache(data.modifiedValue)"
                    class="any-monaco-editor"
  >
    <template #title>
      <div class="tip-font">
        Tip：<ActionLink @click="useClipboard().pasteTextTo(val => data.originValue = val)">粘贴左边</ActionLink>，<ActionLink
        @click="useClipboard().pasteTextTo(val => data.modifiedValue = val)">粘贴右边</ActionLink>
      </div>
    </template>
  </MonacoDiffEditor>
</template>

<style scoped></style>