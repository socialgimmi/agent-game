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
}

/** Table with click-to-sort headers (click again to reverse). */
export function SortableTable<T>({ rows, columns, rowKey, defaultSort, rowClass, testId }: Props<T>) {
  const [sort, setSort] = useState(defaultSort ?? null);
  const col = sort ? columns.find((c) => c.key === sort.key) : undefined;
  const sorted = col?.sort
    ? [...rows].sort((a, b) => {
        const va = col.sort!(a);
        const vb = col.sort!(b);
        const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return sort!.desc ? -cmp : cmp;
      })
    : rows;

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
          {sorted.map((r) => (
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
