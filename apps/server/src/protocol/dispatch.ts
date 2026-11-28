import type { DatabaseSync } from "node:sqlite";
import { MIN_DESKTOP_VERSION, type MethodName, type Params, type RequestFrame, type ResponseFrame, type Result } from "@chaeyn/maru-protocol";
import { serverVersion } from "../release/version.js";
import type { SelfUpdate } from "../release/update.js";
import { addAccount, listAccounts, removeAccount, testAccount, type AccountLog } from "../accounts/accounts.js";
import { signIn, signInCancel, signInCode, signInWait, signInWithKey } from "../accounts/sign-in-methods.js";
import { createBot, deleteBot, deletedWithKey, listBots, readBot, updateBot, updateConversationSettings } from "../bots/bots.js";
import { deliverBotMessage } from "../bots/message.js";
import { declineHandoff, handOff, registerHandoffs } from "../conversations/handoff.js";
import { BOT_TEMPLATES, botStart } from "../bots/templates.js";
import { createRoutine, deleteRoutine, listRoutinesFor, updateRoutine } from "../routines/routines.js";
import { noteSchedule, runRoutine } from "../routines/scheduler.js";
import { cancelWake, createWake, greetNewBot, listWakes } from "../wakes/wakes.js";
import { botHookSecrets, createHook, deleteHook, listHooksFor, updateHook } from "../hooks/hooks.js";
import {
  dismissWorker,
  finishWorker,
  listWorkersFor,
  markConversationWorkersSeen,
  readWorkerInbox,
  updateWorker,
} from "../workers/workers.js";
import { rerunWorkerNow, startWorkerNow, steerWorkerNow, stopBotWorkers, stopWorkerNow } from "../workers/launch.js";
import { armAdapter, setAdapterKey, syncAdapters } from "../workers/adapters.js";
import { deleteBotFile, listBotFiles, provisionBotFolder, readBotFile, removeBotFolder, writeBotFile } from "../bots/files.js";
import { readProfile, writeProfile } from "../bots/profile.js";
import { proposeConnectCard, resolveConnectCards } from "../connectors/card.js";
import {
  addConnection,
  addConnector,
  listConnectors,
  readConnector,
  removeConnection,
  removeConnector,
  testConnection,
  updateConnection,
  updateConnector,
  type McpClient,
} from "../connectors/connectors.js";
import { gateBot, noteBotChange } from "../approvals/gate.js";
import { assertRunBinding, finishRunApproval } from "../approvals/run.js";
import { listApprovals, resolveApprovalResult } from "../approvals/store.js";
import { postConversation } from "../approvals/post.js";
import { readConversationPage } from "../conversations/messages.js";
import { listArtifacts } from "../media/artifact-list.js";
import { createTeam, deleteTeam, updateTeam } from "../conversations/teams.js";
import { reactToMessage } from "../conversations/reactions.js";
import { editQueued, moveQueued, readQueue, removeQueued } from "../conversations/queue.js";
import { markRead } from "../conversations/read.js";
import { displayCode, type PairingCodes } from "../devices/pairing.js";
import { applyReport, type CapacityProbe } from "../devices/capacity.js";
import { addSshDevice, listDevices, readDevice, renameDevice, revokeDevice } from "../devices/devices.js";
import { clearPin, listPins, setPin } from "../devices/pins.js";
import { applyAgentReport, connectAgent, disconnectAgent, listAgentsFor } from "../agents/agents.js";
import { agentsReady, refreshOwnAgents } from "../agents/detect.js";
import { refreshSshAgents } from "../agents/ssh.js";
import { listRuns, startRun, stopRun } from "../runs/runs.js";
import type { TicketStore } from "../terminal/tickets.js";
import { openTerminal } from "../terminal/open.js";
import { deviceExec } from "../exec/device-exec.js";
import {
  editConversation,
  retryConversation,
  sendConversation,
  sendQueuedNow,
  startTurn,
  stopConversation,
  type ProviderSource,
} from "../loop/engine.js";
import { noteAccountAdded, refreshModels } from "../models/refresh.js";
import { listModelAccounts } from "../models/store.js";
import { Cancelled, safeMessage, type FetchLike } from "../providers/index.js";
import { catalogPlugins, installPlugin, removePlugin } from "../plugins/install.js";
import { readSettings, updateSettings } from "../settings/settings.js";
import { backupStatus, setBackupSchedule, type DeviceOf } from "../backup/schedule.js";
import { queryCollection } from "../documents/collections.js";
import { listUsage } from "../usage/list.js";
import type { UsageDeps } from "../usage/read.js";
import { backlinksFor, searchDocuments } from "../documents/search.js";
import { documentImport } from "../documents/import/core.js";
import { addMcpToken, listMcpTokens, removeMcpToken } from "../documents/mcp/tokens.js";
import { documentStore } from "../documents/store.js";
import { readPrefs, setAppearance, setGroups, setPins } from "../prefs/prefs.js";
import { listEvidence } from "../skills/evidence.js";
import { approveProposal, listProposals, readLoop, reflectNow, rejectProposal, setLoop, listSkillLibrary } from "../skills/loop.js";
import { skillLoopHost } from "../skills/host.js";
import type { SecretStore } from "../secrets/store.js";
import type { SpawnPty } from "../terminal/attach.js";
import { newestSeq, withTransaction } from "../db/database.js";
import { grokBotExportSkillText } from "../import/agents/grok-bot-bundle.js";
import { runImportMethod } from "../import/agents/run.js";
import type { UploadStore } from "../import/agents/upload.js";
import { startMove } from "../primary/move.js";
import { checkWithTarget } from "../primary/target-check.js";
import type { BundleOffer, CarryTargets } from "../primary/carry.js";
import type { MoveLock } from "../primary/lock.js";
import type { DialReach } from "../primary/dial.js";
import {
  callDesktopSession,
  listDesktopSessions,
  removeDesktopSession,
  startDesktopSession,
  stopDesktopSession,
} from "../desktop/handlers.js";
import type { CommandRunner } from "../desktop/runner.js";
import { findOnAnyDevice, readOnAnyDevice } from "../devices/work-methods.js";
import { MethodError } from "./errors.js";
import type { Hub, Subscriber } from "./hub.js";

