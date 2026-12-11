import { fileURLToPath, URL } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

import {
  assetGroups,
  enforceAssetLimit,
  maxAssetBytes,
  splitEmbeddedData,
  splitLargeWorkers
} from './config/assetLimits.ts'
import { componentAutoImport, handleBuildLog } from './config/build.ts'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd())
  const { VITE_PORT } = env
  return {
    server: {
      port: Number.parseInt(VITE_PORT)
    },
    plugins: [vue(), componentAutoImport(), splitEmbeddedData(), enforceAssetLimit()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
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
