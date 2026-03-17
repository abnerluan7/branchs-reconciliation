export interface Config {
  prodBranch: string;
  devBranch: string;
  gitlabUrl: string;
  gitlabToken: string;
  gitlabProject: string;
  repoPath: string;
  slackWebhookUrl: string;
  anthropicApiKey: string;
}

export interface ConflictHunk {
  filePath: string;
  startLine: number;
  endLine: number;
  oursContent: string;
  theirsContent: string;
  fullConflictBlock: string;
}

export interface ClassifiedConflict {
  hunk: ConflictHunk;
  isSimple: boolean;
  reason: string;
}

export interface ResolvedFile {
  filePath: string;
  resolvedContent: string;
}

export interface BlameInfo {
  filePath: string;
  committers: { name: string; email: string }[];
}

export interface ComplexConflictReport {
  filePath: string;
  oursContent: string;
  theirsContent: string;
  reason: string;
  committers: { name: string; email: string }[];
}
