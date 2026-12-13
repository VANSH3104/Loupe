// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  buildCliLaunchSpec,
  checkAgentCli,
  parseCommandString,
} from "../ai/cli-agent-service";

describe("Phase 3: CLI Agent Service & Launch Specs", () => {
  it("parses custom CLI command strings with quoted arguments", () => {
    const parsed = parseCommandString(`codex --model "gpt-5" --approval-mode 'full-auto'`);
    expect(parsed).toEqual({
      command: "codex",
      args: ["--model", "gpt-5", "--approval-mode", "full-auto"],
    });
  });

  it("builds provider-specific launch specs for claude, agy, opencode, and custom", () => {
    const claude = buildCliLaunchSpec({
      agentId: "claude",
      templatesDir: "/tmp/Loupe/Templates",
    });
    expect(claude.command).toBe("claude");
    expect(claude.args).toEqual([]);
    expect(claude.extraEnv?.LOUPE_TEMPLATES_DIR).toBe("/tmp/Loupe/Templates");

    const agy = buildCliLaunchSpec({ agentId: "agy", templatesDir: "/tmp/Loupe/Templates" });
    expect(agy.command).toBe("agy");
    expect(agy.args).toEqual([]);

    const oc = buildCliLaunchSpec({ agentId: "opencode" });
    expect(oc.command).toBe("opencode");
    expect(oc.args).toEqual([]);

    const custom = buildCliLaunchSpec({
      agentId: "custom",
      customCommand: "aider --no-auto-commits",
    });
    expect(custom.command).toBe("aider");
    expect(custom.args).toEqual(["--no-auto-commits"]);
  });

  it("reports clear fallback message for checkAgentCli in non-Tauri browser mode", async () => {
    const res = await checkAgentCli("agy");
    expect(res.installed).toBe(false);
    expect(res.binary).toBe("agy");
    expect(res.error).toContain("Tauri");
  });
});
