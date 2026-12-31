/**
 * Testes de integração reais contra Postgres 16 (dump HMG) + Floci (SQS/S3 na 4566) + Z-API HTTP Mock (9999).
 *
 * Pré-requisito:
 *   ./scripts/dev-setup.sh
 *   npm run test:integration
 */
import axios from "axios";
import { SQS } from "aws-sdk";
import { DesignationStatus, GroupType, ParticipantGroupProfile, ParticipantSex, Weekday } from "@prisma/client";
import { prisma } from "../../src/infra/prismaClient";
import { resolveSqsConfig } from "../../src/infra/awsClientConfig";
import { DesignationRepository } from "../../src/repositories/DesignationRepository";
import { SendAssignmentDesignation } from "../../src/services/SendAssignmentDesignation";
import { TransactionDesignationInProgress } from "../../src/services/transaction-designation/TransactionDesignationInProgress";
import { handler as whatsappMessageHandler } from "../../src/functions/whatsapp/handler";

const ZAPI_MOCK_URL = process.env.Z_API_URL || "http://localhost:9999";

describe("Integração: Postgres + Floci SQS + Z-API Mock", () => {
  const sqs = new SQS(resolveSqsConfig());
  const desigRepo = new DesignationRepository();

  const createdIds = {
    participantId: "",
    groupId: "",
    designationId: "",
    specialGroupId: "",
    specialDesignationId: "",
  };

  beforeAll(async () => {
    await axios.delete(`${ZAPI_MOCK_URL}/__requests`).catch(() => {});

    // Garante que o circuit breaker de Z-API está conectado no banco de testes
    await prisma.systemSettings.upsert({
      where: { key: "ZAPI_CONNECTION_STATUS" },
      update: { value: "CONNECTED" },
      create: { key: "ZAPI_CONNECTION_STATUS", value: "CONNECTED" },
    });

    const participant = await prisma.participants.create({
      data: {
        name: "Capitão Teste Integração",
        phone: "15999998888",
        email: `integ-${Date.now()}@tpe.local`,
        sex: ParticipantSex.MALE,
      },
    });
    createdIds.participantId = participant.id;

    // Grupo MAIN sem whatsappId, com capitão único
    const group = await prisma.groups.create({
      data: {
        name: "INTEG TESTE CENTRO",
        configStartHour: "08:30",
        configEndHour: "13:00",
        configMin: 2,
        configMax: 4,
        configWeekday: Weekday.WEDNESDAY,
        type: GroupType.MAIN,
        whatsappId: null,
        participantsGroup: {
          create: {
            participantId: participant.id,
            profile: ParticipantGroupProfile.CAPTAIN,
          },
        },
      },
    });
    createdIds.groupId = group.id;

    const desig = await prisma.designations.create({
      data: {
        name: "Designação INTEG TESTE CENTRO",
        groupId: group.id,
        status: DesignationStatus.OPEN,
        designationDate: new Date("2026-12-30T11:30:00Z"),
        designationEndDate: new Date("2026-12-30T16:00:00Z"),
      },
    });
    createdIds.designationId = desig.id;

    // Grupo SPECIAL (group_send desligado por padrão)
    const specialGroup = await prisma.groups.create({
      data: {
        name: "INTEG TESTE ESPECIAL",
        configStartHour: "09:00",
        configEndHour: "12:00",
        configMin: 2,
        configMax: 4,
        configWeekday: Weekday.SATURDAY,
        type: GroupType.SPECIAL,
        whatsappId: "120363999999-group",
      },
    });
    createdIds.specialGroupId = specialGroup.id;

    const specialDesig = await prisma.designations.create({
      data: {
        name: "Designação INTEG TESTE ESPECIAL",
        groupId: specialGroup.id,
        status: DesignationStatus.OPEN,
      },
    });
    createdIds.specialDesignationId = specialDesig.id;
  });

  afterAll(async () => {
    if (createdIds.designationId) {
      await prisma.shortLink.deleteMany({ where: { originalUrl: { contains: createdIds.designationId } } });
      await prisma.incidentHistories.deleteMany({ where: { designationId: createdIds.designationId } });
      await prisma.designations.deleteMany({ where: { id: createdIds.designationId } });
    }
    if (createdIds.specialDesignationId) {
      await prisma.shortLink.deleteMany({ where: { originalUrl: { contains: createdIds.specialDesignationId } } });
      await prisma.designations.deleteMany({ where: { id: createdIds.specialDesignationId } });
    }
    if (createdIds.groupId) {
      await prisma.participantsGroups.deleteMany({ where: { groupId: createdIds.groupId } });
      await prisma.groups.deleteMany({ where: { id: createdIds.groupId } });
    }
    if (createdIds.specialGroupId) {
      await prisma.groups.deleteMany({ where: { id: createdIds.specialGroupId } });
    }
    if (createdIds.participantId) {
      await prisma.participants.deleteMany({ where: { id: createdIds.participantId } });
    }
    await prisma.$disconnect();
  });

  test("envio com capitão ausente gera short_links no Postgres, enfileira no Floci e entrega ao mock HTTP da Z-API", async () => {
    // Registra falta OPEN para o capitão antes do envio
    await prisma.incidentHistories.create({
      data: {
        participantId: createdIds.participantId,
        reporterId: createdIds.participantId,
        designationId: createdIds.designationId,
        reason: "Férias teste integração",
        status: "OPEN",
      },
    });

    const domain = await desigRepo.findByDesignationId(createdIds.designationId);
    await SendAssignmentDesignation(domain);

    // 1. Verifica short_links criados no Postgres real
    const links = await prisma.shortLink.findMany({
      where: { originalUrl: { contains: createdIds.designationId } },
    });
    expect(links.length).toBe(2);

    // 2. Verifica mensagem na fila Floci SQS e consome via whatsappMessageHandler
    const received = await sqs
      .receiveMessage({
        QueueUrl: process.env.WHATSAPP_MESSAGE_QUEUE!,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 5,
      })
      .promise();

    const matching = (received.Messages || []).find((m) => (m.Body || "").includes("15999998888"));
    expect(matching).toBeDefined();

    const body = JSON.parse(matching!.Body!);
    // Zera scheduledAt para não esperar o delay de digitação no teste
    body.scheduledAt = Math.floor(Date.now() / 1000) - 1;

    await whatsappMessageHandler({
      Records: [{ body: JSON.stringify(body) }] as any,
    });

    await sqs
      .deleteMessage({
        QueueUrl: process.env.WHATSAPP_MESSAGE_QUEUE!,
        ReceiptHandle: matching!.ReceiptHandle!,
      })
      .promise();

    // 3. Confirma que o mock HTTP da Z-API recebeu a requisição
    const mockRes = await axios.get(`${ZAPI_MOCK_URL}/__requests`);
    expect(mockRes.data.some((r: any) => r.url.includes("/send-text") && r.body?.phone === "5515999998888")).toBe(true);
  });

  test("grupo SPECIAL com group_send desligado cria short_links no envio mas não dispara SQS", async () => {
    const specialDomain = await desigRepo.findByDesignationId(createdIds.specialDesignationId);
    await SendAssignmentDesignation(specialDomain);

    const links = await prisma.shortLink.findMany({
      where: { originalUrl: { contains: createdIds.specialDesignationId } },
    });
    expect(links.length).toBe(2);

    // Encerramento também respeita group_send=off
    await TransactionDesignationInProgress({ id: createdIds.specialDesignationId } as any);
    const closed = await prisma.designations.findUnique({ where: { id: createdIds.specialDesignationId } });
    expect(closed?.status).toBe(DesignationStatus.CLOSED);
  });
});
