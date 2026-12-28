import { createHmac } from "node:crypto";
import { ECSClient, RunTaskCommand } from "@aws-sdk/client-ecs";
import { fromInstanceMetadata } from "@aws-sdk/credential-providers";

/** Container name in the task definition (infra repo, training/main.tf). */
const CONTAINER = "risk-training";

function config() {
  const read = (name: string) => process.env[name]?.trim() ?? "";
  return {
    cluster: read("TRAINING_ECS_CLUSTER"),
    taskDefinition: read("TRAINING_ECS_TASK_DEFINITION"),
    subnets: read("TRAINING_ECS_SUBNETS").split(",").filter(Boolean),
    securityGroup: read("TRAINING_ECS_SECURITY_GROUP"),
    apiKey: read("TRAINING_API_KEY"),
  };
}

export function isTrainingConfigured(): boolean {
  return Object.values(config()).every((value) => value.length > 0);
}

/** The key a job signs its calls with: it opens only its own run, so TRAINING_API_KEY never leaves the server. */
export function trainingJobKey(runId: string): string {
  const { apiKey } = config();
  return apiKey && createHmac("sha256", apiKey).update(runId).digest("hex");
}

/** Starts services/risk-training as one Fargate task for one run. */
export async function dispatchTraining(runId: string): Promise<void> {
  const { cluster, taskDefinition, subnets, securityGroup } = config();
  // Explicit credentials and region: this pod's AWS_* variables hold the LocalStack values used for SQS.
  const client = new ECSClient({
    region: process.env.TRAINING_AWS_REGION?.trim() || "ap-southeast-1",
    credentials: fromInstanceMetadata({ timeout: 3_000, maxRetries: 1 }),
  });
  const { tasks, failures } = await client.send(
    new RunTaskCommand({
      cluster,
      taskDefinition,
      launchType: "FARGATE",
      networkConfiguration: {
        // The default VPC has no NAT: without a public IP the task reaches neither Docker Hub nor the API.
        awsvpcConfiguration: { subnets, securityGroups: [securityGroup], assignPublicIp: "ENABLED" },
      },
      overrides: {
        containerOverrides: [
          {
            name: CONTAINER,
            environment: [
              { name: "RUN_ID", value: runId },
              { name: "TRAINING_API_KEY", value: trainingJobKey(runId) },
            ],
          },
        ],
      },
    }),
    { abortSignal: AbortSignal.timeout(15_000) },
  );
  // RunTask answers 200 even when it could not place the task.
  if (!tasks?.length) throw new Error(`ECS started no task: ${failures?.[0]?.reason ?? "unknown reason"}`);
}
