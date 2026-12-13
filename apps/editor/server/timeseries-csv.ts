import { closeSync, openSync, readSync } from "node:fs";

export type Exclusion = { name: string; reason: "text" | "empty"; row?: number };
type Details = {
  preview?: { row: number; text: string }[];
  candidates?: Candidate[];
  excluded?: Exclusion[];
};

export class SeriesError extends Error {
  constructor(readonly code: string, message: string, readonly details?: Details) { super(message); }
}

const delimiters = [",", "\t", ";"];
export type Csv = { headerRow: number; delimiter: string; axis?: "row" };
export type Reading = { csv: Csv; names: string[]; axis: number; defaultTime?: string; skip: number };
type Candidate = { headerRow: number; delimiter: string; names: string[]; timeColumns: string[] };

export function validateCsv(csv: Csv | undefined, timeColumn?: string) {
  if (csv !== undefined && (!csv || !Number.isSafeInteger(csv.headerRow) || csv.headerRow < 1 ||
      !delimiters.includes(csv.delimiter) || Object.keys(csv).some(k => !["headerRow", "delimiter", "axis"].includes(k)) ||
      (csv.axis !== undefined && (csv.axis !== "row" || timeColumn !== undefined)))) {
    throw new SeriesError("request", "머리 줄 번호와 구분자를 확인하고 행 번호 축과 시간 열 중 하나만 지정하세요.");
  }
}

function header(line: string, delimiter: string) {
  const names = line.split(delimiter).map(name => name.trim().replace(/^"([^"]+)"$/, "$1").trim());
  if (names.length < 2 || names.some(name => !name || /["\0\uFFFD]/.test(name) ||
      !Number.isNaN(Number(name)) || /^nan$/i.test(name))) return;
  const reserved = new Set(names);
  if (reserved.size === names.length) return names;
  const occurrences = new Map<string, number>();
  return names.map(name => {
    const previous = occurrences.get(name);
    if (previous === undefined) {
      occurrences.set(name, 1);
      return name;
    }
    let number = previous + 1;
    while (reserved.has(`${name} (${number})`)) number++;
    occurrences.set(name, number);
    return `${name} (${number})`;
  });
}

// Walk backwards so even a long run of header-like text takes one pass per delimiter.
function candidates(lines: string[], delimiter: string, headerRow?: number) {
  const result: Candidate[] = [];
  let next: number[] = [];
  let increasing: boolean[] = [];
  let last: number[] = [];
  for (let i = lines.length - 1; i >= (headerRow ?? 1) - 1; i--) {
    const line = lines[i];
    if (!line.includes(delimiter)) break;
    if (next.length && (!headerRow || i + 1 === headerRow)) {
      const names = header(line, delimiter);
      if (names?.length === next.length) {
        const timeColumns = names.filter((_, j) => increasing[j] && next[j] < last[j]);
        result.push({ headerRow: i + 1, delimiter, names, timeColumns });
      }
    }
    // Quoted separators in text fields must not shift the numeric columns.
    const cells = line.includes('"') ? line.replace(/"(?:[^"]|"")*"/g, value =>
      value.slice(1, -1).replaceAll(delimiter, "\0")).split(delimiter) : line.split(delimiter);
    if (next.length && next.length !== cells.length) break;
    const values = cells.map(cell => cell.trim() ? Number(cell) : NaN);
    if (!next.length) last = values;
    increasing = values.map((v, j) => Number.isFinite(v) && (!next.length || (increasing[j] && v <= next[j])));
    next = values;
  }
  return result.reverse();
}

export function detect(file: string, size: number, timeColumn?: string, csv?: Csv, preview = false): Reading {
  const buffer = Buffer.allocUnsafe(Math.min(size, 2 ** 20));
  const fd = openSync(file, "r");
  let length: number;
  try { length = readSync(fd, buffer); } finally { closeSync(fd); }
  const end = length === size ? length : buffer.subarray(0, length).lastIndexOf(10) + 1;
  const lines = buffer.toString("utf8", 0, end).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const options = (csv ? [csv.delimiter] : delimiters).flatMap(d => candidates(lines, d, csv?.headerRow));
  const choices = options.flatMap(option => {
    const { names, timeColumns } = option;
    const elapsed = timeColumns.filter(n => /elapsed/i.test(n));
    const automatic = elapsed.length ? elapsed : timeColumns;
    const defaultTime = automatic.length === 1 ? automatic[0] : undefined;
    if (csv?.axis) return [{ option, axis: -1, defaultTime }];
    const selected = new Set(timeColumn === undefined ? automatic : [timeColumn]);
    return names.flatMap((name, axis) => selected.has(name) ? [{ option, axis, defaultTime }] : []);
  });
  if (preview || choices.length !== 1) {
    const details = { preview: lines.slice(0, 20).map((line, i) => ({ row: i + 1, text: line.replace(/\r$/, "") })), candidates: options };
    if (!options.length) {
      const location = csv ? `${csv.headerRow}행을 머리 줄로 지정했습니다. ` : "";
      throw new SeriesError("csv", location + "파일의 처음 1 MiB 안에 열 이름이 두 개 이상인 머리 줄과 같은 열 수의 표본 행을 넣으세요.", details);
    }
    if (timeColumn !== undefined && !choices.length) throw new SeriesError("column", "지정한 시간축 열이 없습니다.", details);
    throw new SeriesError("settings", "머리 줄과 구분자, 시간 열 또는 행 번호 축을 지정하세요.", details);
  }
  const { option: { headerRow, delimiter, names }, axis, defaultTime } = choices[0];
  let skip = 0;
  for (let i = 0; i < headerRow; i++) skip = buffer.indexOf(10, skip) + 1;
  return { names, axis, defaultTime, skip, csv: { headerRow, delimiter, ...(axis < 0 ? { axis: "row" } : {}) } };
}
