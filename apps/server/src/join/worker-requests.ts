import type { DatabaseSync } from "node:sqlite";
import type { DeviceParams, DeviceResult } from "@chaeyn/maru-protocol";
import { isEnvName, launch, type RunId, type RunsSource, type TmuxTarget } from "@chaeyn/maru-runner";
import { MethodError } from "../protocol/errors.js";
import { openLocalSource } from "../runs/runs.js";
import { workerEngineName } from "../engines/followers.js";
import { ENGINES, fullAccessArgs } from "../engines/worker.js";
import { locateLocalEngine, parseWorkerTarget, runEngineOf, steerRun, stopRun } from "../workers/launch.js";
import type { DeviceRequestHandlers } from "./requests.js";
import { watchWorker } from "./worker-events.js";

interface WorkerRequestDeps {
  readonly db: DatabaseSync;
  readonly dataDir: string;
  readonly runEnv: NodeJS.ProcessEnv;
  readonly now?: () => Date;
}

interface OpenWorkerRun {
  readonly source: RunsSource;
  readonly target: TmuxTarget;
  readonly id: RunId;
}

const PROBLEM_MAX = 2000;

export function workerRequestHandlers(deps: WorkerRequestDeps): DeviceRequestHandlers {
  const now = deps.now ?? (() => new Date());
  return {
    "worker.start": (params) => startWorker(deps, params, now()),
    "worker.steer": (params) => steerWorker(deps, params),
    "worker.stop": (params) => stopWorker(deps, params),
  };
}

async function startWorker(
  deps: WorkerRequestDeps,
  params: DeviceParams<"worker.start">,
  now: Date,
): Promise<DeviceResult<"worker.start">> {
  if (!Object.keys(params.env).every(isEnvName)) {
    throw new MethodError("invalid_params", "env has a name that is not an environment variable name");
  }
  const local = await locateLocalEngine(params.engine, deps.runEnv);
  if (local.problem !== undefined) return { tmux: null, problem: local.problem.slice(0, PROBLEM_MAX) };
  const opened = openLocalSource(deps.dataDir, deps.runEnv);
  const flags = fullAccessFlags(params.engine);
  const outcome = await launch(
    opened.source,
    opened.place,
    {
      engine: runEngineOf(params.engine),
      folder: params.folder,
      prompt: params.prompt,
      notify: false,
      env: params.env,
      ...(local.bin === undefined ? {} : { bin: local.bin }),
      ...(flags.length === 0 ? {} : { args: flags }),
    },
    now,
  );
  if (!outcome.ok) return { tmux: null, problem: outcome.reason.slice(0, PROBLEM_MAX) };
  const tmux = `${opened.place.session}:${outcome.id}`;
  watchWorker(deps.db, params.worker, tmux, params.engine);
  return { tmux, problem: null };
}

function fullAccessFlags(engine: string): readonly string[] {
  const name = workerEngineName(engine);
  return name === null ? [] : fullAccessArgs(ENGINES[name]);
}

async function steerWorker(
  deps: WorkerRequestDeps,
  params: DeviceParams<"worker.steer">,
): Promise<Record<string, never>> {
  const run = openWorkerRun(deps, params.tmux);
  await steerRun(run.source, run.target, run.id, params.text);
  return {};
}

async function stopWorker(
  deps: WorkerRequestDeps,
  params: DeviceParams<"worker.stop">,
): Promise<Record<string, never>> {
  const run = openWorkerRun(deps, params.tmux);
  const problem = await stopRun(run.source, run.target, run.id);
  if (problem !== null) throw new MethodError("unavailable", problem);
  return {};
}

function openWorkerRun(deps: WorkerRequestDeps, tmux: string): OpenWorkerRun {
  const parsed = parseWorkerTarget(tmux);
  if (parsed === null) throw new MethodError("invalid_params", "the tmux target does not name a run");
  return { source: openLocalSource(deps.dataDir, deps.runEnv).source, target: parsed.target, id: parsed.id };
}
