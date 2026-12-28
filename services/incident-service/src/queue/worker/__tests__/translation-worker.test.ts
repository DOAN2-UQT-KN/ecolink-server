jest.mock("../../../config/prisma.client", () => ({
  __esModule: true,
  default: { report: { findUnique: jest.fn(), update: jest.fn() } },
}));
jest.mock("../../../modules/translation/translation.client");

import prisma from "../../../config/prisma.client";
import { translateText } from "../../../modules/translation/translation.client";
import { TranslationWorker } from "../translation-worker";

const translate = translateText as jest.Mock;
const update = prisma.report.update as unknown as jest.Mock;
const findUnique = prisma.report.findUnique as unknown as jest.Mock;

/** The row right after saving: the source text stands in for the missing translations. */
const saved = {
  title: "Rác thải",
  titleVi: "Rác thải",
  titleEn: "Rác thải",
  description: "Mô tả",
  descriptionVi: "Mô tả",
  descriptionEn: "Mô tả",
};

const queue = {
  queueUrl: "translation",
  enqueue: jest.fn(),
  peekBatch: jest.fn(),
  changeVisibility: jest.fn(),
  acknowledge: jest.fn(),
};
const store = {
  markProcessing: jest.fn(),
  markSucceeded: jest.fn(),
  markFailed: jest.fn(),
  markRetryScheduled: jest.fn(),
};

/** Runs one received message through the shared QueueWorker retry handling. */
function receive(receiveCount: number): Promise<void> {
  const body = JSON.stringify({
    jobId: "job-1",
    jobType: "TRANSLATE_TEXT",
    payload: {
      resourceType: "REPORT",
      resourceId: "row-1",
      translations: [
        { sourceText: "Rác thải", viField: "titleVi", enField: "titleEn" },
        { sourceText: "Mô tả", enField: "descriptionEn" },
      ],
    },
  });
  const worker = new TranslationWorker(queue, store, {});
  return (worker as any).processMessage({
    queueUrl: "translation",
    messageId: "m-1",
    receiptHandle: "r-1",
    body,
    receiveCount,
  });
}

describe("TranslationWorker", () => {
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    store.markProcessing.mockResolvedValue(true);
    translate.mockReset();
    findUnique.mockResolvedValue(saved);
    errorLog = jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it("saves the translations and completes the job", async () => {
    translate
      .mockResolvedValueOnce({ vi: "Rác thải", en: "Waste" })
      .mockResolvedValueOnce({ vi: "Mô tả", en: "Description" });
    await receive(1);
    expect(update).toHaveBeenCalledWith({
      where: { id: "row-1" },
      data: { titleVi: "Rác thải", titleEn: "Waste", descriptionEn: "Description" },
    });
    expect(store.markSucceeded).toHaveBeenCalledWith("job-1");
  });

  it.each([
    ["the text was edited meanwhile", { title: "Mới", titleVi: "Mới", titleEn: "Mới" }, { descriptionEn: "Description" }],
    ["someone typed the English text", { titleEn: "Typed" }, { titleVi: "Rác thải", descriptionEn: "Description" }],
    ["the placeholder is a copy of the other language", { titleVi: "Rác", titleEn: "Rác" }, { titleVi: "Rác thải", titleEn: "Waste", descriptionEn: "Description" }],
  ])("keeps what users wrote when %s", async (_name, change, data) => {
    findUnique.mockResolvedValue({ ...saved, ...change });
    translate
      .mockResolvedValueOnce({ vi: "Rác thải", en: "Waste" })
      .mockResolvedValueOnce({ vi: "Mô tả", en: "Description" });
    await receive(2);
    expect(update).toHaveBeenCalledWith({ where: { id: "row-1" }, data });
  });

  it("completes the job when the row is gone", async () => {
    findUnique.mockResolvedValue(null);
    translate.mockResolvedValue({ vi: "a", en: "b" });
    await receive(1);
    expect(update).not.toHaveBeenCalled();
    expect(store.markSucceeded).toHaveBeenCalledWith("job-1");
  });

  it("writes nothing and schedules a delayed retry when one translation fails", async () => {
    translate
      .mockResolvedValueOnce({ vi: "Rác thải", en: "Waste" })
      .mockRejectedValueOnce(new Error("HTTP 500: out of credit"));
    await receive(2);
    expect(update).not.toHaveBeenCalled();
    expect(queue.changeVisibility).toHaveBeenCalledWith("r-1", 60);
    expect(store.markRetryScheduled).toHaveBeenCalledWith("job-1");
    expect(store.markSucceeded).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("out of credit"));
  });

  it("marks the job failed and drops the message after the last retry", async () => {
    translate.mockRejectedValue(new Error("HTTP 500: out of credit"));
    await receive(5);
    expect(update).not.toHaveBeenCalled();
    expect(queue.acknowledge).toHaveBeenCalledWith("r-1");
    expect(queue.changeVisibility).not.toHaveBeenCalled();
    expect(store.markFailed).toHaveBeenCalledWith("job-1");
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("out of credit"));
  });
});
