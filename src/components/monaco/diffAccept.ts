import * as monaco from 'monaco-editor/editor/editor.api'
import { MenuId, MenuRegistry } from 'monaco-editor/platform/actions/common/actions.js'
import { ContextKeyExpr } from 'monaco-editor/platform/contextkey/common/contextkey.js'

/**
 * Monaco 的差异块工具条只内置了 Revert Block（arrow-right，把左侧内容覆盖到右侧），
 * 反方向的“接受右侧”没有命令也没有按钮，这里补一个。
 */
export const ACCEPT_RIGHT_COMMAND = 'a-monaco.diffEditor.acceptRight'

type DiffPair = {
  original: monaco.editor.IStandaloneCodeEditor
  modified: monaco.editor.IStandaloneCodeEditor
}

// 菜单项和命令都是全局注册表，页面上可能同时挂着多个差异编辑器，所以按两侧的 uri 记账，
// 工具条回调把 uri 带回来时再找回对应实例（和 Monaco 自己 findDiffEditor 的做法一致）
const pairs = new Map<string, DiffPair>()
const pairKey = (originalUri: string, modifiedUri: string) => `${originalUri}\n${modifiedUri}`

// 工具条按钮由 Monaco 的 ActionRunnerWithContext 传参，mapping 就是当前这个差异块
type BlockArg = {
  mapping?: {
    innerChanges?: { originalRange: monaco.IRange; modifiedRange: monaco.IRange }[]
  }
  originalUri?: { toString(): string }
  modifiedUri?: { toString(): string }
}

monaco.editor.registerCommand(ACCEPT_RIGHT_COMMAND, (_accessor, arg: BlockArg) => {
  if (!arg?.originalUri || !arg?.modifiedUri) {
    return
  }
  const pair = pairs.get(pairKey(arg.originalUri.toString(), arg.modifiedUri.toString()))
  const modifiedModel = pair?.modified.getModel()
  // 逐条 innerChange 覆盖，方向与 Monaco 的 revertRangeMappings 完全相反
  const changes = (arg.mapping?.innerChanges || []).map((change) => ({
    range: change.originalRange,
    text: modifiedModel?.getValueInRange(change.modifiedRange) ?? ''
  }))
  if (!pair || !modifiedModel || !changes.length) {
    return
  }
  pair.original.pushUndoStop()
  pair.original.executeEdits('diffEditor', changes)
  pair.original.pushUndoStop()
})

// 上下对比时箭头方向没有意义，左侧只读时写了也写不进去，两种情况都跟着 Revert Block 的规矩藏起来
const when = ContextKeyExpr.and(
  ContextKeyExpr.has('diffEditorOriginalWritable'),
  ContextKeyExpr.not('diffEditorInlineMode')
)
// group 必须是 primary，否则按钮会被折进工具条的“更多”里
for (const [menuId, title] of [
  [MenuId.DiffEditorHunkToolbar, '接受右侧变更'],
  [MenuId.DiffEditorSelectionToolbar, '接受所选右侧变更']
] as const) {
  MenuRegistry.appendMenuItem(menuId, {
    command: { id: ACCEPT_RIGHT_COMMAND, title, icon: { id: 'arrow-left' } },
    group: 'primary',
    order: 6,
    when
  })
}

/** 登记一个差异编辑器的两侧实例，返回解绑。换模型（如整文件替换内容）后自动按新 uri 重登记 */
export const bindDiffAccept = (diffHost: monaco.editor.IStandaloneDiffEditor): (() => void) => {
  const original = diffHost.getOriginalEditor()
  const modified = diffHost.getModifiedEditor()
  let lastKey: string | null = null
  const update = () => {
    if (lastKey) {
      pairs.delete(lastKey)
      lastKey = null
    }
    const originalUri = original.getModel()?.uri
    const modifiedUri = modified.getModel()?.uri
    if (!originalUri || !modifiedUri) {
      return
    }
    lastKey = pairKey(originalUri.toString(), modifiedUri.toString())
    pairs.set(lastKey, { original, modified })
  }
  update()
  const unbind1 = original.onDidChangeModel(update)
  const unbind2 = modified.onDidChangeModel(update)
  return () => {
    unbind1.dispose()
    unbind2.dispose()
    if (lastKey) {
      pairs.delete(lastKey)
    }
  }
}