export interface Services {
  readonly db: DatabaseSync;
  readonly hub: Hub;
  readonly pairing: PairingCodes;
  readonly secrets: SecretStore;
  readonly fetch: FetchLike;
  readonly mcp: McpClient;
  readonly now: () => Date;
  readonly dataDir: string;
  readonly runEnv: NodeJS.ProcessEnv;
  readonly tickets: TicketStore;
  readonly move: MoveLock;
  readonly carry?: {
    readonly targets: CarryTargets;
    readonly bundle: BundleOffer;
    readonly port: () => number;
    readonly retire: () => void;
    readonly dial?: DialReach;
  };
  readonly mediaLimitBytes?: number;
  readonly uploads?: UploadStore;
  readonly importUploadLimitBytes?: number;
  readonly loadPty?: () => Promise<SpawnPty>;
  readonly loadProvider?: ProviderSource;
  readonly log?: AccountLog;
  readonly deviceOf?: DeviceOf;
  readonly probeCapacity?: CapacityProbe;
  readonly usage?: UsageDeps;
  readonly desktopRun?: CommandRunner;
  readonly platform?: NodeJS.Platform;
  readonly selfUpdate?: SelfUpdate;
}

export type Caller =
  | { readonly kind: "local" }
  | { readonly kind: "device"; readonly id: string; readonly connection?: Subscriber }
  | {
      readonly kind: "bot";
      readonly botId: string;
      readonly conversationId: string;
      readonly turnId: string;
      readonly orchestrator: boolean;
    };

type Handler<M extends MethodName> = (
  services: Services,
  caller: Caller,
  params: Params<M>,
) => Result<M> | Promise<Result<M>>;

function atSeq<T extends object>(db: DatabaseSync, read: () => T): T & { eventSeq: number } {
  return withTransaction(db, () => ({ ...read(), eventSeq: newestSeq(db) }));
}

registerHandoffs();

