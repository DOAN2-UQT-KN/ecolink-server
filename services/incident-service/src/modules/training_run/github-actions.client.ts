const WORKFLOW = "train-risk-model.yml";

function config() {
  return {
    token: process.env.GITHUB_TRAINING_TOKEN?.trim(),
    repo: process.env.GITHUB_TRAINING_REPO?.trim() || "DOAN2-UQT-KN/ecolink-server",
  };
}

/** Both the token (to start the job) and the job's key (to accept its result) are needed. */
export function isTrainingConfigured(): boolean {
  return Boolean(config().token && process.env.TRAINING_API_KEY?.trim());
}

/** Starts services/risk-training on GitHub Actions for one run. */
export async function dispatchTraining(runId: string): Promise<void> {
  const { token, repo } = config();
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: "main", inputs: { run_id: runId } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
}
