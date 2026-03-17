import { Config } from "./types.js";

interface MergeRequestResponse {
  iid: number;
  web_url: string;
}

export async function createMergeRequest(
  config: Config,
  sourceBranch: string,
  targetBranch: string
): Promise<{ mrUrl: string; mrIid: number }> {
  const url = `${config.gitlabUrl}/api/v4/projects/${encodeURIComponent(config.gitlabProject)}/merge_requests`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "PRIVATE-TOKEN": config.gitlabToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      source_branch: sourceBranch,
      target_branch: targetBranch,
      title: `Conciliation: merge ${config.prodBranch} into ${config.devBranch}`,
      description: [
        "## Merge de Conciliação Automática",
        "",
        `Branch de produção (\`${config.prodBranch}\`) mergeada na branch de desenvolvimento (\`${config.devBranch}\`).`,
        "",
        "Conflitos simples foram resolvidos automaticamente via Claude AI.",
        "",
        "---",
        "_Criado automaticamente pelo script de conciliação._",
      ].join("\n"),
      remove_source_branch: true,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Falha ao criar MR: ${response.status} - ${body}`);
  }

  const data = (await response.json()) as MergeRequestResponse;
  return { mrUrl: data.web_url, mrIid: data.iid };
}

export async function approveMergeRequest(
  config: Config,
  mrIid: number
): Promise<void> {
  const url = `${config.gitlabUrl}/api/v4/projects/${encodeURIComponent(config.gitlabProject)}/merge_requests/${mrIid}/approve`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "PRIVATE-TOKEN": config.gitlabToken,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    const body = await response.text();
    // Não é fatal - pode ser que o token não tenha permissão de aprovação
    console.warn(
      `Aviso: Não foi possível aprovar o MR automaticamente: ${response.status} - ${body}`
    );
  }
}
