import "./data-table.css";
import { externalLinkUrl, openExternalLink } from "../link-opening.ts";
import { ArrowDown, ArrowUp, Filter } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useEffect, useState, useId, type ReactNode } from "react";
import { Popover as Primitive } from "@base-ui/react/popover";
import { Popover, PopoverContent } from "./ui/popover.tsx";
import { Button } from "./ui/button.tsx";
import { Tooltip, TooltipTrigger, TooltipContent } from "./ui/tooltip.tsx";
import { Input } from "./ui/input.tsx";
import { InPlaceStatus } from "../ui/primitives.tsx";
import { i18n } from "../i18n.ts";
import type { TableRow } from "./data-table-model.ts";
import {
  tableRows,
  type TableField,
  type TableFilter,
} from "./data-table-model.ts";

const empty = (v: unknown) => v === null || v === "" || v === undefined;
const fresh = (): TableFilter => ({
  mode: "contains",
  text: "",
  values: [],
  min: "",
  max: "",
  empty: false,
});
export function DataTable({
  rows,
  columns,
  fields = {},
  labels = {},
  title,
  label = (_c, v) => (v === null ? "—" : String(v)),
  loadedOnly = false,
  coverage,
  heading,
  tools, rowKey, selectedKey, onSelectRow,
}: {
  rows: TableRow[];
  columns: readonly string[];
  fields?: Record<string, TableField>;
  labels?: Record<string, string>;
  title: string;
  label?(column: string, value: TableRow[string]): string;
  loadedOnly?: boolean;
  coverage?: TableCoverage;
  heading?: ReactNode;
  tools?: ReactNode;
  rowKey?: string; selectedKey?: string | number; onSelectRow?(row: TableRow): void;
}) {
  useTranslation();
  const [sort, setSort] = useState<{ column: string; descending: boolean }>();
  const [filters, setFilters] = useState<Record<string, TableFilter>>({});
  const [page, setPage] = useState(0);
  const [invalidRange, setInvalidRange] = useState<string>();
  const rangeErrorId = useId();
  useEffect(() => {
    setSort(undefined);
    setFilters({});
    setPage(0);
    setInvalidRange(undefined);
  }, [rows, columns.join("\0")]);
  const types = Object.fromEntries(
    columns.map((c) => [
      c,
      fields[c] ?? {
        type:
          typeof rows.find((r) => !empty(r[c]))?.[c] === "number"
            ? "number"
            : typeof rows.find((r) => !empty(r[c]))?.[c] === "boolean"
              ? "boolean"
              : "string",
      },
    ]),
  ) as Record<string, TableField>;
  const shown = tableRows(rows, filters, sort, types, i18n.language),
    pages = Math.max(1, Math.ceil(shown.length / 50)),
    current = Math.min(page, pages - 1);
  return (
    <div className="data-table">
      <div className="view-controls data-table-toolbar">
        {heading}
        <TableRowCount shown={shown.length} loaded={rows.length} coverage={coverage} />
        {Object.keys(filters).length ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFilters({});
              setPage(0);
            }}
          >
            {i18n.t("Clear all filters")}
          </Button>
        ) : null}
        {tools}
      </div>
      {loadedOnly ? (
        <p>{i18n.t("Sorting and filters apply to loaded rows only.")}</p>
      ) : null}
      <div
        className="view-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={title}
      >
        <div className="data-table-content">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    data-numeric={types[c].type === "number" || undefined}
                    aria-sort={
                      sort?.column === c
                        ? sort.descending
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <div className="data-table-heading">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSort(
                            sort?.column !== c
                              ? { column: c, descending: false }
                              : !sort.descending
                                ? { column: c, descending: true }
                                : undefined,
                          );
                          setPage(0);
                        }}
                      >
                        {labels[c] ?? c}
                        {sort?.column === c ? (
                          sort.descending ? (
                            <ArrowDown aria-hidden="true" />
                          ) : (
                            <ArrowUp aria-hidden="true" />
                          )
                        ) : null}
                      </Button>
                      <ColumnFilter
                        key={c}
                        name={labels[c] ?? c}
                        field={types[c]}
                        rows={rows}
                        column={c}
                        value={filters[c]}
                        rangeErrorId={invalidRange === c ? rangeErrorId : undefined}
                        reportRangeError={invalid => setInvalidRange(previous => invalid ? c : previous === c ? undefined : previous)}
                        apply={(value) => {
                          setFilters((old) => {
                            const next = { ...old };
                            if (value) next[c] = value;
                            else delete next[c];
                            return next;
                          });
                          setPage(0);
                        }}
                      />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invalidRange ? <tr><td colSpan={columns.length}>
                <InPlaceStatus id={rangeErrorId} className="data-table-range-error" tone="error">{i18n.t("Check the range.")}</InPlaceStatus>
              </td></tr> : shown.slice(current * 50, current * 50 + 50).map((r, n) => (
                <tr key={rowKey && (typeof r[rowKey] === "string" || typeof r[rowKey] === "number") ? String(r[rowKey]) : n}
                  tabIndex={onSelectRow ? 0 : undefined} aria-selected={onSelectRow ? !!rowKey && selectedKey !== undefined && r[rowKey] === selectedKey : undefined}
                  onClick={onSelectRow ? event => { if (!(event.target as Element).closest("a,button,input,select,textarea")) onSelectRow(r); } : undefined}
                  onKeyDown={onSelectRow ? event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onSelectRow(r); } } : undefined}>
                  {columns.map((c) => {
                    const target = fields[c]?.linkField;
                    const value = target ? r[target] : undefined;
                    const href = typeof value === "string" && typeof r[c] === "string" && r[c] !== "" ? externalLinkUrl(value) : undefined;
                    return <td key={c} data-numeric={types[c].type === "number" || undefined}>{href ? <a className="view-cell-link" href={href} target="_blank" rel="noopener" onClick={event => { event.preventDefault(); openExternalLink(href); }}>{label(c, r[c])}</a> : label(c, r[c])}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {!invalidRange && !shown.length ? <InPlaceStatus>{i18n.t("No matching rows.")}</InPlaceStatus> : null}
        </div>
      </div>
      {pages > 1 ? (
        <div className="view-controls">
          <Button
            size="sm"
            variant="outline"
            disabled={!current}
            onClick={() => setPage(current - 1)}
          >
            {i18n.t("Previous")}
          </Button>
          <span>
            {current + 1} / {pages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={current === pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {i18n.t("Next")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
function ColumnFilter({
  name,
  field,
  rows,
  column,
  value,
  rangeErrorId,
  reportRangeError,
  apply,
}: {
  name: string;
  field: TableField;
  rows: TableRow[];
  column: string;
  value?: TableFilter;
  rangeErrorId?: string;
  reportRangeError(invalid: boolean): void;
  apply(value?: TableFilter): void;
}) {
  const [open, setOpen] = useState(false),
    [draft, setDraft] = useState<TableFilter>(fresh),
    [search, setSearch] = useState("");
  const [emptyEdited, setEmptyEdited] = useState(false);
  const rangeField = field.type === "number" || field.date;
  const values = [
    ...new Set(rows.map((r) => r[column]).filter((v) => !empty(v))),
  ];
  const change = (patch: Partial<TableFilter>) => {
    if (rangeErrorId && ("min" in patch || "max" in patch || "mode" in patch)) reportRangeError(false);
    setDraft((old) => ({ ...old, ...patch }));
  };
  const close = () => { reportRangeError(false); setOpen(false); };
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (!v) close();
        else {
          setOpen(true);
          setDraft(value ?? { ...fresh(), mode: field.type === "string" && !field.date ? "values" : "contains", values, empty: field.type === "string" && !field.date });
          // Saved filters retain their explicit selection when reopened.
          setEmptyEdited(!!value);
          setSearch("");
        }
      }}
    >
      <Primitive.Trigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={i18n.t("Filter {{column}}", { column: name })}
            aria-pressed={!!value}
          />
        }
      >
        <Filter aria-hidden="true" fill={value ? "currentColor" : "none"} />
      </Primitive.Trigger>
      <PopoverContent side={rangeField ? "top" : "bottom"} align={rangeField ? "start" : "center"}>
        <form
          className="data-table-filter grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const convert = (v: string) =>
              field.date ? Date.parse(v) : Number(v);
            if (draft.mode === "contains" && (
              (draft.min && !Number.isFinite(convert(draft.min))) ||
              (draft.max && !Number.isFinite(convert(draft.max))) ||
              (draft.min &&
                draft.max &&
                convert(draft.min) > convert(draft.max))
            )) {
              reportRangeError(true);
              return;
            }
            const allValues = values.every(v => draft.values.includes(v));
            const unrestricted = draft.mode === "values" ? allValues && draft.empty : draft.mode === "contains" && (rangeField ? !draft.min && !draft.max : !draft.text);
            apply(unrestricted ? undefined : draft);
            close();
          }}
        >
          <strong>{name}</strong>
          <label className="flex items-center gap-2">
            {i18n.t("Condition")}
            <select
              className="form-select"
              value={draft.mode}
              onChange={(e) => change({ mode: e.target.value, ...(!emptyEdited ? { empty: e.target.value === "values" } : {}) })}
            >
              <option value="contains">
                {i18n.t(
                  field.type === "string" && !field.date
                    ? "Contains text"
                    : "Values",
                )}
              </option>
              {field.type === "string" && !field.date ? (
                <option value="values">{i18n.t("Select values")}</option>
              ) : null}
              <option value="empty">{i18n.t("Empty values only")}</option>
            </select>
          </label>
          {draft.mode === "empty" ? null : draft.mode === "values" ? (
            <>
              <Input
                aria-label={i18n.t("Search values")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="data-table-values">
                {values
                  .filter((v) =>
                    String(v)
                      .toLocaleLowerCase(i18n.language)
                      .includes(search.toLocaleLowerCase(i18n.language)),
                  )
                  .map((v) => (
                    <label key={JSON.stringify(v)}>
                      <input
                        type="checkbox"
                        checked={draft.values.includes(v)}
                        onChange={(e) =>
                          change({
                            values: e.target.checked
                              ? [...draft.values, v]
                              : draft.values.filter((x) => x !== v),
                          })
                        }
                      />
                      {String(v)}
                    </label>
                  ))}
              </div>
            </>
          ) : rangeField ? (
            <>
              {(["min", "max"] as const).map((key) => (
                <label key={key} className="grid gap-1">
                  {i18n.t(key === "min" ? "Minimum" : "Maximum")}
                  <Input
                    type={field.date ? "datetime-local" : "number"}
                    step="any"
                    aria-invalid={!!rangeErrorId}
                    aria-describedby={rangeErrorId}
                    value={draft[key]}
                    onChange={(e) => change({ [key]: e.target.value })}
                  />
                </label>
              ))}
            </>
          ) : field.type === "boolean" ? (
            <label className="flex items-center gap-2">
              {i18n.t("Values")}
              <select
                className="form-select"
                value={draft.text}
                onChange={(e) => change({ text: e.target.value })}
              >
                <option value="">{i18n.t("Any")}</option>
                <option value="true">{i18n.t("Yes")}</option>
                <option value="false">{i18n.t("No")}</option>
              </select>
            </label>
          ) : (
            <Input
              aria-label={i18n.t("Contains text")}
              value={draft.text}
              onChange={(e) => change({ text: e.target.value })}
            />
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.empty}
              onChange={(e) => { setEmptyEdited(true); change({ empty: e.target.checked }); }}
            />
            {i18n.t("Include empty values")}
          </label>
          <div className="view-controls flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm">
              {i18n.t("Apply")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={close}
            >
              {i18n.t("Cancel")}
            </Button>
            {value ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  apply();
                  close();
                }}
              >
                {i18n.t("Clear")}
              </Button>
            ) : null}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

type TableCoverage = { truncated: boolean; total?: number };
/** Keep local filtering counts and source coverage on one accessible status line. */
function TableRowCount({ shown, loaded, coverage }: { shown: number; loaded: number; coverage?: TableCoverage }) {
  return <span role="status">{shown} / {loaded}{coverage?.truncated ? <> · <Tooltip>
    <TooltipTrigger render={<span tabIndex={0} className="rounded-sm focus-visible:outline-2 focus-visible:outline-ring" />}>
      {coverage.total === undefined ? i18n.t("Partial results") : i18n.t("Total: {{total}}", { total: coverage.total.toLocaleString(i18n.language) })}
    </TooltipTrigger><TooltipContent>{i18n.t("The source returned only part of the matching data. Sorting and filters use returned rows.")}</TooltipContent>
  </Tooltip></> : null}</span>;
}
