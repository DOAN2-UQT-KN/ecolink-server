jest.mock("../../../config/prisma.client", () => ({ __esModule: true, default: {} }));
import { riskTier } from "../risk-tier";

describe("riskTier", () => {
  const t = { high: 0.9, medium: 0.3 };

  it("ranks inside the run, thresholds inclusive", () => {
    expect(riskTier(0.95, t)).toBe("high");
    expect(riskTier(0.9, t)).toBe("high");
    expect(riskTier(0.3, t)).toBe("medium");
    expect(riskTier(0.29, t)).toBe("low");
  });
});
