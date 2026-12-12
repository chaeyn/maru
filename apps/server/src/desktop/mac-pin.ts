export const CUA_DRIVER_PIN = "0.62.1";

export const CUA_DRIVER_INSTALL =
  'CUA_DRIVER_RS_VERSION=0.62.1 /bin/bash -c "$(curl -fsSL https://cua.ai/driver/install.sh)"';

export interface InstallerFile {
  readonly name: string;
  readonly sha256: string;
}

export const CUA_DRIVER_INSTALLER = {
  version: CUA_DRIVER_PIN,
  baseUrl: `https://raw.githubusercontent.com/trycua/cua/cua-driver-rs-v${CUA_DRIVER_PIN}/libs/cua-driver/scripts`,
  files: [
    { name: "install.sh", sha256: "c9056eea6dbbb11749059d5eb506ea800ec761d5337685ec9b307baf72399c51" },
    { name: "_install-rust.sh", sha256: "d86683db6399c9f8adfa53fc760cbee27657e23e43d4ad06987d39fb7b26d18e" },
    { name: "_install-common.sh", sha256: "cbf440c088b93666a09d9dbca1e45e32bfecd5f292299cf531e75576b2476ad6" },
  ],
} as const satisfies { readonly version: string; readonly baseUrl: string; readonly files: readonly InstallerFile[] };

type PinCheck = {
  readonly release: string | null;
  readonly pinned: boolean;
};

export function cuaInstallText(): string {
  return `cua-driver ${CUA_DRIVER_PIN} is required. Install it with ${CUA_DRIVER_INSTALL}.`;
}

export function pinnedRelease(stdout: string): PinCheck {
  const release = releaseFrom(stdout);
  return { release, pinned: release === CUA_DRIVER_PIN };
}

function releaseFrom(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (trimmed.startsWith("{")) {
    try {
      const version = jsonRelease(JSON.parse(trimmed) as unknown);
      if (version !== null) return version;
    } catch {
      return semver(trimmed);
    }
  }
  return semver(trimmed);
}

function jsonRelease(value: unknown): string | null {
  const row = objectOf(value);
  if (row === null) return null;
  const data = objectOf(row["data"]);
  if (data !== null && typeof data["version"] === "string") return data["version"];
  return null;
}

function semver(text: string): string | null {
  const match = /\b(\d+\.\d+\.\d+)\b/.exec(text);
  return match?.[1] ?? null;
}

function objectOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
