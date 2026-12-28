import { Request, Response } from "express";
import { camelCaseRequestQuery } from "../case-transform.middleware";

const run = (query: Record<string, string>) => {
  const next = jest.fn();
  const req = { query: { ...query } } as unknown as Request;
  camelCaseRequestQuery(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  return req.query;
};

describe("camelCaseRequestQuery", () => {
  it("adds the camelCase name and keeps the original", () => {
    expect(run({ waste_type: "household", page: "1" })).toEqual({
      waste_type: "household",
      wasteType: "household",
      page: "1",
    });
  });

  it("converts the sort field, which names a column", () => {
    expect(run({ sort_by: "created_at" })).toMatchObject({ sortBy: "createdAt" });
  });

  it("ignores empty values and never replaces a camelCase name", () => {
    expect(run({ organization_id: "" })).toEqual({ organization_id: "" });
    expect(run({ user_id: "a", userId: "b" }).userId).toBe("b");
  });
});
