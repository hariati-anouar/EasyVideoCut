export interface PreviewDeviceProfile {
  logicalCores: number;
  memoryGiB?: number;
}

/**
 * Keep ordinary HD media on the original file. Create proxies only when
 * source resolution and available device capabilities suggest playback
 * could become CPU- or memory-bound.
 */
export function shouldGenerateAutomaticProxy(
  width: number,
  height: number,
  device: PreviewDeviceProfile,
): boolean {
  const largestDimension = Math.max(width, height);
  if (!Number.isFinite(largestDimension) || largestDimension < 1920) return false;

  const logicalCores = Number.isFinite(device.logicalCores)
    ? Math.max(1, device.logicalCores)
    : 4;
  const memoryGiB = Number.isFinite(device.memoryGiB) && (device.memoryGiB ?? 0) > 0
    ? device.memoryGiB
    : undefined;

  if (largestDimension >= 3840) {
    return logicalCores <= 8 || (memoryGiB !== undefined && memoryGiB <= 8);
  }
  if (largestDimension >= 2560) {
    return logicalCores <= 6 || (memoryGiB !== undefined && memoryGiB <= 8);
  }
  return logicalCores <= 4 || (memoryGiB !== undefined && memoryGiB <= 4);
}

/** Half-size below 4K and quarter-size for 4K/8K sources. */
export function automaticProxyScale(width: number, height: number): 0.5 | 0.25 {
  return Math.max(width, height) >= 3840 ? 0.25 : 0.5;
}
