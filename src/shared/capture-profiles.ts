// Long-edge limits are physical output pixels. Regions below the limit retain their native detail.
export const captureProfiles = {
  gif: {
    small: { maxEdge: 1280, fps: 8 },
    standard: { maxEdge: 1600, fps: 12 },
  },
  mp4: {
    small: { maxEdge: 1600, fps: 20, videoBitsPerSecond: 3_000_000 },
    standard: { maxEdge: 1920, fps: 30, videoBitsPerSecond: 6_000_000 },
  },
} as const
