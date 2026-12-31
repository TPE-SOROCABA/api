import { DesignationStatus, Designations } from "@prisma/client";
import { ParticipantProfile } from "enums/ParticipantProfile";
import { prisma } from "infra/prismaClient";
import { DesignationRepository } from "repositories/DesignationRepository";
import { SQSMessageDispatcher } from "services/SQSMessageDispatcher";
import { MessageGenerator, MessageType } from "services/MessageGenerator";
import { ShortLinkService } from "services/ShortLinkService";
import { isGroupSendEnabled } from "services/GroupMessagingSettings";

const designationRepository = new DesignationRepository();
const sqsDispatcher = new SQSMessageDispatcher();
const messageGenerator = new MessageGenerator();
const shortLinkService = new ShortLinkService();

export async function TransactionDesignationInProgress(designationInProgress: Designations) {
  console.log(`[TRANSACAO-DESIGNACAO] Designação ${designationInProgress.id} entrando em conclusão.`);
  console.log("[TRANSACAO-DESIGNACAO] Alterando status para CLOSED...");
  await prisma.designations.update({
    where: {
      id: designationInProgress.id,
    },
    data: {
      status: DesignationStatus.CLOSED,
      updatedAt: new Date(),
    },
  });
  const designation = await designationRepository.findByDesignationId(designationInProgress.id, true);

  const participants = designation.participants.map((participant) => participant);
  const participantesAssignments = designation.assignments.map((assignment) => assignment.participants.map((participant) => participant)).flat();
  const participantIncidents = designation.incidents.map((incident) => incident);
  const participantsNotify = [...participants, ...participantesAssignments, ...participantIncidents].filter(
    (participant) => participant.incident_history
  );

  if (participantsNotify.length > 0) {
    if (!(await isGroupSendEnabled(designation.group))) {
      console.log(`[TRANSACAO-DESIGNACAO] Envio de mensagens desligado para o grupo ${designation.group.name}. Notificação coletiva ignorada.`);
      console.log("[TRANSACAO-DESIGNACAO] Fluxo de conclusão finalizado.");
      return;
    }

    console.log(
      `[TRANSACAO-DESIGNACAO] Detectados ${participantsNotify.length} participantes pendentes de justificativa. Enviando notificação coletiva.`
    );

    const shortLink = await prisma.shortLink.findFirst({
      where: {
        originalUrl: {
          contains: `public/start/${designationInProgress.id}`,
        },
      },
    });

    const domain = process.env.SHORT_LINK_DOMAIN || "https://go.tpedigital.com.br";
    let loginLink: string;
    if (shortLink) {
      loginLink = `${domain}/s/${shortLink.code}`;
    } else {
      const apiUrl = process.env.API_URL || "https://api.tpedigital.com.br/dev";
      console.log(
        `[TRANSACAO-DESIGNACAO] Link encurtado ausente para designação ${designationInProgress.id}. Gerando sob demanda.`
      );
      loginLink = await shortLinkService.shorten(`${apiUrl}/public/start/${designationInProgress.id}`);
    }

    const recipientPhones: string[] = [];
    if (designation.group.whatsappId) {
      recipientPhones.push(designation.group.whatsappId);
    } else {
      const captains = designation.captainsAndCoordinators;
      const uniquePhones = [...new Set(captains.map((p) => p.phone).filter((phone) => !!phone))];
      recipientPhones.push(...uniquePhones);
    }

    if (recipientPhones.length > 0) {
      const genericMessage = messageGenerator.generate(MessageType.COMPLETED_NOTIFICATION, {
        recipientName: "Equipe",
        details: designation.group.name,
        loginLink,
      });

      const messages = recipientPhones.map((phone) => ({
        phone: phone,
        message: genericMessage,
        title: `${designation.group.name} - Designação Concluída`,
        footer: "TPE Digital",
        type: "text" as const,
      }));

      await sqsDispatcher.dispatchBatch(messages).catch((error) => {
        console.error(`[TRANSACAO-DESIGNACAO] Erro ao enfileirar notificações de conclusão coletiva:`, error);
      });
    } else {
      console.log(`[TRANSACAO-DESIGNACAO] Nenhum destinatário (grupo ou capitão) encontrado para a notificação coletiva.`);
    }
  }

  console.log("[TRANSACAO-DESIGNACAO] Fluxo de conclusão finalizado.");
}
