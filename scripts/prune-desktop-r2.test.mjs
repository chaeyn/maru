import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { legacyReason, parseArgs, planLegacy, referencedFolders, selectPrunable, staleArchives } from './prune-desktop-r2.mjs'

const script = fileURLToPath(new URL('./prune-desktop-r2.mjs', import.meta.url))
const skip = process.platform === 'win32' ? 'fake aws is a shell script' : false

const beta = (...ns) => ns.map((n) => `v0.3.0-beta.${n}`)

test('keeps the newest folders of each pre-release channel and never a stable one', () => {
  const folders = ['0', 'v0.2.0', 'v0.3.0', ...beta(1, 2, 3, 4, 5), 'v0.3.0-nightly.1', 'v0.3.0-nightly.2', 'beta', 'dev']
  const prunable = selectPrunable({ folders, referenced: new Set() })
  assert.deepEqual(prunable, beta(1, 2))
})

test('orders by version, not by name', () => {
  const folders = ['v0.2.9-beta.12', 'v0.3.0-beta.2', 'v0.3.0-beta.10', 'v0.10.0-beta.1', 'v0.3.0-beta.9']
  assert.deepEqual(selectPrunable({ folders, referenced: new Set(), keep: 2 }), ['v0.2.9-beta.12', 'v0.3.0-beta.2', 'v0.3.0-beta.9'])
})

test('never selects a folder a feed yml references', () => {
  const folders = beta(1, 2, 3, 4, 5)
  const referenced = new Set(['v0.3.0-beta.1'])
  assert.deepEqual(selectPrunable({ folders, referenced }), ['v0.3.0-beta.2'])
})

test('a channel limits the prune to that channel', () => {
  const folders = [...beta(1, 2, 3, 4), 'v0.3.0-nightly.1', 'v0.3.0-nightly.2', 'v0.3.0-nightly.3', 'v0.3.0-nightly.4']
  assert.deepEqual(selectPrunable({ folders, referenced: new Set(), channel: 'nightly' }), ['v0.3.0-nightly.1'])
})

test('the stable channel keeps the newest stable folders and never a pre-release one', () => {
  const folders = ['0', 'v0.2.0', 'v0.2.1', 'v0.10.0', 'v20261206.0.0', 'v20261207.1.0', ...beta(1, 2, 3, 4), 'beta']
  assert.deepEqual(selectPrunable({ folders, referenced: new Set(), channel: 'stable', keep: 2 }), ['v0.10.0', 'v0.2.0', 'v0.2.1'])
  assert.deepEqual(selectPrunable({ folders, referenced: new Set(['v0.2.0']), channel: 'stable', keep: 2 }), ['v0.10.0', 'v0.2.1'])
})

test('server archives in a live feed folder that its support.json does not name are stale', () => {
  const objects = [
    'desktop/0/latest/support.json',
    'desktop/0/latest/maru-server-0.3.0.tar.gz',
    'desktop/0/latest/maru-server-0.2.0.tar.gz',
    'desktop/0/beta/maru-server-0.3.0-beta.1.tar.gz',
    'desktop/0/nightly/maru-server-0.1.0-nightly.1.tar.gz',
    'desktop/v0.2.0/maru-server-0.2.0.tar.gz',
  ].map((key) => ({ key, size: 1 }))
  const supports = [{ key: 'desktop/0/latest/support.json', text: JSON.stringify({ serverArchive: 'maru-server-0.3.0.tar.gz' }) }]
  assert.deepEqual(staleArchives({ objects, supports }).map(({ key }) => key), ['desktop/0/latest/maru-server-0.2.0.tar.gz'])
  assert.deepEqual(staleArchives({ objects, supports: [{ key: 'desktop/0/latest/support.json', text: '{}' }] }), [])
})

test('keep must be at least 1', () => {
  assert.throws(() => selectPrunable({ folders: beta(1), referenced: new Set(), keep: 0 }), /keep/)
  assert.throws(() => selectPrunable({ folders: beta(1), referenced: new Set(), keep: Number.NaN }), /keep/)
})

test('feed ymls reference their version and every pre-release version they name', () => {
  const referenced = referencedFolders([
    { key: 'desktop/0/beta/beta-mac.yml', text: "version: 0.3.0-beta.4\nfiles:\n  - url: ../../v0.3.0-beta.3/Maru-0.3.0-beta.3-arm64-mac.zip\n" },
    { key: 'desktop/0/latest/latest-mac.yml', text: "version: '0.2.0'\npath: Maru-0.2.0-arm64-mac.zip\n" },
  ])
  assert.deepEqual([...referenced].sort(), ['v0.2.0', 'v0.3.0-beta.3', 'v0.3.0-beta.4'])
})

