import { describe, expect, it } from "vitest";
import { deriveAssetStatus } from "../loupe-cache-manifest";

describe("deriveAssetStatus", () => {
  it("reports error when any job failed, even while others run", () => {
    expect(deriveAssetStatus({ meta: "done", proxy: "failed", waveform: "running" })).toBe("error");
  });
  it("reports preparing while a job is queued or running", () => {
    expect(deriveAssetStatus({ meta: "done", waveform: "pending" })).toBe("preparing");
    expect(deriveAssetStatus({ meta: "running" })).toBe("preparing");
  });
  it("reports ready when every job is done", () => {
    expect(deriveAssetStatus({ meta: "done", waveform: "done" })).toBe("ready");
    expect(deriveAssetStatus({})).toBe("ready");
  });
});
