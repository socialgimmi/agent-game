import { useState, type ReactNode } from 'react';

export interface Column<T> {
  key: string;
  label: string;
  title?: string;
  /** Value used for sorting; omit for unsortable columns. */
  sort?: (row: T) => number | string;
  render: (row: T) => ReactNode;
  numeric?: boolean;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  defaultSort?: { key: string; desc: boolean };
  rowClass?: (row: T) => string | undefined;
  testId?: string;
  /** Shows only the first rows, after sorting all of them. */
  maxRows?: number;
}

/** Table with click-to-sort headers (click again to reverse). */
export function SortableTable<T>({ rows, columns, rowKey, defaultSort, rowClass, testId, maxRows }: Props<T>) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
  const sorted = col?.sort
    ? rows
        .map((row) => ({ row, v: col.sort!(row) }))
        .sort((a, b) => {
          const cmp = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v));
          return sort!.desc ? -cmp : cmp;
        })
        .map((x) => x.row)
    : rows;
  const shown = maxRows === undefined ? sorted : sorted.slice(0, maxRows);

  const onHeader = (c: Column<T>) => {
    if (!c.sort) return;
    setSort((s) => (s?.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: true }));
  };

  return (
    <div className="table-wrap">
      <table data-testid={testId}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                title={c.title}
                className={`${c.numeric ? 'num' : ''} ${c.sort ? 'sortable' : ''}`}
                onClick={() => onHeader(c)}
                aria-sort={sort?.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}
              >
                {c.label}
                {sort?.key === c.key ? (sort.desc ? ' ▾' : ' ▴') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={rowKey(r)} className={rowClass?.(r)}>
              {columns.map((c) => (
                <td key={c.key} className={c.numeric ? 'num' : undefined}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
