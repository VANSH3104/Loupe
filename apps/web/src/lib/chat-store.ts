import type { ChatMessage, ChatSession } from "@/types/editor";
import { persistChatSessionToLoupe, readLoupeText, writeLoupeText } from "./loupe-bundle-fs";

const CHAT_SESSIONS_KEY = "loupe_copilot_chats_v1";
const ACTIVE_CHAT_KEY = "loupe_copilot_active_chat_v1";

export const DEFAULT_GREETING_MESSAGE: ChatMessage = {
  id: "msg_welcome",
  role: "assistant",
  text: "Editor ready. Drop media or type an edit command (e.g., 'Trim pauses', 'Add captions').",
  timestamp: "Ready",
};

export function deriveChatTitle(text: string, maxLen = 36): string {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned) return "New chat";
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trimEnd()}...`;
}

export function createChatSession(
  projectId?: string,
  initialMessages: ChatMessage[] = [DEFAULT_GREETING_MESSAGE]
): ChatSession {
  const now = Date.now();
  return {
    id: `chat_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: "New chat",
    projectId,
    createdAt: now,
    updatedAt: now,
    messages: initialMessages,
    draftAttachments: [],
  };
}

export function loadChatSessions(projectId?: string): ChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const all = parsed as ChatSession[];
    if (!projectId) return [];
    return all.filter((s) => s.projectId === projectId);
  } catch {
    return [];
  }
}

export async function loadProjectChatSessionsFromLoupe(projectId: string): Promise<ChatSession[]> {
  if (!projectId) return [];
  try {
    const indexRaw = await readLoupeText("agent/chats.json", { projectId });
    if (indexRaw) {
      const index = JSON.parse(indexRaw);
      if (Array.isArray(index) && index.length > 0) {
        const loaded: ChatSession[] = [];
        for (const entry of index) {
          if (!entry?.id) continue;
          const sessionRaw = await readLoupeText(`agent/chats/${entry.id}.json`, { projectId });
          if (sessionRaw) {
            const parsed = JSON.parse(sessionRaw) as ChatSession;
            if (parsed?.id) {
              loaded.push({ ...parsed, projectId });
            }
          }
        }
        if (loaded.length > 0) return loaded;
      }
    }
  } catch {
    // Fall back to localStorage per-project sessions
  }
  return loadChatSessions(projectId);
}

export function saveChatSessions(sessions: ChatSession[], projectId?: string): void {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_KEY);
    const existing: ChatSession[] = raw ? JSON.parse(raw) : [];
    const others = projectId
      ? (Array.isArray(existing) ? existing.filter((s) => s.projectId && s.projectId !== projectId) : [])
      : [];
    const merged = [...sessions, ...others].slice(0, 50);
    localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(merged));
    // Persist chat index & individual session files into .loupe/agent/
    const index = sessions.map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt }));
    void writeLoupeText("agent/chats.json", JSON.stringify(index, null, 2), projectId ? { projectId } : undefined);
    for (const s of sessions) {
      void persistChatSessionToLoupe(s as unknown as { id: string; [key: string]: unknown }, projectId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveChatSessionId(projectId?: string): string | null {
  try {
    const key = projectId ? `${ACTIVE_CHAT_KEY}_${projectId}` : ACTIVE_CHAT_KEY;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setActiveChatSessionId(id: string, projectId?: string): void {
  try {
    const key = projectId ? `${ACTIVE_CHAT_KEY}_${projectId}` : ACTIVE_CHAT_KEY;
    localStorage.setItem(key, id);
  } catch {
    // Ignore
  }
}

export interface GroupedChatSessions {
  today: ChatSession[];
  previous7Days: ChatSession[];
  older: ChatSession[];
}

export function groupChatSessionsByDate(
  sessions: readonly ChatSession[],
  now: number = Date.now()
): GroupedChatSessions {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const sevenDaysAgoMs = todayMs - 7 * 24 * 60 * 60 * 1000;

  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const today: ChatSession[] = [];
  const previous7Days: ChatSession[] = [];
  const older: ChatSession[] = [];

  for (const session of sorted) {
    if (session.updatedAt >= todayMs) {
      today.push(session);
    } else if (session.updatedAt >= sevenDaysAgoMs) {
      previous7Days.push(session);
    } else {
      older.push(session);
    }
  }

  return { today, previous7Days, older };
}
