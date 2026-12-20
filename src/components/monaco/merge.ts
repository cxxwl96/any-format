import * as monaco from 'monaco-editor/editor/editor.api'
import { linesDiffComputers } from 'monaco-editor/editor/common/diff/linesDiffComputers.js'

/**
 * 三栏合并视图：左（原文本，可编辑）| 中（合并结果）| 右（修改文本，可编辑）。
 * Monaco 独立版没有内置合并编辑器（那是 VS Code workbench 的 contrib），
 * 这里用公开的行差异算法 + 装饰器跟踪 + content widget 按钮拼出来：
 * 中栏以左栏为底，差异块保留左栏内容标红等用户逐个取左/取右，取完标绿；
 * 左右的差异行沿用差异编辑器的主题令牌高亮；
 * 块内三栏行数不一时，矮的块尾补斜纹空白（同差异编辑器），保证公共行行号对齐。
 */
export type MergeSide = 'left' | 'right'

type DiffBlock = {
  leftLines: string[]
  rightLines: string[]
  // 中栏锚点装饰：范围随编辑自动平移，是块位置的唯一事实来源
  decorId: string
  resolved: MergeSide | null
  // 左右两侧块的锚点行（补齐 zone 挂在其后）；某侧行数为 0 时锚在块前一行
  leftAnchor: number
  rightAnchor: number
  // 取了空内容一侧的块且位于文末时，补齐 zone 要挂在最后一行之后
  padAtEnd: boolean
}

export type Stats = { pending: number; total: number }

// 选了内容为空的一侧时要把对应行整行删掉，不能只清文字（会留一个空行）
const deleteLinesEdit = (
  model: monaco.editor.ITextModel,
  startLine: number,
  count: number
): monaco.editor.IIdentifiedSingleEditOperation => {
  const endLine = startLine + count - 1
  if (endLine < model.getLineCount()) {
    return {
      range: {
        startLineNumber: startLine,
        startColumn: 1,
        endLineNumber: endLine + 1,
        endColumn: 1
      },
      text: ''
    }
  }
  if (startLine > 1) {
    return {
      range: {
        startLineNumber: startLine - 1,
        startColumn: model.getLineMaxColumn(startLine - 1),
        endLineNumber: endLine,
        endColumn: model.getLineMaxColumn(endLine)
      },
      text: ''
    }
  }
  return {
    range: {
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: model.getLineCount(),
      endColumn: model.getLineMaxColumn(model.getLineCount())
    },
    text: ''
  }
}

// 重建会整体重写中栏，已决块只能按左右内容指纹在新差异里找回；
// 新出现或内容变过的块重新变未决，位置变化不影响
const blockFingerprint = (leftLines: string[], rightLines: string[]) =>
  `${leftLines.join('\n')}\u0000${rightLines.join('\n')}`

// 差异编辑器同款斜纹空白：补齐块内比其它栏矮出的行数
const makeFillDom = () => {
  const dom = document.createElement('div')
  dom.className = 'diagonal-fill'
  return dom
}

type DiffSlice = { startLineNumber: number; endLineNumberExclusive: number; length: number }

// 左右栏的差异行高亮（规则与差异编辑器 diffEditorDecorations 一致）：
// 修改行浅底；纯删除/纯插入行（对面是斜纹空白）整行深底；行内字符级子改动再加带边框的深色区间。
// 左右两侧规则对称，一个函数按 side 出两份
const lineDiffDecorations = (
  changes: {
    original: DiffSlice
    modified: DiffSlice
    innerChanges?: { originalRange: monaco.IRange; modifiedRange: monaco.IRange }[]
  }[],
  side: MergeSide
): monaco.editor.IModelDeltaDecoration[] => {
  const own = side === 'left' ? 'original' : 'modified'
  const other = side === 'left' ? 'modified' : 'original'
  const charClass = side === 'left' ? 'merge-char-delete' : 'merge-char-insert'
  return changes.flatMap((change) => {
    const slice = change[own]
    if (slice.length === 0) {
      return []
    }
    const deep = change[other].length === 0
    const lineDecor: monaco.editor.IModelDeltaDecoration = {
      range: {
        startLineNumber: slice.startLineNumber,
        startColumn: 1,
        endLineNumber: slice.endLineNumberExclusive - 1,
        endColumn: 1
      },
      options: {
        isWholeLine: true,
        className: deep ? `merge-${side}-diff-deep` : `merge-${side}-diff`
      }
    }
    if (deep) {
      return [lineDecor]
    }
    const charDecors = (change.innerChanges ?? [])
      .map((inner) => (side === 'left' ? inner.originalRange : inner.modifiedRange))
      .filter(
        (range) =>
          range.startLineNumber >= slice.startLineNumber &&
          range.startLineNumber <= slice.endLineNumberExclusive - 1
      )
      .map((range) => ({
        range,
        options: {
          className:
            range.startLineNumber === range.endLineNumber && range.startColumn === range.endColumn
              ? `${charClass}-empty`
              : charClass
        }
      }))
    return [lineDecor, ...charDecors]
  })
}

// 三栏行数不同（中栏挖了空块），按滚动比例对齐
export const bindMergeScrollSync = (
  editors: monaco.editor.IStandaloneCodeEditor[]
): (() => void) => {
  let syncing = false
  const disposables = editors.map((editor) =>
    editor.onDidScrollChange((e) => {
      if (syncing || !e.scrollTopChanged) {
        return
      }
      syncing = true
      try {
        const max = Math.max(1, editor.getScrollHeight() - editor.getDomNode()!.clientHeight)
        const ratio = Math.min(1, Math.max(0, editor.getScrollTop() / max))
        editors.forEach((other) => {
          if (other !== editor) {
            const otherMax = Math.max(1, other.getScrollHeight() - other.getDomNode()!.clientHeight)
            other.setScrollTop(Math.round(ratio * otherMax))
          }
        })
      } finally {
        syncing = false
      }
    })
  )
  return () => disposables.forEach((disposable) => disposable.dispose())
}

