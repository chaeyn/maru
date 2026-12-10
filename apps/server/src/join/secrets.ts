import { DaemonError } from "../daemon/errors.js";
import type { SecretStore } from "../secrets/store.js";

export const NO_SECRETS = "a joined device stores no secrets; run this on the main device";

export function joinedSecretStore(filePath: string): SecretStore {
  const refuse = (): Promise<never> => Promise.reject(new DaemonError("forbidden", NO_SECRETS));
  return {
    filePath,
    source: () => "none",
    locked: () => true,
    reason: () => NO_SECRETS,
    put: refuse,
    get: () => Promise.resolve(null),
    delete: refuse,
    ids: () => Promise.resolve([]),
    unlock: refuse,
    close: () => Promise.resolve(),
  };
}
