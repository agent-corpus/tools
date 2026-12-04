export interface AdoWorkItemLink {
  organization: string;
  project: string;
  id: number;
  url: string;
}

export interface AdoReference {
  id: number;
  link?: AdoWorkItemLink;
}

export interface ReadablePlanUnit {
  id: string;
  title: string;
  line: number;
  ado?: AdoReference;
  error?: string;
}

export interface ReadablePlan {
  goal: string;
  units: ReadablePlanUnit[];
}

export function adoWorkItemLink(input: string): AdoWorkItemLink | undefined {
  // Restrict the credentialed collector to Azure DevOps Services.
  const modern =
    /^https:\/\/dev\.azure\.com\/([\w-]+)\/([^/?#]+)\/_workitems\/edit\/([1-9]\d*)\/?(?:[?#]\S*)?$/i.exec(
      input,
    );
  const legacy =
    /^https:\/\/([\w-]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/?#]+)\/_workitems\/edit\/([1-9]\d*)\/?(?:[?#]\S*)?$/i.exec(
      input,
    );
  const match = modern ?? legacy;
  if (!match?.[1] || !match[2] || !match[3]) return;
  const id = Number(match[3]);
  if (!Number.isSafeInteger(id)) return;
  const organization = match[1].toLowerCase();
  const project = decodeProject(match[2]);
  if (!project) return;
  return {
    organization,
    project,
    id,
    url: `https://dev.azure.com/${organization}/${encodeURIComponent(project)}/_workitems/edit/${id}`,
  };
}

function decodeProject(value: string) {
  try {
    const project = decodeURIComponent(value);
    if (
      !project ||
      project.includes("/") ||
      project.includes("\\") ||
      project === "." ||
      project === ".."
    )
      return;
    if (Array.from(project).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
      return;
    return project;
  } catch {
    return undefined;
  }
}

export function* markdownLines(body: string) {
  const lines = body
    .replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\r\n]/g, " "))
    .split(/\r?\n/);
  let fence: string | undefined;
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1]?.startsWith(fence) && !marker[2]?.trim()) fence = undefined;
    } else if (marker?.[1]) {
      fence = marker[1];
    } else {
      yield { line, number: index + 1 };
    }
  }
}

export function parseReadablePlan(body: string): ReadablePlan | undefined {
  const units: ReadablePlanUnit[] = [];
  const goal: string[] = [];
  let section = "";
  let found = false;
  let contentIndent = Infinity;
  for (const { line, number } of markdownLines(body)) {
    const indent = columnAfterPadding(/^[ \t]*/.exec(line)?.[0] ?? "");
    const nested = indent >= contentIndent;
    if (!nested && /^ {0,3}#{1,2}\s+.+/.test(line)) {
      section = line.trim();
      contentIndent = Infinity;
      found ||= section === "## Plan";
      continue;
    }
    if (section === "## Goal") goal.push(line);
    if (nested) continue;

    const item = /^ {0,3}(\d{1,9}[.)]|[-+*])(?:([ \t]+)(\S.*))?$/.exec(line.trimEnd());
    if (!item?.[1]) {
      if (line.trim()) contentIndent = Infinity;
      continue;
    }
    const markerEnd = indent + item[1].length;
    const contentStart = columnAfterPadding(item[2] ?? " ", markerEnd);
    const code = contentStart - markerEnd > 4;
    contentIndent = code ? markerEnd + 1 : contentStart;
    if (section === "## Plan" && !code && item[3] && /^\d/.test(item[1])) {
      units.push(parseReadableUnit(item[3], number, units.length + 1));
    }
  }
  return found ? { goal: goal.join("\n").trim(), units } : undefined;
}

function columnAfterPadding(padding: string, column = 0) {
  for (const char of padding) column += char === "\t" ? 4 - (column % 4) : 1;
  return column;
}

function parseReadableUnit(text: string, line: number, index: number): ReadablePlanUnit {
  const unit = { id: `plan-${index}`, title: text, line };
  const markers = [...text.matchAll(/(?:^|\s)\((?:\[)?ADO[ \t]+#/gi)];
  const marker = markers.at(-1);
  if (!marker) return unit;
  const suffix = text.slice(marker.index).trimStart();
  const plain = /^\(ADO #([1-9]\d*)\)$/i.exec(suffix);
  const linked = /^\(\[ADO #([1-9]\d*)\]\(([^\s]+)\)\)$/i.exec(suffix);
  if (
    !plain &&
    !linked &&
    /^\((?:ADO #[^()]*|\[ADO #[^\]]*\]\(\S*?\))\)[ \t]*[^)\]\s]/i.test(suffix)
  ) {
    return unit;
  }
  unit.title = text.slice(0, marker.index).trimEnd() || text;
  const id = Number(plain?.[1] ?? linked?.[1]);
  if (Number.isSafeInteger(id) && id > 0) {
    if (plain) return { ...unit, ado: { id } };
    const link = adoWorkItemLink(linked?.[2] ?? "");
    if (link?.id === id) return { ...unit, ado: { id, link } };
  }
  return { ...unit, error: `Invalid Azure DevOps reference on plan line ${line}` };
}
