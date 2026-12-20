// Monaco 0.58 的差异块工具条（MenuId.DiffEditorHunkToolbar）没有公开挂载入口：
// 想让自定义按钮和内置的 Revert Block 出现在同一个窄条里，只能走平台内部模块。
// 这些模块只随包发布 .js、不发 .d.ts，这里按 diffAccept.ts 实际用到的形状声明，升级时先看这里。
declare module 'monaco-editor/platform/actions/common/actions.js' {
  // 菜单标识和 when 表达式都只透传，不解读，所以声明成 unknown
  export const MenuId: {
    readonly DiffEditorHunkToolbar: unknown
    readonly DiffEditorSelectionToolbar: unknown
  }
  export const MenuRegistry: {
    appendMenuItem(
      id: unknown,
      item: {
        command: { id: string; title: string; icon?: { id: string } }
        group?: string
        order?: number
        when?: unknown
      }
    ): { dispose(): void }
  }
}

declare module 'monaco-editor/platform/contextkey/common/contextkey.js' {
  export const ContextKeyExpr: {
    has(key: string): unknown
    not(key: string): unknown
    and(...expr: unknown[]): unknown
  }
}

// 合并视图用的行差异算法没有公开导出（editor.api 只暴露 diff 编辑器，不暴露算法本体）
declare module 'monaco-editor/editor/common/diff/linesDiffComputers.js' {
  export const linesDiffComputers: {
    getDefault(): {
      computeDiff(
        originalLines: string[],
        modifiedLines: string[],
        options: { ignoreTrimWhitespace: boolean; maxComputationTimeMs: number }
      ): {
        changes: {
          original: { startLineNumber: number; endLineNumberExclusive: number; length: number }
          modified: { startLineNumber: number; endLineNumberExclusive: number; length: number }
          // 字符级子改动，diff 编辑器用它画 char-delete/char-insert 高亮
          innerChanges?: {
            originalRange: {
              startLineNumber: number
              startColumn: number
              endLineNumber: number
              endColumn: number
            }
            modifiedRange: {
              startLineNumber: number
              startColumn: number
              endLineNumber: number
              endColumn: number
            }
          }[]
        }[]
        // 超时后的结果是近似值，合并视图的恢复映射不能信
        hitTimeout: boolean
      }
    }
  }
}
