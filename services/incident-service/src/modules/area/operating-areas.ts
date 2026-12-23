import prisma from "../../config/prisma.client";
import { HttpError, HTTP_STATUS } from "../../constants/http-status";

export interface OperatingArea {
  id: number;
  name: string;
}

const byName = (a: OperatingArea, b: OperatingArea) => a.name.localeCompare(b.name, "vi");

/** The distinct areas of `ids`, sorted by name. An unknown id is refused. */
export async function resolveOperatingAreas(ids: number[]): Promise<OperatingArea[]> {
  // express-validator's `isInt` lets a nested list like [[1], 2] through.
  if (!ids.every(Number.isInteger)) {
    throw new HttpError(HTTP_STATUS.INVALID_INPUT);
  }
  const distinct = [...new Set(ids)];
  const areas = await prisma.area.findMany({ where: { id: { in: distinct } }, select: { id: true, name: true } });
  if (areas.length !== distinct.length) {
    throw new HttpError(HTTP_STATUS.INVALID_INPUT.withMessage("Unknown operating area"));
  }
  return areas.sort(byName);
}

/** Operating areas per organization, sorted by name, in one query. One with none is absent. */
export async function operatingAreasOf(organizationIds: string[]): Promise<Map<string, OperatingArea[]>> {
  const rows = await prisma.organizationArea.findMany({
    where: { organizationId: { in: organizationIds } },
    select: { organizationId: true, area: { select: { id: true, name: true } } },
  });
  const result = new Map<string, OperatingArea[]>();
  for (const { organizationId, area } of rows) {
    result.set(organizationId, [...(result.get(organizationId) ?? []), area]);
  }
  for (const areas of result.values()) areas.sort(byName);
  return result;
}
