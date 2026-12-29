export type Rgba = { r: number; g: number; b: number; a: number }

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

const NAMED: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  transparent: '#00000000'
}

/** 认得 hex（3/4/6/8 位）、rgb/rgba、hsl/hsla、oklch、几个常用色名 */
export const parseColor = (input: string): Rgba | null => {
  const text = input.trim().toLowerCase()
  if (!text) {
    return null
  }
  const named = NAMED[text]
  if (named) {
    return parseColor(named)
  }
  if (text.startsWith('#')) {
    const hex = text.slice(1)
    if (![3, 4, 6, 8].includes(hex.length) || !/^[\da-f]+$/.test(hex)) {
      return null
    }
    if (hex.length <= 4) {
      const [r, g, b, a] = hex.split('')
      return {
        r: parseInt(r + r, 16),
        g: parseInt(g + g, 16),
        b: parseInt(b + b, 16),
        a: a ? parseInt(a + a, 16) / 255 : 1
      }
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    }
  }
  const fn = /^(rgb|rgba|hsl|hsla)\(([^)]*)\)$/.exec(text.replace(/\s+/g, ' '))
  if (fn) {
    // 逗号语法和 CSS Color 4 的空格语法（含独立的 / alpha）都吃
    const parts = (fn[2].includes(',') ? fn[2].split(',') : fn[2].replace(/\//g, ' ').split(/\s+/))
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length < 3) {
      return null
    }
    const unit = (value: string) =>
      value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value)
    const alpha = parts[3] !== undefined ? unit(parts[3]) : 1
    if (fn[1].startsWith('rgb')) {
      const rgb = parts
        .slice(0, 3)
        .map((part) => (part.endsWith('%') ? unit(part) * 255 : parseFloat(part)))
      if (rgb.some((value) => !Number.isFinite(value))) {
        return null
      }
      return {
        r: clamp(rgb[0], 0, 255),
        g: clamp(rgb[1], 0, 255),
        b: clamp(rgb[2], 0, 255),
        a: clamp(alpha)
      }
    }
    const h = parseFloat(parts[0]) % 360
    const s = unit(parts[1])
    const l = unit(parts[2])
    if (![h, s, l].every((value) => Number.isFinite(value))) {
      return null
    }
    return { ...hslToRgb(h, clamp(s), clamp(l)), a: clamp(alpha) }
  }
  const oklch = /^oklch\(([^)]*)\)$/.exec(text.replace(/\s+/g, ' '))
  if (oklch) {
    const parts = (
      oklch[1].includes(',') ? oklch[1].split(',') : oklch[1].replace(/\//g, ' ').split(/\s+/)
    )
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length < 3) {
      return null
    }
    const unit = (value: string) =>
      value.endsWith('%') ? parseFloat(value) / 100 : parseFloat(value)
    const l = unit(parts[0])
    const c = parseFloat(parts[1])
    const h = parseFloat(parts[2])
    const alpha = parts[3] !== undefined ? unit(parts[3]) : 1
    if (![l, c, h].every((value) => Number.isFinite(value))) {
      return null
    }
    return { ...oklchToRgb(l, Math.max(0, c), ((h % 360) + 360) % 360), a: clamp(alpha) }
  }
  return null
}

export const hslToRgb = (h: number, s: number, l: number) => {
  const k = (n: number) => (n + h / 30) % 12
  const f = (n: number) =>
    l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return {
    r: Math.round(clamp(f(0)) * 255),
    g: Math.round(clamp(f(8)) * 255),
    b: Math.round(clamp(f(4)) * 255)
  }
}

export const rgbToHsl = ({ r, g, b }: Rgba) => {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min
  let h = 0
  if (delta) {
    if (max === rn) {
      h = ((gn - bn) / delta) % 6
    } else if (max === gn) {
      h = (bn - rn) / delta + 2
    } else {
      h = (rn - gn) / delta + 4
    }
  }
  h = Math.round(h * 60)
  if (h < 0) {
    h += 360
  }
  const l = (max + min) / 2
  const s = delta ? delta / (1 - Math.abs(2 * l - 1)) : 0
  return { h, s, l }
}

export const rgbToHex = ({ r, g, b, a }: Rgba, withAlpha = false) => {
  const body = [r, g, b]
    .map((value) =>
      Math.round(clamp(value, 0, 255))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
  return withAlpha && a < 1
    ? `#${body}${Math.round(a * 255)
      .toString(16)
      .padStart(2, '0')}`
    : `#${body}`
}

const toLinear = (channel: number) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

const toSrgb = (value: number) => {
  const c = clamp(value)
  return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)
}

