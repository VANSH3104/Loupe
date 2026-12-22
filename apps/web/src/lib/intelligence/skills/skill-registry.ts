import type { EngineCommand } from "@/types/editor";
import type { SkillDefinition } from "./skill-types";
import { registerSkillPacksIntoRegistry } from "@/lib/skills/skill-pack-registry";
import cinematicEditorMd from "./cinematic-editor/SKILL.md?raw";
import professionalColoristMd from "./professional-colorist/SKILL.md?raw";
import speechCleanupMd from "./speech-cleanup/SKILL.md?raw";
import musicSyncMd from "./music-sync/SKILL.md?raw";
import vlogPacingMd from "./vlog-pacing/SKILL.md?raw";
import brollDirectorMd from "./broll-director/SKILL.md?raw";
import audioMasteringMd from "./audio-mastering/SKILL.md?raw";
import socialReframerMd from "./social-reframer/SKILL.md?raw";
import motionOverlaysMd from "./motion-overlays/SKILL.md?raw";
import loupeMasterRouterMd from "../../../../../../skills/loupe/SKILL.md?raw";

const LOUPE_SUB_SKILL_FILES = import.meta.glob<string>(
  [
    "../../../../../../skills/loupe/sub-skills/*/SKILL.md",
    "../../../../../../skills/loupe/sub-skills/*.md",
  ],
  { query: "?raw", import: "default", eager: true }
);

const LOUPE_SUB_SKILL_REF_FILES = import.meta.glob<string>(
  "../../../../../../skills/loupe/sub-skills/*/references/*.md",
  { query: "?raw", import: "default", eager: true }
);

const SEMVER_RE = /^\d+\.\d+\.\d+$/;

function parseScalar(raw: string): unknown {
  const val = raw.trim();
  if (val === "true") return true;
  if (val === "false") return false;
  if (val === "[]") return [];
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  return val;
}

/**
 * Lightweight, zero-dependency YAML-frontmatter parser for SKILL.md files.
 * Supports scalar keys and hyphenated string lists.
 */
export function parseSkillMarkdown(rawMarkdown: string): SkillDefinition {
  const match = rawMarkdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    throw new Error("Malformed SKILL.md: missing YAML frontmatter delimiters (---)");
  }

  const [, frontmatter, body] = match;
  const meta: Record<string, unknown> = {};
  let currentListKey: string | null = null;

  for (const rawLine of frontmatter.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const listMatch = line.match(/^\s*-\s+(.+)$/);
    if (listMatch && currentListKey) {
      const arr = (meta[currentListKey] as unknown[]) || [];
      arr.push(parseScalar(listMatch[1]));
      meta[currentListKey] = arr;
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.*)$/);
    if (!kvMatch) {
      throw new Error(`Malformed SKILL.md frontmatter line: "${line}"`);
    }

    const [, key, rest] = kvMatch;
    if (rest.trim() === "") {
      meta[key] = [];
      currentListKey = key;
    } else {
      meta[key] = parseScalar(rest);
      currentListKey = null;
    }
  }

  // Validate required metadata
  const requiredStrings = ["id", "name", "version", "description"] as const;
  for (const field of requiredStrings) {
    if (typeof meta[field] !== "string" || !(meta[field] as string).trim()) {
      throw new Error(`Invalid SKILL.md metadata: missing required string field "${field}"`);
    }
  }

  if (!SEMVER_RE.test(meta.version as string)) {
    throw new Error(`Invalid SKILL.md version "${String(meta.version)}": expected semver x.y.z`);
  }

  const allowedOps = Array.isArray(meta.allowedOperations) ? (meta.allowedOperations as string[]) : [];
  if (allowedOps.length === 0) {
    throw new Error(`Invalid SKILL.md "${meta.id}": allowedOperations must be a non-empty list`);
  }

  const fallback = (meta.fallbackBehavior as string) || "abort";
  if (!["abort", "deterministic", "clarify"].includes(fallback)) {
    throw new Error(`Invalid SKILL.md "${meta.id}": unsupported fallbackBehavior "${fallback}"`);
  }

  return {
    id: meta.id as string,
    name: meta.name as string,
    version: meta.version as string,
    description: meta.description as string,
    triggers: {
      intents: Array.isArray(meta.intents) ? (meta.intents as string[]) : [],
      keywords: Array.isArray(meta.keywords) ? (meta.keywords as string[]) : [],
    },
    requirements: {
      resources: Array.isArray(meta.resources) ? (meta.resources as string[]) : [],
      optionalResources: Array.isArray(meta.optionalResources) ? (meta.optionalResources as string[]) : [],
      capabilities: Array.isArray(meta.capabilities) ? (meta.capabilities as string[]) : [],
      needsVision: Boolean(meta.needsVision),
      needsAudioAnalysis: Boolean(meta.needsAudioAnalysis),
    },
    modelRequirements: {
      minimumCapabilities: Array.isArray(meta.minimumCapabilities)
        ? (meta.minimumCapabilities as string[])
        : ["structuredJson"],
      preferredCapabilities: Array.isArray(meta.preferredCapabilities)
        ? (meta.preferredCapabilities as string[])
        : [],
    },
    inputsSchema: { type: "object" },
    outputsSchema: { type: "object" },
    allowedOperations: allowedOps as EngineCommand["type"][],
    dependencies: Array.isArray(meta.dependencies) ? (meta.dependencies as string[]) : [],
    executionPolicy: {
      requiresApproval: Boolean(meta.requiresApproval),
      destructive: Boolean(meta.destructive),
      reversible: meta.reversible !== false,
    },
    failureConditions: Array.isArray(meta.failureConditions) ? (meta.failureConditions as string[]) : [],
    fallbackBehavior: fallback as SkillDefinition["fallbackBehavior"],
    instructions: body.trim(),
  };
}

