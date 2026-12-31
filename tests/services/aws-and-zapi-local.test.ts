import axios from "axios";
import { resolveS3Config, resolveSqsConfig } from "../../src/infra/awsClientConfig";
import { Z_APIWhatsAppAdapter } from "../../src/infra/adapter/Z_APIWhatsAppAdapter";

jest.mock("axios");

describe("awsClientConfig", () => {
  const origEnv = process.env;

  beforeEach(() => {
    process.env = { ...origEnv };
    delete process.env.SQS_ENDPOINT;
    delete process.env.S3_ENDPOINT;
    delete process.env.AWS_ENDPOINT_URL;
    delete process.env.NODE_ENV;
  });

  afterAll(() => {
    process.env = origEnv;
  });

  test("resolveSqsConfig usa SQS_ENDPOINT ou AWS_ENDPOINT_URL quando definidos (ex.: Floci 4566)", () => {
    process.env.SQS_ENDPOINT = "http://localhost:4566";
    expect(resolveSqsConfig()).toMatchObject({ endpoint: "http://localhost:4566" });

    delete process.env.SQS_ENDPOINT;
    process.env.AWS_ENDPOINT_URL = "http://floci:4566";
    expect(resolveSqsConfig()).toMatchObject({ endpoint: "http://floci:4566" });
  });

  test("resolveSqsConfig mantém fallback 0.0.0.0:9324 em NODE_ENV=local sem endpoint e {} em prod", () => {
    process.env.NODE_ENV = "local";
    expect(resolveSqsConfig()).toEqual({ endpoint: "http://0.0.0.0:9324" });

    process.env.NODE_ENV = "prod";
    expect(resolveSqsConfig()).toEqual({});
  });

  test("resolveS3Config usa S3_ENDPOINT ou AWS_ENDPOINT_URL com path-style e {} em prod", () => {
    process.env.AWS_ENDPOINT_URL = "http://localhost:4566";
    expect(resolveS3Config()).toMatchObject({
      endpoint: "http://localhost:4566",
      s3ForcePathStyle: true,
    });

    delete process.env.AWS_ENDPOINT_URL;
    expect(resolveS3Config()).toEqual({});
  });
});

describe("Z_APIWhatsAppAdapter proteção local", () => {
  const origEnv = process.env;

  beforeEach(() => {
    process.env = { ...origEnv };
    jest.clearAllMocks();
  });

  afterAll(() => {
    process.env = origEnv;
  });

  test("em NODE_ENV=local bloqueia envio real mesmo se Z_API_URL estiver preenchido", async () => {
    process.env.NODE_ENV = "local";
    process.env.Z_API_URL = "https://api.z-api.io/instances";
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});

    const adapter = new Z_APIWhatsAppAdapter();
    await adapter.sendMessage({ phone: "15999999999", message: "teste", title: "Aviso" });
    await adapter.sendButtonMessage({ phone: "15999999999", message: "teste", buttonActions: [] });
    await adapter.sendButtonOTP({ phone: "15999999999", message: "otp", code: "1234" });

    expect(axios.request).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  test("com Z_API_URL apontando para mock não-local bloqueia envio real", async () => {
    process.env.NODE_ENV = "test";
    process.env.Z_API_URL = "https://mock.invalid/zapi";
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});

    const adapter = new Z_APIWhatsAppAdapter();
    await adapter.sendMessage({ phone: "15999999999", message: "teste", title: "Aviso" });

    expect(axios.request).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  test("com Z_API_URL apontando para localhost (zapi-mock) permite chamar o servidor mock HTTP", async () => {
    process.env.NODE_ENV = "local";
    process.env.Z_API_URL = "http://localhost:9999";
    (axios.request as jest.Mock).mockResolvedValue({ data: { ok: true } });

    const adapter = new Z_APIWhatsAppAdapter();
    await adapter.sendMessage({ phone: "15999999999", message: "teste", title: "Aviso" });

    expect(axios.request).toHaveBeenCalledTimes(1);
    expect((axios.request as jest.Mock).mock.calls[0][0].url).toContain("http://localhost:9999/");
  });
});
