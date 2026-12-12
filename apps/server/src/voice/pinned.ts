export interface Pinned {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
  readonly digest: { readonly algorithm: "sha256" | "sha512"; readonly hex: string };
  readonly to: string;
  readonly unpack?: { readonly strip: number; readonly members?: readonly string[] };
}

export const NANO_DIR = "cohere-nano";
export const RUNTIME_DIR = "runtime";
export const CANORA_DIR = "canora-korean";
const NANO_FILES = ["preprocessor.onnx", "encoder.int8.onnx", "decoder.int8.onnx", "vocab.txt"] as const;

const NANO = "https://huggingface.co/AugmentedHearing/cohere-transcribe-2.0-nano-onnx/resolve/c0ae7fc1dd08f12e7bc4a381a08b271e0e9a7632";
const CANORA = "https://huggingface.co/empiriolabsai/canora-korean/resolve/ad11531a683672b83385582ac4321a30ebb4d182";

const sha256 = (hex: string) => ({ algorithm: "sha256", hex }) as const;
const sha512 = (hex: string) => ({ algorithm: "sha512", hex }) as const;

const nano = (name: (typeof NANO_FILES)[number], bytes: number, hex: string): Pinned => ({
  name,
  url: `${NANO}/${name}`,
  bytes,
  digest: sha256(hex),
  to: `${NANO_DIR}/${name}`,
});

const canora = (name: string, bytes: number, hex: string, to = name): Pinned => ({
  name,
  url: `${CANORA}/${name}`,
  bytes,
  digest: sha256(hex),
  to: `${CANORA_DIR}/${to}`,
});

const COMMON: readonly Pinned[] = [
  nano("preprocessor.onnx", 1_190_501, "af35125d4b94b6425f222d1d85c11fe839b66c709770177ad1c174ce347d548d"),
  nano("encoder.int8.onnx", 569_336_058, "b06b9cb352dad7695657fd8e37c3d11f4a156e87297aaf41b208bbe8d72b6b98"),
  nano("decoder.int8.onnx", 152_210_239, "ded4bc9fe0c527307fd2a14413a23a423ce09e5fc6e987dff6209898acca3ce6"),
  nano("vocab.txt", 207_432, "21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899"),
  {
    name: "onnxruntime-common",
    url: "https://registry.npmjs.org/onnxruntime-common/-/onnxruntime-common-1.31.1.tgz",
    bytes: 72_322,
    digest: sha512("17e9e760d890b66349f7957a47f8ac049aa2569740342aec30483539a17e0646e5dc602dcd62d1ecd835ecb77442d62d609ca8b4e1cf2733909f563a3cb663a6"),
    to: `${RUNTIME_DIR}/node_modules/onnxruntime-common`,
    unpack: { strip: 1 },
  },
  canora("onnx/model_quantized.onnx", 114_660_748, "720d1f79f733193e75262e3e97d716876a9ce1afe9714db4d7116cfe6606430e", "model_quantized.onnx"),
  canora("voices/seoyeon.bin", 522_240, "205bf19f91671760f651799c30e182fe35bff505465a31de884f823833c0cce1"),
  canora("voices/minjun.bin", 522_240, "7f446e38c4df967ed283dfad7aa6cfac8334f49304027a0f55e6ad091e22b334"),
];

const ORT_NODE = {
  name: "onnxruntime-node",
  url: "https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-1.31.1.tgz",
  bytes: 115_391_311,
  digest: sha512("8a39d28216c31d559a4369c33e655c70f9421c8f241f5331d5a2786bfab344fd7a6c1715b3813712a6502990a48569dba8dd6db905b16a08a616d0e96cf61843"),
  to: `${RUNTIME_DIR}/node_modules/onnxruntime-node`,
} as const;

const ortNode = (platform: string): Pinned => ({
  ...ORT_NODE,
  unpack: { strip: 1, members: ["package/package.json", "package/dist", `package/bin/napi-v6/${platform}`] },
});

const PLATFORMS: Readonly<Record<string, readonly Pinned[]>> = {
  "linux-x64": [...COMMON, ortNode("linux/x64")],
  "darwin-arm64": [...COMMON, ortNode("darwin/arm64")],
};

export function pinnedFor(platform: NodeJS.Platform, arch: string): readonly Pinned[] | null {
  return PLATFORMS[`${platform}-${arch}`] ?? null;
}
