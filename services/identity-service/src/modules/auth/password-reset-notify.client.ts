import { frontendBaseUrl } from "./account-activation-notify.client";

export function buildPasswordResetUrl(token: string): string {
  return `${frontendBaseUrl()}/reset-password?reset_token=${encodeURIComponent(token)}`;
}

/** Mails the reset link; notification-service looks the address up by `userId`. */
export async function enqueuePasswordResetEmail(params: {
  userId: string;
  userName: string;
  resetUrl: string;
}): Promise<void> {
  const baseURL = process.env.NOTIFICATION_SERVICE_URL?.trim();
  const key = process.env.INTERNAL_NOTIFICATION_API_KEY?.trim();
  if (!baseURL || !key) {
    console.warn(
      "[identity-service] NOTIFICATION_SERVICE_URL or INTERNAL_NOTIFICATION_API_KEY not set; skipping RESET_PASSWORD email",
    );
    return;
  }

  const response = await fetch(
    `${baseURL.replace(/\/$/, "")}/api/v1/notifications/jobs`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-api-key": key,
      },
      body: JSON.stringify({
        type: "email",
        kind: "RESET_PASSWORD",
        userId: params.userId,
        payload: {
          userName: params.userName,
          resetUrl: params.resetUrl,
          locale: "vi",
          appName: process.env.APP_NAME?.trim() || "EcoLink",
        },
      }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Notification service rejected the RESET_PASSWORD job (${response.status})`,
    );
  }
}
