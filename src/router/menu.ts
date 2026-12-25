import type { Component } from 'vue'

export interface MenuItem {
  label: string
  key: string
  component: any
  icon?: Component | string
  hideHeader?: boolean
  hideFooter?: boolean
  hide?: boolean
  fullContent?: boolean
}

const menus: MenuItem[] = [
  {
    label: 'Formatter',
    key: 'Formatter',
    icon: 'fluent-mdl2:format-painter',
    component: () => import('@/views/formatter/Formatter.vue')
  },
  {
    label: 'Editor',
    key: 'Editor',
    icon: 'tabler:edit',
    component: () => import('@/views/editor/Editor.vue')
  },
  {
    label: 'Comparator',
    key: 'Comparator',
    icon: 'ix:compare',
    component: () => import('@/views/comparator/Comparator.vue')
  },
  {
    label: '简/繁',
    key: 'OpenCC',
    icon: 'material-symbols:translate',
    component: () => import('@/views/opencc/OpenCCTransfer.vue')
  },
  {
    label: 'QRCode',
    key: 'QRCode',
    icon: 'tabler:qrcode',
    component: () => import('@/views/qrcode/QrCode.vue')
  },
  {
    label: 'Encoder',
    key: 'Encoder',
    icon: 'material-symbols:security',
    component: () => import('@/views/encode/Encoder.vue')
  },
  {
    label: 'RegExp',
    key: 'RegExp',
    icon: 'bi:regex',
    component: () => import('@/views/regexp/RegExp.vue')
  },
  {
    label: 'Cron',
    key: 'Cron',
    icon: 'tabler:clock',
    component: () => import('@/views/cron/Cron.vue')
  },
  {
    label: 'Excalidraw',
    key: 'Excalidraw',
    icon: 'ant-design:highlight-twotone',
    component: () => import('@/views/excalidraw/Excalidraw.vue'),
    hideHeader: true,
    hideFooter: true,
    fullContent: true
  }
]

export { menus }
