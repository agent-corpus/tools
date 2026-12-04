import type { ReadablePlan, ReadablePlanUnit } from "@agent-corpus/tracker-core";
import {
  type AdoItem,
  type AdoStateCategory,
  type AzureBoards,
  InvalidAdoLink,
} from "./azure-boards.js";

const unitStatuses = {
  Proposed: "planned",
  InProgress: "active",
  Resolved: "active",
  Completed: "done",
  Removed: "paused",
} as const satisfies Record<AdoStateCategory, string>;

export interface ObservedReadableUnit extends ReadablePlanUnit {
  item?: AdoItem;
  category?: AdoStateCategory;
  status: (typeof unitStatuses)[AdoStateCategory] | "unknown";
  counted: boolean;
  warnings: string[];
  hierarchyError?: string;
}

export interface ObservedReadablePlan {
  goal: string;
  units: ObservedReadableUnit[];
}

export async function observeReadablePlan(
  plan: ReadablePlan,
  boards: AzureBoards,
): Promise<ObservedReadablePlan> {
  const units: ObservedReadableUnit[] = [];
  const validReferences: ObservedReadableUnit[] = [];
  let defaultOrganization: string | undefined;
  for (const entry of plan.units) {
    const unit: ObservedReadableUnit = {
      ...entry,
      status: "unknown",
      counted: true,
      warnings: [],
    };
    units.push(unit);
    if (!entry.ado) continue;
    try {
      unit.item = await boards.item(entry.ado);
      if (!entry.ado.link) defaultOrganization ??= unit.item.organization;
      unit.category = await boards.category(unit.item);
      unit.status = unitStatuses[unit.category];
    } catch (error) {
      unit.error = error instanceof Error ? error.message : "Azure DevOps work item unavailable";
      if (error instanceof InvalidAdoLink) continue;
    }
    validReferences.push(unit);
  }
  const groups = new Map<string, ObservedReadableUnit[]>();
  for (const unit of validReferences) {
    if (!unit.ado) continue;
    const organization =
      unit.item?.organization ?? unit.ado.link?.organization ?? defaultOrganization;
    const key = `${organization ?? ""}/${unit.ado.id}`;
    const group = groups.get(key) ?? [];
    group.push(unit);
    groups.set(key, group);
  }
  const references = new Map<string, ObservedReadableUnit>();
  for (const [key, group] of groups) {
    const primary =
      group.find((unit) => unit.category) ?? group.find((unit) => unit.item) ?? group[0];
    if (!primary) continue;
    references.set(key, primary);
    for (const unit of group) {
      if (unit === primary) continue;
      unit.counted = false;
      unit.warnings.push(`Duplicate ADO #${unit.ado?.id}; see plan line ${primary.line}`);
    }
  }
  await applyHierarchy(references, boards);
  return { goal: plan.goal, units };
}

const maximumHierarchyReads = 20;

async function applyHierarchy(references: Map<string, ObservedReadableUnit>, boards: AzureBoards) {
  const items = new Map<string, AdoItem | undefined>();
  const parentIds = new Map<string, number>();
  for (const [key, unit] of references) {
    if (!unit.item) continue;
    items.set(key, unit.item);
    const { organization, id, childIds } = unit.item;
    for (const childId of childIds) {
      const childKey = `${organization}/${childId}`;
      parentIds.set(childKey, id);
      const child = references.get(childKey);
      if (child && child !== unit) flagOverlap(unit, childId);
    }
  }

  let remainingReads = maximumHierarchyReads;
  for (const unit of references.values()) {
    if (!unit.item) continue;
    const { organization, id } = unit.item;
    const candidates = new Set(
      [...references.keys()].filter(
        (key) => key.startsWith(`${organization}/`) && key !== `${organization}/${id}`,
      ),
    );
    const seen = new Set([id]);
    let parentId = unit.item.parentId ?? parentIds.get(`${organization}/${id}`);
    while (parentId && candidates.size) {
      if (seen.has(parentId)) {
        unit.hierarchyError = `Azure DevOps reported a hierarchy cycle at ADO #${parentId}`;
        break;
      }
      seen.add(parentId);
      const key = `${organization}/${parentId}`;
      const parent = references.get(key);
      if (parent) {
        flagOverlap(parent, id);
        candidates.delete(key);
        if (!candidates.size) break;
      }

      if (!items.has(key) && !parentIds.has(key)) {
        if (remainingReads === 0) {
          unit.hierarchyError = `Azure DevOps hierarchy lookup limit reached at ADO #${parentId}`;
          break;
        }
        remainingReads--;
        try {
          items.set(key, await boards.readItem(parentId, organization));
        } catch {
          items.set(key, undefined);
        }
      }
      if (items.has(key) && !items.get(key) && !parentIds.has(key)) {
        unit.hierarchyError = `Azure DevOps ancestry unavailable at ADO #${parentId}`;
        break;
      }
      parentId = items.get(key)?.parentId ?? parentIds.get(key);
    }
  }
}

function flagOverlap(parent: ObservedReadableUnit, childId: number) {
  parent.counted = false;
  const warning = `Parent-child overlap with ADO #${childId}; this parent is excluded from progress`;
  if (!parent.warnings.includes(warning)) parent.warnings.push(warning);
}