export type SlashSkillOrigin = "loupe" | "subskill" | "user";

export interface StoredUserSkill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  origin?: SlashSkillOrigin;
}

const USER_SKILLS_STORAGE_KEY = "loupe_user_skills_v1";
const REMOVED_SKILLS_STORAGE_KEY = "loupe_removed_skills_v1";

function sanitizeSkillId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function readStoredUserSkills(): StoredUserSkill[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(USER_SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredUserSkills(items: StoredUserSkill[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(USER_SKILLS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function readRemovedSkillIds(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(REMOVED_SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRemovedSkillIds(ids: string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(REMOVED_SKILLS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function parseImportedSkillFile(
  filename: string,
  content: string
): { id: string; name: string; description: string; instructions: string } {
  const trimmed = content.trim();
  const baseName = filename.replace(/\.[^.]+$/, "");
  if (trimmed.startsWith("---")) {
    try {
      const parsed = parseSkillMarkdown(trimmed);
      return {
        id: sanitizeSkillId(parsed.id) || sanitizeSkillId(baseName) || "custom-skill",
        name: parsed.name,
        description: parsed.description,
        instructions: parsed.instructions,
      };
    } catch {
      // fall through to flexible markdown extraction
    }
  }
  const headingMatch = trimmed.match(/^#\s+(.+)$/m);
  const name = headingMatch?.[1]?.trim() || baseName || "Custom Skill";
  const firstPara =
    trimmed
      .replace(/^---[\s\S]*?---\s*/, "")
      .replace(/^#.*$/gm, "")
      .trim()
      .split(/\r?\n\r?\n/)[0]
      ?.replace(/\s+/g, " ")
      .slice(0, 140) || "User-defined Loupe skill";
  return {
    id: sanitizeSkillId(baseName) || sanitizeSkillId(name) || "custom-skill",
    name,
    description: firstPara,
    instructions: trimmed,
  };
}

export interface SkillRegistry {
  register(skillOrMarkdown: SkillDefinition | string): SkillDefinition;
  upsertUserSkill(input: {
    id: string;
    name: string;
    description: string;
    instructions: string;
  }): SkillDefinition;
  removeSlashSkill(id: string): boolean;
  subscribe(cb: () => void): () => void;
  get(id: string): SkillDefinition | undefined;
  getAll(): SkillDefinition[];
  getSlashSkills(): Array<SkillDefinition & { origin: SlashSkillOrigin }>;
  getSkillReferences(skillId: string): string[];
  readSkillReference(skillId: string, refName: string): string | null;
  matchSkills(prompt: string, intentCategory?: string): SkillDefinition[];
  resolveDependencies(skillIds: string[]): { ok: boolean; orderedIds: string[]; error?: string };
}

export function createSkillRegistry(options: { loadBuiltins?: boolean } = {}): SkillRegistry {
  const skills = new Map<string, SkillDefinition>();
  const slashOrigins = new Map<string, SlashSkillOrigin>();
  const skillRefs = new Map<string, Map<string, string>>();
  const listeners = new Set<() => void>();
  let isLoadingBuiltins = false;

  for (const [refPath, rawContent] of Object.entries(LOUPE_SUB_SKILL_REF_FILES)) {
    if (typeof rawContent !== "string" || !rawContent.trim()) continue;
    const match = refPath.match(/sub-skills\/([^/]+)\/references\/([^/]+)$/);
    if (!match) continue;
    const [, skillId, fileName] = match;
    if (!skillRefs.has(skillId)) skillRefs.set(skillId, new Map());
    skillRefs.get(skillId)!.set(fileName, rawContent);
  }

  const notify = () => {
    for (const cb of listeners) cb();
  };

  const register = (
    skillOrMarkdown: SkillDefinition | string,
    origin?: SlashSkillOrigin
  ): SkillDefinition => {
    const def =
      typeof skillOrMarkdown === "string"
        ? parseSkillMarkdown(skillOrMarkdown)
        : skillOrMarkdown;

    if (!def.id || !SEMVER_RE.test(def.version)) {
      throw new Error(`Invalid skill metadata for "${def?.id || "unknown"}"`);
    }
    if (skills.has(def.id)) {
      throw new Error(`Duplicate skill ID "${def.id}"`);
    }
    skills.set(def.id, def);
    if (origin) {
      slashOrigins.set(def.id, origin);
    } else if (!isLoadingBuiltins) {
      slashOrigins.set(def.id, "user");
    }
    return def;
  };

  if (options.loadBuiltins !== false) {
    isLoadingBuiltins = true;
    register(cinematicEditorMd);
    register(speechCleanupMd);
    register(musicSyncMd);
    register(professionalColoristMd);
    register(vlogPacingMd);
    register(brollDirectorMd);
    register(audioMasteringMd);
    register(socialReframerMd);
    register(motionOverlaysMd);
    const loupeDef = register(loupeMasterRouterMd, "loupe");
    const discoveredSubSkills: SkillDefinition[] = [];
    for (const [filePath, rawMd] of Object.entries(LOUPE_SUB_SKILL_FILES).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (typeof rawMd !== "string" || !rawMd.trim()) continue;
      const parsed = parseSkillMarkdown(rawMd);
      if (!skills.has(parsed.id)) {
        discoveredSubSkills.push(register(parsed, "subskill"));
      } else {
        slashOrigins.set(parsed.id, "subskill");
        discoveredSubSkills.push(skills.get(parsed.id)!);
      }
      void filePath;
    }
    if (discoveredSubSkills.length > 0) {
      const subSkillIndex = discoveredSubSkills
        .map((s) => `- \`/${s.id}\`: ${s.description}`)
        .join("\n");
      loupeDef.instructions = `${loupeDef.instructions}\n\n## Discovered Sub-Skills (\`skills/loupe/sub-skills/\`)\n${subSkillIndex}`;
    }
    registerSkillPacksIntoRegistry({
      get: (id) => skills.get(id),
      register: (def) => register(def),
    });

    const removedIds = new Set(readRemovedSkillIds().filter((id) => id !== "loupe"));
    for (const rid of removedIds) {
      if (slashOrigins.has(rid)) {
        skills.delete(rid);
        slashOrigins.delete(rid);
      }
    }

    for (const stored of readStoredUserSkills()) {
      const id = sanitizeSkillId(stored.id);
      if (!id) continue;
      const existingOrigin = slashOrigins.get(id);
      const origin: SlashSkillOrigin =
        id === "loupe" ? "loupe" : stored.origin ?? existingOrigin ?? "user";
      const existingDef = skills.get(id);
      skills.set(id, {
        ...(existingDef ?? {
          version: "1.0.0",
          requirements: {
            resources: [],
            optionalResources: [],
            capabilities: [],
            needsVision: false,
            needsAudioAnalysis: false,
          },
          modelRequirements: {
            minimumCapabilities: ["structuredJson"],
            preferredCapabilities: [],
          },
          allowedOperations: ["*"],
          fallbackBehavior: "clarify" as const,
          inputsSchema: {},
          outputsSchema: {},
          executionPolicy: { requiresApproval: false, destructive: false, reversible: true },
          failureConditions: [],
          dependencies: [],
          examples: [],
        }),
        id,
        name: stored.name.trim() || id,
        description: stored.description.trim() || "Custom Loupe skill",
        triggers: existingDef?.triggers ?? {
          intents: ["edit", "create"],
          keywords: [id, stored.name.toLowerCase()],
        },
        instructions: stored.instructions,
      });
      slashOrigins.set(id, origin);
    }

    isLoadingBuiltins = false;
  }

  return {
    register: (s) => register(s),
    upsertUserSkill(input) {
      const id = sanitizeSkillId(input.id);
      if (!id) throw new Error("Skill ID cannot be empty.");
      const existing = skills.get(id);
      const origin: SlashSkillOrigin =
        id === "loupe" ? "loupe" : slashOrigins.get(id) ?? "user";
      const def: SkillDefinition = {
        ...(existing ?? {
          version: "1.0.0",
          requirements: {
            resources: [],
            optionalResources: [],
            capabilities: [],
            needsVision: false,
            needsAudioAnalysis: false,
          },
          modelRequirements: {
            minimumCapabilities: ["structuredJson"],
            preferredCapabilities: [],
          },
          allowedOperations: ["*"],
          fallbackBehavior: "clarify" as const,
          inputsSchema: {},
          outputsSchema: {},
          executionPolicy: { requiresApproval: false, destructive: false, reversible: true },
          failureConditions: [],
          dependencies: [],
          examples: [],
        }),
        id,
        name: input.name.trim() || id,
        description: input.description.trim() || "Custom Loupe skill",
        triggers: existing?.triggers ?? {
          intents: ["edit", "create"],
          keywords: [id, input.name.trim().toLowerCase()],
        },
        instructions: input.instructions,
      };
      skills.set(id, def);
      slashOrigins.set(id, origin);

      const stored = readStoredUserSkills().filter((s) => sanitizeSkillId(s.id) !== id);
      stored.push({
        id,
        name: def.name,
        description: def.description,
        instructions: def.instructions,
        origin,
      });
      writeStoredUserSkills(stored);

      const removed = readRemovedSkillIds().filter((r) => r !== id);
      writeRemovedSkillIds(removed);
      notify();
      return def;
    },
    removeSlashSkill(id: string) {
      if (id === "loupe") return false;
      if (!skills.has(id) && !slashOrigins.has(id)) return false;
      const origin = slashOrigins.get(id);
      skills.delete(id);
      slashOrigins.delete(id);
      writeStoredUserSkills(
        readStoredUserSkills().filter((s) => sanitizeSkillId(s.id) !== id)
      );
      if (origin === "subskill") {
        const removed = new Set(readRemovedSkillIds());
        removed.add(id);
        writeRemovedSkillIds(Array.from(removed));
      }
      notify();
      return true;
    },
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    get(id: string) {
      return skills.get(id);
    },
    getAll() {
      return Array.from(skills.values());
    },
    getSlashSkills() {
      const out: Array<SkillDefinition & { origin: SlashSkillOrigin }> = [];
      for (const [id, origin] of slashOrigins.entries()) {
        const def = skills.get(id);
        if (def) out.push({ ...def, origin });
      }
      return out;
    },
    getSkillReferences(skillId: string) {
      const refs = skillRefs.get(skillId);
      return refs ? Array.from(refs.keys()).sort() : [];
    },
    readSkillReference(skillId: string, refName: string) {
      const clean = refName.trim().replace(/^references\//i, "");
      return skillRefs.get(skillId)?.get(clean) ?? null;
    },
    matchSkills(prompt: string, intentCategory?: string): SkillDefinition[] {
      const lower = prompt.toLowerCase();
      const explicitSlashIds = new Set(
        Array.from(lower.matchAll(/\/([a-z0-9_-]+)/g)).map((m) => m[1])
      );
      const scored: Array<{ skill: SkillDefinition; score: number }> = [];

      for (const skill of skills.values()) {
        let score = 0;
        if (explicitSlashIds.has(skill.id.toLowerCase())) {
          score += 50;
        }
        for (const kw of skill.triggers.keywords || []) {
          if (lower.includes(kw.toLowerCase())) {
            score += kw.includes(" ") ? 3 : 2;
          }
        }
        if (intentCategory && skill.triggers.intents.includes(intentCategory)) {
          score += 2;
        }
        if (score > 0) {
          scored.push({ skill, score });
        }
      }

      scored.sort((a, b) => b.score - a.score);
      return scored.map((entry) => entry.skill);
    },
    resolveDependencies(skillIds: string[]) {
      const ordered: string[] = [];
      const visiting = new Set<string>();
      const visited = new Set<string>();

      const visit = (id: string): string | null => {
        if (visited.has(id)) return null;
        if (visiting.has(id)) {
          return `Dependency cycle detected involving skill "${id}"`;
        }
        const skill = skills.get(id);
        if (!skill) {
          return `Missing required skill "${id}"`;
        }

        visiting.add(id);
        for (const depId of skill.dependencies) {
          const err = visit(depId);
          if (err) return err;
        }
        visiting.delete(id);
        visited.add(id);
        ordered.push(id);
        return null;
      };

      for (const id of skillIds) {
        const err = visit(id);
        if (err) {
          return { ok: false, orderedIds: [], error: err };
        }
      }

      return { ok: true, orderedIds: ordered };
    },
  };
}

export const defaultSkillRegistry = createSkillRegistry();