const HANDLERS: { readonly [M in MethodName]?: Handler<M> } = {
  "bot.list": ({ db }) => atSeq(db, () => listBots(db)),
  "bot.create": async (services, _caller, params) => {
    const { db, now, dataDir } = services;
    const start = botStart(params);
    const bot = createBot(db, start.params, now().toISOString());
    await provisionBotFolder(dataDir, bot.id, bot.name, start.instructions);
    if (params.greet === true) greetNewBot(services, bot.id);
    return bot;
  },
  "bot.templates": () => ({ templates: [...BOT_TEMPLATES] }),
  "bot.update": ({ db, now }, _caller, params) => {
    const bot = updateBot(db, params, now().toISOString());
    if (params.checkIn !== undefined) noteSchedule(db);
    return bot;
  },
  "bot.delete": async (services, caller, params) => {
    const { db, secrets, now, dataDir } = services;
    if (deletedWithKey(db, params.key, params.id)) return {};
    const forgetHookSecrets = botHookSecrets({ db, secrets }, params.id);
    await stopBotWorkers(services, caller, params.id);
    deleteBot(db, params.id, now().toISOString(), params.key);
    await forgetHookSecrets();
    await removeBotFolder(dataDir, params.id);
    return {};
  },
  "bot.message": (services, caller, params) => {
    if (params.handoff === "send") return handOff(services, caller, params.bot, params.text);
    if (params.handoff === "skip") return declineHandoff(services, caller, params.bot, params.text);
    return deliverBotMessage(services, {
      caller,
      bot: params.bot,
      text: params.text,
      key: params.key,
      ...(params.from === undefined ? {} : { from: params.from }),
    });
  },
  "bot.files.list": async ({ db, dataDir }, _caller, params) => {
    requireBot(db, params.bot);
    return { files: await listBotFiles(dataDir, params.bot, params.dir) };
  },
  "bot.files.read": async ({ db, dataDir }, _caller, params) => {
    requireBot(db, params.bot);
    return readBotFile(dataDir, params.bot, params.path);
  },
  "bot.files.write": async ({ db, dataDir }, _caller, params) => {
    requireBot(db, params.bot);
    return writeBotFile(dataDir, params.bot, params.path, params.text, params.baseModifiedAt);
  },
  "bot.files.delete": async ({ db, dataDir }, _caller, params) => {
    requireBot(db, params.bot);
    await deleteBotFile(dataDir, params.bot, params.path);
    return {};
  },
  "profile.read": ({ dataDir }) => readProfile(dataDir),
  "profile.write": ({ dataDir }, _caller, params) => writeProfile(dataDir, params),
  "device.list": ({ db }) => atSeq(db, () => ({ devices: listDevices(db) })),
  "device.add": async (services, _caller, params) => {
    if (params.kind === "ssh") {
      const device = await addSshDevice(services.db, params, services.now().toISOString(), services.dataDir, services.runEnv);
      void refreshSshAgents(services, device.id, undefined, { firstTimeOnly: true });
      return { kind: "ssh", device };
    }
    const pending = services.pairing.issue(params.name, params.kind, params.key);
    const issued = { code: displayCode(pending.code), expiresAt: new Date(pending.expiresAt).toISOString() };
    if (params.kind === "joined") return { kind: "joined", ...issued };
    return { kind: "client", ...issued };
  },
  "device.rename": ({ db, now }, _caller, params) => renameDevice(db, params, now().toISOString()),
  "device.revoke": ({ db, hub, now }, caller, params) => {
    revokeDevice(db, params.id, actorOf(caller), now().toISOString());
    hub.disconnect(params.id);
    return {};
  },
  "device.report": ({ db, now }, caller, params) => {
    if (caller.kind !== "device") throw new MethodError("forbidden", "only a joined device reports its own capacity");
    applyReport(db, caller.id, params, now());
    return {};
  },
  "device.exec": (services, caller, params) => deviceExec(services, caller, params),
  "device.find": (services, caller, params) => findOnAnyDevice(services, caller, params),
  "device.read": (services, caller, params) => readOnAnyDevice(services, caller, params),
  "pin.list": ({ db }) => atSeq(db, () => ({ pins: listPins(db) })),
  "pin.set": ({ db, now }, _caller, params) => setPin(db, params, now().toISOString()),
  "pin.clear": ({ db, now }, _caller, params) => clearPin(db, params, now().toISOString()),
  "agent.list": async (services, _caller, params) => {
    if (params.refresh === true) await Promise.all([refreshOwnAgents(services), refreshSshAgents(services, params.device)]);
    else await agentsReady(services);
    return atSeq(services.db, () => ({ agents: listAgentsFor(services.db, params) }));
  },
  "agent.connect": async (services, _caller, params) => {
    await agentsReady(services);
    return connectAgent(services.db, params, services.now().toISOString());
  },
  "agent.disconnect": async (services, _caller, params) => {
    await agentsReady(services);
    return disconnectAgent(services.db, params, services.now().toISOString());
  },
  "agent.report": ({ db, now }, caller, params) => {
    if (caller.kind !== "device" || readDevice(db, caller.id)?.kind !== "joined") {
      throw new MethodError("forbidden", "agent.report runs for a joined device");
    }
    return { agents: applyAgentReport(db, caller.id, params.agents, now().toISOString()) };
  },
  "run.list": (services, _caller, params) => listRuns(services, params),
  "run.start": (services, caller, params) => startRun(services, actorOf(caller), params),
  "run.stop": (services, caller, params) => stopRun(services, actorOf(caller), params),
  "terminal.open": (services, caller, params) => openTerminal(services, caller, params),
  "account.list": ({ db }) => atSeq(db, () => listAccounts(db)),
  "account.add": async (services, _caller, params) => {
    const account = await addAccount(services.db, services.secrets, params, services.now().toISOString(), services.fetch);
    noteAccountAdded(services, account.id);
    return account;
  },
  "account.remove": ({ db, secrets, now }, _caller, params) => removeAccount(db, secrets, params.id, now().toISOString()),
  "account.test": ({ db, secrets, fetch, now, log }, _caller, params) =>
    testAccount(db, secrets, fetch, params.id, now().toISOString(), log),
  "account.signIn": (services, _caller, params) => signIn(services, params),
  "account.signIn.code": (services, _caller, params) => signInCode(services, params),
  "account.signIn.wait": (services, _caller, params) => signInWait(services, params),
  "account.signIn.key": (services, _caller, params) => signInWithKey(services, params),
  "account.signIn.cancel": (services, _caller, params) => signInCancel(services, params),
  "model.list": ({ db, now }, _caller, params) => {
    const at = now();
    return atSeq(db, () => listModelAccounts(db, at, params.account));
  },
  "model.refresh": (services, _caller, params) => refreshModels(services, params.key, params.account),
  "skill.list": ({ db, dataDir }) => ({ skills: listSkillLibrary(db, dataDir) }),
  "skill.evidence.list": ({ db }, _caller, params) => ({ evidence: listEvidence(db, params) }),
  "skill.reflect": (services, _caller, params) => reflectNow(skillLoopHost(services), params),
  "skill.proposal.list": ({ db }, _caller, params) => ({ proposals: listProposals(db, params) }),
  "skill.proposal.approve": (services, caller, params) => approveProposal(services, params, actorOf(caller)),
  "skill.proposal.reject": (services, caller, params) => rejectProposal(services, params, actorOf(caller)),
  "skill.loop.get": ({ db }) => readLoop(db),
  "skill.loop.set": ({ db, now }, _caller, params) => {
    const loop = setLoop(db, params, now().toISOString());
    noteSchedule(db);
    return loop;
  },
  "settings.get": ({ db }) => atSeq(db, () => readSettings(db)),
  "settings.update": ({ db, now }, _caller, params) => updateSettings(db, params, now().toISOString()),
  "prefs.get": ({ db }) => atSeq(db, () => readPrefs(db)),
  "prefs.pins.set": ({ db, now }, _caller, params) => setPins(db, params, now().toISOString()),
  "prefs.groups.set": ({ db, now }, _caller, params) => setGroups(db, params, now().toISOString()),
  "prefs.appearance.set": ({ db, now }, _caller, params) => setAppearance(db, params, now().toISOString()),
  "conversation.read": (services, _caller, params) => readConversationPage(services.db, params),
  "artifact.list": ({ db }, _caller, params) => listArtifacts(db, params),
  "conversation.send": (services, _caller, params) => {
    const result = sendConversation(services, params);
    markConversationWorkersSeen(services.db, params.conversation, services.now().toISOString());
    return result;
  },
  "conversation.post": (services, caller, params) => postConversation(services, caller, params),
  "conversation.stop": (services, _caller, params) => stopConversation(services, params),
  "conversation.retry": (services, _caller, params) => retryConversation(services, params),
  "conversation.edit": (services, _caller, params) => editConversation(services, params),
  "conversation.queue.list": ({ db }, _caller, params) => readQueue(db, params),
  "conversation.queue.edit": ({ db, now }, _caller, params) => editQueued(db, params, now().toISOString()),
  "conversation.queue.remove": ({ db, now }, _caller, params) => removeQueued(db, params, now().toISOString()),
  "conversation.queue.move": ({ db, now }, _caller, params) => moveQueued(db, params, now().toISOString()),
  "conversation.queue.sendNow": (services, _caller, params) => sendQueuedNow(services, params),
  "conversation.settings": ({ db, now }, _caller, params) => updateConversationSettings(db, params, now().toISOString()),
  "conversation.markRead": ({ db }, _caller, params) => markRead(db, params),
  "team.create": ({ db, now }, _caller, params) => createTeam(db, params, now().toISOString()),
  "team.update": ({ db, now }, _caller, params) => updateTeam(db, params, now().toISOString()),
  "team.delete": ({ db }, _caller, params) => {
    deleteTeam(db, params);
    return {};
  },
  "message.react": ({ db, now }, caller, params) => reactToMessage(db, caller, params, now().toISOString()),
  "routine.list": ({ db }, caller, params) => listRoutinesFor(db, caller, params.bot),
  "routine.create": ({ db, now }, caller, params) => createRoutine(db, caller, params, now()),
  "routine.update": ({ db, now }, caller, params) => updateRoutine(db, caller, params, now()),
  "routine.delete": ({ db, now }, caller, params) => {
    deleteRoutine(db, caller, params, now());
    return {};
  },
  "routine.run": (services, caller, params) => runRoutine(services, caller, params),
  "hook.list": ({ db }, caller, params) => listHooksFor(db, caller, params.bot),
  "hook.create": ({ db, secrets, now }, caller, params) => createHook({ db, secrets }, caller, params, now()),
  "hook.update": ({ db, now }, caller, params) => updateHook(db, caller, params, now()),
  "hook.delete": async ({ db, secrets, now }, caller, params) => {
    await deleteHook({ db, secrets }, caller, params, now());
    return {};
  },
  "wake.list": ({ db }, caller, params) => listWakes(db, caller, params.bot),
  "wake.create": ({ db, now }, caller, params) => {
    const wake = createWake(db, caller, params, now());
    noteSchedule(db);
    return wake;
  },
  "wake.cancel": ({ db }, caller, params) => {
    cancelWake(db, caller, params);
    noteSchedule(db);
    return {};
  },
  "worker.list": ({ db }, caller, params) => listWorkersFor(db, caller, params.bot, params.finishedBefore),
  "worker.start": async (services, caller, params) => {
    const worker = await startWorkerNow(services, caller, params);
    if (params.adapter === undefined) return worker;
    return armAdapter(services, worker.id, params.adapter);
  },
  "worker.update": (services, caller, params) => updateWorker(services, caller, params),
  "worker.finish": (services, caller, params) => finishWorker(services, caller, params),
  "worker.inbox": ({ db }, caller, params) => readWorkerInbox(db, caller, params.id),
  "worker.steer": async (services, caller, params) => {
    await steerWorkerNow(services, caller, params);
    return {};
  },
  "worker.stop": async (services, caller, params) => {
    await stopWorkerNow(services, caller, params);
    return {};
  },
  "worker.rerun": async (services, caller, params) => {
    const worker = await rerunWorkerNow(services, caller, params);
    await syncAdapters(services);
    return worker;
  },
  "worker.dismiss": (services, caller, params) => dismissWorker(services, caller, params),
  "adapter.key.set": (services, _caller, params) => setAdapterKey(services, params.name, params.apiKey),
  "approval.list": (services) => ({ approvals: listApprovals(services.db, services.hub, services.now().toISOString()) }),
  "approval.resolve": async (services, caller, params) => {
    if (params.decision === "allow-once") assertRunBinding(services.db, params.id);
    const result = resolveApprovalResult(
      services.db,
      services.hub,
      params.id,
      params.decision,
      decidedByOf(caller),
      actorOf(caller),
      services.now().toISOString(),
    );
    if (result.applied && result.approval.kind === "run" && params.decision === "allow-once") {
      await finishRunApproval(services, result.approval);
    }
    return result.approval;
  },
  "connector.list": ({ db }) => listConnectors(db),
  "connector.add": ({ db, now }, _caller, params) => addConnector(db, params, now().toISOString()),
  "connector.update": ({ db, mcp, now }, _caller, params) => updateConnector(db, params, now().toISOString(), mcp),
  "connector.remove": ({ db, secrets, mcp, now }, _caller, params) =>
    removeConnector(db, secrets, params.id, now().toISOString(), mcp),
  "connector.propose": ({ db, now }, caller, params) => {
    if (caller.kind !== "bot") throw new MethodError("forbidden", "connector.propose runs inside a bot turn");
    return proposeConnectCard(db, caller, params.connector, params.label ?? null, now().toISOString());
  },
  "connection.add": async (services, _caller, params) => {
    const now = services.now().toISOString();
    const added = await addConnection(services.db, services.secrets, params, now, {
      fetch: services.fetch,
      mcp: services.mcp,
    });
    const plugin = readConnector(services.db, added.connector)?.plugin ?? null;
    const continuations = resolveConnectCards(
      services.db,
      { id: added.id, connector: added.connector, label: added.label, plugin },
      now,
    );
    for (const continuation of continuations) {
      startTurn(services, {
        conversationId: continuation.conversationId,
        trigger: "connect",
        prompt: continuation.prompt,
      });
    }
    return added;
  },
  "connection.update": ({ db, now }, _caller, params) => updateConnection(db, params, now().toISOString()),
  "connection.remove": ({ db, secrets, mcp, now }, _caller, params) =>
    removeConnection(db, secrets, params.id, now().toISOString(), mcp),
  "connection.test": ({ db, secrets, mcp, fetch, now }, _caller, params) =>
    testConnection(db, secrets, mcp, params.id, now().toISOString(), fetch),
  "plugin.catalog": ({ db }, _caller, params) => catalogPlugins(db, params.query ?? ""),
  "plugin.install": ({ db, dataDir, now }, caller, params) =>
    installPlugin(db, dataDir, params, now().toISOString(), actorOf(caller)),
  "plugin.remove": ({ db, secrets, mcp, dataDir, now }, caller, params) =>
    removePlugin(db, secrets, dataDir, params.id, now().toISOString(), actorOf(caller), mcp),
  "primary.check": ({ db, now, secrets, move, dataDir, carry }, _caller, params) =>
    checkWithTarget(
      { db, now, secretsLocked: secrets.locked(), moving: move.refusal(), dataDir, secrets, targets: carry?.targets ?? null },
      params,
    ),
  "primary.move": (services, caller, params) => startMove(services, actorOf(caller), params),
  "primary.status": ({ move }) => ({ move: move.current() }),
  "primary.release": ({ move }, caller, params) => {
    if (caller.kind !== "device") throw new MethodError("forbidden", "only the source of the move may release it");
    return { move: move.release(params.move, caller.id) };
  },
  "primary.abandon": ({ move }, caller, params) => {
    if (caller.kind !== "device") throw new MethodError("forbidden", "only the source of the move may tell this device to stand down");
    return { move: move.abandon(params.move, caller.id) };
  },
  "import.upload.start": (services, _caller, params) => {
    if (services.uploads === undefined) throw new MethodError("unavailable", "import upload is not available");
    return services.uploads.start(params.source);
  },
  "import.run": (services, caller, params) => runImportMethod(services, actorOf(caller), params),
  "import.exportSkill": () => ({ text: grokBotExportSkillText() }),
  "document.list": ({ db, now, hub }) => documentStore(db, now, hub).list(),
  "document.create": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).create(params, caller),
  "document.sync": ({ db, now, hub }, _caller, params) => documentStore(db, now, hub).sync(params),
  "document.push": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).push(params, caller),
  "document.open": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).open(params, caller),
  "document.close": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).closeDocument(params, caller),
  "collection.query": ({ db }, _caller, params) => queryCollection(db, params),
  "document.search": ({ db }, _caller, params) => searchDocuments(db, params),
  "document.backlinks": ({ db }, _caller, params) => backlinksFor(db, params.id),
  "backup.status": (services) => backupStatus(services),
  "backup.schedule": (services, _caller, params) => setBackupSchedule(services, params),
  "usage.list": (services, _caller, params) => listUsage(services, params),
  "document.move": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).move(params, caller),
  "document.trash": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).trash(params, caller),
  "document.restore": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).restore(params, caller),
  "document.revisions": ({ db, now, hub }, _caller, params) => documentStore(db, now, hub).revisions(params),
  "document.revert": ({ db, now, hub }, caller, params) => documentStore(db, now, hub).revert(params, caller),
  "mcp.token.list": ({ db }, caller) => {
    refuseMcpTokenCaller(caller);
    return listMcpTokens(db);
  },
  "mcp.token.add": ({ db, now }, caller, params) => {
    refuseMcpTokenCaller(caller);
    return addMcpToken(db, now().toISOString(), params.name, params.readOnly === true, params.key, actorOf(caller));
  },
  "mcp.token.remove": ({ db, now }, caller, params) => {
    refuseMcpTokenCaller(caller);
    removeMcpToken(db, now().toISOString(), params.id, params.key, actorOf(caller));
    return {};
  },
  "document.import": ({ db, now, hub, dataDir }, _caller, params) => documentImport(db, dataDir, now, hub, params),
  "app.version": () => ({ version: serverVersion(), minDesktop: MIN_DESKTOP_VERSION }),
  "server.update": ({ db, selfUpdate }, caller, params) => {
    refuseUnlessPerson(db, caller);
    if (selfUpdate === undefined) throw new MethodError("unavailable", "this server cannot update itself");
    return selfUpdate(params.version);
  },
  "desktop.list": (services) => listDesktopSessions(services),
  "desktop.start": (services, _caller, params) => startDesktopSession(services, params),
  "desktop.stop": (services, _caller, params) => stopDesktopSession(services, params),
  "desktop.remove": (services, _caller, params) => removeDesktopSession(services, params),
  "desktop.call": (services, caller, params) => callDesktopSession(services, caller, params),
};

