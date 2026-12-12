import {
  id,
  parse,
  type EventFrame,
  type MethodName,
  type Params,
  type Result,
} from '@chaeyn/maru-protocol'
import {
  maruServerMovedText,
  maruServerReachError,
  maruServerReachLabel,
  parseMaruServerReach,
  sameReach,
  type MaruServerPairInput,
  type MaruServerPairResult,
  type MaruServerReach,
  type MaruServerView,
} from '../../shared/connection'
import { parseHandover, type MainDeviceHandover } from '../../shared/server-devices'
import type { SettingsFile } from '../connection/config'
import {
  EMPTY_ROSTER,
  MaruServerCallError,
  type MaruServerClientOptions,
  type ServerRoster,
} from './client'
import { startSshForward } from '@chaeyn/maru-runner'
import { openReachLink, type ReachLink, type ReachLinkOptions } from './link'
import { pairWithServer, type PairInput } from './pair'

export type PairedServer = { reach: MaruServerReach; device: string }

export type StoredServer = PairedServer & {
  previous: MaruServerReach | null
  handover: MainDeviceHandover | null
}

type StoredFile = { version: 2; server: StoredServer | null }

export function readPairedServer(file: SettingsFile): StoredServer | null {
  const text = file.read()
  if (text === null) return null
  try {
    const stored = JSON.parse(text) as {
      version?: unknown
      server?: Record<string, unknown> | null
    }
    const server = stored.server
    if (!server || !parse(id, server['device']).ok) return null
    const device = server['device'] as string
    if (stored.version === 1) {
      const reach = parseMaruServerReach({ kind: 'address', url: server['url'] })
      return reach ? { reach, device, previous: null, handover: null } : null
    }
    const reach = parseMaruServerReach(server['reach'])
    return reach
      ? {
          reach,
          device,
          previous: parseMaruServerReach(server['previous']),
          handover: parseHandover(server['handover']),
        }
      : null
  } catch {
    return null
  }
}

function writePairedServer(file: SettingsFile, server: StoredServer | null): void {
  const stored: StoredFile = { version: 2, server }
  file.write(`${JSON.stringify(stored, null, 2)}\n`)
}

const REACH_CHECK_MS = 20_000

type Verdict = { ok: true } | { ok: false; error: string }

function verdictOf(link: ReachLink, reach: MaruServerReach): Verdict | null {
  const status = link.status()
  switch (status.kind) {
    case 'connected':
      return { ok: true }
    case 'refused':
      return { ok: false, error: status.reason }
    case 'moved':
      return { ok: false, error: maruServerMovedText(status.moved) }
    case 'reconnecting':
      if (reach.kind === 'address') {
        return { ok: false, error: `Could not reach ${reach.url}: ${status.reason}` }
      }
      return link.client()
        ? {
            ok: false,
            error: `Maru Server did not answer through ssh to ${reach.host}: ${status.reason}`,
          }
        : { ok: false, error: status.reason }
    default:
      return null
  }
}

function checkLink(link: ReachLink, reach: MaruServerReach, ms: number): Promise<Verdict> {
  const now = verdictOf(link, reach)
  if (now) return Promise.resolve(now)
  return new Promise((resolve) => {
    const timer = setTimeout(
      () =>
        resolve({
          ok: false,
          error: `${maruServerReachLabel(reach)} did not answer within ${String(Math.round(ms / 1000))} s.`,
        }),
      ms,
    )
    link.attach({
      status() {
        const verdict = verdictOf(link, reach)
        if (!verdict) return
        clearTimeout(timer)
        resolve(verdict)
      },
      roster: () => undefined,
      event: () => undefined,
    })
  })
}

type PairingWay = { ok: true; url: string; stop: () => void } | { ok: false; error: string }

