import type { AspectRatio, EditSessionSummary, EngineCommand, TimelineClip } from "@/types/editor";

export type ExternalApprovalMode = "manual" | "auto";

export type ExternalEditSessionStatus =
  | "drafting"
  | "awaiting_review"
  | "applied"
  | "rejected"
  | "cancelled"
  | "stale"
  | "failed";

export interface DraftTimelineOperation {
  id: string;
  description: string;
  command: EngineCommand;
  timestamp: number;
}

export interface EditSessionRecord {
  id: string;
  clientName: string;
  approvalMode: ExternalApprovalMode;
  status: ExternalEditSessionStatus;
  baseRevision: string;
  baseClips: TimelineClip[];
  baseAspectRatio: AspectRatio;
  operations: DraftTimelineOperation[];
  createdAt: number;
  updatedAt: number;
  appliedOperationCount?: number;
}

function canonicalTimelineJson(clips: readonly TimelineClip[], aspectRatio: AspectRatio): string {
  return JSON.stringify({ aspectRatio, clips }, (_key, value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

/** FNV-1a revision hash mirroring OpenChatCut's revisionOf(doc) */
export function revisionOfTimeline(
  clips: readonly TimelineClip[],
  aspectRatio: AspectRatio,
  version = 1
): string {
  const input = canonicalTimelineJson(clips, aspectRatio);
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `v${version}-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export class EditSessionStore {
  private sessions = new Map<string, EditSessionRecord>();

  beginSession({
    clientName,
    approvalMode = "manual",
    clips,
    aspectRatio,
    version = 1,
  }: {
    clientName?: string;
    approvalMode?: ExternalApprovalMode;
    clips: TimelineClip[];
    aspectRatio: AspectRatio;
    version?: number;
  }): EditSessionRecord {
    const id = `es_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    const record: EditSessionRecord = {
      id,
      clientName: (clientName || "Agent").trim().slice(0, 40) || "Agent",
      approvalMode: approvalMode === "auto" ? "auto" : "manual",
      status: "drafting",
      baseRevision: revisionOfTimeline(clips, aspectRatio, version),
      baseClips: structuredClone(clips),
      baseAspectRatio: aspectRatio,
      operations: [],
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(id, record);
    return record;
  }

  get(sessionId: string): EditSessionRecord | undefined {
    return this.sessions.get(sessionId);
  }

  appendOperation(
    sessionId: string,
    description: string,
    command: EngineCommand
  ): EditSessionRecord {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Edit session "${sessionId}" not found.`);
    if (session.status !== "drafting") {
      throw new Error(`Edit session "${sessionId}" is "${session.status}", not drafting.`);
    }
    session.operations.push({
      id: `op_${session.operations.length + 1}_${Date.now()}`,
      description,
      command,
      timestamp: Date.now(),
    });
    session.updatedAt = Date.now();
    return session;
  }

  reviewSession(
    sessionId: string,
    liveClips: readonly TimelineClip[],
    liveAspectRatio: AspectRatio,
    liveVersion = 1
  ): {
    session: EditSessionRecord;
    shouldApplyImmediately: boolean;
    stale: boolean;
  } {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Edit session "${sessionId}" not found.`);
    const currentRev = revisionOfTimeline(liveClips, liveAspectRatio, liveVersion);
    const stale = session.baseRevision !== currentRev;

    if (session.approvalMode === "auto") {
      if (stale) {
        session.status = "stale";
        session.updatedAt = Date.now();
        throw new Error(
          `Auto edit session "${sessionId}" became stale (expected ${session.baseRevision}, live ${currentRev}). Discard and start a new session.`
        );
      }
      session.status = "applied";
      session.appliedOperationCount = session.operations.length;
      session.updatedAt = Date.now();
      return { session, shouldApplyImmediately: true, stale: false };
    }

    session.status = "awaiting_review";
    session.updatedAt = Date.now();
    return { session, shouldApplyImmediately: false, stale };
  }

  approveSession(sessionId: string): EditSessionRecord {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Edit session "${sessionId}" not found.`);
    session.status = "applied";
    session.appliedOperationCount = session.operations.length;
    session.updatedAt = Date.now();
    return session;
  }

  rejectSession(sessionId: string): EditSessionRecord {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Edit session "${sessionId}" not found.`);
    session.status = "rejected";
    session.updatedAt = Date.now();
    return session;
  }

  toSummary(session: EditSessionRecord): EditSessionSummary {
    return {
      editSessionId: session.id,
      clientName: session.clientName,
      approvalMode: session.approvalMode,
      status: session.status,
      operationCount: session.operations.length,
      baseRevision: session.baseRevision,
    };
  }
}

export const defaultEditSessionStore = new EditSessionStore();
