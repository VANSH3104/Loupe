// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { buildLoupeBundle, generateAgentsMd, generateTimelineDts } from "../loupe-bundle";
import { buildBundleMcpConfigFiles, getCliMcpAdapter } from "../ai/cli-mcp-adapters";
import { createNewProject } from "../project-store";

describe("Phase 2: Bundle, timeline.d.ts, AGENTS.md, and CLI MCP adapters", () => {
  it("generates expanded timeline.d.ts with manifest-derived preset ID unions", () => {
    const dts = generateTimelineDts();
    expect(dts).toContain("type EffectPresetId =");
    expect(dts).toContain('"vfx_halation"');
    expect(dts).toContain("type MotionPresetId =");
    expect(dts).toContain("type CaptionPresetId =");
    expect(dts).toContain("type TextAnimationPresetId =");
    expect(dts).toContain("type ColorLutPresetId =");
    expect(dts).toContain("type StagePresetId =");
    expect(dts).toContain("interface ClipProps");
    expect(dts).toContain("interface StageProps");
    expect(dts).toContain("interface EffectProps");
  });

  it("generates centralized AGENTS.md with boundaries, template-first rules, and MCP tools", () => {
    const md = generateAgentsMd({ templatesDir: "/tmp/Loupe/Templates" });
    expect(md).toContain("## 1. Orientation (Read Before Editing)");
    expect(md).toContain("## 2. Project Boundaries");
    expect(md).toContain("/tmp/Loupe/Templates");
    expect(md).toContain("## 3. Template-First Workflow");
    expect(md).toContain("NEVER modify, overwrite, or delete any entry with `\"source\": \"builtin\"`");
    expect(md).toContain("## 4. Timeline Safety & Live Sync");
    expect(md).toContain("## 5. Runtime Interaction (MCP Server)");
    expect(md).toContain("`transcribe`");
    expect(md).toContain("`inspect_frame`");
    expect(md).toContain("`get_playback_state`");
    expect(md).toContain("`playback_control`");
    expect(md).toContain("`verify_timeline`");
    expect(md).toContain("cache/attachments/");
  });

  it("builds distinct provider-specific MCP configs for Claude, Antigravity, and OpenCode", () => {
    const mcpPath = "/app/scripts/mcp-server.mjs";
    const claudeCfg = getCliMcpAdapter("claude").buildMcpConfig(mcpPath);
    const agyCfg = getCliMcpAdapter("agy").buildMcpConfig(mcpPath);
    const openCodeCfg = getCliMcpAdapter("opencode").buildMcpConfig(mcpPath);

    expect(claudeCfg.relPath).toBe(".mcp.json");
    expect(JSON.parse(claudeCfg.content).mcpServers.loupe.args).toEqual([mcpPath]);

    expect(agyCfg.relPath).toBe(".agents/mcp_config.json");
    expect(JSON.parse(agyCfg.content).mcpServers.loupe.command).toBe("node");

    expect(openCodeCfg.relPath).toBe("opencode.json");
    const parsedOc = JSON.parse(openCodeCfg.content);
    expect(parsedOc.mcp.loupe.type).toBe("local");
    expect(parsedOc.mcp.loupe.command).toEqual(["node", mcpPath]);
    expect(parsedOc.mcp.loupe.enabled).toBe(true);
  });

  it("builds complete .loupe bundle with cache/attachments and MCP files", () => {
    const project = createNewProject("Phase2Test", "16:9");
    const extraFiles = buildBundleMcpConfigFiles("/app/scripts/mcp-server.mjs");
    const bundle = buildLoupeBundle(project, {
      revision: 3,
      templatesDir: "/tmp/Loupe/Templates",
      extraFiles,
    });

    expect(bundle.directories).toContain("cache/attachments");
    expect(bundle.files["timeline.tsx"]).toBeTruthy();
    expect(bundle.files["timeline.d.ts"]).toContain("EffectPresetId");
    expect(bundle.files["AGENTS.md"]).toContain("/tmp/Loupe/Templates");
    expect(bundle.files[".mcp.json"]).toBeTruthy();
    expect(bundle.files[".agents/mcp_config.json"]).toBeTruthy();
    expect(bundle.files["opencode.json"]).toBeTruthy();
  });
});
