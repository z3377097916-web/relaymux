/**
 * 零依赖终端 ANSI 配色与美化输出辅助工具。
 * 自动遵守 NO_COLOR 环境变量与非 TTY 输出场景。
 */

const USE_COLOR = !process.env.NO_COLOR && process.stdout.isTTY !== false

const paint = (code) => (text) => (USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : String(text))

export const c = {
  bold: paint('1'),
  dim: paint('2'),
  cyan: paint('36'),
  blue: paint('34'),
  magenta: paint('35'),
  green: paint('32'),
  yellow: paint('33'),
  red: paint('31'),
  gray: paint('90'),
}

export function renderHeader(title, subtitle = '') {
  const line = '─'.repeat(Math.max(48, title.length + 12))
  const parts = [
    c.cyan(line),
    `${c.bold(c.cyan('⚡ RelayMux'))}  ${c.bold(title)}`,
  ]
  if (subtitle) parts.push(c.dim(subtitle))
  parts.push(c.cyan(line))
  return parts.join('\n')
}

export function renderTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(
      stripAnsi(String(h)).length,
      ...rows.map((r) => stripAnsi(String(r[i] ?? '')).length),
    ),
  )

  const pad = (val, width) => {
    const raw = String(val ?? '')
    const visible = stripAnsi(raw).length
    return raw + ' '.repeat(Math.max(0, width - visible))
  }

  const sep = widths.map((w) => '─'.repeat(w)).join('──')
  const headLine = headers.map((h, i) => c.bold(pad(h, widths[i]))).join('  ')
  const body = rows.map((r) => r.map((cell, i) => pad(cell, widths[i])).join('  '))
  return [headLine, c.dim(sep), ...body].join('\n')
}

export function colorizeDiff(diffText = '') {
  return String(diffText)
    .split('\n')
    .map((line) => {
      if (line.startsWith('+++') || line.startsWith('---')) return c.bold(line)
      if (line.startsWith('+')) return c.green(line)
      if (line.startsWith('-')) return c.red(line)
      if (line.startsWith('@@')) return c.cyan(line)
      return line
    })
    .join('\n')
}

export function stripAnsi(str) {
  // eslint-disable-next-line no-control-regex
  return String(str).replace(/\x1b\[[0-9;]*m/g, '')
}
