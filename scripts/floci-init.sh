#!/bin/sh
set -eu

ENDPOINT="${AWS_ENDPOINT_URL:-http://floci:4566}"
echo "[floci-init] Aguardando Floci em $ENDPOINT..."

i=0
until aws sqs list-queues --endpoint-url "$ENDPOINT" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "[floci-init] Timeout aguardando Floci em $ENDPOINT" >&2
    exit 1
  fi
  sleep 1
done

echo "[floci-init] Floci pronto. Criando filas SQS e bucket S3..."

aws sqs create-queue \
  --endpoint-url "$ENDPOINT" \
  --queue-name DesignationQueue.fifo \
  --attributes FifoQueue=true,ContentBasedDeduplication=true >/dev/null

DLQ_URL=$(aws sqs create-queue \
  --endpoint-url "$ENDPOINT" \
  --queue-name WhatsAppMessageQueueDLQ \
  --query 'QueueUrl' \
  --output text)

DLQ_ARN=$(aws sqs get-queue-attributes \
  --endpoint-url "$ENDPOINT" \
  --queue-url "$DLQ_URL" \
  --attribute-names QueueArn \
  --query 'Attributes.QueueArn' \
  --output text)

REDRIVE=$(printf '{"deadLetterTargetArn":"%s","maxReceiveCount":"3"}' "$DLQ_ARN")
aws sqs create-queue \
  --endpoint-url "$ENDPOINT" \
  --queue-name WhatsAppMessageQueue \
  --attributes "VisibilityTimeout=300,RedrivePolicy=$REDRIVE" >/dev/null

aws s3api create-bucket \
  --endpoint-url "$ENDPOINT" \
  --bucket participants-photo >/dev/null 2>&1 || true

echo "[floci-init] Recursos criados com sucesso:"
aws sqs list-queues --endpoint-url "$ENDPOINT" --output text
aws s3 ls --endpoint-url "$ENDPOINT"
