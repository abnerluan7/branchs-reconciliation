import { loadConfig } from "./config.js";
import {
  initRepo,
  createMergeBranch,
  readConflictedFile,
  writeResolvedFile,
  getBlameInfo,
  commitAndPush,
  abortMerge,
  cleanupBranch,
} from "./git.js";
import { parseConflicts, hasConflictMarkers } from "./conflict-parser.js";
import { classifyConflicts } from "./conflict-classifier.js";
import { resolveConflicts } from "./conflict-resolver.js";
import { createMergeRequest, approveMergeRequest } from "./gitlab.js";
import {
  notifySuccess,
  notifyNoConflicts,
  notifyComplexConflicts,
} from "./slack.js";
import { ConflictHunk, ComplexConflictReport } from "./types.js";
import { SimpleGit } from "simple-git";
import { stat } from "fs/promises";

async function cleanup(git: SimpleGit, branchName: string) {
  await abortMerge(git);
  await cleanupBranch(git, branchName);
}

async function main() {
  console.log("=== Conciliação de Branches ===\n");

  const config = loadConfig();
  console.log(`Produção: ${config.prodBranch}`);
  console.log(`Desenvolvimento: ${config.devBranch}`);
  console.log(`Projeto: ${config.gitlabProject}\n`);

  console.log("Inicializando repositório...");
  const git = await initRepo(config);

  console.log("Criando branch de conciliação...");
  const { branchName, hasConflicts, conflictedFiles } = await createMergeBranch(
    git,
    config.devBranch,
    config.prodBranch
  );
  console.log(`Branch criada: ${branchName}`);

  try {
    // Sem conflitos - caminho feliz
    if (!hasConflicts) {
      console.log("Nenhum conflito encontrado! Commitando e criando MR...");
      await commitAndPush(
        git,
        branchName,
        `conciliation: merge ${config.prodBranch} into ${config.devBranch}`
      );

      const { mrUrl, mrIid } = await createMergeRequest(
        config,
        branchName,
        config.devBranch
      );
      console.log(`MR criado: ${mrUrl}`);

      await approveMergeRequest(config, mrIid);
      await notifyNoConflicts(config, mrUrl);
      console.log("Notificação enviada no Slack.");
      return;
    }

    // Há conflitos - analisar
    console.log(`\nConflitos encontrados em ${conflictedFiles.length} arquivo(s):`);
    conflictedFiles.forEach((f) => console.log(`  - ${f}`));

    // Filtrar diretórios — git os reporta como conflitantes mas não podem ser lidos como arquivos
    const readableFiles: string[] = [];
    for (const f of conflictedFiles) {
      try {
        const s = await stat(`${config.repoPath}/${f}`);
        if (s.isFile()) {
          readableFiles.push(f);
        } else {
          console.log(`  (ignorando diretório conflitante: ${f})`);
        }
      } catch {
        readableFiles.push(f);
      }
    }

    if (readableFiles.length === 0) {
      console.log("Todos os conflitos são em diretórios. Commitando e criando MR...");
      await commitAndPush(
        git,
        branchName,
        `conciliation: merge ${config.prodBranch} into ${config.devBranch}`
      );
      const { mrUrl, mrIid } = await createMergeRequest(config, branchName, config.devBranch);
      console.log(`MR criado: ${mrUrl}`);
      await approveMergeRequest(config, mrIid);
      await notifyNoConflicts(config, mrUrl);
      return;
    }

    // Ler e parsear todos os conflitos
    const allHunks: ConflictHunk[] = [];
    const fileContents = new Map<string, string>();

    for (const filePath of readableFiles) {
      const content = await readConflictedFile(config.repoPath, filePath);
      fileContents.set(filePath, content);
      const hunks = parseConflicts(filePath, content);
      allHunks.push(...hunks);
    }

    console.log(`Total de hunks de conflito: ${allHunks.length}`);

    // Classificar conflitos
    console.log("Classificando conflitos...");
    const classified = await classifyConflicts(allHunks, config.anthropicApiKey);

    const simpleConflicts = classified.filter((c) => c.isSimple);
    const complexConflicts = classified.filter((c) => !c.isSimple);

    console.log(`  Simples: ${simpleConflicts.length}`);
    console.log(`  Complexos: ${complexConflicts.length}`);

    // Se há conflitos complexos: abortar, notificar e sair
    if (complexConflicts.length > 0) {
      console.log("\nConflitos complexos detectados. Coletando informações de blame...");

      const reports: ComplexConflictReport[] = [];

      for (const conflict of complexConflicts) {
        const { startLine, endLine } = conflict.hunk;

        const [blameProd, blameDev] = await Promise.all([
          getBlameInfo(git, conflict.hunk.filePath, config.prodBranch, startLine, endLine),
          getBlameInfo(git, conflict.hunk.filePath, config.devBranch, startLine, endLine),
        ]);

        const committersMap = new Map<string, { name: string; email: string }>();
        for (const c of [...blameProd.committers, ...blameDev.committers]) {
          committersMap.set(c.email, c);
        }

        reports.push({
          filePath: conflict.hunk.filePath,
          oursContent: conflict.hunk.oursContent,
          theirsContent: conflict.hunk.theirsContent,
          reason: conflict.reason,
          committers: Array.from(committersMap.values()),
        });
      }

      await cleanup(git, branchName);
      await notifyComplexConflicts(config, reports);
      console.log("\nNotificação de conflitos complexos enviada no Slack.");
      console.log("Merge abortado. Intervenção manual necessária.");
      process.exit(1);
    }

    // Apenas conflitos simples - resolver via Claude
    console.log("\nResolvendo conflitos simples via Claude AI...");
    const resolved = await resolveConflicts(
      simpleConflicts,
      fileContents,
      config.anthropicApiKey
    );

    for (const file of resolved) {
      if (hasConflictMarkers(file.resolvedContent)) {
        console.error(
          `ERRO: Arquivo ${file.filePath} ainda contém marcadores de conflito após resolução`
        );
        await cleanup(git, branchName);
        process.exit(1);
      }

      await writeResolvedFile(config.repoPath, file.filePath, file.resolvedContent);
      console.log(`  Resolvido: ${file.filePath}`);
    }

    // Commit, push, criar MR
    console.log("\nCommitando e criando MR...");
    await commitAndPush(
      git,
      branchName,
      `conciliation: merge ${config.prodBranch} into ${config.devBranch}\n\nConflitos simples resolvidos automaticamente via Claude AI.`
    );

    const { mrUrl, mrIid } = await createMergeRequest(
      config,
      branchName,
      config.devBranch
    );
    console.log(`MR criado: ${mrUrl}`);

    await approveMergeRequest(config, mrIid);
    await notifySuccess(config, mrUrl);
    console.log("Notificação de sucesso enviada no Slack.");
    console.log("\nConciliação concluída com sucesso!");
  } catch (error) {
    // Cleanup em caso de erro inesperado
    console.error("\nErro durante a conciliação:", error);
    await cleanup(git, branchName);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("\nErro fatal:", error);
  process.exit(1);
});
