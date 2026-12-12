export const IMAGE_LIMIT_BYTES = 5 * 1024 * 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

type ImagePayload =
  | { readonly kind: "image"; readonly mediaType: string; readonly data: string; readonly bytes: number }
  | { readonly kind: "too-large"; readonly mediaType: string; readonly bytes: number }
  | { readonly kind: "not-an-image" };

export function imageContent(media: { readonly mediaType: string; readonly data: string }): {
  readonly type: "image";
  readonly mimeType: string;
  readonly data: string;
} {
  return { type: "image", mimeType: media.mediaType, data: media.data };
}

export function imageMediaType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
  if (startsWith(bytes, JPEG_SIGNATURE)) return "image/jpeg";
  const head = ascii(bytes, 0, 6);
  if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  return null;
}

export function imagePayload(bytes: Uint8Array): ImagePayload {
  const mediaType = imageMediaType(bytes);
  if (mediaType === null) return { kind: "not-an-image" };
  if (bytes.length > IMAGE_LIMIT_BYTES) return { kind: "too-large", mediaType, bytes: bytes.length };
  return { kind: "image", mediaType, data: Buffer.from(bytes).toString("base64"), bytes: bytes.length };
}

export function base64Bytes(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
}

export function tooLargeText(bytes: number): string {
  return `The image is ${sizeText(bytes)} and the limit is ${sizeText(IMAGE_LIMIT_BYTES)}, so it was not sent. Resize it and read it again.`;
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  if (bytes < 1024 * 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[index] !== signature[index]) return false;
  }
  return true;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return "";
  return Buffer.from(bytes.buffer, bytes.byteOffset + start, length).toString("latin1");
}
