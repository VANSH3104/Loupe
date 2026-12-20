export type SupportedCliAgentId = "claude" | "agy" | "opencode" | "codex" | "custom";

export interface CliMcpConfigFile {
  /** Relative path inside the `.loupe/` project bundle. */
  relPath: string;
  content: string;
}

export interface CliMcpAdapter {
  readonly id: SupportedCliAgentId;
  readonly displayName: string;
  readonly binaryName: string;
  buildMcpConfig(mcpServerPath: string): CliMcpConfigFile;
}

function buildStandardMcpServersJson(mcpServerPath: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        loupe: {
          command: "node",
          args: [mcpServerPath],
        },
      },
    },
    null,
    2
  );
}

const claudeAdapter: CliMcpAdapter = {
  id: "claude",
  displayName: "Claude Code",
  binaryName: "claude",
  buildMcpConfig: (mcpServerPath) => ({
    relPath: ".mcp.json",
    content: buildStandardMcpServersJson(mcpServerPath),
  }),
};

const agyAdapter: CliMcpAdapter = {
  id: "agy",
  displayName: "Antigravity CLI",
  binaryName: "agy",
  buildMcpConfig: (mcpServerPath) => ({
    relPath: ".agents/mcp_config.json",
    content: buildStandardMcpServersJson(mcpServerPath),
  }),
};

const opencodeAdapter: CliMcpAdapter = {
  id: "opencode",
  displayName: "OpenCode",
  binaryName: "opencode",
  buildMcpConfig: (mcpServerPath) => ({
    relPath: "opencode.json",
    content: JSON.stringify(
      {
        $schema: "https://opencode.ai/config.json",
        mcp: {
          loupe: {
            type: "local",
            command: ["node", mcpServerPath],
            enabled: true,
          },
        },
      },
      null,
      2
    ),
  }),
};

const codexAdapter: CliMcpAdapter = {
  id: "codex",
  displayName: "Codex CLI",
  binaryName: "codex",
  buildMcpConfig: (mcpServerPath) => ({
    relPath: ".codex/config.toml",
    content: `[mcp_servers.loupe]\ncommand = "node"\nargs = [${JSON.stringify(mcpServerPath)}]\n`,
  }),
};

const customAdapter: CliMcpAdapter = {
  id: "custom",
  displayName: "Custom CLI",
  binaryName: "",
  buildMcpConfig: (mcpServerPath) => ({
    relPath: ".mcp.json",
    content: buildStandardMcpServersJson(mcpServerPath),
  }),
};

const ADAPTERS: Record<SupportedCliAgentId, CliMcpAdapter> = {
  claude: claudeAdapter,
  agy: agyAdapter,
  opencode: opencodeAdapter,
  codex: codexAdapter,
  custom: customAdapter,
};

export function getCliMcpAdapter(agentId: string | undefined): CliMcpAdapter {
  if (agentId && agentId in ADAPTERS) {
    return ADAPTERS[agentId as SupportedCliAgentId];
  }
  return claudeAdapter;
}

export function listSupportedCliAdapters(): readonly CliMcpAdapter[] {
  return [claudeAdapter, agyAdapter, opencodeAdapter, codexAdapter, customAdapter];
}

/**
 * Generates deduplicated MCP config files for all supported CLIs so any agent
 * started inside `.loupe/` connects to Loupe's MCP server automatically.
 */
export function buildBundleMcpConfigFiles(mcpServerPath: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const adapter of [claudeAdapter, agyAdapter, opencodeAdapter, codexAdapter]) {
    const cfg = adapter.buildMcpConfig(mcpServerPath);
    files[cfg.relPath] = cfg.content;
  }
  return files;
}
