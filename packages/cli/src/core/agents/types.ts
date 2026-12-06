import type { Scope } from '../../types.ts';

export interface AgentAdapter {
  id: string;
  displayName: string;
  /** Folder holding this agent's skills, one sub-folder per skill. */
  skillsDir(scope: Scope, projectDir: string): string;
  /** Whether the agent looks in use: project marker files, or its home folder for global scope. */
  detect(scope: Scope, projectDir: string): boolean;
}
