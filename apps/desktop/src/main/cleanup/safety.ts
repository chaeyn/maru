import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { CleanupRefuseReason } from '../../shared/cleanup'

const execFileAsync = promisify(execFile)

export interface GitRunner {
  (args: readonly string[], cwd: string): Promise<{ ok: boolean; stdout: string }>
}

const defaultGit: GitRunner = async (args, cwd) => {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
    })
    return { ok: true, stdout }
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string }
    return { ok: false, stdout: err.stdout ?? err.stderr ?? '' }
  }
}

export async function refuseWorktree(
  path: string,
  git: GitRunner = defaultGit,
): Promise<CleanupRefuseReason | null> {
  const status = await git(['status', '--porcelain'], path)
  if (!status.ok) return 'protected'
  if (status.stdout.trim() !== '') return 'dirty-worktree'

  const upstream = await git(['rev-parse', '--abbrev-ref', '@{u}'], path)
  if (!upstream.ok || upstream.stdout.trim() === '') return 'no-upstream'

  const unpushed = await git(['rev-list', '--count', '@{u}..HEAD'], path)
  if (!unpushed.ok) return 'protected'
  const count = Number(unpushed.stdout.trim())
  if (!Number.isFinite(count) || count > 0) return 'unpushed-commits'
  return null
}

export function refuseRun(state: string): CleanupRefuseReason | null {
  return state === 'running' ? 'running-run' : null
}

export function refuseAge(ageDays: number, maxAgeDays: number): CleanupRefuseReason | null {
  return ageDays < maxAgeDays ? 'too-new' : null
}
