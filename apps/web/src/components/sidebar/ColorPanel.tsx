import { ColorWorkspace } from "@/components/color/ColorWorkspace";
import type { TimelineClip, ClipColorGrade, ColorGradeState } from "@/types/editor";

export interface ColorPanelProps {
  selectedClip: TimelineClip | null;
  onUpdateColorGrade: (grade: ClipColorGrade) => void;
}

export function ColorPanel({ selectedClip, onUpdateColorGrade }: ColorPanelProps) {
  return (
    <ColorWorkspace
      selectedClip={selectedClip}
      onUpdateColorGrade={onUpdateColorGrade}
    />
  );
}

export { ColorWorkspace };
export type { ColorGradeState };
