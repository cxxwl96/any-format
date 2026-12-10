<script setup lang="ts">
import { computed, ref } from 'vue'
import { QuestionCircleOutlined } from '@ant-design/icons-vue'
import ActionLink from '@/components/ActionLink.vue'

const open = ref(false)
const mod = computed(() => (/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent) ? '⌘' : 'Ctrl'))
const shortcuts = computed(() => [
  { keys: `${mod.value} + Shift + F`, desc: '查找' },
  { keys: `${mod.value} + Shift + R`, desc: '替换' },
  { keys: `${mod.value} + Shift + S`, desc: '全屏' },
  { keys: `${mod.value} + Shift + D`, desc: '列选择模式切换' }
])
</script>

<template>
  <a-tooltip title="快捷键">
    <ActionLink label="快捷键" @click="open = true">
      <QuestionCircleOutlined />
    </ActionLink>
  </a-tooltip>
  <a-modal v-model:open="open" title="编辑器快捷键" :footer="null" width="380px">
    <a-table size="small"
             row-key="keys"
             :pagination="false"
             :columns="[
               { title: '快捷键', dataIndex: 'keys' },
               { title: '功能', dataIndex: 'desc' }
             ]"
             :data-source="shortcuts"
    />
  </a-modal>
</template>