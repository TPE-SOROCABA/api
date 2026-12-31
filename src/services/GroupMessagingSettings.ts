import { prisma } from "../infra/prismaClient";

/**
 * Mesmas regras do api-v2 (shared/group-send.service.ts e supply-rotation.service.ts), lidas da tabela
 * `system_settings` que os dois sistemas compartilham. Mudou lá, mude aqui.
 */

/** Envio de mensagens por grupo: `group_send:<id>` = on|off. Sem registro: grupo Especial (ex.: Zoológico) = desligado; os demais = ligado. */
export async function isGroupSendEnabled(group: { id: string; type: string }): Promise<boolean> {
  try {
    const row = await prisma.systemSettings.findUnique({ where: { key: `group_send:${group.id}` } });
    if (!row) return group.type !== "SPECIAL";
    return row.value === "on";
  } catch (error) {
    // se a configuração não puder ser lida, mantém o comportamento de sempre (grupos comuns enviam)
    console.error("[ENVIO-DESIGNACAO] Falha ao ler liberação de envio do grupo:", error);
    return group.type !== "SPECIAL";
  }
}

const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

/**
 * Frase do rodízio de compras (café / produtos de limpeza) e limpeza da sala (só grupos do Centro).
 * Vazia quando o grupo não cuida de nada no mês.
 */
export async function supplyLine(
  group: { id?: string; type: string; config: { weekday: string; startHour: string } },
  ref: Date = new Date(),
): Promise<string> {
  try {
    if (group.type !== "MAIN") return "";
    const [y, m] = ref.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).split("-");
    const [supplyRow, cleaningRow] = await Promise.all([
      prisma.systemSettings.findUnique({ where: { key: `supply:${y}-${m}` } }),
      group.id ? prisma.systemSettings.findUnique({ where: { key: `cleaning:${y}-${m}` } }) : Promise.resolve(null),
    ]);

    const lines: string[] = [];

    if (supplyRow) {
      const v = JSON.parse(supplyRow.value);
      if (WEEKDAYS.includes(v.weekday) && (v.morning === "CAFE" || v.morning === "LIMPEZA") && v.weekday === group.config.weekday) {
        const isMorning = group.config.startHour < "12:00";
        const task = isMorning ? v.morning : v.morning === "CAFE" ? "LIMPEZA" : "CAFE";
        lines.push(
          task === "CAFE"
            ? "☕ Neste mês, o grupo de vocês compra os *itens do café*."
            : "🛒 Neste mês, o grupo de vocês compra os *produtos de limpeza*.",
        );
      }
    }

    if (cleaningRow && group.id) {
      const c = JSON.parse(cleaningRow.value);
      if (c?.groupId === group.id) {
        lines.push("🧹 Neste mês, o grupo de vocês faz a *limpeza da sala*.");
      }
    }

    return lines.join("\n");
  } catch (error) {
    console.error("[ENVIO-DESIGNACAO] Falha ao ler rodízio de café/limpeza (mensagem segue sem a linha):", error);
    return "";
  }
}
