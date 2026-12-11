import { fileURLToPath } from 'node:url'
import { normalizePath, type PluginOption, type Rolldown } from 'vite'
import Components from 'unplugin-vue-components/vite'
import { AntDesignVueResolver } from 'unplugin-vue-components/resolvers'

// 按需注册模板使用的 Ant Design Vue 组件。v4 的样式由组件在运行时注入。
export const componentAutoImport = (): PluginOption =>
  Components({
    dirs: [],
    dts: 'src/components.d.ts',
    resolvers: [AntDesignVueResolver({ importStyle: false })]
  })

const jsRunnerPath = normalizePath(
  fileURLToPath(new URL('../src/views/runner/JSRunner.vue', import.meta.url))
)

export const handleBuildLog: NonNullable<Rolldown.InputOptions['onLog']> = (
  level,
  log,
  logDefault
) => {
  const sourcePath = log.id?.split('?', 1)[0]
  // Radix 和 Jotai 的 React Server Components 指令在此浏览器构建中没有运行时作用。
  if (
    log.code === 'MODULE_LEVEL_DIRECTIVE' &&
    (sourcePath?.includes('/node_modules/@radix-ui/react-') ||
      sourcePath?.includes('/node_modules/jotai/esm/react')) &&
    log.message.includes('"use client" in ')
  ) {
    return
  }
  // JSRunner 通过直接 eval 执行用户输入的脚本并读取其完成值。
  if (log.code === 'EVAL' && sourcePath === jsRunnerPath) {
    return
  }
  logDefault(level, log)
}
