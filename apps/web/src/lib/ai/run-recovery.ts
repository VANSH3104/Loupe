import type { RunRecoverySummary } from "@/types/editor";

const RUN_RECOVERY_STORAGE_KEY = "loupe_run_recovery_v1";

export type RunRecoveryStatus =
  | "running"
  | "paused"
  | "awaiting_reconcile"
  | "completed"
  | "failed";

export interface RunRecoveryRecord {
  runId: string;
  projectId: string;
  backend: string;
  originalPrompt: string;
  status: RunRecoveryStatus;
  attemptCount: number;
  confirmedTools: string[];
  uncertainTools: string[];
  lastError?: string;
  updatedAt: number;
}

function readAllRecords(): Record<string, RunRecoveryRecord> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(RUN_RECOVERY_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, RunRecoveryRecord>) : {};
  } catch {
    return {};
  }
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

function writeAllRecords(records: Record<string, RunRecoveryRecord>): void {
  const serialized = JSON.stringify(records);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(RUN_RECOVERY_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
  if (isTauriRuntime()) {
    void import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke("save_run_recovery_state", { stateJson: serialized }))
      .catch(() => {});
  }
}

export async function hydrateRunRecoveryFromDisk(): Promise<void> {
  if (!isTauriRuntime() || typeof localStorage === "undefined") return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const diskJson = await invoke<string | null>("load_run_recovery_state");
    if (diskJson && !localStorage.getItem(RUN_RECOVERY_STORAGE_KEY)) {
      localStorage.setItem(RUN_RECOVERY_STORAGE_KEY, diskJson);
    }
  } catch {
    // Non-fatal in web mode
  }
}

export class RunRecoveryStore {
  startOrContinueRun({
    projectId,
    backend,
    prompt,
    continueRunId,
  }: {
    projectId: string;
    backend: string;
    prompt: string;
    continueRunId?: string;
  }): RunRecoveryRecord {
    const records = readAllRecords();
    const existing = continueRunId ? records[continueRunId] : undefined;
    const now = Date.now();

    if (existing && (existing.status === "paused" || existing.status === "awaiting_reconcile")) {
      const updated: RunRecoveryRecord = {
        ...existing,
        backend,
        status: "running",
        attemptCount: existing.attemptCount + 1,
        lastError: undefined,
        updatedAt: now,
      };
      records[updated.runId] = updated;
      writeAllRecords(records);
      return updated;
    }

    const runId = `run_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const created: RunRecoveryRecord = {
      runId,
      projectId: projectId || "default_project",
      backend,
      originalPrompt: prompt,
      status: "running",
      attemptCount: 1,
      confirmedTools: [],
      uncertainTools: [],
      updatedAt: now,
    };
    records[runId] = created;
    writeAllRecords(records);
    return created;
  }

  recordConfirmedTool(runId: string, toolName: string): void {
    const records = readAllRecords();
    const rec = records[runId];
    if (!rec) return;
    rec.confirmedTools = [...rec.confirmedTools, toolName];
    rec.uncertainTools = rec.uncertainTools.filter((t) => t !== toolName);
    rec.updatedAt = Date.now();
    writeAllRecords(records);
  }

  recordUncertainTool(runId: string, toolName: string): void {
    const records = readAllRecords();
    const rec = records[runId];
    if (!rec) return;
    if (!rec.uncertainTools.includes(toolName)) {
      rec.uncertainTools = [...rec.uncertainTools, toolName];
    }
    rec.status = "awaiting_reconcile";
    rec.updatedAt = Date.now();
    writeAllRecords(records);
  }

  pauseRun(runId: string, errorMessage: string): RunRecoveryRecord | undefined {
    const records = readAllRecords();
    const rec = records[runId];
    if (!rec) return undefined;
    rec.status = rec.uncertainTools.length > 0 ? "awaiting_reconcile" : "paused";
    rec.lastError = errorMessage;
    rec.updatedAt = Date.now();
    writeAllRecords(records);
    return rec;
  }

  completeRun(runId: string): void {
    const records = readAllRecords();
    const rec = records[runId];
    if (!rec) return;
    rec.status = "completed";
    rec.uncertainTools = [];
    rec.lastError = undefined;
    rec.updatedAt = Date.now();
    writeAllRecords(records);
  }

  endRun(runId: string): void {
    const records = readAllRecords();
    delete records[runId];
    writeAllRecords(records);
  }

  getActiveRunForProject(projectId: string): RunRecoveryRecord | undefined {
    const records = readAllRecords();
    return Object.values(records)
      .filter(
        (r) =>
          r.projectId === (projectId || "default_project") &&
          (r.status === "paused" || r.status === "awaiting_reconcile")
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  }

  toSummary(rec: RunRecoveryRecord): RunRecoverySummary {
    return {
      runId: rec.runId,
      status: rec.status,
      attemptCount: rec.attemptCount,
      lastError: rec.lastError,
    };
  }
}

export const defaultRunRecoveryStore = new RunRecoveryStore();
