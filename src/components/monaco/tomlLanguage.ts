import * as monaco from 'monaco-editor/editor/editor.api'

// Monaco 0.58 没有独立的 toml 语言（此前一直借 ini 顶替，状态条里显示的语言对不上），
// 这里按 TOML 规范注册一个 monarch 词法：表头、键、三类字符串、数字、布尔、注释分开着色
const tomlMonarch: monaco.languages.IMonarchLanguage = {
  tokenizer: {
    root: [
      [/#.*$/, 'comment'],
      [/\[\[/, { token: 'delimiter.square', next: '@arrayTable' }],
      [/\[/, { token: 'delimiter.square', next: '@table' }],
      [/"""/, { token: 'string', next: '@multilineDouble' }],
      [/'''/, { token: 'string', next: '@multilineSingle' }],
      [/"(?:[^"\\\r\n]|\\.)*"/, 'string'],
      // 未闭合的字符串一直吞到行尾，标红提示
      [/"(?:[^"\\\r\n]|\\.)*$/, 'string.invalid'],
      [/'[^'\r\n]*'/, 'string'],
      // 键名：裸键、点分隔键，后面跟等号
      [/[\w-]+(?:\.[\w-]+)*(?=[ \t]*=)/, 'variable.name'],
      [/"[^"\r\n]*(?=[ \t]*=)/, 'variable.name'],
      [/'[^'\r\n]*(?=[ \t]*=)/, 'variable.name'],
      [/\b(?:true|false)\b/, 'keyword.boolean'],
      [/[+-]?0x[\da-fA-F_]+/, 'number.hex'],
      [/[+-]?0o[0-7_]+/, 'number.octal'],
      [/[+-]?0b[01_]+/, 'number.binary'],
      [/[+-]?(?:\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d[\d_]*)?)/, 'number'],
      [/[=:,.{}]/, 'delimiter'],
      [/[\s]+/, ''],
      [/./, '']
    ],
    table: [
      [/[^\]]+/, 'type.identifier'],
      [/\]/, { token: 'delimiter.square', next: '@pop' }]
    ],
    arrayTable: [
      [/[^\]]+/, 'type.identifier'],
      [/\]\]/, { token: 'delimiter.square', next: '@pop' }]
    ],
    multilineDouble: [
      [/[ \t]*"""/, { token: 'string', next: '@pop' }],
      [/.*$/, 'string']
    ],
    multilineSingle: [
      [/[ \t]*'''/, { token: 'string', next: '@pop' }],
      [/.*$/, 'string']
    ]
  }
}

monaco.languages.register({ id: 'toml', extensions: ['.toml'], aliases: ['TOML', 'toml'] })
monaco.languages.setMonarchTokensProvider('toml', tomlMonarch)
monaco.languages.setLanguageConfiguration('toml', {
  comments: { lineComment: '#' },
  brackets: [
    ['[', ']'],
    ['{', '}']
  ],
  autoClosingPairs: [
    { open: '[', close: ']' },
    { open: '{', close: '}' },
    { open: '"', close: '"' },
    { open: "'", close: "'" }
  ],
  surroundingPairs: [
    { open: '[', close: ']' },
    { open: '{', close: '}' },
    { open: '"', close: '"' },
    { open: "'", close: "'" }
  ]
})
