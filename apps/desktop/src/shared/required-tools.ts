export type ToolId = 'tmux'

type ToolLevel = 'required' | 'optional'

export type HostOs = 'darwin' | 'linux' | 'windows' | 'unknown'

export type PackageManager = 'brew' | 'apt' | 'dnf' | 'pacman' | 'zypper' | 'none'

type ToolDetect = { readonly kind: 'bin'; readonly name: string }

interface ToolInstallRecipes {
  readonly brew?: string
  readonly apt?: string
  readonly dnf?: string
  readonly pacman?: string
  readonly zypper?: string
  readonly other?: string
}

export interface RequiredTool {
  readonly id: ToolId
  readonly label: string
  readonly why: string
  readonly level: ToolLevel
  readonly platforms: readonly HostOs[]
  readonly detect: ToolDetect
  readonly install: ToolInstallRecipes
}

export const HOMEBREW_INSTALL_COMMAND =
  '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'

export const REQUIRED_TOOLS: readonly RequiredTool[] = [
  {
    id: 'tmux',
    label: 'tmux',
    why: 'Runs and lasting terminals need a tmux session on the host.',
    level: 'required',
    platforms: ['darwin', 'linux'],
    detect: { kind: 'bin', name: 'tmux' },
    install: {
      brew: 'brew install tmux',
      apt: 'sudo apt-get install -y tmux',
      dnf: 'sudo dnf install -y tmux',
      pacman: 'sudo pacman -S --noconfirm tmux',
      zypper: 'sudo zypper install -y tmux',
    },
  },
]

export function toolsForOs(os: HostOs): readonly RequiredTool[] {
  return REQUIRED_TOOLS.filter((tool) => tool.platforms.includes(os))
}

export function parseHostOs(unameS: string): HostOs {
  const value = unameS.trim().toLowerCase()
  if (value === 'darwin') return 'darwin'
  if (value === 'linux') return 'linux'
  if (value.startsWith('mingw') || value.startsWith('msys') || value === 'windows_nt') {
    return 'windows'
  }
  return 'unknown'
}

export function parsePackageManager(raw: string): PackageManager {
  const value = raw.trim().toLowerCase()
  if (value === 'brew' || value === 'homebrew') return 'brew'
  if (value === 'apt' || value === 'apt-get') return 'apt'
  if (value === 'dnf' || value === 'yum') return 'dnf'
  if (value === 'pacman') return 'pacman'
  if (value === 'zypper') return 'zypper'
  return 'none'
}

export function installCommandFor(
  tool: RequiredTool,
  os: HostOs,
  pkg: PackageManager,
): string | null {
  if (!tool.platforms.includes(os)) return null
  if (pkg === 'brew' && tool.install.brew) return tool.install.brew
  if (pkg === 'apt' && tool.install.apt) return tool.install.apt
  if (pkg === 'dnf' && tool.install.dnf) return tool.install.dnf
  if (pkg === 'pacman' && tool.install.pacman) return tool.install.pacman
  if (pkg === 'zypper' && tool.install.zypper) return tool.install.zypper
  return tool.install.other ?? null
}

export function setupProbeScript(): string {
  const bins = REQUIRED_TOOLS.map((tool) => {
    const name = tool.detect.name
    return `if command -v ${shellToken(name)} >/dev/null 2>&1; then echo 'tool ${tool.id} present'; else echo 'tool ${tool.id} missing'; fi`
  })
  return `set -u
PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"; export PATH
os=$(uname -s 2>/dev/null || echo unknown)
echo "os $os"
pkg=none
case "$(uname -s 2>/dev/null || true)" in
  Darwin)
    if command -v brew >/dev/null 2>&1; then pkg=brew; fi
    ;;
  Linux)
    if command -v apt-get >/dev/null 2>&1; then pkg=apt
    elif command -v dnf >/dev/null 2>&1; then pkg=dnf
    elif command -v yum >/dev/null 2>&1; then pkg=dnf
    elif command -v pacman >/dev/null 2>&1; then pkg=pacman
    elif command -v zypper >/dev/null 2>&1; then pkg=zypper
    fi
    ;;
esac
echo "pkg $pkg"
${bins.join('\n')}
deps=$(tr -d '\\n' <"\${MARU_HOME:-$HOME/.maru}/deps/status.json" 2>/dev/null || true)
if [ -n "$deps" ]; then echo "deps $deps"; fi
exit 0
`
}

