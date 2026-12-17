// monaco 按需注册：编辑器内核 + 全部内置语言，替代一次性引入 editor.main（它还带 css/html 语言服务）
// 0.56 起 esm/vs 下的内部路径不再对外暴露，只能用 package.json exports 里的入口
import 'monaco-editor/features/register.all'
import 'monaco-editor/languages/definitions/register.all'
import 'monaco-editor/languages/features/json/register'
import 'monaco-editor/languages/features/typescript/register'