import { SQS } from "aws-sdk";
import { Designation } from "../domain/Designation";
import { v4 as uuid } from "uuid";
import { resolveSqsConfig } from "../infra/awsClientConfig";

export class SendUpdateDesignation {
  async execute(designation: Designation) {
    const sqs = new SQS(resolveSqsConfig());

    await sqs
      .sendMessage({
        MessageBody: JSON.stringify(designation),
        QueueUrl: process.env.DESIGNATION_UPDATE_QUEUE!,
        MessageGroupId: designation.id,
        MessageDeduplicationId: uuid()
      })
      .promise();
  }
}
