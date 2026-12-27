export interface WorkflowPreset {
  id: string;
  label: string;
  filePath: string;
  isPublic: boolean;
  runsPerMonth: number;
  avgMinPerJob: number;
  yaml: string;
}
export const PRESETS: WorkflowPreset[];
