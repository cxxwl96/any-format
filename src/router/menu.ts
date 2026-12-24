import type { MenuItem } from '@/components/DragableMenu'
import { getEnv } from '@/data/env'

const isDev = getEnv('DEV')

const menus: MenuItem[] = [
  {
    label: 'LogFormat',
    key: 'LogFormat',
    component: () => import('@/views/log/LogFormat.vue'),
  },
  {
    label: 'JSON',
    key: 'JSON',
    component: () => import('@/views/json/JsonFormat.vue'),
  },
  {
    label: 'XML',
    key: 'XML',
    component: () => import('@/views/xml/XmlFormat.vue'),
  },
  {
    label: 'Editor',
    key: 'Editor',
    component: () => import('@/views/editor/Editor.vue')
  },
  {
    label: 'Comparator',
    key: 'Comparator',
    component: () => import('@/views/comparator/Comparator.vue'),
    hide: !isDev
  },
  {
    label: '简/繁',
    key: 'OpenCC',
    component: () => import('@/views/opencc/OpenCCTransfer.vue'),
  },
  {
    label: 'QRCode',
    key: 'QRCode',
    component: () => import('@/views/qrcode/QrCode.vue')
  },
  {
    label: 'Encoder',
    key: 'Encoder',
    component: () => import('@/views/encode/Encoder.vue')
  },
  {
    label: 'RegExp',
    key: 'RegExp',
    component: () => import('@/views/regexp/RegExp.vue')
  },
  {
    label: 'Cron',
    key: 'Cron',
    component: () => import('@/views/cron/Cron.vue')
  },
  {
    label: 'JSRunner',
    key: 'JSRunner',
    component: () => import('@/views/runner/JSRunner.vue')
  },
  {
    label: '画板',
    key: 'Excalidraw',
    component: () => import('@/views/excalidraw/Excalidraw.vue'),
    hideHeader: true,
    hideFooter: true,
    fullContent: true,
  },
  {
    label: 'IconPicker',
    key: 'IconPicker',
    component: () => import('@/views/demo/IconPickerDemo.vue'),
    hide: !isDev
  },
  {
    label: '来个Demo',
    key: 'Demo',
    component: () => import('@/views/demo/Demo.vue'),
    hide: !isDev
  }
];

export {
  menus
}