test('a feed yml without a version stops the prune', () => {
  assert.throws(() => referencedFolders([{ key: 'desktop/0/beta/beta-mac.yml', text: 'files: []\n' }]), /no version field/)
})

test('arguments default to a dry run that keeps 3', () => {
  assert.deepEqual(parseArgs([]), { apply: false, keep: 3, channel: undefined, legacy: false })
  assert.deepEqual(parseArgs(['--channel', 'beta', '--keep', '5', '--apply']), {
    apply: true,
    keep: 5,
    channel: 'beta',
    legacy: false,
  })
  assert.equal(parseArgs(['--legacy']).legacy, true)
  assert.throws(() => parseArgs(['--force']), /unknown argument/)
  assert.throws(() => parseArgs(['--channel', '../x']), /invalid channel/)
})

function makeBox(objects) {
  const root = mkdtempSync(join(tmpdir(), 'prune-r2-test-'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const bucket = join(root, 'bucket.json')
  const log = join(root, 'aws.log')
  writeFileSync(bucket, JSON.stringify(objects))
  writeFileSync(
    join(bin, 'aws'),
    `#!/bin/sh\nexec '${process.execPath}' '${join(root, 'fake-aws.mjs')}' "$@"\n`,
  )
  writeFileSync(
    join(root, 'fake-aws.mjs'),
    `import { appendFileSync, readFileSync } from 'node:fs'
const objects = JSON.parse(readFileSync(${JSON.stringify(bucket)}, 'utf8'))
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n')
const opt = (name) => args[args.indexOf(name) + 1]
if (args[0] === 's3api') {
  const prefix = opt('--prefix')
  const keys = Object.keys(objects).filter((k) => k.startsWith(prefix))
  if (args.includes('--delimiter')) {
    const nested = keys.map((k) => k.slice(prefix.length)).filter((rest) => rest.includes('/'))
    const prefixes = [...new Set(nested.map((rest) => prefix + rest.split('/')[0] + '/'))]
    process.stdout.write(JSON.stringify({ CommonPrefixes: prefixes.map((Prefix) => ({ Prefix })) }))
  } else {
    process.stdout.write(JSON.stringify({ Contents: keys.map((Key) => ({ Key, Size: objects[Key].length })) }))
  }
} else if (args[0] === 's3' && args[1] === 'cp') {
  const key = args[2].replace(/^s3:\\/\\/[^/]+\\//, '')
  if (!(key in objects)) process.exit(1)
  process.stdout.write(objects[key])
}
`,
  )
  chmodSync(join(bin, 'aws'), 0o755)
  return { root, bin, log }
}

function run(box, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${box.bin}:${process.env.PATH}`,
      R2_ACCOUNT_ID: 'test-account',
      R2_ACCESS_KEY_ID: 'test-key',
      R2_SECRET_ACCESS_KEY: 'test-secret',
    },
  })
  let calls = []
  try {
    calls = readFileSync(box.log, 'utf8').trim().split('\n').filter(Boolean)
  } catch {} // oxlint-disable-line no-empty
  return { ...result, calls, removes: calls.filter((line) => line.startsWith('s3 rm ')) }
}

const BUCKET = {
  'desktop/0/beta/beta-mac.yml': 'version: 0.3.0-beta.2\npath: Maru-0.3.0-beta.2-arm64-mac.zip\n',
  'desktop/0/beta/latest-mac.yml': 'version: 0.3.0-beta.2\npath: Maru-0.3.0-beta.2-arm64-mac.zip\n',
  'desktop/0/beta/Maru-0.3.0-beta.2-arm64-mac.zip': 'zip',
  'desktop/0/latest/latest-mac.yml': 'version: 0.2.0\npath: Maru-0.2.0-arm64-mac.zip\n',
  'desktop/v0.2.0/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.1.0/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.1/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.2/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.3/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.4/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.5/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.3.0-beta.6/Maru-mac-arm64.dmg': 'dmg',
}

test('the CLI is a dry run by default and deletes nothing', { skip }, () => {
  const box = makeBox(BUCKET)
  try {
    const r = run(box, ['--channel', 'beta'])
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.removes, [])
    assert.match(r.stdout, /would delete s3:\/\/maru-releases\/desktop\/v0\.3\.0-beta\.1\//)
    assert.match(r.stdout, /would delete s3:\/\/maru-releases\/desktop\/v0\.3\.0-beta\.3\//)
    assert.doesNotMatch(r.stdout, /beta\.2\/|beta\.[456]\/|v0\.[12]\.0\//)
    assert.match(r.stdout, /dry run; pass --apply to delete/)
    assert.ok(r.calls.every((line) => line.endsWith('--endpoint-url https://test-account.r2.cloudflarestorage.com')), r.calls.join('\n'))
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('--apply deletes only the old, unreferenced pre-release folders', { skip }, () => {
  const box = makeBox(BUCKET)
  try {
    const r = run(box, ['--channel', 'beta', '--apply'])
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(
      r.removes.map((line) => line.split(' ')[2]),
      ['s3://maru-releases/desktop/v0.3.0-beta.1/', 's3://maru-releases/desktop/v0.3.0-beta.3/'],
    )
    assert.ok(r.removes.every((line) => line.includes(' --recursive ')))
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('--channel stable --apply deletes old stable folders and stale feed archives only', { skip }, () => {
  const box = makeBox({
    ...BUCKET,
    'desktop/0/latest/support.json': JSON.stringify({ serverArchive: 'maru-server-0.2.0.tar.gz' }),
    'desktop/0/latest/maru-server-0.2.0.tar.gz': 'server',
    'desktop/0/latest/maru-server-0.1.0.tar.gz': 'old-server',
    'desktop/v0.0.8/Maru-mac-arm64.dmg': 'dmg',
    'desktop/v0.0.9/Maru-mac-arm64.dmg': 'dmg',
  })
  try {
    const r = run(box, ['--channel', 'stable', '--keep', '2', '--apply'])
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(
      r.removes.map((line) => line.split(' ')[2]),
      ['s3://maru-releases/desktop/v0.0.8/', 's3://maru-releases/desktop/v0.0.9/', 's3://maru-releases/desktop/0/latest/maru-server-0.1.0.tar.gz'],
    )
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('without any feed yml the CLI refuses to prune', { skip }, () => {
  const box = makeBox({ 'desktop/v0.3.0-beta.1/a': 'x', 'desktop/v0.3.0-beta.2/a': 'x', 'desktop/v0.3.0-beta.3/a': 'x', 'desktop/v0.3.0-beta.4/a': 'x' })
  try {
    const r = run(box, ['--apply'])
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /no feed yml/)
    assert.deepEqual(r.removes, [])
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('the CLI needs the R2 credentials', { skip }, () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { PATH: process.env.PATH } })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /R2_ACCOUNT_ID is required/)
})

const OLD_FEED = 'version: 0.2.1\nfiles:\n  - url: Maru-0.2.1-arm64-mac.zip\n  - url: Maru-0.2.1-arm64.dmg\npath: Maru-0.2.1-arm64-mac.zip\n'
const NEW_FEED = 'version: 0.3.0\nfiles:\n  - url: ../../v0.3.0/Maru-0.3.0-arm64-mac.zip\npath: ../../v0.3.0/Maru-0.3.0-arm64-mac.zip\n'
const SUPPORT = (version) => JSON.stringify({ latest: version, serverArchive: `maru-server-${version}.tar.gz` })
const OLD_INSTALLER = '#!/bin/sh\n    ASSET_NAME="Maru-mac-arm64.dmg"\n'

const LEGACY_BUCKET = {
  'install.sh': OLD_INSTALLER,
  'desktop/0/latest/latest-mac.yml': OLD_FEED,
  'desktop/0/latest/support.json': SUPPORT('0.2.1'),
  'desktop/0/latest/Maru-0.2.1-arm64-mac.zip': 'zip',
  'desktop/0/latest/Maru-0.2.1-arm64-mac.zip.blockmap': 'map',
  'desktop/0/latest/Maru-0.2.1-arm64.dmg': 'dmg',
  'desktop/0/latest/Maru-mac-arm64.dmg': 'dmg',
  'desktop/0/latest/Maru-mac-arm64.dmg.sha256': 'sha',
  'desktop/0/latest/Maru-0.2.0-arm64-mac.zip': 'old-zip',
  'desktop/0/latest/Maru-0.2.0-arm64.dmg': 'old-dmg',
  'desktop/0/latest/maru-server-0.2.1.tar.gz': 'server',
  'desktop/0/latest/maru-server-0.2.0.tar.gz': 'old-server',
  'desktop/0/nightly/latest-mac.yml': 'version: 0.2.0-nightly.3\npath: Maru-0.2.0-nightly.3-arm64-mac.zip\n',
  'desktop/0/nightly/Maru-0.2.0-nightly.3-arm64-mac.zip': 'zip',
  'desktop/0/dev/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.2.1/Maru-0.2.1-arm64-mac.zip': 'zip',
  'desktop/v0.2.1/Maru-0.2.1-arm64-mac.zip.blockmap': 'map',
  'desktop/v0.2.1/Maru-0.2.1-arm64.dmg': 'dmg',
  'desktop/v0.2.1/Maru-0.2.1-arm64.dmg.blockmap': 'dmgmap',
  'desktop/v0.2.1/Maru-mac-arm64.dmg': 'dmg',
  'desktop/v0.2.1/latest-mac.yml': OLD_FEED,
  'desktop/v0.2.1/support.json': SUPPORT('0.2.1'),
  'desktop/v0.2.1/maru-server-0.2.1.tar.gz': 'server',
  'desktop/v0.2.0-nightly.3/Maru-0.2.0-nightly.3-arm64-mac.zip': 'zip',
  'desktop/v0.2.0-nightly.3/Maru-0.2.0-nightly.3-arm64.dmg': 'dmg',
}

test('legacy objects are the files the zip-and-DMG layout no longer produces', () => {
  const archives = new Set(['desktop/0/latest/maru-server-0.2.1.tar.gz'])
  assert.equal(legacyReason('desktop/v0.2.1/Maru-0.2.1-arm64-mac.zip', archives), null)
  assert.equal(legacyReason('desktop/v0.2.1/Maru-0.2.1-arm64-mac.zip.blockmap', archives), null)
  assert.equal(legacyReason('desktop/v0.3.0-beta.2/beta-mac.yml', archives), null)
  assert.equal(legacyReason('desktop/0/beta/support.json', archives), null)
  assert.equal(legacyReason('desktop/0/latest/maru-server-0.2.1.tar.gz', archives), null)
  assert.equal(legacyReason('desktop/0/latest/maru-server-0.2.0.tar.gz', archives), 'server archive no feed names')
  assert.equal(legacyReason('desktop/v0.2.1/Maru-0.2.1-arm64.dmg', archives), null)
  assert.equal(legacyReason('desktop/v0.2.1/Maru-mac-arm64.dmg', archives), null)
  assert.equal(legacyReason('desktop/v0.2.0-nightly.3/Maru-0.2.0-nightly.3-arm64.dmg', archives), null)
  assert.equal(legacyReason('desktop/v0.2.1/Maru-0.2.1-arm64.dmg.blockmap', archives), 'DMG blockmap or checksum')
  assert.equal(legacyReason('desktop/v0.2.1/Maru-mac-arm64.dmg.sha256', archives), 'DMG blockmap or checksum')
  assert.equal(legacyReason('desktop/0/latest/Maru-0.2.1-arm64.dmg', archives), 'DMG')
  assert.equal(legacyReason('desktop/0/latest/Maru-0.2.1-arm64-mac.zip', archives), 'binary copy in a feed folder')
  assert.equal(legacyReason('desktop/0/dev/support.json', archives), 'retired feed')
  assert.equal(legacyReason('desktop/v0.2.0-nightly.3/support.json', archives), 'build of a retired channel')
  assert.equal(legacyReason('desktop/beta/Maru-mac-arm64.dmg', archives), 'outside the release layout')
})

test('a file a live feed, its support.json, or the published install.sh needs is held', () => {
  const objects = Object.entries(LEGACY_BUCKET)
    .filter(([key]) => key.startsWith('desktop/'))
    .map(([key, text]) => ({ key, size: text.length }))
  const plan = planLegacy({
    objects,
    feeds: [{ key: 'desktop/0/latest/latest-mac.yml', text: OLD_FEED }],
    supports: [{ key: 'desktop/0/latest/support.json', text: SUPPORT('0.2.1') }],
    installer: OLD_INSTALLER,
  })
  assert.deepEqual(
    plan.held.map(({ key }) => key),
    [
      'desktop/0/latest/Maru-0.2.1-arm64-mac.zip',
      'desktop/0/latest/Maru-0.2.1-arm64-mac.zip.blockmap',
      'desktop/0/latest/Maru-0.2.1-arm64.dmg',
      'desktop/0/latest/Maru-mac-arm64.dmg',
      'desktop/0/latest/Maru-mac-arm64.dmg.sha256',
    ].sort((a, b) => a.localeCompare(b)),
  )
  assert.deepEqual(
    plan.remove.map(({ key, reason }) => `${key} ${reason}`),
    [
      'desktop/0/dev/Maru-mac-arm64.dmg retired feed',
      'desktop/0/latest/Maru-0.2.0-arm64-mac.zip binary copy in a feed folder',
      'desktop/0/latest/Maru-0.2.0-arm64.dmg DMG',
      'desktop/0/latest/maru-server-0.2.0.tar.gz server archive no feed names',
      'desktop/0/nightly/latest-mac.yml retired feed',
      'desktop/0/nightly/Maru-0.2.0-nightly.3-arm64-mac.zip retired feed',
      'desktop/v0.2.0-nightly.3/Maru-0.2.0-nightly.3-arm64-mac.zip build of a retired channel',
      'desktop/v0.2.1/Maru-0.2.1-arm64.dmg.blockmap DMG blockmap or checksum',
    ],
  )
})

test('after a zip-and-DMG release the feed copies are no longer held and version-folder DMGs stay', () => {
  const objects = [
    'desktop/0/latest/latest-mac.yml',
    'desktop/0/latest/Maru-0.2.1-arm64-mac.zip',
    'desktop/0/latest/Maru-mac-arm64.dmg',
    'desktop/v0.3.0/Maru-0.3.0-arm64-mac.zip',
    'desktop/v0.3.0/Maru-0.3.0-arm64-mac.zip.blockmap',
    'desktop/v0.3.0/Maru-0.3.0-arm64.dmg',
    'desktop/v0.2.1/Maru-0.2.1-arm64.dmg',
    'desktop/v0.2.1/Maru-mac-arm64.dmg',
  ].map((key) => ({ key, size: 1 }))
  const plan = planLegacy({
    objects,
    feeds: [{ key: 'desktop/0/latest/latest-mac.yml', text: NEW_FEED }],
    supports: [],
    installer: '#!/bin/sh\nFEED_URL="${BASE}/latest-mac.yml"\n',
  })
  assert.deepEqual(plan.held, [])
  assert.deepEqual(
    plan.remove.map(({ key }) => key),
    ['desktop/0/latest/Maru-0.2.1-arm64-mac.zip', 'desktop/0/latest/Maru-mac-arm64.dmg'],
  )
})

test('--legacy is a dry run that lists objects with sizes and deletes nothing', { skip }, () => {
  const box = makeBox(LEGACY_BUCKET)
  try {
    const r = run(box, ['--legacy'])
    assert.equal(r.status, 0, r.stderr)
    assert.deepEqual(r.removes, [])
    assert.match(r.stdout, /^would delete s3:\/\/maru-releases\/desktop\/v0\.2\.1\/Maru-0\.2\.1-arm64\.dmg\.blockmap 6 \(DMG blockmap or checksum\)$/m)
    assert.doesNotMatch(r.stdout, /desktop\/v[^/ ]+\/[^/ ]+\.dmg /)
    assert.match(r.stdout, /^held s3:\/\/maru-releases\/desktop\/0\/latest\/Maru-mac-arm64\.dmg 3 /m)
    assert.match(r.stdout, /^8 objects, \d+ bytes no longer produced; 5 held, \d+ bytes$/m)
    assert.match(r.stdout, /dry run; pass --apply to delete/)
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('--legacy --apply deletes only the listed objects, one key at a time', { skip }, () => {
  const box = makeBox(LEGACY_BUCKET)
  try {
    const r = run(box, ['--legacy', '--apply'])
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.removes.length, 8)
    assert.ok(!r.removes.some((line) => /desktop\/v[^/ ]+\/[^/ ]+\.dmg(\s|$)/.test(line)), r.removes.join('\n'))
    assert.ok(r.removes.every((line) => !line.includes('--recursive')), r.removes.join('\n'))
    assert.ok(!r.removes.some((line) => /0\/latest\/(Maru-mac-arm64\.dmg|Maru-0\.2\.1-arm64)/.test(line)), r.removes.join('\n'))
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})

test('--legacy refuses to run without a live feed yml', { skip }, () => {
  const box = makeBox({ 'desktop/0/nightly/latest-mac.yml': OLD_FEED, 'desktop/v0.2.1/Maru-mac-arm64.dmg': 'dmg' })
  try {
    const r = run(box, ['--legacy', '--apply'])
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /no live feed yml/)
    assert.deepEqual(r.removes, [])
  } finally {
    rmSync(box.root, { recursive: true, force: true })
  }
})
