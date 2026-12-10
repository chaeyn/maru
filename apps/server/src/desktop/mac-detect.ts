import type { WorkerEngine } from "../engines/worker.js";
import { cuaDriverRoute, type CuaDriverSource } from "./cua-bundled.js";

const CUA_DRIVER: WorkerEngine = {
  name: "cua-driver",
  label: "cua-driver",
  bin: "cua-driver",
  installDirs: [],
  versionArgs: ["--version"],
  signInArgs: null,
  transcript: "none",
  modes: {},
};

const ASIDE: WorkerEngine = {
  name: "aside",
  label: "Aside",
  bin: "aside",
  installDirs: [],
  versionArgs: ["--version"],
  signInArgs: null,
  transcript: "none",
  modes: {},
};

export async function desktopEngines(
  platform: NodeJS.Platform = process.platform,
  cuaSource: () => Promise<CuaDriverSource> = cuaDriverRoute.source,
): Promise<WorkerEngine[]> {
  return platform === "darwin" ? [await cuaEngine(cuaSource), ASIDE] : [ASIDE];
}

async function cuaEngine(cuaSource: () => Promise<CuaDriverSource>): Promise<WorkerEngine> {
  const source = await cuaSource();
  return source.kind === "bundled" ? { ...CUA_DRIVER, bin: source.path } : CUA_DRIVER;
}
