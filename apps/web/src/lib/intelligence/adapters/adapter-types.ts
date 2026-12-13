import type { TimelineClip } from "@/types/editor";
import type { ValidationIssue } from "../command-validator";

export interface AdapterValidationContext {
  clips: TimelineClip[];
  currentTime: number;
  selectedClipId: string | null;
}

export interface AdapterValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export interface AdapterOperationSpec {
  type: string;
  schemaDoc: string;
  creativeHint?: string;
  validate?: (
    cmd: any,
    ctx: AdapterValidationContext
  ) => AdapterValidationResult;
}

export interface EditorCapabilityAdapter {
  id: string;
  name: string;
  creativeRole: string;
  operations: AdapterOperationSpec[];
}