export const createMergeController = (
  leftEditor: monaco.editor.IStandaloneCodeEditor,
  centerEditor: monaco.editor.IStandaloneCodeEditor,
  rightEditor: monaco.editor.IStandaloneCodeEditor,
  leftModel: monaco.editor.ITextModel,
  centerModel: monaco.editor.ITextModel,
  rightModel: monaco.editor.ITextModel
) => {
  let blocks: DiffBlock[] = []
  let leftDecorIds: string[] = []
  let rightDecorIds: string[] = []
  const leftPadIds: string[] = []
  const rightPadIds: string[] = []
  const centerPadIds: string[] = []
  let centerEditDecorIds: string[] = []
  let editDecorTimer: number | undefined
  let leftActionLayer: HTMLDivElement | undefined
  let leftActionItems: { btn: HTMLButtonElement; block: DiffBlock }[] = []
  let rightActionLayer: HTMLDivElement | undefined
  let rightActionItems: { btn: HTMLButtonElement; block: DiffBlock }[] = []
  let rebuildTimer: number | undefined
  const listeners: (() => void)[] = []
  let syncing = false

  const notify = () => listeners.forEach((listener) => listener())
  const getStats = (): Stats => ({
    pending: blocks.filter((block) => !block.resolved).length,
    total: blocks.length
  })

  // 块在中栏的跟踪装饰：非空块整行标色（已决绿 / 未决红），0 行块没有行可标，
  // 退化成锚点行上的位置标记，只负责随编辑平移
  const blockDecorOption = (
    line: number,
    lines: string[],
    resolved: boolean
  ): monaco.editor.IModelDeltaDecoration => {
    const empty = lines.length === 0
    const start = Math.min(line, centerModel.getLineCount())
    const end = Math.min(start + lines.length - 1, centerModel.getLineCount())
    return {
      range: empty
        ? { startLineNumber: start, startColumn: 1, endLineNumber: start, endColumn: 1 }
        : {
          startLineNumber: start,
          startColumn: 1,
          endLineNumber: end,
          endColumn: centerModel.getLineMaxColumn(end)
        },
      options: {
        isWholeLine: !empty,
        className: empty ? '' : resolved ? 'merge-line-resolved' : 'merge-line-undecided',
        stickiness: monaco.editor.TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges
      }
    }
  }
  const setBlockDecor = (block: DiffBlock, line: number, lines: string[], resolved: boolean) => {
    block.decorId = centerModel.deltaDecorations(
      [block.decorId],
      [blockDecorOption(line, lines, resolved)]
    )[0]
  }

  /** 参照中栏内容反推各块的解决方向：取右内容能对上就恢复 'right'，对不上（含手动编辑、被删）按未决恢复。
   * 用 left↔参照 的行差异把块（左栏坐标）映射到中栏坐标——手动编辑只影响它所在替换区的映射，
   * 其余块照常按内容恢复方向，中栏手动编辑过的内容不再被重算重写；差异超时返回 null（走正常重算） */
  const restoreResolvedFromReference = (
    blocks: DiffBlock[],
    leftRanges: { original: { startLineNumber: number; endLineNumberExclusive: number } }[],
    leftLines: string[],
    refLines: string[]
  ): { side: MergeSide | null; startLine: number; lines: string[] }[] | null => {
    const mapped = linesDiffComputers.getDefault().computeDiff(leftLines, refLines, {
      ignoreTrimWhitespace: false,
      maxComputationTimeMs: 1000
    })
    if (mapped.hitTimeout) {
      return null
    }
    const changes = mapped.changes
    const sameLines = (a: string[], b: string[]) =>
      a.length === b.length && a.every((line, i) => line === b[i])
    // 左栏每行的映射：落在替换区内的按区内偏移折算，未变更行按前方替换区的行数差平移
    const deltas: number[] = []
    const owners: ((typeof changes)[number] | undefined)[] = []
    let acc = 0
    let ci = 0
    for (let line = 1; line <= leftLines.length + 1; line++) {
      while (ci < changes.length && changes[ci].original.endLineNumberExclusive <= line) {
        acc += changes[ci].modified.length - changes[ci].original.length
        ci++
      }
      deltas[line] = acc
      const change = changes[ci]
      owners[line] =
        line <= leftLines.length &&
        change &&
        change.original.length > 0 &&
        change.original.startLineNumber <= line
          ? change
          : undefined
    }
    const ranges = blocks.map((_, i) => {
      const s = leftRanges[i].original.startLineNumber
      const e = leftRanges[i].original.endLineNumberExclusive
      if (e === s) {
        // 0 行块（纯插入）：中栏在此边界有内容（已取右或手动编辑）按内容定位，否则锚在平移后的边界行上
        const atBoundary = changes.find(
          (change) =>
            change.original.startLineNumber === s && change.original.endLineNumberExclusive === s
        )
        if (atBoundary && atBoundary.modified.length > 0) {
          const start = atBoundary.modified.startLineNumber
          return { start, end: atBoundary.modified.endLineNumberExclusive }
        }
        const start = s + deltas[s] - (atBoundary ? atBoundary.modified.length : 0)
        return { start, end: start }
      }
      const startOwner = owners[s]
      const endOwner = owners[e - 1]
      const start = startOwner
        ? startOwner.modified.startLineNumber + (s - startOwner.original.startLineNumber)
        : s + deltas[s]
      const end = endOwner
        ? endOwner.modified.endLineNumberExclusive -
        (endOwner.original.endLineNumberExclusive - e)
        : e - 1 + deltas[e - 1] + 1
      return { start, end }
    })
    // 手动编辑可能把相邻块的映射区间挤到重叠，依次钳掉
    for (let i = 0; i < ranges.length - 1; i++) {
      if (ranges[i].end > ranges[i + 1].start) {
        ranges[i].end = ranges[i + 1].start
      }
    }
    return ranges.map(({ start, end }, i) => {
      if (end <= start) {
        // 块内容在参照里被删空：退化为锚点位置标记
        return { side: null, startLine: start, lines: [] }
      }
      const lines = refLines.slice(start - 1, end - 1)
      return {
        side: sameLines(lines, blocks[i].rightLines) ? ('right' as MergeSide) : null,
        startLine: start,
        lines
      }
    })
  }

  // 挂载时中栏可能带着缓存恢复的历史结果；首次 rebuild 用它反推块方向，之后一律走正常重算
  let referenceLines: string[] | null = centerModel.getValue()
    ? centerModel.getValue().split('\n')
    : null

  /** 从当前左右模型重算差异块，重建中栏内容。左右编辑（防抖后）、清空/粘贴/交换后调用 */
  const rebuild = () => {
    const leftLines = leftModel.getValue().split('\n')
    const rightLines = rightModel.getValue().split('\n')
    const diff = linesDiffComputers.getDefault().computeDiff(leftLines, rightLines, {
      ignoreTrimWhitespace: false,
      maxComputationTimeMs: 1000
    })
    const changes = diff.changes.filter(
      (change) => change.original.length > 0 || change.modified.length > 0
    )

    const prevResolved = new Map(
      blocks
        .filter((block) => block.resolved)
        .map((block) => [
          blockFingerprint(block.leftLines, block.rightLines),
          block.resolved as MergeSide
        ])
    )
    blocks = changes.map((change) => {
      const blockLeftLines = leftLines.slice(
        change.original.startLineNumber - 1,
        change.original.endLineNumberExclusive - 1
      )
      const blockRightLines = rightLines.slice(
        change.modified.startLineNumber - 1,
        change.modified.endLineNumberExclusive - 1
      )
      return {
        leftLines: blockLeftLines,
        rightLines: blockRightLines,
        decorId: '',
        resolved: prevResolved.get(blockFingerprint(blockLeftLines, blockRightLines)) ?? null,
        leftAnchor:
          change.original.length > 0
            ? change.original.endLineNumberExclusive - 1
            : change.original.startLineNumber - 1,
        rightAnchor:
          change.modified.length > 0
            ? change.modified.endLineNumberExclusive - 1
            : change.modified.startLineNumber - 1,
        padAtEnd: false
      }
    })

    // 挂载恢复：中栏已有缓存的历史结果时，按参照内容反推块方向并布置装饰，不重写文本（手动编辑保留）
    if (referenceLines) {
      const restored = restoreResolvedFromReference(blocks, changes, leftLines, referenceLines)
      referenceLines = null
      if (restored) {
        restored.forEach(({ side }, i) => (blocks[i].resolved = side))
        const decorInput = restored.map(({ startLine, lines }, i) => {
          if (lines.length === 0) {
            // 0 行块（纯插入/取空侧/被手动删空）没有中栏行可标；锚在文末时补齐 zone 要挂到最后一行之后
            blocks[i].padAtEnd = startLine > centerModel.getLineCount()
          }
          return blockDecorOption(startLine, lines, !!blocks[i].resolved)
        })
        centerModel.deltaDecorations([], decorInput).forEach((id, i) => (blocks[i].decorId = id))
        leftDecorIds = leftModel.deltaDecorations(leftDecorIds, lineDiffDecorations(changes, 'left'))
        rightDecorIds = rightModel.deltaDecorations(
          rightDecorIds,
          lineDiffDecorations(changes, 'right')
        )
        refreshCenterEditDecor()
        refreshMergeOverlays()
        syncHiddenAreas()
        notify()
        return
      }
    }

    // 中栏 = 左栏为底：未决块保留左栏内容标红，取右的已决块换成右侧内容
    const out: string[] = []
    const blockStartLine: number[] = []
    let cursor = 0
    for (let i = 0; i < blocks.length; i++) {
      const change = changes[i]
      out.push(...leftLines.slice(cursor, change.original.startLineNumber - 1))
      blockStartLine.push(out.length + 1)
      if (blocks[i].resolved === 'right') {
        out.push(...blocks[i].rightLines)
      } else {
        out.push(...blocks[i].leftLines)
      }
      cursor = change.original.endLineNumberExclusive - 1
    }
    out.push(...leftLines.slice(cursor))

    syncing = true
    try {
      centerModel.setValue(out.join('\n'))
      const decorInput = blocks.map((block, i) => {
        const lines = block.resolved
          ? block.resolved === 'left'
            ? block.leftLines
            : block.rightLines
          : block.leftLines
        if (lines.length === 0) {
          // 0 行块（纯插入/取空侧）没有中栏行可标；锚在文末时补齐 zone 要挂到最后一行之后
          block.padAtEnd = blockStartLine[i] > centerModel.getLineCount()
        }
        return blockDecorOption(blockStartLine[i], lines, !!block.resolved)
      })
      centerModel.deltaDecorations([], decorInput).forEach((id, i) => (blocks[i].decorId = id))
      leftDecorIds = leftModel.deltaDecorations(leftDecorIds, lineDiffDecorations(changes, 'left'))
      rightDecorIds = rightModel.deltaDecorations(
        rightDecorIds,
        lineDiffDecorations(changes, 'right')
      )
    } finally {
      syncing = false
    }
    refreshCenterEditDecor()
    refreshMergeOverlays()
    syncHiddenAreas()
    notify()
  }

  // 中栏手动编辑（与左栏基底的差异）按差异编辑器规则补高亮：
  // 改动行浅绿底 + 字符级深绿区间；已被块标记覆盖的差异（未决占位、已决内容）跳过
  const refreshCenterEditDecor = () => {
    const leftLines = leftModel.getValue().split('\n')
    const centerLines = centerModel.getValue().split('\n')
    const diff = linesDiffComputers.getDefault().computeDiff(leftLines, centerLines, {
      ignoreTrimWhitespace: false,
      maxComputationTimeMs: 500
    })
    const coveredByBlock = (
      modStart: number,
      modEndExclusive: number,
      modLines: string[]
    ): boolean =>
      blocks.some((block) => {
        const range = centerModel.getDecorationRange(block.decorId)
        if (!range) {
          return false
        }
        if (!block.resolved) {
          // 未决块显示左栏内容，与基底一致，差异里本就不该出现
          return (
            block.leftLines.length > 0 &&
            modStart === range.startLineNumber &&
            modEndExclusive === range.endLineNumber + 1 &&
            modLines.join('\n') === block.leftLines.join('\n')
          )
        }
        const lines = block.resolved === 'left' ? block.leftLines : block.rightLines
        return (
          modStart === range.startLineNumber &&
          modEndExclusive === range.endLineNumber + 1 &&
          modLines.join('\n') === lines.join('\n')
        )
      })
    const decors: monaco.editor.IModelDeltaDecoration[] = []
    for (const change of diff.changes) {
      if (change.modified.length === 0) {
        // 手动删掉整行时中栏没有行可标
        continue
      }
      const modLines = centerLines.slice(
        change.modified.startLineNumber - 1,
        change.modified.endLineNumberExclusive - 1
      )
      if (
        coveredByBlock(
          change.modified.startLineNumber,
          change.modified.endLineNumberExclusive,
          modLines
        )
      ) {
        continue
      }
      decors.push({
        range: {
          startLineNumber: change.modified.startLineNumber,
          startColumn: 1,
          endLineNumber: change.modified.endLineNumberExclusive - 1,
          endColumn: 1
        },
        options: { isWholeLine: true, className: 'merge-center-diff' }
      })
      for (const inner of change.innerChanges ?? []) {
        if (
          inner.modifiedRange.startLineNumber < change.modified.startLineNumber ||
          inner.modifiedRange.startLineNumber > change.modified.endLineNumberExclusive - 1
        ) {
          continue
        }
        const empty =
          inner.modifiedRange.startLineNumber === inner.modifiedRange.endLineNumber &&
          inner.modifiedRange.startColumn === inner.modifiedRange.endColumn
        decors.push({
          range: inner.modifiedRange,
          options: { className: empty ? 'merge-char-insert-empty' : 'merge-char-insert' }
        })
      }
    }
    centerEditDecorIds = centerModel.deltaDecorations(centerEditDecorIds, decors)
  }

  // 中栏每次按键都会触发，防抖避免逐键全量重算差异
  const scheduleCenterEditDecor = () => {
    if (editDecorTimer !== undefined) {
      clearTimeout(editDecorTimer)
    }
    editDecorTimer = window.setTimeout(() => {
      editDecorTimer = undefined
      refreshCenterEditDecor()
      syncHiddenAreas()
    }, 150)
  }

  // 左右可编辑后每次按键都会触发重算，防抖避免中栏被连续重写
  const scheduleRebuild = () => {
    if (rebuildTimer !== undefined) {
      clearTimeout(rebuildTimer)
    }
    rebuildTimer = window.setTimeout(() => {
      rebuildTimer = undefined
      rebuild()
    }, 300)
  }

  // 中栏块的行数与补齐锚点，全部从装饰器现读——装饰随编辑平移，锚点不能缓存
  const centerBlockMetrics = (block: DiffBlock): { rows: number; anchor: number } | null => {
    const range = centerModel.getDecorationRange(block.decorId)
    if (!range) {
      return null
    }
    if (!block.resolved) {
      if (block.leftLines.length > 0) {
        // 未决块显示左栏内容，行数随编辑从装饰器范围现读
        return {
          rows: range.endLineNumber - range.startLineNumber + 1,
          anchor: range.endLineNumber
        }
      }
      return { rows: 0, anchor: block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1 }
    }
    const lines = block.resolved === 'left' ? block.leftLines : block.rightLines
    if (lines.length > 0) {
      return { rows: lines.length, anchor: range.endLineNumber }
    }
    return { rows: 0, anchor: block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1 }
  }

  // 未决块的决策按钮：取左在中栏行号左侧（glyph margin），取右在右栏行号左侧，位置对称。
  // 两排按钮的垂直位置都用中栏视口坐标驱动——补齐 zone 已让三栏总行数一致，滚动同步是像素级的，
  // 同一 top 值在三个编辑器里就是同一视觉行；不能按右栏自身行号定位（块增删行后行号会错开）
  const makeActionButton = (index: number, side: MergeSide) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    // 箭头指向内容流向：取左 = 左栏内容流进中栏，箭头朝右；取右反之朝左
    const icon = side === 'left' ? 'arrow-right' : 'arrow-left'
    btn.className = `merge-actions-btn codicon codicon-${icon}`
    btn.setAttribute('aria-label', side === 'left' ? '取左侧' : '取右侧')
    btn.title = `用${side === 'left' ? '左' : '右'}侧内容填充此差异块`
    // 不抢编辑器焦点，点完还能接着打字
    btn.addEventListener('mousedown', (e) => e.preventDefault())
    btn.addEventListener('click', () => resolve(index, side))
    return btn
  }

  const updateActionPositions = () => {
    // 与 diff 还原按钮一致：块内垂直居中，块中心被卷出视口顶时吸附顶部，块完全滚出后消失
    const lineHeight = centerEditor.getOption(monaco.editor.EditorOption.lineHeight)
    const scrollTop = centerEditor.getScrollTop()
    const viewportH = centerEditor.getLayoutInfo().height
    const btnH = 16
    const items = [...leftActionItems, ...rightActionItems]
    items.forEach(({ btn, block }) => {
      const range = centerModel.getDecorationRange(block.decorId)
      if (!range) {
        btn.style.top = '-9999px'
        return
      }
      // 块在中栏的视觉范围：普通块用装饰器行范围；纯插入块是补齐 zone（挂在锚点行后）
      let blockTop: number
      let blockBottom: number
      if (block.leftLines.length > 0) {
        blockTop = centerEditor.getTopForLineNumber(range.startLineNumber) - scrollTop
        blockBottom = centerEditor.getTopForLineNumber(range.endLineNumber) + lineHeight - scrollTop
      } else {
        const anchor = block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1
        blockTop =
          anchor >= 1 ? centerEditor.getTopForLineNumber(anchor) + lineHeight - scrollTop : 0
        blockBottom = blockTop + block.rightLines.length * lineHeight
      }
      if (blockBottom <= 0 || blockTop >= viewportH) {
        btn.style.top = '-9999px'
        return
      }
      const top = Math.min(
        Math.max(blockTop + (blockBottom - blockTop - btnH) / 2, 0),
        viewportH - btnH
      )
      btn.style.top = `${top}px`
    })
  }

  const syncActionWidgets = () => {
    if (leftActionLayer) {
      leftActionLayer.remove()
      leftActionLayer = undefined
      leftActionItems = []
    }
    if (rightActionLayer) {
      rightActionLayer.remove()
      rightActionLayer = undefined
      rightActionItems = []
    }
    const pending = blocks.filter((block) => !block.resolved)
    const hasPending = pending.length > 0
      // 三栏统一开关 glyph margin，行号区域宽度才能保持一致；全部已决后一起收回
    ;([leftEditor, centerEditor, rightEditor] as const).forEach((editor) => {
      if (editor.getOption(monaco.editor.EditorOption.glyphMargin) !== hasPending) {
        editor.updateOptions({ glyphMargin: hasPending })
      }
    })
    if (!hasPending) {
      return
    }
    // 悬浮层不拦鼠标，按钮单独恢复点击；溢出靠层 overflow 裁剪。
    // 挂在编辑器根节点（自身 position:relative）而不是容器，left 才相对所在栏定位；
    // 取左盖在 glyph margin 上（行号左侧），取右同理盖在右栏行号左侧
    const leftLayer = document.createElement('div')
    leftLayer.className = 'merge-actions-layer'
    leftLayer.style.left = '0px'
    centerEditor.getDomNode()?.appendChild(leftLayer)
    leftActionLayer = leftLayer
    const rightLayer = document.createElement('div')
    rightLayer.className = 'merge-actions-layer'
    rightLayer.style.left = '0px'
    rightEditor.getDomNode()?.appendChild(rightLayer)
    rightActionLayer = rightLayer
    pending.forEach((block) => {
      const index = blocks.indexOf(block)
      const lbtn = makeActionButton(index, 'left')
      leftLayer.appendChild(lbtn)
      leftActionItems.push({ btn: lbtn, block })
      const rbtn = makeActionButton(index, 'right')
      rightLayer.appendChild(rbtn)
      rightActionItems.push({ btn: rbtn, block })
    })
    updateActionPositions()
  }

  // 块内三栏高度对齐：矮的一栏在块尾补斜纹空白，公共行的行号才能对齐
  const syncPadZones = () => {
    const metrics = blocks.map((block) => {
      const center = centerBlockMetrics(block)
      return {
        leftH: block.leftLines.length,
        rightH: block.rightLines.length,
        centerRows: center ? center.rows : 0,
        centerAnchor: center ? center.anchor : 0
      }
    })
    const apply = (
      editor: monaco.editor.IStandaloneCodeEditor,
      ids: string[],
      selfHeight: (metric: (typeof metrics)[number]) => number,
      anchorOf: (block: DiffBlock, metric: (typeof metrics)[number]) => number
    ) => {
      editor.changeViewZones((accessor) => {
        ids.forEach((id) => accessor.removeZone(id))
        ids.length = 0
        blocks.forEach((block, i) => {
          const metric = metrics[i]
          const maxH = Math.max(metric.leftH, metric.rightH, metric.centerRows)
          const pad = maxH - selfHeight(metric)
          if (pad > 0) {
            ids.push(
              accessor.addZone({
                afterLineNumber: anchorOf(block, metric),
                heightInLines: pad,
                domNode: makeFillDom(),
                ordinal: i
              })
            )
          }
        })
      })
    }
    apply(
      leftEditor,
      leftPadIds,
      (m) => m.leftH,
      (block) => block.leftAnchor
    )
    apply(
      rightEditor,
      rightPadIds,
      (m) => m.rightH,
      (block) => block.rightAnchor
    )
    apply(
      centerEditor,
      centerPadIds,
      (m) => m.centerRows,
      (_block, m) => m.centerAnchor
    )
  }

  const refreshMergeOverlays = () => {
    syncActionWidgets()
    syncPadZones()
  }

  // ---------- 只显示差异行 ----------
  // 与 diff 视图的 hideUnchangedRegions 行为对齐（contextLineCount 同为 1）。
  // 三栏的块行数可能不同（纯插入/删除、取右后），但补齐 zone 让每个块的视觉行数三栏一致，
  // 所以隐藏行必须按「块间未变更段」统一规划（段长三栏相等），再按各栏自己的块尾行平移展开。
  // 若各栏独立按自己的块行区间算，0 行块的相邻未变更段会合并、少剪上下文，各栏隐藏行数不同，
  // 滚动条长度和视觉行对齐都会错。
  const HIDDEN_CONTEXT = 1
  let hideUnchanged = false

  // setHiddenAreas 运行时存在（折叠功能内部就走它），只是公开类型没声明，这里按实际形状补
  type HideableEditor = monaco.editor.IStandaloneCodeEditor & {
    setHiddenAreas(ranges: monaco.IRange[]): void
  }
  const applyHiddenAreas = (
    editor: monaco.editor.IStandaloneCodeEditor,
    ranges: monaco.IRange[]
  ) => {
    ;(editor as HideableEditor).setHiddenAreas(ranges)
  }

  const syncHiddenAreas = () => {
    const clear = () => {
      ;([leftEditor, centerEditor, rightEditor] as const).forEach((editor) =>
        applyHiddenAreas(editor, [])
      )
    }
    if (!hideUnchanged || blocks.length === 0) {
      clear()
      updateActionPositions()
      return
    }
    // 每栏的块信息：end = 块尾行（0 行块锚在块前一行，padAtEnd 时锚在末行），len = 块占的模型行数
    const leftMeta = blocks.map((block) => ({ end: block.leftAnchor, len: block.leftLines.length }))
    const rightMeta = blocks.map((block) => ({
      end: block.rightAnchor,
      len: block.rightLines.length
    }))
    const centerMeta = blocks.map((block) => {
      const range = centerModel.getDecorationRange(block.decorId)
      if (!range) {
        return { end: block.leftAnchor, len: block.leftLines.length }
      }
      const lines = block.resolved
        ? block.resolved === 'left'
          ? block.leftLines
          : block.rightLines
        : block.leftLines
      if (lines.length === 0) {
        return { end: block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1, len: 0 }
      }
      // 装饰随中栏编辑平移/生长，块行数现读
      return { end: range.endLineNumber, len: range.endLineNumber - range.startLineNumber + 1 }
    })

    const buildHiddenRanges = (meta: { end: number; len: number }[], lineCount: number) => {
      const starts = meta.map((m) => m.end - m.len + 1)
      // gaps[i] 在块 i-1 与块 i 之间（首段在块 0 前、末段在最后一块后），interior = 两端都是块
      const gaps = [{ len: starts[0] - 1, interior: false }]
      for (let i = 1; i < meta.length; i++) {
        gaps.push({ len: starts[i] - meta[i - 1].end - 1, interior: true })
      }
      gaps.push({ len: lineCount - meta[meta.length - 1].end, interior: false })
      const ranges: monaco.IRange[] = []
      let cum = 0
      gaps.forEach((gap, i) => {
        const isFirst = i === 0
        const isLast = i === gaps.length - 1
        // 段两端若紧邻块，各保留 HIDDEN_CONTEXT 行上下文
        const lo = isFirst ? 0 : HIDDEN_CONTEXT
        const hi = gap.len - 1 - (isLast ? 0 : HIDDEN_CONTEXT)
        if (gap.len > 0 && lo <= hi) {
          ranges.push({
            startLineNumber: cum + lo + 1,
            startColumn: 1,
            endLineNumber: cum + hi + 1,
            endColumn: 1
          })
        }
        cum += gap.len
        if (i < meta.length) {
          cum += meta[i].len
        }
      })
      return ranges.filter(
        (range) =>
          range.startLineNumber >= 1 &&
          range.endLineNumber <= lineCount &&
          range.startLineNumber <= range.endLineNumber
      )
    }

    applyHiddenAreas(leftEditor, buildHiddenRanges(leftMeta, leftModel.getLineCount()))
    applyHiddenAreas(rightEditor, buildHiddenRanges(rightMeta, rightModel.getLineCount()))
    applyHiddenAreas(centerEditor, buildHiddenRanges(centerMeta, centerModel.getLineCount()))
    // 隐藏行改变了块在视口里的位置，按钮位置要立刻跟着刷
    updateActionPositions()
  }

  const setHideUnchanged = (enabled: boolean) => {
    hideUnchanged = enabled
    syncHiddenAreas()
  }

  // ---------- 差异块导航 ----------
  // 块在中栏的可落光标窗口；纯插入块没有行，锚在块边界的行上
  const blockWindows = () =>
    blocks.flatMap((block) => {
      const range = centerModel.getDecorationRange(block.decorId)
      if (!range) {
        return []
      }
      const lines = block.resolved
        ? block.resolved === 'left'
          ? block.leftLines
          : block.rightLines
        : block.leftLines
      if (lines.length > 0) {
        return [{ start: range.startLineNumber, end: range.endLineNumber }]
      }
      return [
        {
          start: Math.max(1, block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1),
          end: Math.max(1, block.padAtEnd ? range.startLineNumber : range.startLineNumber - 1)
        }
      ]
    })

  // 与 diff 导航同语义：光标落在哪段附近就算第几处（从 1 起，无块返回 0）
  const getBlockIndexAtLine = (line: number) => {
    const windows = blockWindows()
    if (!windows.length) {
      return 0
    }
    if (line < windows[0].start) {
      return 1
    }
    for (let i = 0; i < windows.length; i++) {
      if (line <= windows[i].end) {
        return i + 1
      }
      const next = windows[i + 1]
      if (!next) {
        return windows.length
      }
      if (line < next.start) {
        return line - windows[i].end < next.start - line ? i + 1 : i + 2
      }
    }
    return windows.length
  }

  // 与 diff 编辑器 goToDiff 同语义：到头绕回，光标放块首行并把块居中显示
  const goToBlock = (direction: 'previous' | 'next') => {
    const windows = blockWindows()
    if (!windows.length) {
      return
    }
    const line = centerEditor.getPosition()?.lineNumber ?? 1
    const target =
      direction === 'next'
        ? (windows.find((w) => w.start > line) ?? windows[0])
        : ([...windows].reverse().find((w) => w.start < line) ?? windows[windows.length - 1])
    centerEditor.setPosition({ lineNumber: target.start, column: 1 })
    centerEditor.revealRangeInCenter({
      startLineNumber: target.start,
      startColumn: 1,
      endLineNumber: target.end,
      endColumn: 1
    })
    centerEditor.focus()
  }

  const resolve = (index: number, side: MergeSide) => {
    const block = blocks[index]
    if (!block || block.resolved) {
      return
    }
    const range = centerModel.getDecorationRange(block.decorId)
    if (!range) {
      return
    }
    const lines = side === 'left' ? block.leftLines : block.rightLines
    const startLine = range.startLineNumber
    const lineCountBefore = centerModel.getLineCount()
    // 取左：中栏本来就是左栏内容，标记即可；取右：把块的左侧行换成右侧内容
    if (side === 'right') {
      centerEditor.pushUndoStop()
      // 未决块允许手动编辑（装饰器随编辑生长），装饰器范围才是块的真实行区间，缓存行数不可信
      const span = range.endLineNumber - range.startLineNumber + 1
      if (block.leftLines.length > 0) {
        const edit = lines.length
          ? {
            range: {
              startLineNumber: startLine,
              startColumn: 1,
              endLineNumber: range.endLineNumber,
              endColumn: centerModel.getLineMaxColumn(range.endLineNumber)
            },
            text: lines.join('\n')
          }
          : deleteLinesEdit(centerModel, startLine, span)
        centerEditor.executeEdits('merge', [edit])
      } else if (lines.length > 0) {
        // 纯插入块（左栏没有行）取右：把右侧行插进块位置
        const edit = block.padAtEnd
          ? {
            range: {
              startLineNumber: lineCountBefore,
              startColumn: centerModel.getLineMaxColumn(lineCountBefore),
              endLineNumber: lineCountBefore,
              endColumn: centerModel.getLineMaxColumn(lineCountBefore)
            },
            text: `\n${lines.join('\n')}`
          }
          : {
            range: {
              startLineNumber: startLine,
              startColumn: 1,
              endLineNumber: startLine,
              endColumn: 1
            },
            text: `${lines.join('\n')}\n`
          }
        centerEditor.executeEdits('merge', [edit])
      }
      centerEditor.pushUndoStop()
    }
    const newStart =
      side === 'right' && block.leftLines.length === 0 && lines.length > 0 && block.padAtEnd
        ? lineCountBefore + 1
        : Math.min(startLine, centerModel.getLineCount())
    setBlockDecor(block, newStart, lines, true)
    block.resolved = side
    refreshMergeOverlays()
    syncHiddenAreas()
    notify()
  }

  /** 一次事务处理全部未决块，undo 一次全撤 */
  const resolveAll = (side: MergeSide) => {
    const pending = blocks.map((block, i) => ({ block, i })).filter(({ block }) => !block.resolved)
    if (!pending.length) {
      return
    }
    if (side === 'left') {
      // 中栏本来就是左栏内容，直接标记
      pending.forEach(({ block }) => {
        const range = centerModel.getDecorationRange(block.decorId)
        block.resolved = 'left'
        if (range) {
          setBlockDecor(block, range.startLineNumber, block.leftLines, true)
        }
      })
      refreshMergeOverlays()
      notify()
      return
    }
    const lineCountBefore = centerModel.getLineCount()
    // 未决块允许手动编辑（装饰器随编辑生长），装饰器范围才是块的真实行区间，缓存行数不可信
    const edits = pending.map(({ block }) => {
      const range = centerModel.getDecorationRange(block.decorId)!
      const startLine = range.startLineNumber
      const span = range.endLineNumber - range.startLineNumber + 1
      const lines = block.rightLines
      if (block.leftLines.length > 0) {
        return {
          block,
          lines,
          startLine,
          span,
          edit: lines.length
            ? {
              range: {
                startLineNumber: startLine,
                startColumn: 1,
                endLineNumber: range.endLineNumber,
                endColumn: centerModel.getLineMaxColumn(range.endLineNumber)
              },
              text: lines.join('\n')
            }
            : deleteLinesEdit(centerModel, startLine, span)
        }
      }
      // 纯插入块：把右侧行插进块位置（padAtEnd 时块锚在最后一行，要接到文末）
      return {
        block,
        lines,
        startLine,
        span,
        edit: block.padAtEnd
          ? {
            range: {
              startLineNumber: lineCountBefore,
              startColumn: centerModel.getLineMaxColumn(lineCountBefore),
              endLineNumber: lineCountBefore,
              endColumn: centerModel.getLineMaxColumn(lineCountBefore)
            },
            text: `\n${lines.join('\n')}`
          }
          : {
            range: {
              startLineNumber: startLine,
              startColumn: 1,
              endLineNumber: startLine,
              endColumn: 1
            },
            text: `${lines.join('\n')}\n`
          }
      }
    })
    centerEditor.pushUndoStop()
    centerEditor.executeEdits(
      'merge',
      edits.map(({ edit }) => edit)
    )
    centerEditor.pushUndoStop()
    // 多条 edit 一个事务套用（基于同一份编辑前状态），装饰会由 Monaco 自动跟随，
    // 但重设已决块范围时不能直接用编辑前行号——前面块增删行会平移后面的块，
    // 要累加前面块造成的行数增量（取右后块行数 - 取右前行数）
    const ids = edits.map(({ block }) => block.decorId)
    let shift = 0
    const resolved = edits.map(({ block, lines, startLine, span }) => {
      block.resolved = side
      const line =
        block.leftLines.length === 0 && lines.length > 0 && block.padAtEnd
          ? lineCountBefore + shift + 1
          : startLine + shift
      shift += block.leftLines.length > 0 ? lines.length - span : lines.length
      return { block, lines, line: Math.min(line, centerModel.getLineCount()) }
    })
    centerModel
      .deltaDecorations(
        ids,
        resolved.map(({ lines, line }) => blockDecorOption(line, lines, true))
      )
      .forEach((id, i) => (resolved[i].block.decorId = id))
    refreshMergeOverlays()
    syncHiddenAreas()
    notify()
  }

  const contentListener = centerModel.onDidChangeContent(() => {
    if (syncing) {
      return
    }
    syncing = true
    try {
      // 撤销把取右的块还原回左栏内容时，块回到未决态并重新给按钮（取左不改内容，无需侦测）
      blocks.forEach((block) => {
        if (block.resolved !== 'right') {
          return
        }
        const range = centerModel.getDecorationRange(block.decorId)
        if (!range) {
          return
        }
        let reverted = false
        if (block.leftLines.length > 0) {
          const end = Math.min(
            range.startLineNumber + block.leftLines.length - 1,
            centerModel.getLineCount()
          )
          const current = centerModel.getValueInRange({
            startLineNumber: range.startLineNumber,
            startColumn: 1,
            endLineNumber: end,
            endColumn: centerModel.getLineMaxColumn(end)
          })
          reverted = current === block.leftLines.join('\n')
        } else if (block.rightLines.length > 0) {
          // 纯插入块取右后撤销：插入的行消失即回未决
          const end = Math.min(
            range.startLineNumber + block.rightLines.length - 1,
            centerModel.getLineCount()
          )
          const current = centerModel.getValueInRange({
            startLineNumber: range.startLineNumber,
            startColumn: 1,
            endLineNumber: end,
            endColumn: centerModel.getLineMaxColumn(end)
          })
          reverted = current !== block.rightLines.join('\n')
        }
        if (!reverted) {
          return
        }
        block.resolved = null
        setBlockDecor(
          block,
          Math.min(range.startLineNumber, centerModel.getLineCount()),
          block.leftLines,
          false
        )
      })
      refreshMergeOverlays()
      scheduleCenterEditDecor()
    } finally {
      syncing = false
    }
    notify()
  })

  rebuild()
  // 决策按钮要跟随中栏滚动/布局变化刷新位置
  const scrollListener = centerEditor.onDidScrollChange(updateActionPositions)
  const layoutListener = centerEditor.onDidLayoutChange(updateActionPositions)
  // 左右任一侧变化（编辑/清空/粘贴/交换）都意味着合并前提变了，防抖后中栏重算
  const leftListener = leftModel.onDidChangeContent(scheduleRebuild)
  const rightListener = rightModel.onDidChangeContent(scheduleRebuild)

  return {
    resolve,
    resolveAll,
    rebuild,
    getStats,
    setHideUnchanged,
    goToBlock,
    getBlockIndexAtLine,
    onDidChange(listener: () => void) {
      listeners.push(listener)
    },
    dispose() {
      if (rebuildTimer !== undefined) {
        clearTimeout(rebuildTimer)
        rebuildTimer = undefined
      }
      if (editDecorTimer !== undefined) {
        clearTimeout(editDecorTimer)
        editDecorTimer = undefined
      }
      contentListener.dispose()
      leftListener.dispose()
      rightListener.dispose()
      scrollListener.dispose()
      layoutListener.dispose()
      ;([leftEditor, centerEditor, rightEditor] as const).forEach((editor) =>
        editor.updateOptions({ glyphMargin: false })
      )
      // 编辑器未必立刻销毁（模式切换走 mount/unmount），把隐藏行还原干净
      ;([leftEditor, centerEditor, rightEditor] as const).forEach((editor) =>
        applyHiddenAreas(editor, [])
      )
      if (leftActionLayer) {
        leftActionLayer.remove()
        leftActionLayer = undefined
        leftActionItems = []
      }
      if (rightActionLayer) {
        rightActionLayer.remove()
        rightActionLayer = undefined
        rightActionItems = []
      }
      const ids = blocks.map((block) => block.decorId).filter(Boolean)
      if (ids.length) {
        centerModel.deltaDecorations(ids, [])
      }
      if (centerEditDecorIds.length) {
        centerModel.deltaDecorations(centerEditDecorIds, [])
      }
      if (leftDecorIds.length) {
        leftModel.deltaDecorations(leftDecorIds, [])
      }
      if (rightDecorIds.length) {
        rightModel.deltaDecorations(rightDecorIds, [])
      }
      centerEditor.changeViewZones((accessor) =>
        centerPadIds.forEach((id) => accessor.removeZone(id))
      )
      leftEditor.changeViewZones((accessor) => leftPadIds.forEach((id) => accessor.removeZone(id)))
      rightEditor.changeViewZones((accessor) =>
        rightPadIds.forEach((id) => accessor.removeZone(id))
      )
      blocks = []
    }
  }
}

export type MergeController = ReturnType<typeof createMergeController>
