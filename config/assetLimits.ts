import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { parseSync, type Plugin, type Rolldown } from 'vite'

export const maxAssetBytes = 1_000_000

const literalPrefix = 'virtual:asset-literal:'
const literalId = `\0${literalPrefix}`
const workerCompressionLevel = 9

export const assetGroups = [
  { name: 'vue', test: /\/node_modules\/(?:vue|vue-router|@vue\/[^/]+)\// },
  { name: 'jsoneditor', test: /\/node_modules\/jsoneditor\// },
  { name: 'monaco', test: /\/node_modules\/monaco-editor\//, maxSize: 650_000 },
  { name: 'drawing', test: /\/node_modules\/@excalidraw\/excalidraw\//, maxSize: 650_000 },
  {
    name: (id: string) => `data-${id.slice(literalId.length)}`,
    test: (id: string) => id.startsWith(literalId),
    priority: 10
  }
] satisfies NonNullable<
  Exclude<Rolldown.OutputOptions['codeSplitting'], boolean | undefined>['groups']
>

// These bundles embed data such as dictionaries, fonts and a worker URL in string literals.
export function splitEmbeddedData(): Plugin {
  const fragments = new Map<string, string>()
  return {
    name: 'split-embedded-data',
    apply: 'build',
    resolveId(id) {
      if (fragments.has(id)) return `\0${id}`
    },
    load(id) {
      if (id.startsWith(literalId)) return fragments.get(id.slice(1))
    },
    transform(code, id) {
      if (
        !id.includes('/node_modules/') ||
        !id.endsWith('.js') ||
        Buffer.byteLength(code) <= maxAssetBytes
      )
        return

      const { program } = parseSync(id, code)
      const isModule = program.body.some(
        ({ type }) => type === 'ImportDeclaration' || type.startsWith('Export')
      )
      const imports = new Map<string, string>()
      const edits: { start: number; end: number; replacement: string }[] = []

      const visit = (value: unknown, expression = false) => {
        if (!value || typeof value !== 'object') return
        if (Array.isArray(value)) {
          for (const item of value) visit(item, expression)
          return
        }
        const node = value as { type?: string; value?: unknown; start: number; end: number }
        if (
          expression &&
          node.type === 'Literal' &&
          typeof node.value === 'string' &&
          Buffer.byteLength(node.value) > 64_000
        ) {
          const names: string[] = []
          // A JSON string can expand to six encoded bytes per UTF-16 code unit.
          for (let offset = 0; offset < node.value.length; offset += 150_000) {
            const source = JSON.stringify(node.value.slice(offset, offset + 150_000))
            const hash = createHash('sha256').update(source).digest('hex').slice(0, 16)
            const specifier = literalPrefix + hash
            fragments.set(specifier, `export default ${source};`)
            if (!imports.has(specifier)) imports.set(specifier, `__assetLiteral_${hash}`)
            const reference = isModule
              ? imports.get(specifier)!
              : `require(${JSON.stringify(specifier)}).default`
            names.push(reference)
          }
          edits.push({ start: node.start, end: node.end, replacement: `(${names.join(' + ')})` })
          return
        }
        for (const [key, child] of Object.entries(node)) {
          visit(
            child,
            (node.type === 'VariableDeclarator' && key === 'init') ||
              (node.type === 'AssignmentExpression' && key === 'right') ||
              (node.type === 'CallExpression' && key === 'arguments')
          )
        }
      }

      visit(program)
      if (!edits.length) return
      let result = code
      for (const { start, end, replacement } of edits.sort((a, b) => b.start - a.start)) {
        result = result.slice(0, start) + replacement + result.slice(end)
      }
      if (isModule) {
        result =
          Array.from(imports, ([id, name]) => `import ${name} from ${JSON.stringify(id)};`).join(
            '\n'
          ) +
          '\n' +
          result
      }
      return result
    }
  }
}

function workerBootstrap(parts: string[]) {
  return `(() => {
  const pending = [];
  const enqueue = event => pending.push(event);
  self.addEventListener('message', enqueue);
  Promise.all(${JSON.stringify(parts)}.map(async name => {
    const response = await fetch(new URL(name, self.location.href));
    if (!response.ok) throw new Error('Cannot load worker payload: ' + name);
    return response.arrayBuffer();
  })).then(async chunks => {
    const stream = new Blob(chunks).stream().pipeThrough(new DecompressionStream('gzip'));
    const script = await new Response(stream).blob();
    const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    try { self.importScripts(url); } finally { URL.revokeObjectURL(url); }
    self.removeEventListener('message', enqueue);
    for (const event of pending) self.dispatchEvent(event);
  }).catch(error => { setTimeout(() => { throw error; }); });
})();`
}

// Classic workers are standalone bundles. Split their compressed payload when the compiler
// contains functions that cannot be separated at module boundaries.
export function splitLargeWorkers(): Plugin {
  return {
    name: 'split-large-workers',
    augmentChunkHash: () => `${maxAssetBytes}:${workerCompressionLevel}:${workerBootstrap([])}`,
    generateBundle: {
      order: 'post',
      handler(output, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk' || Buffer.byteLength(chunk.code) <= maxAssetBytes) continue
          if (output.format !== 'iife' || chunk.imports.length || chunk.dynamicImports.length) {
            this.error(`Cannot split worker with external dependencies: ${chunk.fileName}`)
          }
          const compressed = gzipSync(chunk.code, { level: workerCompressionLevel })
          const parts: string[] = []
          for (let offset = 0; offset < compressed.length; offset += maxAssetBytes) {
            const fileName = `${chunk.fileName}.part${parts.length}.bin`
            this.emitFile({
              type: 'asset',
              fileName,
              source: compressed.subarray(offset, offset + maxAssetBytes)
            })
            parts.push(basename(fileName))
          }
          chunk.code = workerBootstrap(parts)
        }
      }
    }
  }
}

export function enforceAssetLimit(): Plugin {
  return {
    name: 'enforce-asset-limit',
    apply: 'build',
    async writeBundle({ dir }) {
      if (!dir) return
      const entries = await readdir(dir, { recursive: true, withFileTypes: true })
      const oversized = await Promise.all(
        entries
          .filter((entry) => entry.isFile())
          .map(async (entry) => {
            const file = join(entry.parentPath, entry.name)
            const { size } = await stat(file)
            return size > maxAssetBytes ? `${file} (${size} bytes)` : null
          })
      )
      const files = oversized.filter(Boolean)
      if (files.length) this.error(`Files exceeding ${maxAssetBytes} bytes:\n${files.join('\n')}`)
    }
  }
}
