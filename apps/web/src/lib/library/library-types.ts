export type LibraryKind =
  | "video-effect"
  | "text-effect"
  | "text-motion"
  | "camera-motion"
  | "scene-template";

export type LibrarySource = "builtin" | "ai" | "user" | "imported";

/** live = the renderer executes the code; reference = stored and shown but not executed. */
export type CodeStatus = "live" | "reference" | "none";

export type LibraryPreview =
  | { kind: "filter"; filter: string; gradient?: string; accent?: string }
  | { kind: "text-style"; style: Record<string, string | number> }
  | { kind: "icon"; icon: string; label?: string }
  /** `animation` is a CSS animation shorthand referencing the lpe* keyframes. */
  | { kind: "keyframes"; animationId: string; animation?: string };

export interface LibraryEntry {
  /** `${kind}:${id}`, unique across kinds. */
  key: string;
  kind: LibraryKind;
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
  description?: string;
  source: LibrarySource;
  tags: string[];
  code?: string;
  codeLanguage?: "glsl" | "typescript" | "json";
  codeStatus: CodeStatus;
  preview: LibraryPreview;
}

export interface LibraryCategory {
  id: string;
  label: string;
}

export interface LibraryAdapter {
  list(): LibraryEntry[];
  categories(): LibraryCategory[];
  updateEvent?: string;
}
