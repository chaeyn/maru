import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import type { UpdateEligibility } from '../../shared/updater'
import { disableReason, updatesAllowed } from '../../shared/updater'

export type AppLike = {
  isPackaged: boolean
}

export type ExecAsync = (file: string, args: string[]) => Promise<unknown>

const execFileAsync: ExecAsync = (file, args) =>
  new Promise((done, fail) => {
    execFile(file, args, (error) => (error ? fail(error) : done(undefined)))
  })

export async function isMacAppCodeSigned(
  targetPath: string,
  exec: ExecAsync = execFileAsync,
): Promise<boolean> {
  try {
    await exec('codesign', ['--verify', '--deep', '--strict', targetPath])
    return true
  } catch {
    return false
  }
}

export function macAppBundleFromExecPath(execPath: string): string {
  return resolve(execPath, '..', '..', '..')
}

export async function readUpdateEligibility(
  app: AppLike,
  platform: NodeJS.Platform,
  execPath: string = process.execPath,
  exec?: ExecAsync,
): Promise<UpdateEligibility> {
  const isCodeSigned =
    platform === 'darwin' && app.isPackaged
      ? await isMacAppCodeSigned(macAppBundleFromExecPath(execPath), exec)
      : false
  return {
    isPackaged: app.isPackaged,
    platform,
    isCodeSigned,
  }
}

export function initialDisabledStatus(eligibility: UpdateEligibility) {
  const reason = disableReason(eligibility)
  if (!reason) return null
  return { kind: 'disabled' as const, reason }
}

export { updatesAllowed }
