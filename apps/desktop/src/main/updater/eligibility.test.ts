import { describe, expect, it, vi } from 'vitest'
import { isMacAppCodeSigned, macAppBundleFromExecPath, readUpdateEligibility } from './eligibility'

describe('isMacAppCodeSigned', () => {
  it('returns true when codesign verify succeeds', async () => {
    const exec = vi.fn(async () => undefined)
    expect(await isMacAppCodeSigned('/Applications/Maru.app', exec)).toBe(true)
    expect(exec).toHaveBeenCalledWith('codesign', [
      '--verify',
      '--deep',
      '--strict',
      '/Applications/Maru.app',
    ])
  })

  it('returns false when codesign verify fails', async () => {
    const exec = vi.fn(async () => {
      throw new Error('code object is not signed at all')
    })
    expect(await isMacAppCodeSigned('/tmp/Maru.app', exec)).toBe(false)
  })
})

describe('macAppBundleFromExecPath', () => {
  it('walks up from Contents/MacOS to the .app bundle', () => {
    expect(macAppBundleFromExecPath('/Applications/Maru.app/Contents/MacOS/Maru')).toBe(
      '/Applications/Maru.app',
    )
  })
})

describe('readUpdateEligibility', () => {
  it('does not treat a packaged Linux process as code-signed', async () => {
    const eligibility = await readUpdateEligibility({ isPackaged: true }, 'linux')
    expect(eligibility).toEqual({
      isPackaged: true,
      platform: 'linux',
      isCodeSigned: false,
    })
  })

  it('does not treat unpackaged mac as signed', async () => {
    const eligibility = await readUpdateEligibility({ isPackaged: false }, 'darwin')
    expect(eligibility.isCodeSigned).toBe(false)
    expect(eligibility.isPackaged).toBe(false)
  })

  it('returns before codesign finishes only when the caller does not await it', async () => {
    let finish: () => void = () => {}
    const exec = vi.fn(() => new Promise<unknown>((done) => (finish = () => done(undefined))))
    const pending = readUpdateEligibility(
      { isPackaged: true },
      'darwin',
      '/Applications/Maru.app/Contents/MacOS/Maru',
      exec,
    )
    expect(exec).toHaveBeenCalledOnce()
    finish()
    expect(await pending).toEqual({ isPackaged: true, platform: 'darwin', isCodeSigned: true })
  })
})