function pairingWay(
  reach: MaruServerReach,
  forward: NonNullable<ReachLinkOptions['forward']>,
  ms: number,
): Promise<PairingWay> {
  if (reach.kind === 'address') {
    return Promise.resolve({ ok: true, url: reach.url, stop: () => undefined })
  }
  return new Promise((resolve) => {
    let result: PairingWay | null = null
    const settle = (way: PairingWay) => {
      if (result) return
      result = way
      clearTimeout(timer)
      resolve(way)
    }
    const timer = setTimeout(() => {
      handle.stop()
      settle({
        ok: false,
        error: `ssh to ${reach.host} did not open within ${String(Math.round(ms / 1000))} s.`,
      })
    }, ms)
    const handle = forward({
      host: reach.host,
      port: reach.port,
      onStatus: (status) => {
        if (status.kind === 'up') {
          settle({ ok: true, url: `ws://127.0.0.1:${String(status.port)}`, stop: stopForward })
        } else if (status.kind === 'down') {
          settle({ ok: false, error: status.reason })
          queueMicrotask(stopForward)
        }
      },
    })
    function stopForward() {
      handle.stop()
    }
  })
}

type MaruServerServiceDeps = {
  file: SettingsFile
  identity: { publicKey: string; sign(text: string): string }
  headers: (url: string) => Record<string, string> | undefined
  fetch: PairInput['fetch']
  deviceName: string
  log: (message: string) => void
  client?: Pick<MaruServerClientOptions, 'delay' | 'silenceMs' | 'appVersion' | 'minServer'>
  appVersion?: string
  forward?: ReachLinkOptions['forward']
  checkMs?: number
}

export type MaruServerService = {
  view(): MaruServerView
  paired(): PairedServer | null
  target(): { url: string; device: string } | null
  roster(): ServerRoster
  pair(input: MaruServerPairInput): Promise<MaruServerPairResult>
  pairAt(reach: MaruServerReach, code: string): Promise<MaruServerPairResult>
  stored(): StoredServer | null
  remove(): MaruServerView
  move(reach: MaruServerReach, handover?: MainDeviceHandover | null): Promise<MaruServerPairResult>
  forgetHandover(): void
  wake(): void
  stop(): void
  hello(): Result<'hello'> | null
  onView(listener: (view: MaruServerView) => void): () => void
  onRoster(listener: (roster: ServerRoster) => void): () => void
  onEvent(listener: (frame: EventFrame) => void): () => void
  call<M extends MethodName>(
    method: M,
    params: Params<M>,
    answered?: (result: Result<M>) => void,
  ): Promise<Result<M>>
}

