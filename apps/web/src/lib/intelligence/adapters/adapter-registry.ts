import type {
  AdapterOperationSpec,
  AdapterValidationContext,
  AdapterValidationResult,
  EditorCapabilityAdapter,
} from "./adapter-types";
import { BUILTIN_ADAPTERS } from "./builtin-adapters";

export interface AdapterRegistry {
  register(adapter: EditorCapabilityAdapter): void;
  getAdapters(): EditorCapabilityAdapter[];
  getAllOperationDocs(): Record<string, string>;
  getCreativeGuidance(allowedOps?: string[]): string;
  supportsOperation(type: string): boolean;
  validateOperation(
    cmd: any,
    ctx: AdapterValidationContext
  ): AdapterValidationResult | null;
}

export function createAdapterRegistry(
  initialAdapters: EditorCapabilityAdapter[] = []
): AdapterRegistry {
  const adaptersById = new Map<string, EditorCapabilityAdapter>();
  const operationsByType = new Map<string, AdapterOperationSpec>();

  const rebuildOperationIndex = () => {
    operationsByType.clear();
    for (const adapter of adaptersById.values()) {
      for (const op of adapter.operations) {
        operationsByType.set(op.type, op);
      }
    }
  };

  const register = (adapter: EditorCapabilityAdapter): void => {
    adaptersById.set(adapter.id, adapter);
    rebuildOperationIndex();
  };

  for (const adapter of initialAdapters) {
    adaptersById.set(adapter.id, adapter);
  }
  rebuildOperationIndex();

  return {
    register,

    getAdapters(): EditorCapabilityAdapter[] {
      return Array.from(adaptersById.values());
    },

    getAllOperationDocs(): Record<string, string> {
      const docs: Record<string, string> = {};
      for (const [type, spec] of operationsByType.entries()) {
        docs[type] = spec.schemaDoc;
      }
      return docs;
    },

    getCreativeGuidance(allowedOps?: string[]): string {
      const allowedSet = allowedOps ? new Set(allowedOps) : null;
      const sections: string[] = [];
      for (const adapter of adaptersById.values()) {
        const matchingOps = allowedSet
          ? adapter.operations.filter((op) => allowedSet.has(op.type))
          : adapter.operations;
        if (allowedSet && matchingOps.length === 0) continue;
        const hints = matchingOps
          .filter((op) => Boolean(op.creativeHint))
          .map((op) => `  - ${op.type}: ${op.creativeHint}`);
        const header = `${adapter.name} (${adapter.id}): ${adapter.creativeRole}`;
        sections.push(hints.length > 0 ? `${header}\n${hints.join("\n")}` : header);
      }
      return sections.join("\n\n");
    },

    supportsOperation(type: string): boolean {
      return operationsByType.has(type);
    },

    validateOperation(
      cmd: any,
      ctx: AdapterValidationContext
    ): AdapterValidationResult | null {
      if (!cmd || typeof cmd.type !== "string") {
        return null;
      }
      const spec = operationsByType.get(cmd.type);
      if (!spec) {
        return null;
      }
      if (!spec.validate) {
        return { valid: true, issues: [] };
      }
      return spec.validate(cmd, ctx);
    },
  };
}

export const defaultAdapterRegistry: AdapterRegistry =
  createAdapterRegistry(BUILTIN_ADAPTERS);
