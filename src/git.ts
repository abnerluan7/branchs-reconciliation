import { simpleGit, SimpleGit, SimpleGitOptions } from "simple-git";
import { readFile, writeFile } from "fs/promises";
import { Config, BlameInfo } from "./types.js";

export async function initRepo(config: Config): Promise<SimpleGit> {
  const git = simpleGit(config.repoPath as Partial<SimpleGitOptions> & string);

  // Configurar URL autenticada usando o path do projeto direto do CLI
  const authenticatedUrl = config.gitlabUrl.replace(
    /^(https?:\/\/)/,
    `$1oauth2:${config.gitlabToken}@`
  );

  try {
    const remotes = await git.getRemotes(true);
    const origin = remotes.find((r: { name: string }) => r.name === "origin");
    if (origin) {
      await git.remote([
        "set-url",
        "origin",
        `${authenticatedUrl}/${config.gitlabProject}.git`,
      ]);
    }
  } catch {
    // Se não tem remote, é ok
  }

  await git.fetch(["origin", "--prune"]);
  return git;
}

export async function createMergeBranch(
  git: SimpleGit,
  devBranch: string,
  prodBranch: string
): Promise<{ branchName: string; hasConflicts: boolean; conflictedFiles: string[] }> {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, "")
    .slice(0, 14);
  const branchName = `conciliation/merge-prod-to-dev-${timestamp}`;

  await git.checkout([`origin/${devBranch}`, "-b", branchName]);

  try {
    await git.merge([`origin/${prodBranch}`, "--no-ff", "--no-commit"]);
    return { branchName, hasConflicts: false, conflictedFiles: [] };
  } catch {
    const status = await git.status();
    const conflictedFiles = status.conflicted;

    if (conflictedFiles.length === 0) {
      throw new Error("Merge falhou mas nenhum arquivo conflitante encontrado");
    }

    return { branchName, hasConflicts: true, conflictedFiles };
  }
}

export async function readConflictedFile(
  repoPath: string,
  filePath: string
): Promise<string> {
  return readFile(`${repoPath}/${filePath}`, "utf-8");
}

export async function writeResolvedFile(
  repoPath: string,
  filePath: string,
  content: string
): Promise<void> {
  await writeFile(`${repoPath}/${filePath}`, content, "utf-8");
}

export async function getBlameInfo(
  git: SimpleGit,
  filePath: string,
  branch: string,
  startLine: number,
  endLine: number
): Promise<BlameInfo> {
  const committers = new Map<string, { name: string; email: string }>();

  try {
    const raw = await git.raw([
      "blame",
      "--porcelain",
      `-L${startLine},${endLine}`,
      `origin/${branch}`,
      "--",
      filePath,
    ]);

    const lines = raw.split("\n");
    let currentName = "";
    let currentEmail = "";

    for (const line of lines) {
      if (line.startsWith("author ")) {
        currentName = line.slice(7);
      } else if (line.startsWith("author-mail ")) {
        currentEmail = line.slice(12).replace(/[<>]/g, "");
        if (currentName && currentEmail) {
          committers.set(currentEmail, {
            name: currentName,
            email: currentEmail,
          });
        }
      }
    }
  } catch {
    // Arquivo pode não existir na branch (novo arquivo)
  }

  return {
    filePath,
    committers: Array.from(committers.values()),
  };
}

export async function commitAndPush(
  git: SimpleGit,
  branchName: string,
  message: string
): Promise<void> {
  await git.add("-A");
  await git.commit(message);
  await git.push(["origin", branchName, "--set-upstream"]);
}

export async function abortMerge(git: SimpleGit): Promise<void> {
  try {
    await git.merge(["--abort"]);
  } catch {
    // Se não há merge em progresso, ignorar
  }
}

export async function cleanupBranch(
  git: SimpleGit,
  branchName: string
): Promise<void> {
  try {
    await git.checkout(["--detach"]);
    await git.branch(["-D", branchName]);
  } catch {
    // Ignorar erros de cleanup
  }
}
