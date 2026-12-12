import { base64Bytes, imageContent, IMAGE_LIMIT_BYTES, sizeText } from "../../tools/image-file.js";

export type PromptBlock =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly mimeType: string; readonly data: string };

type PromptImage = {
  readonly mediaType: string;
  readonly data: string;
  readonly name?: string;
  readonly path?: string;
};

type PromptFile = {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly path: string;
};

export function imageBlocks(images: readonly PromptImage[], supported: boolean): PromptBlock[] {
  return images.map((image) => imageBlock(image, supported));
}

export function fileLines(files: readonly PromptFile[]): PromptBlock[] {
  return files.map((file) => ({ type: "text", text: fileLine(file) }));
}

export function imageNameLine(image: PromptImage): string {
  const { name, where } = imagePlace(image);
  return `Attached image ${name} (${image.mediaType})${where}`;
}

export function imageNameLines(images: readonly PromptImage[]): PromptBlock[] {
  return images.map((image) => ({ type: "text", text: imageNameLine(image) }));
}

function imageBlock(image: PromptImage, supported: boolean): PromptBlock {
  const { name, where } = imagePlace(image);
  if (!supported) {
    return {
      type: "text",
      text: `Attached image ${name} (${image.mediaType})${where}. This engine cannot take images in a prompt, so open it with your tools.`,
    };
  }
  const bytes = base64Bytes(image.data);
  if (bytes > IMAGE_LIMIT_BYTES) {
    return {
      type: "text",
      text: `Attached image ${name} (${image.mediaType})${where} is ${sizeText(bytes)}, over the ${sizeText(IMAGE_LIMIT_BYTES)} prompt limit, so it was not sent as a picture.`,
    };
  }
  return imageContent(image);
}

function imagePlace(image: PromptImage): { readonly name: string; readonly where: string } {
  return { name: image.name ?? "image", where: image.path === undefined ? "" : ` at ${image.path}` };
}

function fileLine(file: PromptFile): string {
  return `Attached file ${file.name} (${file.type}, ${sizeText(file.size)}) at ${file.path}`;
}
