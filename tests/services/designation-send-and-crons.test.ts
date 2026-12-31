import { DesignationStatus, GroupType, ParticipantProfile, Weekday } from "@prisma/client";
import { ParticipantSex } from "../../src/enums/ParticipantSex";
import { Designation, Participant } from "../../src/domain/Designation";

const mockDispatch = jest.fn().mockResolvedValue(undefined);
const mockDispatchBatch = jest.fn().mockResolvedValue(undefined);
const mockShorten = jest.fn();
const mockFindShortLink = jest.fn();
const mockDesigUpdate = jest.fn().mockResolvedValue({});
const mockFindByDesignationId = jest.fn();
const mockIsGroupSendEnabled = jest.fn().mockResolvedValue(true);
const mockSupplyLine = jest.fn().mockResolvedValue("");

jest.mock("../../src/services/SQSMessageDispatcher", () => ({
  SQSMessageDispatcher: jest.fn().mockImplementation(() => ({
    dispatch: (...args: any[]) => mockDispatch(...args),
    dispatchBatch: (...args: any[]) => mockDispatchBatch(...args),
  })),
}));

jest.mock("../../src/services/ShortLinkService", () => ({
  ShortLinkService: jest.fn().mockImplementation(() => ({
    shorten: (...args: any[]) => mockShorten(...args),
  })),
}));

jest.mock("../../src/services/GroupMessagingSettings", () => ({
  isGroupSendEnabled: (...args: any[]) => mockIsGroupSendEnabled(...args),
  supplyLine: (...args: any[]) => mockSupplyLine(...args),
}));

jest.mock("../../src/repositories/DesignationRepository", () => ({
  DesignationRepository: jest.fn().mockImplementation(() => ({
    findByDesignationId: (...args: any[]) => mockFindByDesignationId(...args),
  })),
}));

jest.mock("../../src/infra/prismaClient", () => ({
  prisma: {
    shortLink: {
      findFirst: (...args: any[]) => mockFindShortLink(...args),
    },
    designations: {
      update: (...args: any[]) => mockDesigUpdate(...args),
    },
  },
}));

import { SendAssignmentDesignation } from "../../src/services/SendAssignmentDesignation";
import { TransactionDesignationInProgress } from "../../src/services/transaction-designation/TransactionDesignationInProgress";

function makeParticipant(id: string, profile: ParticipantProfile, incidentOpen = false): Participant {
  return {
    id,
    name: `Nome ${id}`,
    profile: profile as any,
    profile_photo: null,
    sex: ParticipantSex.MALE,
    phone: `551599999${id.padStart(4, "0")}`,
    incident_history: incidentOpen ? { id: `inc-${id}`, reason: "Férias", status: "OPEN" } : null,
  };
}

function makeDesignation(opts: {
  id?: string;
  status?: DesignationStatus;
  whatsappId?: string;
  groupType?: GroupType;
  unassigned?: Participant[];
  assigned?: Participant[];
}) {
  return new Designation(
    opts.id ?? "desig-1",
    {
      id: "group-1",
      name: "MERCADÃO CAMPOLIM",
      whatsappId: opts.whatsappId,
      type: opts.groupType ?? GroupType.ADDITIONAL,
      config: {
        weekday: Weekday.WEDNESDAY,
        startHour: "15:45",
        endHour: "19:00",
        minParticipants: 2,
        maxParticipants: 3,
      },
    },
    opts.status ?? DesignationStatus.OPEN,
    [
      {
        id: "asg-1",
        point: { id: "pt-1", name: "Ponto 1", status: true },
        publication_carts: [],
        participants: opts.assigned ?? [],
        config: { min: 2, max: 3 },
      },
    ],
    opts.unassigned ?? [],
    new Date("2026-12-25T22:30:00Z"),
    new Date("2026-12-25T22:30:00Z"),
  );
}

describe("Designation.captainsAndCoordinators", () => {
  test("inclui capitão com falta OPEN (incidents), deduplica e ignora ASSISTANT_CAPTAIN", () => {
    const capAbsent = makeParticipant("0001", ParticipantProfile.CAPTAIN, true);
    const assistant = makeParticipant("0002", ParticipantProfile.ASSISTANT_CAPTAIN, false);
    const part = makeParticipant("0003", ParticipantProfile.PARTICIPANT, false);

    const d = makeDesignation({
      unassigned: [capAbsent, assistant],
      assigned: [part],
    });

    const ids = d.captainsAndCoordinators.map((p) => p.id);
    expect(ids).toEqual(["0001"]);
  });
});