export async function dispatch(services: Services, caller: Caller, request: RequestFrame): Promise<ResponseFrame> {
  try {
    if (request.method === "hello") throw new MethodError("conflict", "hello is sent once, first");
    await gateBot(services, caller, request.method, request.params);
    services.move.assertAllows(request.method);
    const handler: Handler<MethodName> | undefined = HANDLERS[request.method];
    if (handler === undefined) throw new MethodError("unavailable", `${request.method} is not available yet`);
    const result = await handler(services, caller, request.params);
    noteBotChange(services, caller, request.method);
    if (request.method.startsWith("worker.")) void syncAdapters(services).catch(() => undefined);
    return { id: request.id, ok: true, result };
  } catch (error) {
    if (error instanceof MethodError) {
      return { id: request.id, ok: false, error: { code: error.code, message: error.message } };
    }
    if (error instanceof Cancelled) {
      return { id: request.id, ok: false, error: { code: "unavailable", message: "cancelled" } };
    }
    const raw = error instanceof Error ? error.message : "internal error";
    const message = safeMessage(raw).slice(0, 2000);
    return { id: request.id, ok: false, error: { code: "internal", message: message.length > 0 ? message : "internal error" } };
  }
}

function refuseMcpTokenCaller(caller: Caller): void {
  if (caller.kind === "bot") throw new MethodError("forbidden", "a bot cannot manage MCP tokens");
}

function refuseUnlessPerson(db: DatabaseSync, caller: Caller): void {
  if (caller.kind === "local") return;
  if (caller.kind === "device" && readDevice(db, caller.id)?.kind === "client") return;
  throw new MethodError("forbidden", "only the person can update Maru Server");
}

function actorOf(caller: Caller): string {
  if (caller.kind === "local") return "local";
  if (caller.kind === "device") return `device:${caller.id}`;
  return `bot:${caller.botId}`;
}

function decidedByOf(caller: Caller): string {
  if (caller.kind === "device") return caller.id;
  if (caller.kind === "bot") return caller.botId;
  return "local";
}

function requireBot(db: Services["db"], id: string): void {
  if (readBot(db, id) === null) throw new MethodError("not_found", `no bot ${id}`);
}
