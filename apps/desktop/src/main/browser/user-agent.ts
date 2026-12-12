type ChromeBrand = {
  brand: string
  version: string
}

type ChromeClientHintHeaders = {
  'User-Agent': string
  'sec-ch-ua': string
  'sec-ch-ua-full-version-list': string
  'sec-ch-ua-mobile': string
  'sec-ch-ua-platform': string
  'sec-ch-ua-arch': string
  'sec-ch-ua-bitness': string
  'sec-ch-ua-model': string
  'sec-ch-ua-platform-version': string
  'sec-ch-ua-full-version': string
  'sec-ch-ua-wow64': string
}

type ChromeCompatProfile = {
  chromeVersion: string
  major: string
  userAgent: string
  platformLabel: 'macOS' | 'Windows' | 'Linux'
  platformVersion: string
  architecture: 'x86' | 'arm'
  bitness: '64'
  brands: ChromeBrand[]
  fullVersionList: ChromeBrand[]
  headers: ChromeClientHintHeaders
}

const GREASE_BRAND = 'Not?A_Brand'
const GREASE_MAJOR = '99'
const GREASE_FULL = '99.0.0.0'

function normalizeChromeVersion(chromeVersion: string): string {
  const trimmed = chromeVersion.trim()
  if (!trimmed) return '0.0.0.0'
  return trimmed
}

export function chromeMajorVersion(chromeVersion: string): string {
  const full = normalizeChromeVersion(chromeVersion)
  return full.split('.')[0] || '0'
}

function chromePlatformLabel(
  platform: NodeJS.Platform = process.platform,
): ChromeCompatProfile['platformLabel'] {
  if (platform === 'darwin') return 'macOS'
  if (platform === 'win32') return 'Windows'
  return 'Linux'
}

function chromePlatformVersion(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') return '14.0.0'
  if (platform === 'win32') return '15.0.0'
  return '6.5.0'
}

function chromeArchitecture(arch: NodeJS.Architecture = process.arch): 'x86' | 'arm' {
  return arch === 'arm64' || arch === 'arm' ? 'arm' : 'x86'
}

export function chromeUserAgent(
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const chrome = normalizeChromeVersion(chromeVersion)
  if (platform === 'darwin') {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
  }
  if (platform === 'win32') {
    return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
  }
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
}

export function chromeBrandList(chromeVersion: string): {
  brands: ChromeBrand[]
  fullVersionList: ChromeBrand[]
} {
  const full = normalizeChromeVersion(chromeVersion)
  const major = chromeMajorVersion(full)
  const brands: ChromeBrand[] = [
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
    { brand: GREASE_BRAND, version: GREASE_MAJOR },
  ]
  const fullVersionList: ChromeBrand[] = [
    { brand: 'Chromium', version: full },
    { brand: 'Google Chrome', version: full },
    { brand: GREASE_BRAND, version: GREASE_FULL },
  ]
  return { brands, fullVersionList }
}

function formatClientHintList(brands: ChromeBrand[]): string {
  return brands.map(({ brand, version }) => `"${brand}";v="${version}"`).join(', ')
}

export function chromeClientHintHeaders(
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): ChromeClientHintHeaders {
  const profile = chromeCompatProfile(chromeVersion, platform, arch)
  return profile.headers
}

export function chromeCompatProfile(
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): ChromeCompatProfile {
  const full = normalizeChromeVersion(chromeVersion)
  const major = chromeMajorVersion(full)
  const { brands, fullVersionList } = chromeBrandList(full)
  const platformLabel = chromePlatformLabel(platform)
  const platformVersion = chromePlatformVersion(platform)
  const architecture = chromeArchitecture(arch)
  const userAgent = chromeUserAgent(full, platform)

  const headers: ChromeClientHintHeaders = {
    'User-Agent': userAgent,
    'sec-ch-ua': formatClientHintList(brands),
    'sec-ch-ua-full-version-list': formatClientHintList(fullVersionList),
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': `"${platformLabel}"`,
    'sec-ch-ua-arch': `"${architecture}"`,
    'sec-ch-ua-bitness': '"64"',
    'sec-ch-ua-model': '""',
    'sec-ch-ua-platform-version': `"${platformVersion}"`,
    'sec-ch-ua-full-version': `"${full}"`,
    'sec-ch-ua-wow64': '?0',
  }

  return {
    chromeVersion: full,
    major,
    userAgent,
    platformLabel,
    platformVersion,
    architecture,
    bitness: '64',
    brands,
    fullVersionList,
    headers,
  }
}

