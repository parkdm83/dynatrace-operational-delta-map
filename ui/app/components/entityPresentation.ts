import type { EntityDelta } from "../analysis/types.ts";

export type DisplayEntity = EntityDelta & { shortId?: string };

export function scopeRowsToServices<T extends Pick<EntityDelta, "id" | "type">>(
  rows: T[], serviceIds: ReadonlySet<string>, hostIds: ReadonlySet<string>,
) {
  if (serviceIds.size === 0) return rows;
  return rows.filter(row => (row.type === "Service" ? serviceIds : hostIds).has(row.id));
}

export function withShortServiceIds<T extends Pick<EntityDelta, "id" | "name" | "type">>(
  rows: readonly T[],
): (T & { shortId?: string })[] {
  const idsByName = new Map<string, Set<string>>();
  for (const { id, name, type } of rows) {
    if (type !== "Service") continue;
    const ids = idsByName.get(name) ?? new Set<string>();
    ids.add(id);
    idsByName.set(name, ids);
  }

  const shortIds = new Map<string, string>();
  for (const ids of idsByName.values()) {
    if (ids.size < 2) continue;
    const fullIds = [...ids];
    let length = 6;
    while (new Set(fullIds.map(id => id.slice(-length))).size < fullIds.length) length += 2;
    for (const id of fullIds) shortIds.set(id, id.slice(-length));
  }

  return rows.map(row => {
    const shortId = row.type === "Service" ? shortIds.get(row.id) : undefined;
    return shortId ? { ...row, shortId } : row;
  });
}
