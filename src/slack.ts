import { ComplexConflictReport, Config } from "./types.js";

async function sendSlackMessage(
  webhookUrl: string,
  payload: Record<string, unknown>
): Promise<void> {
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Falha ao enviar mensagem no Slack: ${response.status} - ${body}`);
  }
}

export async function notifySuccess(
  config: Config,
  mrUrl: string
): Promise<void> {
  await sendSlackMessage(config.slackWebhookUrl, {
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: "Conciliação de branches concluída",
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: [
            `*Merge Request criado e aprovado com sucesso!*`,
            "",
            `*Produção:* \`${config.prodBranch}\``,
            `*Desenvolvimento:* \`${config.devBranch}\``,
            "",
            `<${mrUrl}|Ver Merge Request>`,
          ].join("\n"),
        },
      },
    ],
  });
}

export async function notifyNoConflicts(
  config: Config,
  mrUrl: string
): Promise<void> {
  await sendSlackMessage(config.slackWebhookUrl, {
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: "Conciliação de branches concluída (sem conflitos)",
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: [
            `Nenhum conflito encontrado no merge.`,
            "",
            `*Produção:* \`${config.prodBranch}\``,
            `*Desenvolvimento:* \`${config.devBranch}\``,
            "",
            `<${mrUrl}|Ver Merge Request>`,
          ].join("\n"),
        },
      },
    ],
  });
}

export async function notifyComplexConflicts(
  config: Config,
  conflicts: ComplexConflictReport[]
): Promise<void> {
  // Slack limita a 50 blocks por mensagem - cada conflito usa 3 blocks
  const maxConflicts = 15;
  const shown = conflicts.slice(0, maxConflicts);
  const omitted = conflicts.length - shown.length;

  const conflictBlocks = shown.flatMap((c) => [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          `*Arquivo:* \`${c.filePath}\``,
          `*Motivo:* ${c.reason}`,
          `*Responsáveis:*`,
          ...c.committers.map((cm) => `  - ${cm.name} (${cm.email})`),
        ].join("\n"),
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          `_Lado DEV:_`,
          "```",
          c.oursContent.slice(0, 300),
          "```",
          `_Lado PROD:_`,
          "```",
          c.theirsContent.slice(0, 300),
          "```",
        ].join("\n"),
      },
    },
    { type: "divider" },
  ]);

  const headerBlocks = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: "Conflitos complexos detectados - intervenção manual necessária",
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: [
          `O merge de \`${config.prodBranch}\` em \`${config.devBranch}\` encontrou conflitos que exigem revisão humana.`,
          "",
          `*Total de conflitos complexos:* ${conflicts.length}`,
          ...(omitted > 0
            ? [`_(${omitted} conflito(s) adicional(is) omitido(s) por limite do Slack)_`]
            : []),
        ].join("\n"),
      },
    },
    { type: "divider" },
  ];

  const payload = { blocks: [...headerBlocks, ...conflictBlocks] };
  console.log("\n=== Payload Slack (conflitos complexos) ===");
  console.log(JSON.stringify(payload, null, 2));
  console.log("=== Fim do payload ===\n");

  await sendSlackMessage(config.slackWebhookUrl, payload);
}
