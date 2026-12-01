/** Keep generated visual context at or below 1080p without changing its aspect ratio. */
export function referenceImageSize(width: number, height: number) {
  const scale = Math.min(1, 1920 / width, 1080 / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