export function createMaruServerService(deps: MaruServerServiceDeps): MaruServerService {
  let paired = readPairedServer(deps.file)
  let link: ReachLink | null = null
  const viewListeners = new Set<(view: MaruServerView) => void>()
  const rosterListeners = new Set<(roster: ServerRoster) => void>()
  const eventListeners = new Set<(frame: EventFrame) => void>()

  const view = (): MaruServerView => ({
    reach: paired?.reach ?? null,
    status: link?.status() ?? { kind: 'off' },
  })
  const emitView = () => {
    const next = view()
    for (const listener of viewListeners) listener(next)
  }
  const emitRoster = (roster: ServerRoster) => {
    for (const listener of rosterListeners) listener(roster)
  }

  const disconnect = () => {
    if (!link) return
    link.stop()
    link = null
    emitRoster(EMPTY_ROSTER)
  }

  const open = (server: PairedServer): ReachLink => {
    deps.log(
      `connecting to ${maruServerReachLabel(server.reach)} as device ${server.device.slice(0, 8)}`,
    )
    const client: NonNullable<ReachLinkOptions['client']> = { ...deps.client }
    if (deps.appVersion !== undefined) client.appVersion = deps.appVersion
    return openReachLink({
      reach: server.reach,
      device: server.device,
      sign: deps.identity.sign,
      headers: deps.headers,
      log: deps.log,
      ...(Object.keys(client).length > 0 ? { client } : {}),
      ...(deps.forward ? { forward: deps.forward } : {}),
    })
  }

  const adopt = (next: ReachLink) => {
    link = next
    next.attach({
      status(status) {
        deps.log(`status ${status.kind}${'reason' in status ? `: ${status.reason}` : ''}`)
        emitView()
      },
      roster: emitRoster,
      event(frame) {
        for (const listener of eventListeners) listener(frame)
      },
    })
    emitView()
    if (next.roster() !== EMPTY_ROSTER) emitRoster(next.roster())
  }

  const save = (next: StoredServer | null): string | null => {
    try {
      writePairedServer(deps.file, next)
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  const pairAt = async (input: MaruServerReach, rawCode: string): Promise<MaruServerPairResult> => {
    const reach = parseMaruServerReach(input)
    if (!reach) {
      const error = maruServerReachError(input)
      return { ok: false, error: error ?? 'Choose how this app reaches the server.' }
    }
    const code = rawCode.trim()
    if (code === '') return { ok: false, error: 'Enter the pairing code from maru device pair.' }
    const way = await pairingWay(
      reach,
      deps.forward ?? startSshForward,
      deps.checkMs ?? REACH_CHECK_MS,
    )
    if (!way.ok) return way
    const outcome = await pairWithServer({
      url: way.url,
      code,
      publicKey: deps.identity.publicKey,
      name: deps.deviceName,
      headers: deps.headers(way.url),
      fetch: deps.fetch,
    }).finally(way.stop)
    if (!outcome.ok) return outcome
    const candidate = open({ reach, device: outcome.device })
    const verdict = await checkLink(candidate, reach, deps.checkMs ?? REACH_CHECK_MS)
    if (!verdict.ok) {
      candidate.stop()
      return { ok: false, error: `Paired, but the first connection failed: ${verdict.error}` }
    }
    const next: StoredServer = { reach, device: outcome.device, previous: null, handover: null }
    const failed = save(next)
    if (failed) {
      candidate.stop()
      return { ok: false, error: `Paired, but the setting could not be saved: ${failed}` }
    }
    if (paired) {
      disconnect()
      paired = null
      emitView()
    }
    paired = next
    adopt(candidate)
    return { ok: true, view: view() }
  }

  if (paired) adopt(open(paired))

  return {
    view,
    paired: () => (paired ? { reach: paired.reach, device: paired.device } : null),
    target() {
      const url = link?.url()
      return paired && url ? { url, device: paired.device } : null
    },
    roster: () => link?.roster() ?? EMPTY_ROSTER,
    pair: (input) => pairAt({ kind: 'address', url: input.url.trim() }, input.code),
    pairAt,
    stored: () => paired,
    async move(input, handover) {
      const current = paired
      if (!current) return { ok: false, error: 'Pair a Maru Server first.' }
      const reach = parseMaruServerReach(input)
      if (!reach) {
        const error = maruServerReachError(input)
        return { ok: false, error: error ?? 'Choose how this app reaches the server.' }
      }
      if (sameReach(reach, current.reach) && view().status.kind !== 'moved') {
        return { ok: true, view: view() }
      }
      const candidate = open({ reach, device: current.device })
      const verdict = await checkLink(candidate, reach, deps.checkMs ?? REACH_CHECK_MS)
      if (!verdict.ok || paired !== current) {
        candidate.stop()
        return verdict.ok ? { ok: false, error: 'The pairing changed during the check.' } : verdict
      }
      const next: StoredServer = {
        reach,
        device: current.device,
        previous: current.reach,
        handover: handover === undefined ? current.handover : handover,
      }
      const failed = save(next)
      if (failed) {
        candidate.stop()
        return { ok: false, error: `The new address could not be saved: ${failed}` }
      }
      disconnect()
      paired = next
      adopt(candidate)
      return { ok: true, view: view() }
    },
    forgetHandover() {
      if (!paired?.handover) return
      const next = { ...paired, handover: null }
      if (save(next) === null) paired = next
    },
    remove() {
      disconnect()
      paired = null
      writePairedServer(deps.file, null)
      emitView()
      return view()
    },
    wake: () => link?.wake(),
    hello: () => link?.client()?.hello() ?? null,
    stop: disconnect,
    onView(listener) {
      viewListeners.add(listener)
      return () => viewListeners.delete(listener)
    },
    onRoster(listener) {
      rosterListeners.add(listener)
      return () => rosterListeners.delete(listener)
    },
    onEvent(listener) {
      eventListeners.add(listener)
      return () => eventListeners.delete(listener)
    },
    call(method, params, answered) {
      const client = link?.client()
      if (!client) {
        const message = link ? 'Maru Server is not connected' : 'No Maru Server is paired'
        return Promise.reject(new MaruServerCallError('unavailable', message))
      }
      return client.call(method, params, answered)
    },
  }
}
