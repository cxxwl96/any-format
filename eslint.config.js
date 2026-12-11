import { fileURLToPath } from 'node:url'
import js from '@eslint/js'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import { withVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import { includeIgnoreFile } from 'eslint/config'
import vue from 'eslint-plugin-vue'
import globals from 'globals'

export default withVueTs(
  { rootDir: import.meta.dirname, scriptLangs: ['js', 'jsx', 'ts', 'tsx'] },
  includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url)), {
    gitignoreResolution: true
  }),
  js.configs.recommended,
  vue.configs['flat/essential'],
  {
    languageOptions: { globals: globals.browser },
    // 保留升级前的检查行为。
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'no-constant-condition': ['error', { checkLoops: 'all' }],
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      'no-useless-assignment': 'off'
    }
  },
  { files: ['**/*.jsx'], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } },
  { files: ['**/*.{ts,tsx,cts,mts}'], extends: [vueTsConfigs.eslintRecommended] },
  {
    files: ['**/*.{ts,tsx,cts,mts,vue}'],
    extends: [vueTsConfigs.base],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { caughtErrors: 'none' }]
    }
  },
  skipFormatting
)