/** OKLab 用线性 sRGB 做底座，转换矩阵取 Björn Ottosson 原版 */
export const rgbToOklch = ({ r, g, b }: Rgba) => {
  const lr = toLinear(r)
  const lg = toLinear(g)
  const lb = toLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.sqrt(A * A + B * B)
  let H = (Math.atan2(B, A) * 180) / Math.PI
  if (H < 0) {
    H += 360
  }
  return { l: L, c: C, h: H }
}

export const oklchToRgb = (l: number, c: number, h: number): Rgba => {
  const hr = (h * Math.PI) / 180
  const A = c * Math.cos(hr)
  const B = c * Math.sin(hr)
  const g1 = l + 0.3963377774 * A + 0.2158037573 * B
  const g2 = l - 0.1055613458 * A - 0.0638541728 * B
  const g3 = l - 0.0894841775 * A - 1.291485548 * B
  const lr = 4.0767416621 * g1 ** 3 - 3.3077115913 * g2 ** 3 + 0.2309699292 * g3 ** 3
  const lg = -1.2684380046 * g1 ** 3 + 2.6097574011 * g2 ** 3 - 0.3413193965 * g3 ** 3
  const lb = -0.0041960863 * g1 ** 3 - 0.7034186147 * g2 ** 3 + 1.707614701 * g3 ** 3
  return { r: toSrgb(lr), g: toSrgb(lg), b: toSrgb(lb), a: 1 }
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits))

/** 各进制的 CSS 写法，oklch/oklab 给的是 CSS Color 4 语法 */
export const colorFormats = (color: Rgba) => {
  const hsl = rgbToHsl(color)
  const oklch = rgbToOklch(color)
  const alpha = color.a < 1
  const a = round(color.a)
  return [
    { label: 'HEX', value: rgbToHex(color) },
    { label: 'HEX（含透明度）', value: rgbToHex(color, true) },
    {
      label: 'RGB',
      value: alpha
        ? `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${a})`
        : `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`
    },
    {
      label: 'HSL',
      value: alpha
        ? `hsla(${hsl.h}, ${round(hsl.s * 100, 1)}%, ${round(hsl.l * 100, 1)}%, ${a})`
        : `hsl(${hsl.h}, ${round(hsl.s * 100, 1)}%, ${round(hsl.l * 100, 1)}%)`
    },
    {
      label: 'OKLCH',
      value: alpha
        ? `oklch(${round(oklch.l * 100, 2)}% ${round(oklch.c, 4)} ${round(oklch.h, 2)} / ${a})`
        : `oklch(${round(oklch.l * 100, 2)}% ${round(oklch.c, 4)} ${round(oklch.h, 2)})`
    },
    { label: 'CSS 变量', value: `--af-color: ${rgbToHex(color)};` }
  ]
}

/** WCAG 相对亮度：sRGB 转线性后按 R/G/B 加权 */
export const relativeLuminance = (color: Rgba) =>
  0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b)

export const contrastRatio = (first: Rgba, second: Rgba) => {
  const a = relativeLuminance(first)
  const b = relativeLuminance(second)
  const light = Math.max(a, b)
  const dark = Math.min(a, b)
  return (light + 0.05) / (dark + 0.05)
}

export type WcagRow = { label: string; need: number; pass: boolean }

/** 1.4.3 正文 AA 4.5、AAA 7；1.4.11 非文本 UI 3:1；大字号（18px 粗体/24px）AA 3 */
export const wcagRows = (ratio: number): WcagRow[] => [
  { label: '正文 AA（4.5:1）', need: 4.5, pass: ratio >= 4.5 },
  { label: '正文 AAA（7:1）', need: 7, pass: ratio >= 7 },
  { label: '大字号 AA（3:1）', need: 3, pass: ratio >= 3 },
  { label: '非文本 UI（3:1）', need: 3, pass: ratio >= 3 }
]

/** 色阶：按 HSL 亮度等分，越接近两端越收敛，给 antd 那种 1~10 阶的手感 */
export const palette = (color: Rgba, steps = 10) => {
  const { h, s } = rgbToHsl(color)
  return Array.from({ length: steps }, (_, index) => {
    const lightness = 0.95 - (index / (steps - 1)) * 0.85
    return {
      step: index + 1,
      color: { ...hslToRgb(h, s, lightness), a: 1 }
    }
  })
}

/** 在现有底色上叠一层半透明色，算实际渲染色用 */
export const blendOver = (top: Rgba, bottom: Rgba): Rgba => {
  const a = top.a
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1
  }
}
