import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import type { Plugin as RolldownPlugin } from 'rolldown'

import {
  assetGroups,
  enforceAssetLimit,
  maxAssetBytes,
  splitEmbeddedData,
  splitLargeWorkers
} from './config/assetLimits.ts'
import { componentAutoImport, handleBuildLog } from './config/build.ts'

// Monaco 0.58 对"从第 1 行开始且不足 30 行"的差异块把工具条折叠成只显示 1 个按钮
// （gutterFeature.js 的 _isSmall），第一行 diff 的接受按钮全被收进"更多"里，且无配置项可改。
// 在装载 gutterFeature.js 时把 maxItems 恒定为 3，与其他差异块的工具条保持一致。
const GUTTER_FEATURE_FILE =
  /[\\/]monaco-editor[\\/]esm[\\/]vs[\\/]editor[\\/]browser[\\/]widget[\\/]diffEditor[\\/]features[\\/]gutterFeature\.js$/
const SMALL_MAX_ITEMS = 'this._isSmall.read(reader) ? 1 : 3'

const unclampGutterToolbar = (code: string) =>
  code.includes(SMALL_MAX_ITEMS) ? code.replace(SMALL_MAX_ITEMS, '3') : code

const gutterToolbarPlugin: RolldownPlugin = {
  name: 'monaco-gutter-toolbar-max-items',
  load(id) {
    if (!GUTTER_FEATURE_FILE.test(id)) {
      return null
    }
    return { code: unclampGutterToolbar(readFileSync(id, 'utf8')) }
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  const { VITE_PORT } = env
  return {
    server: {
      port: Number.parseInt(VITE_PORT),
      // Excalidraw 初始化时会注册 window unload 监听，Chrome 127+ 默认禁用 unload 并
      // 打 "[Violation] Permissions policy violation" 刷控制台；放开该策略消除噪音。
      headers: { 'Permissions-Policy': 'unload=*' }
    },
    plugins: [vue(), componentAutoImport(), splitEmbeddedData(), enforceAssetLimit()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    optimizeDeps: {
      rolldownOptions: {
        plugins: [gutterToolbarPlugin]
      }
    },
    worker: {
      format: 'iife',
      plugins: () => [splitLargeWorkers()]
    },
    build: {
      chunkSizeWarningLimit: maxAssetBytes / 1000,
      rolldownOptions: {
        onLog: handleBuildLog,
        plugins: [gutterToolbarPlugin],
        output: {
          strictExecutionOrder: true,
          codeSplitting: {
            groups: assetGroups
          }
        }
      }
    }
  }
})
