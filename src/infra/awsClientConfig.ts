import AWS from "aws-sdk";

/**
 * Resolve configuração de endpoint para SQS em dev local (Floci na 4566 ou ElasticMQ na 9324).
 * Em produção/HMG (sem SQS_ENDPOINT/AWS_ENDPOINT_URL e NODE_ENV !== "local"), retorna `{}` para usar AWS real via IAM.
 */
export function resolveSqsConfig(): AWS.SQS.ClientConfiguration {
  const endpoint = process.env.SQS_ENDPOINT || process.env.AWS_ENDPOINT_URL;
  if (endpoint) {
    return {
      endpoint,
      region: process.env.AWS_REGION || "us-east-1",
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
    };
  }
  if (process.env.NODE_ENV === "local") {
    return { endpoint: "http://0.0.0.0:9324" };
  }
  return {};
}

/**
 * Resolve configuração de endpoint para S3 em dev local (Floci/LocalStack com path-style).
 * Em produção/HMG, retorna `{}` para usar AWS S3 real via IAM.
 */
export function resolveS3Config(): AWS.S3.ClientConfiguration {
  const endpoint = process.env.S3_ENDPOINT || process.env.AWS_ENDPOINT_URL;
  if (endpoint) {
    return {
      endpoint,
      s3ForcePathStyle: true,
      region: process.env.AWS_REGION || "us-east-1",
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "test",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "test",
    };
  }
  return {};
}
