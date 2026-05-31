const OVERLAY_MARKERS = [
  "package=com.ai.assistance.operit appop=SYSTEM_ALERT_WINDOW",
  "ty=APPLICATION_OVERLAY",
  "(fillxfill)",
  "mHasSurface=true",
  "shown=true",
];

export interface OperitPermissionOverlayDetection {
  blocked: boolean;
  matchedMarkers: string[];
}

export function detectOperitPermissionOverlay(windowDumpText: string): OperitPermissionOverlayDetection {
  const lines = windowDumpText.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (!line.includes("com.ai.assistance.operit")) {
      continue;
    }

    const block = lines.slice(index, index + 20).join("\n");
    const matchedMarkers = OVERLAY_MARKERS.filter((marker) => block.includes(marker));

    if (matchedMarkers.length >= 4) {
      return {
        blocked: true,
        matchedMarkers,
      };
    }
  }

  return {
    blocked: false,
    matchedMarkers: [],
  };
}