describe("SendAssignmentDesignation", () => {
  beforeEach(() => {
    mockDispatch.mockReset().mockResolvedValue(undefined);
    mockShorten.mockReset().mockImplementation(async (url: string) => `https://go.tpedigital.com.br/s/${mockShorten.mock.calls.length}`);
    mockIsGroupSendEnabled.mockReset().mockResolvedValue(true);
    mockSupplyLine.mockReset().mockResolvedValue("");
  });

  test("incidente 30/12: sem whatsappId e único capitão com falta OPEN cria 2 links e envia ao capitão", async () => {
    const capAbsent = makeParticipant("0001", ParticipantProfile.CAPTAIN, true);
    const p2 = makeParticipant("0002", ParticipantProfile.PARTICIPANT, false);
    const d = makeDesignation({ unassigned: [capAbsent], assigned: [p2] });

    await SendAssignmentDesignation(d);

    expect(mockShorten).toHaveBeenCalledTimes(2);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0][0].phone).toBe(capAbsent.phone);
  });

  test("isGroupSendEnabled = false: cria os 2 short_links mesmo sem enviar SQS", async () => {
    mockIsGroupSendEnabled.mockResolvedValue(false);
    const p1 = makeParticipant("0001", ParticipantProfile.PARTICIPANT, false);
    const d = makeDesignation({ groupType: GroupType.SPECIAL, whatsappId: "120363-group", assigned: [p1] });

    await SendAssignmentDesignation(d);

    expect(mockShorten).toHaveBeenCalledTimes(2);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  test("sem whatsappId e sem capitão: cria os 2 short_links mesmo sem destinatário", async () => {
    const p1 = makeParticipant("0001", ParticipantProfile.PARTICIPANT, false);
    const d = makeDesignation({ assigned: [p1] });

    await SendAssignmentDesignation(d);

    expect(mockShorten).toHaveBeenCalledTimes(2);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  test("status IN_PROGRESS: lança erro e NÃO cria short_links", async () => {
    const p1 = makeParticipant("0001", ParticipantProfile.PARTICIPANT, false);
    const d = makeDesignation({ status: DesignationStatus.IN_PROGRESS, assigned: [p1] });

    await expect(SendAssignmentDesignation(d)).rejects.toThrow(/andamento/);
    expect(mockShorten).not.toHaveBeenCalled();
  });

  test("inclui supplyLine na mensagem enviada", async () => {
    mockSupplyLine.mockResolvedValue("☕ Neste mês, o grupo de vocês compra os *itens do café*.");
    const p1 = makeParticipant("0001", ParticipantProfile.PARTICIPANT, false);
    const d = makeDesignation({ groupType: GroupType.MAIN, whatsappId: "120363-group", assigned: [p1] });

    await SendAssignmentDesignation(d);

    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0][0].message).toContain("compra os *itens do café*");
  });
});

describe("TransactionDesignationInProgress", () => {
  beforeEach(() => {
    mockDispatchBatch.mockReset().mockResolvedValue(undefined);
    mockShorten.mockReset().mockResolvedValue("https://go.tpedigital.com.br/s/novo");
    mockFindShortLink.mockReset();
    mockDesigUpdate.mockReset().mockResolvedValue({});
    mockFindByDesignationId.mockReset();
    mockIsGroupSendEnabled.mockReset().mockResolvedValue(true);
  });

  test("isGroupSendEnabled = false: muda para CLOSED e não cria link nem envia notificação", async () => {
    mockIsGroupSendEnabled.mockResolvedValue(false);
    const pAbsent = makeParticipant("0001", ParticipantProfile.PARTICIPANT, true);
    const d = makeDesignation({ status: DesignationStatus.CLOSED, groupType: GroupType.SPECIAL, unassigned: [pAbsent] });
    mockFindByDesignationId.mockResolvedValue(d);

    await TransactionDesignationInProgress({ id: d.id } as any);

    expect(mockDesigUpdate).toHaveBeenCalledTimes(1);
    expect(mockFindShortLink).not.toHaveBeenCalled();
    expect(mockShorten).not.toHaveBeenCalled();
    expect(mockDispatchBatch).not.toHaveBeenCalled();
  });

  test("sem short_link no banco: cria sob demanda via ShortLinkService e notifica capitão ausente", async () => {
    mockFindShortLink.mockResolvedValue(null);
    const capAbsent = makeParticipant("0001", ParticipantProfile.CAPTAIN, true);
    const d = makeDesignation({ status: DesignationStatus.CLOSED, unassigned: [capAbsent] });
    mockFindByDesignationId.mockResolvedValue(d);

    await TransactionDesignationInProgress({ id: d.id } as any);

    expect(mockShorten).toHaveBeenCalledTimes(1);
    expect(mockShorten.mock.calls[0][0]).toContain(`/public/start/${d.id}`);
    expect(mockDispatchBatch).toHaveBeenCalledTimes(1);
    expect(mockDispatchBatch.mock.calls[0][0][0].phone).toBe(capAbsent.phone);
    expect(mockDispatchBatch.mock.calls[0][0][0].message).toContain("https://go.tpedigital.com.br/s/novo");
  });
});