export function chromeCompatMainWorldScript(
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): string {
  const profile = chromeCompatProfile(chromeVersion, platform, arch)
  const payload = JSON.stringify({
    brands: profile.brands,
    fullVersionList: profile.fullVersionList,
    platform: profile.platformLabel,
    platformVersion: profile.platformVersion,
    architecture: profile.architecture,
    bitness: profile.bitness,
    uaFullVersion: profile.chromeVersion,
  })

  return `(() => {
  try {
    const data = ${payload};
    const low = {
      brands: data.brands,
      mobile: false,
      platform: data.platform,
      getHighEntropyValues: async (hints) => {
        const all = {
          architecture: data.architecture,
          bitness: data.bitness,
          brands: data.brands,
          fullVersionList: data.fullVersionList,
          mobile: false,
          model: '',
          platform: data.platform,
          platformVersion: data.platformVersion,
          uaFullVersion: data.uaFullVersion,
          wow64: false,
        };
        if (!Array.isArray(hints) || hints.length === 0) return all;
        const out = { brands: data.brands, mobile: false, platform: data.platform };
        for (const hint of hints) {
          if (Object.prototype.hasOwnProperty.call(all, hint)) out[hint] = all[hint];
        }
        return out;
      },
      toJSON: () => ({ brands: data.brands, mobile: false, platform: data.platform }),
    };
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      get: () => low,
      configurable: true,
    });
    Object.defineProperty(Navigator.prototype, 'webdriver', {
      get: () => undefined,
      configurable: true,
    });
    const t = Date.now() / 1000;
    const chrome = window.chrome || {};
    chrome.app = chrome.app || {
      isInstalled: false,
      InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
      RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
    };
    chrome.csi = chrome.csi || function () {
      return { startE: Date.now(), onloadT: Date.now(), pageT: 1000, tran: 15 };
    };
    chrome.loadTimes = chrome.loadTimes || function () {
      return {
        requestTime: t,
        startLoadTime: t,
        commitLoadTime: t,
        finishDocumentLoadTime: t,
        finishLoadTime: t,
        firstPaintTime: t,
        firstPaintAfterLoadTime: 0,
        navigationType: 'Other',
        wasFetchedViaSpdy: true,
        wasNpnNegotiated: true,
        npnNegotiatedProtocol: 'h2',
        wasAlternateProtocolAvailable: false,
        connectionInfo: 'h2',
      };
    };
    chrome.runtime = chrome.runtime || {
      OnInstalledReason: {},
      OnRestartRequiredReason: {},
      PlatformArch: {},
      PlatformOs: {},
      connect: function () {},
      sendMessage: function () {},
    };
    window.chrome = chrome;
  } catch (_) {
    /* never break the page */
  }
})();`
}

export function chromeCompatPreloadSource(
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): string {
  const mainWorld = chromeCompatMainWorldScript(chromeVersion, platform, arch)
  return `'use strict';
try {
  const { webFrame } = require('electron');
  void webFrame.executeJavaScript(${JSON.stringify(mainWorld)});
} catch (_) {
  /* guest pages must still load if injection fails */
}
`
}

function isClientHintHeaderName(name: string): boolean {
  return /^(user-agent|sec-ch-ua\b)/i.test(name)
}

export function withoutClientHintHeaders(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!isClientHintHeaderName(key)) next[key] = value
  }
  return next
}

export function applyChromeClientHintHeaders(
  headers: Record<string, string>,
  chromeVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: NodeJS.Architecture = process.arch,
): Record<string, string> {
  return {
    ...withoutClientHintHeaders(headers),
    ...chromeClientHintHeaders(chromeVersion, platform, arch),
  }
}
