import { describe, expect, it } from "vitest";
import { detectOperitPermissionOverlay } from "../src/operit-permission-overlay.js";

describe("detectOperitPermissionOverlay", () => {
  it("detects the Operit fullscreen overlay even when UI XML misses it", () => {
    const dump = `
      Window #8 Window{c01098e u0 com.ai.assistance.operit}:
        mOwnerUid=10338 showForAllUsers=false package=com.ai.assistance.operit appop=SYSTEM_ALERT_WINDOW
        mAttrs={(0,0)(fillxfill) gr=TOP START CENTER sim={adjust=pan} ty=APPLICATION_OVERLAY fmt=TRANSLUCENT
        mHasSurface=true isReadyForDisplay()=true mWindowRemovalAllowed=false
        Surface: shown=true layer=0 alpha=1.0 rect=(0.0,0.0)  transform=(1.0, 0.0, 0.0, 1.0)
    `;

    const result = detectOperitPermissionOverlay(dump);

    expect(result.blocked).toBe(true);
    expect(result.matchedMarkers).toContain("package=com.ai.assistance.operit appop=SYSTEM_ALERT_WINDOW");
    expect(result.matchedMarkers).toContain("ty=APPLICATION_OVERLAY");
  });

  it("ignores ordinary app windows without the Operit overlay signature", () => {
    const dump = `
      Window #14 Window{8208c02 u0 com.ai.assistance.operit/com.ai.assistance.operit.ui.main.MainActivity}:
        mOwnerUid=10338 showForAllUsers=false package=com.ai.assistance.operit appop=NONE
        mAttrs={(0,0)(fillxfill) sim={adjust=nothing} layoutInDisplayCutoutMode=shortEdges ty=BASE_APPLICATION
        mHasSurface=true isReadyForDisplay()=true mWindowRemovalAllowed=false
    `;

    const result = detectOperitPermissionOverlay(dump);

    expect(result.blocked).toBe(false);
    expect(result.matchedMarkers).toHaveLength(0);
  });
});
