import { QueueWorker } from "@da2/queue";
import type {
  BackgroundJobEnvelope,
  BackgroundJobQueue,
  QueueThresholdConfig,
} from "@da2/queue";
import {
  ReportJobType,
  TranslationFieldTarget,
  TranslationJobPayload,
  TranslationResourceType,
} from "../../constants/job-type.enum";
import prisma from "../../config/prisma.client";
import { translateText } from "../../modules/translation/translation.client";

/**
 * Translates a batch of `(sourceText, vi/en field)` tuples and writes the
 * results back into the matching resource row. Runs in the dedicated
 * incident-translation SQS queue so request handlers no longer block on the
 * AI translation service.
 */
export class TranslationWorker extends QueueWorker {
  protected readonly jobType = ReportJobType.TRANSLATE_TEXT;

  constructor(
    queue: BackgroundJobQueue,
    store: ConstructorParameters<typeof QueueWorker>[1],
    threshold: QueueThresholdConfig,
  ) {
    super(queue, store, threshold);
  }

  protected override async process(
    body: string,
    _jobId: string,
  ): Promise<void> {
    const envelope = JSON.parse(
      body,
    ) as BackgroundJobEnvelope<TranslationJobPayload>;
    const payload = envelope.payload;

    if (
      !payload ||
      typeof payload.resourceId !== "string" ||
      !payload.resourceId ||
      !Array.isArray(payload.translations) ||
      payload.translations.length === 0
    ) {
      throw new Error("Invalid translation payload");
    }

    const results: { target: TranslationFieldTarget; vi: string; en: string }[] = [];
    for (const t of payload.translations) {
      if (
        typeof t.sourceText !== "string" ||
        !t.sourceText.trim() ||
        (!t.viField && !t.enField)
      ) {
        continue;
      }
      results.push({ target: t, ...(await translateText(t.sourceText)) });
    }

    if (results.length === 0) {
      return;
    }

    // Read after translating: a retry can run minutes later, when the row has been edited.
    const row = await this.loadRow(payload.resourceType, payload.resourceId);
    if (!row) {
      return;
    }
    const updateData: Record<string, string> = {};
    for (const { target, vi, en } of results) {
      if (target.viField && canWrite(row, target.viField, target.sourceText)) {
        updateData[target.viField] = vi;
      }
      if (target.enField && canWrite(row, target.enField, target.sourceText)) {
        updateData[target.enField] = en;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return;
    }

    await this.applyUpdate(
      payload.resourceType,
      payload.resourceId,
      updateData,
    );
  }

  private async loadRow(
    resourceType: TranslationResourceType,
    resourceId: string,
  ): Promise<Record<string, unknown> | null> {
    switch (resourceType) {
      case TranslationResourceType.REPORT:
        return prisma.report.findUnique({ where: { id: resourceId } });
      case TranslationResourceType.ORGANIZATION:
        return prisma.organization.findUnique({ where: { id: resourceId } });
      case TranslationResourceType.CAMPAIGN:
        return prisma.campaign.findUnique({ where: { id: resourceId } });
      default:
        throw new Error(
          `Unsupported translation resource type: ${String(resourceType)}`,
        );
    }
  }

  private async applyUpdate(
    resourceType: TranslationResourceType,
    resourceId: string,
    data: Record<string, string>,
  ): Promise<void> {
    switch (resourceType) {
      case TranslationResourceType.REPORT:
        await prisma.report.update({
          where: { id: resourceId },
          data: data as never,
        });
        return;
      case TranslationResourceType.ORGANIZATION:
        await prisma.organization.update({
          where: { id: resourceId },
          data: data as never,
        });
        return;
      case TranslationResourceType.CAMPAIGN:
        await prisma.campaign.update({
          where: { id: resourceId },
          data: data as never,
        });
        return;
      default:
        throw new Error(
          `Unsupported translation resource type: ${String(resourceType)}`,
        );
    }
  }
}

/**
 * A translation may only replace a placeholder: the row must still hold the text that was
 * translated, and the field must not hold text someone typed in that language.
 * `field` is e.g. `titleEn`; its siblings are `title` and `titleVi`.
 */
function canWrite(
  row: Record<string, unknown>,
  field: string,
  sourceText: string,
): boolean {
  const text = (key: string) => String(row[key] ?? "").trim();
  const base = field.replace(/(Vi|En)$/, "");
  const source = sourceText.trim();
  const current = text(field);
  const other = text(field.endsWith("En") ? `${base}Vi` : `${base}En`);
  if (![text(base), current, other].includes(source)) return false;
  return !current || current === source || current === other;
}