function shellToken(value: string): string {
  return /^[A-Za-z0-9._/=:@%+-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`
}

type BackgroundState = 'present' | 'installing' | 'installed' | 'failed' | 'manual'

export interface BackgroundTool {
  readonly id: 'tmux' | 'cua-driver'
  readonly version: string | null
  readonly state: BackgroundState
  readonly reason: string | null
  readonly command: string | null
}

export interface SetupProbeResult {
  readonly os: HostOs
  readonly packageManager: PackageManager
  readonly tools: Readonly<Record<ToolId, boolean>>
  readonly background: readonly BackgroundTool[]
  readonly problem: string | null
}

const BACKGROUND_STATES = new Set(['present', 'installing', 'installed', 'failed', 'manual'])
const TEXT_MAX = 600

function boundedText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= TEXT_MAX ? value : null
}

function parseBackgroundStatus(json: string): readonly BackgroundTool[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    return []
  }
  const list =
    typeof parsed === 'object' && parsed !== null ? (parsed as { tools?: unknown }).tools : null
  if (!Array.isArray(list)) return []
  const rows: BackgroundTool[] = []
  for (const entry of list as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue
    const row = entry as Record<string, unknown>
    const id = row['id']
    const state = row['state']
    if ((id !== 'tmux' && id !== 'cua-driver') || typeof state !== 'string') continue
    if (!BACKGROUND_STATES.has(state)) continue
    rows.push({
      id,
      version: boundedText(row['version']),
      state: state as BackgroundState,
      reason: boundedText(row['reason']),
      command: boundedText(row['command']),
    })
  }
  return rows
}

export function backgroundNotices(probe: SetupProbeResult): readonly BackgroundTool[] {
  return probe.background.filter((row) => row.state === 'installing' || row.state === 'failed')
}

const EMPTY_TOOLS: Record<ToolId, boolean> = {
  tmux: false,
}

export function parseSetupProbe(stdout: string, problem: string | null = null): SetupProbeResult {
  const tools: Record<ToolId, boolean> = { ...EMPTY_TOOLS }
  let os: HostOs = 'unknown'
  let packageManager: PackageManager = 'none'
  let background: readonly BackgroundTool[] = []
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('deps ')) {
      background = parseBackgroundStatus(line.slice(5))
      continue
    }
    const [tag, a = '', b = ''] = line.split(/\s+/)
    if (tag === 'os') os = parseHostOs(a)
    else if (tag === 'pkg') packageManager = parsePackageManager(a)
    else if (tag === 'tool' && (b === 'present' || b === 'missing')) {
      if (a === 'tmux') tools[a] = b === 'present'
    }
  }
  return { os, packageManager, tools, background, problem }
}

export interface SetupToolRow {
  readonly tool: RequiredTool
  readonly present: boolean
  readonly command: string | null
  readonly needsHomebrew: boolean
}

export function setupRowsFor(probe: SetupProbeResult): readonly SetupToolRow[] {
  return toolsForOs(probe.os).map((tool) => {
    const present = probe.tools[tool.id] === true
    const needsHomebrew =
      probe.os === 'darwin' &&
      probe.packageManager === 'none' &&
      Boolean(tool.install.brew) &&
      !tool.install.other
    const command = needsHomebrew ? null : installCommandFor(tool, probe.os, probe.packageManager)
    return { tool, present, command, needsHomebrew }
  })
}

export function missingRequired(probe: SetupProbeResult): readonly RequiredTool[] {
  return setupRowsFor(probe)
    .filter((row) => row.tool.level === 'required' && !row.present)
    .map((row) => row.tool)
}
