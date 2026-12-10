import { fileURLToPath, URL } from 'node:url'

import { ConfigEnv, defineConfig, loadEnv, UserConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import Components from 'unplugin-vue-components/vite'
import { AntDesignVueResolver} from 'unplugin-vue-components/resolvers'

// https://vitejs.dev/config/
export default defineConfig(({ mode }: ConfigEnv): UserConfig => {
  const env = loadEnv(mode, process.cwd())
  const { VITE_PORT } = env
  return {
    server: {
      port: Number.parseInt(VITE_PORT)
    },
    plugins: [
      vue(),
      vueJsx(),
      // ant-design-vue按需注册，模版里用到的组件才会进入产物（v4是CSS-in-JS，无需额外引入样式）
      Components({
        dirs: [],
        dts: 'src/components.d.ts',
        resolvers: [AntDesignVueResolver({ importStyle: false })]
      })
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            // 自定义分包规则
            vue: ['vue', 'vue-router']
          }
        }
      }
    }
  }
})
