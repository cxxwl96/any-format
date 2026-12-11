import { fileURLToPath, URL } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

import { componentAutoImport, handleBuildLog } from './config/build.ts'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  const { VITE_PORT } = env
  return {
    server: {
      port: Number.parseInt(VITE_PORT)
    },
    plugins: [vue(), componentAutoImport()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    build: {
      // Monaco 和画板包含按需加载的大分包。
      chunkSizeWarningLimit: 3400,
      rolldownOptions: {
        onLog: handleBuildLog,
        output: {
          codeSplitting: {
            groups: [{ name: 'vue', test: /\/node_modules\/(?:vue|vue-router|@vue\/[^/]+)\// }]
          }
        }
      }
    }
  }
})
