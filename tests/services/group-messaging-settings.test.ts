const findUniqueMock = jest.fn();

jest.mock("../../src/infra/prismaClient", () => ({
  prisma: {
    systemSettings: {
      findUnique: (...args: any[]) => findUniqueMock(...args),
    },
  },
}));

import { isGroupSendEnabled, supplyLine } from "../../src/services/GroupMessagingSettings";
import { MessageGenerator, MessageType } from "../../src/services/MessageGenerator";

describe("GroupMessagingSettings", () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  describe("isGroupSendEnabled", () => {
    test("sem registro: grupo SPECIAL começa desligado e demais grupos começam ligados", async () => {
      findUniqueMock.mockResolvedValue(null);
      expect(await isGroupSendEnabled({ id: "g1", type: "SPECIAL" })).toBe(false);
      expect(await isGroupSendEnabled({ id: "g2", type: "MAIN" })).toBe(true);
      expect(await isGroupSendEnabled({ id: "g3", type: "ADDITIONAL" })).toBe(true);
    });

    test("com registro explícito: respeita 'on' e 'off'", async () => {
      findUniqueMock.mockResolvedValueOnce({ key: "group_send:g1", value: "on" });
      expect(await isGroupSendEnabled({ id: "g1", type: "SPECIAL" })).toBe(true);

      findUniqueMock.mockResolvedValueOnce({ key: "group_send:g2", value: "off" });
      expect(await isGroupSendEnabled({ id: "g2", type: "MAIN" })).toBe(false);
    });

    test("em erro do Prisma, faz fallback seguro pelo tipo do grupo", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      findUniqueMock.mockRejectedValue(new Error("db down"));
      expect(await isGroupSendEnabled({ id: "g1", type: "SPECIAL" })).toBe(false);
      expect(await isGroupSendEnabled({ id: "g2", type: "MAIN" })).toBe(true);
      errSpy.mockRestore();
    });
  });

  describe("supplyLine", () => {
    const ref = new Date("2026-12-30T15:00:00Z"); // 2026-12 em America/Sao_Paulo

    test("retorna vazio para grupo que não é MAIN", async () => {
      expect(await supplyLine({ id: "g1", type: "ADDITIONAL", config: { weekday: "WEDNESDAY", startHour: "08:30" } }, ref)).toBe("");
      expect(findUniqueMock).not.toHaveBeenCalled();
    });

    test("retorna compras de café (manhã) e produtos de limpeza (tarde) com textos sincronizados com api-v2", async () => {
      findUniqueMock.mockImplementation(({ where: { key } }) => {
        if (key === "supply:2026-12") return Promise.resolve({ key, value: JSON.stringify({ weekday: "WEDNESDAY", morning: "CAFE" }) });
        return Promise.resolve(null);
      });

      const morning = await supplyLine({ id: "g-m", type: "MAIN", config: { weekday: "WEDNESDAY", startHour: "08:30" } }, ref);
      const afternoon = await supplyLine({ id: "g-t", type: "MAIN", config: { weekday: "WEDNESDAY", startHour: "12:30" } }, ref);
      const otherDay = await supplyLine({ id: "g-o", type: "MAIN", config: { weekday: "THURSDAY", startHour: "08:30" } }, ref);

      expect(morning).toBe("☕ Neste mês, o grupo de vocês compra os *itens do café*.");
      expect(afternoon).toBe("🛒 Neste mês, o grupo de vocês compra os *produtos de limpeza*.");
      expect(otherDay).toBe("");
    });

    test("retorna limpeza da sala quando cleaning:YYYY-MM aponta para o grupo e combina com compras", async () => {
      findUniqueMock.mockImplementation(({ where: { key } }) => {
        if (key === "supply:2026-12") return Promise.resolve({ key, value: JSON.stringify({ weekday: "WEDNESDAY", morning: "CAFE" }) });
        if (key === "cleaning:2026-12") return Promise.resolve({ key, value: JSON.stringify({ groupId: "g-m" }) });
        return Promise.resolve(null);
      });

      const both = await supplyLine({ id: "g-m", type: "MAIN", config: { weekday: "WEDNESDAY", startHour: "08:30" } }, ref);
      expect(both).toBe("☕ Neste mês, o grupo de vocês compra os *itens do café*.\n🧹 Neste mês, o grupo de vocês faz a *limpeza da sala*.");

      const onlyCleaning = await supplyLine({ id: "g-m", type: "MAIN", config: { weekday: "THURSDAY", startHour: "08:30" } }, ref);
      expect(onlyCleaning).toBe("🧹 Neste mês, o grupo de vocês faz a *limpeza da sala*.");
    });
  });
});

describe("MessageGenerator INVITATION_GROUP_TEXT com supplyLine", () => {
  const generator = new MessageGenerator();

  test("sem supplyLine mantém o texto limpo sem [SUPPLY]", () => {
    const msg = generator.generate(MessageType.INVITATION_GROUP_TEXT, {
      recipientName: "Equipe",
      details: "Quarta-feira, das *15:45 às 19:00*",
      generalLink: "https://go.tpedigital.com.br/s/aaaa",
      loginLink: "https://go.tpedigital.com.br/s/bbbb",
    });
    expect(msg).not.toContain("[SUPPLY]");
    expect(msg).toContain("já está disponível.\n\n🔗 *Para consultar os detalhes");
  });

  test("com supplyLine inclui a linha logo após a disponibilidade", () => {
    const msg = generator.generate(MessageType.INVITATION_GROUP_TEXT, {
      recipientName: "Equipe",
      details: "Quarta-feira, das *08:30 às 13:00*",
      generalLink: "https://go.tpedigital.com.br/s/aaaa",
      loginLink: "https://go.tpedigital.com.br/s/bbbb",
      supplyLine: "☕ Neste mês, o grupo de vocês compra os *itens do café*.",
    });
    expect(msg).toContain("já está disponível.\n\n☕ Neste mês, o grupo de vocês compra os *itens do café*.\n\n🔗 *Para consultar");
  });
});
