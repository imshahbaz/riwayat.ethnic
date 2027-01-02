export const MAX_INPUT_BYTES: number;
export const MAX_UPLOAD_BYTES: number;
export const TARGET_BYTES: number;
export const MAX_WIDTH: number;
export const MAX_HEIGHT: number;
export type OptimizedImage = {
  blob: Blob;
  width: number;
  height: number;
  quality: number;
  originalWidth: number;
  originalHeight: number;
  originalBytes: number;
  compressedBytes: number;
  name: string;
};
export function fitDimensions(
  width: number,
  height: number,
  maxWidth?: number,
  maxHeight?: number,
): { width: number; height: number };
export function optimizeImage(file: File): Promise<OptimizedImage>;
export function formatBytes(bytes: number): string;
