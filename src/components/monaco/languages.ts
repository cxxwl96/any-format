// monaco 按需注册：编辑器内核 + 全部内置语言，替代一次性引入 editor.main.js（它还带 css/html 语言服务）
import 'monaco-editor/esm/vs/editor/edcore.main.js'
import 'monaco-editor/esm/vs/basic-languages/monaco.contribution.js'
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js'
import 'monaco-editor/esm/vs/language/typescript/monaco.contribution.js'