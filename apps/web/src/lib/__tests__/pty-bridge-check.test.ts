import { describe, expect, it } from "vitest";
import { checkAgentCli, type PtyTransport } from "../ai/cli-agent-service";

const stub = (res: Awaited<ReturnType<NonNullable<PtyTransport["check"]>>> | Error): PtyTransport => ({
  spawn: async () => ({ sessionId: "s", cwd: "/", command: "claude" }),
  write: async () => {},
  resize: async () => {},
  kill: async () => {},
  onData: async () => () => {},
  onExit: async () => () => {},
  check: async () => {
    if (res instanceof Error) throw res;
    return res;
  },
});

describe("browser CLI binary check via the PTY bridge", () => {
  it("reports claude as installed when the bridge finds it", async () => {
    const r = await checkAgentCli("claude", undefined, stub({ installed: true, resolvedPath: "C:\bin\claude.exe", error: null }));
    expect(r).toMatchObject({ installed: true, binary: "claude", resolvedPath: "C:\bin\claude.exe", error: null });
  });

  it("reports the bridge's reason when the binary is missing", async () => {
    const r = await checkAgentCli("claude", undefined, stub({ installed: false, resolvedPath: null, error: "claude was not found on the PATH of the PTY bridge" }));
    expect(r.installed).toBe(false);
    expect(r.error).toMatch(/PATH of the PTY bridge/);
  });

  it("says the bridge is unreachable instead of claiming the binary is missing", async () => {
    const r = await checkAgentCli("claude", undefined, stub(new Error("Could not connect to local PTY bridge")));
    expect(r.installed).toBe(false);
    expect(r.authDetail).toMatch(/unreachable/);
  });
});
