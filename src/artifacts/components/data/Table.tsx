import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { MarkdownBody } from '../../../ag-ui/components/MarkdownBody.js';
import { withAlpha } from '../../color-utils.js';
import { isDisplayWidget, type AgUiWidgetRegistry } from '../../widget-registry.js';
import type { ChartProps } from '../charts/BarChart.js';

type ColumnType = 'text' | 'number' | 'date' | 'link' | 'status' | 'progress';
type Align = 'start' | 'center' | 'end';
type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

interface TableColumn {
  label: string;
  type: ColumnType;
  align: Align;
  sortable: boolean;
}

interface TableAction {
  id: string;
  label: string;
  tone: 'primary' | 'neutral' | 'danger';
}

interface TableRow {
  /** Position in the agent's list: the row's id when it has none, and a stable React key. */
  index: number;
  id: string;
  cells: unknown[];
  group?: string;
  detail?: unknown;
  actions: TableAction[];
}

const COLUMN_TYPES: ColumnType[] = ['text', 'number', 'date', 'link', 'status', 'progress'];
const TONE_COLOR: Record<Tone, string> = {
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#3b82f6',
  neutral: '#64748b',
};
const EMOJI_TONE: [string, Tone][] = [
  ['🔴', 'danger'],
  ['🟡', 'warning'],
  ['🟢', 'success'],
  ['⚪', 'neutral'],
];
const BORDER = 'var(--ag-outline-variant, #e2e8f0)';

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asColumns(raw: unknown): TableColumn[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => {
    const col: Record<string, unknown> = isRecord(c) ? c : { label: c };
    const type = COLUMN_TYPES.includes(col['type'] as ColumnType) ? (col['type'] as ColumnType) : 'text';
    const align = col['align'] === 'start' || col['align'] === 'center' || col['align'] === 'end' ? col['align'] : type === 'number' ? 'end' : 'start';
    return { label: col['label'] != null ? String(col['label']) : '', type, align, sortable: col['sortable'] !== false };
  });
}

function asActions(raw: unknown): TableAction[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((a) => {
    const id = a['id'] != null ? String(a['id']) : String(a['label'] ?? '');
    const tone = a['tone'] === 'primary' || a['tone'] === 'danger' ? a['tone'] : 'neutral';
    return { id, label: a['label'] != null ? String(a['label']) : id, tone };
  });
}

function asRows(raw: unknown): TableRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r, index) => {
    const row = isRecord(r) ? r : Array.isArray(r) ? { cells: r } : {};
    return {
      index,
      id: row['id'] != null ? String(row['id']) : String(index),
      cells: Array.isArray(row['cells']) ? row['cells'] : [],
      group: row['group'] != null && row['group'] !== '' ? String(row['group']) : undefined,
      detail: row['detail'],
      actions: asActions(row['actions']),
    };
  });
}

/**
 * Whether a Table's props hold an action (on the table or on any row): such a table asks the
 * person something, one without any only shows. The registry's `asksWhen` for `Table`.
 */
export function tableAsks(props: Record<string, unknown>): boolean {
  if (Array.isArray(props['actions']) && props['actions'].length > 0) return true;
  const rows = props['rows'];
  return Array.isArray(rows) && rows.some((r) => isRecord(r) && Array.isArray(r['actions']) && r['actions'].length > 0);
}

// ── Cell values ───────────────────────────────────────────────────────────────

type Cell =
  | { kind: 'text'; text: string; muted?: boolean }
  | { kind: 'number'; value: number }
  | { kind: 'date'; time: number; text: string }
  | { kind: 'status'; label: string; tone: Tone }
  | { kind: 'link'; label: string; href: string }
  | { kind: 'progress'; value: number }
  | { kind: 'widget'; type: string; props: Record<string, unknown> };

function toneOf(v: unknown): Tone {
  return v === 'success' || v === 'warning' || v === 'danger' || v === 'info' ? v : 'neutral';
}

function looksLikeUrl(s: string): boolean {
  return /^(https?:\/\/|mailto:|\/)/i.test(s.trim());
}

function plain(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (isRecord(v) && v['label'] != null) return String(v['label']);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function parseCell(raw: unknown, type: ColumnType): Cell {
  if (isRecord(raw)) {
    const widget = raw['widget'];
    if (isRecord(widget) && typeof widget['type'] === 'string') {
      return { kind: 'widget', type: widget['type'], props: isRecord(widget['props']) ? widget['props'] : {} };
    }
    if (raw['label'] != null && typeof raw['href'] === 'string') return { kind: 'link', label: String(raw['label']), href: raw['href'] };
    if (raw['label'] != null && (raw['tone'] != null || type === 'status')) return { kind: 'status', label: String(raw['label']), tone: toneOf(raw['tone']) };
    return { kind: 'text', text: plain(raw) };
  }
  switch (type) {
    case 'number': {
      const n = toNumber(raw);
      return n != null ? { kind: 'number', value: n } : { kind: 'text', text: plain(raw) };
    }
    case 'progress': {
      const n = toNumber(raw);
      return n != null ? { kind: 'progress', value: Math.max(0, Math.min(100, n)) } : { kind: 'text', text: plain(raw) };
    }
    case 'date': {
      const text = plain(raw);
      const time = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw).getTime() : NaN;
      if (!Number.isFinite(time)) return { kind: 'text', text };
      return { kind: 'date', time, text: new Date(time).toLocaleDateString(undefined, { dateStyle: 'short' } as Intl.DateTimeFormatOptions) };
    }
    case 'link': {
      const text = plain(raw);
      return typeof raw === 'string' && looksLikeUrl(raw) ? { kind: 'link', label: text, href: raw.trim() } : { kind: 'text', text };
    }
    case 'status': {
      if (raw == null || raw === '') return { kind: 'text', text: '' };
      const text = plain(raw).trim();
      for (const [mark, tone] of EMOJI_TONE) {
        if (text.startsWith(mark)) return { kind: 'status', label: text.slice(mark.length).trim(), tone };
      }
      return { kind: 'status', label: text, tone: 'neutral' };
    }
    default:
      return { kind: 'text', text: plain(raw) };
  }
}

function sortKey(cell: Cell): number | string {
  switch (cell.kind) {
    case 'number':
    case 'progress':
      return cell.value;
    case 'date':
      return cell.time;
    case 'status':
    case 'link':
      return cell.label;
    case 'widget':
      return cell.type;
    default:
      return cell.text;
  }
}

function compareKeys(a: number | string, b: number | string): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  // Empty values go last, whichever direction.
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

// ── Rendering ─────────────────────────────────────────────────────────────────

function CellView({ cell, registry }: { cell: Cell; registry?: AgUiWidgetRegistry }) {
  switch (cell.kind) {
    case 'number':
      return <>{cell.value.toLocaleString()}</>;
    case 'date':
      return <>{cell.text}</>;
    case 'status': {
      const color = TONE_COLOR[cell.tone];
      return (
        <span
          data-tone={cell.tone}
          style={{
            display: 'inline-block',
            padding: '1px 8px',
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 500,
            color,
            background: withAlpha(color, 0.12),
            whiteSpace: 'nowrap',
          }}
        >
          {cell.label}
        </span>
      );
    }
    case 'link':
      return (
        <a href={cell.href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: 'var(--ag-primary, #2563eb)' }}>
          {cell.label}
        </a>
      );
    case 'progress':
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 90 }}>
          <span
            role="progressbar"
            aria-valuenow={cell.value}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--ag-surface-container-highest, #e2e8f0)', overflow: 'hidden' }}
          >
            <span style={{ display: 'block', height: '100%', width: `${cell.value}%`, background: 'var(--ag-primary, #2563eb)' }} />
          </span>
          <span style={{ fontSize: 11, opacity: 0.6, minWidth: 28, textAlign: 'end' }}>{Math.round(cell.value)}%</span>
        </span>
      );
    case 'widget':
      return <NestedWidget type={cell.type} props={cell.props} registry={registry} />;
    default:
      return <span style={cell.muted ? { opacity: 0.55 } : undefined}>{cell.text}</span>;
  }
}

/** A display widget inside the table; an unknown or asking one shows its type name, muted. */
function NestedWidget({ type, props, registry }: { type: string; props: Record<string, unknown>; registry?: AgUiWidgetRegistry }) {
  const builder = registry?.[type];
  if (builder && isDisplayWidget(builder, props)) return <>{builder(props)}</>;
  return <span style={{ opacity: 0.55 }}>{type}</span>;
}

function DetailView({ detail, registry }: { detail: unknown; registry?: AgUiWidgetRegistry }) {
  if (typeof detail === 'string') return <MarkdownBody data={detail} />;
  if (isRecord(detail)) {
    if (typeof detail['text'] === 'string') return <MarkdownBody data={detail['text']} />;
    const widget = detail['widget'];
    if (isRecord(widget) && typeof widget['type'] === 'string') {
      return <NestedWidget type={widget['type']} props={isRecord(widget['props']) ? widget['props'] : {}} registry={registry} />;
    }
  }
  return <span style={{ whiteSpace: 'pre-wrap' }}>{plain(detail)}</span>;
}

function buttonStyle(tone: TableAction['tone'], disabled: boolean): CSSProperties {
  // Small buttons inside the rows: they should not weigh more than the cells.
  const base: CSSProperties = {
    height: 24,
    padding: '0 8px',
    borderRadius: 6,
    fontSize: 11.5,
    fontWeight: 500,
    lineHeight: '22px',
    cursor: disabled ? 'default' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    whiteSpace: 'nowrap',
  };
  if (tone === 'primary') return { ...base, border: '1px solid transparent', background: 'var(--ag-on-surface, #0f172a)', color: 'var(--ag-surface, #ffffff)' };
  if (tone === 'danger') return { ...base, border: `1px solid ${withAlpha(TONE_COLOR.danger, 0.5)}`, background: 'none', color: TONE_COLOR.danger };
  return { ...base, border: `1px solid ${BORDER}`, background: 'none', color: 'inherit' };
}

function textAlign(align: Align): CSSProperties['textAlign'] {
  return align === 'end' ? 'right' : align === 'center' ? 'center' : 'left';
}

export interface TableComponentProps extends ChartProps {
  /** Resolves a nested `{ widget: { type, props } }` (in a cell or a detail); only display widgets are drawn. */
  registry?: AgUiWidgetRegistry;
}

/**
 * Data table — the standard `Table` widget (same props as the Flutter SDK and the server schema).
 *
 * Agent props: `{ title, caption?, columns: [{ label, type?, align?, sortable? }],
 * rows: [{ id?, cells, group?, detail?, actions? }], actions?, emptyText? }`.
 *
 * Without any action it only shows. With actions (on the table, repeated on every row, or
 * on a row), a click answers through `props.__onSubmit` with
 * `{"action": id, "row": rowId, "label": label}` as JSON, after which the table is read-only.
 */
export function Table({ props, registry }: TableComponentProps) {
  const title = typeof props['title'] === 'string' ? props['title'] : '';
  const caption = str(props['caption']);
  const emptyText = str(props['emptyText']) ?? 'No rows';
  const columns = useMemo(() => asColumns(props['columns']), [props]);
  const rows = useMemo(() => asRows(props['rows']), [props]);
  const tableActions = useMemo(() => asActions(props['actions']), [props]);
  const onSubmit = typeof props['__onSubmit'] === 'function' ? (props['__onSubmit'] as (response: string) => void) : undefined;

  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | undefined>(undefined);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [answer, setAnswer] = useState<{ row: number; action: string } | undefined>(undefined);

  const hasDetail = rows.some((r) => r.detail != null);
  const hasActions = tableActions.length > 0 || rows.some((r) => r.actions.length > 0);
  const readOnly = answer != null || !onSubmit;

  // Groups in order of first appearance (rows without a group form one unnamed group), each sorted on its own.
  const groups = useMemo(() => {
    const byName = new Map<string, { name?: string; rows: { row: TableRow; cells: Cell[] }[] }>();
    for (const row of rows) {
      const key = row.group == null ? '\u0000' : `g:${row.group}`;
      let g = byName.get(key);
      if (!g) byName.set(key, (g = { name: row.group, rows: [] }));
      g.rows.push({ row, cells: columns.map((c, i) => parseCell(row.cells[i], c.type)) });
    }
    const list = [...byName.values()];
    if (sort) {
      for (const g of list) {
        g.rows.sort((a, b) => {
          const ka = sortKey(a.cells[sort.col]!);
          const kb = sortKey(b.cells[sort.col]!);
          // Empty cells stay last in either direction.
          if (ka === '' && kb !== '') return 1;
          if (kb === '' && ka !== '') return -1;
          return compareKeys(ka, kb) * sort.dir || a.row.index - b.row.index;
        });
      }
    }
    return list;
  }, [rows, columns, sort]);

  function toggleSort(col: number) {
    if (!columns[col]?.sortable) return;
    setSort((s) => (s?.col === col ? { col, dir: s.dir === 1 ? -1 : 1 } : { col, dir: 1 }));
  }

  function toggleDetail(index: number) {
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function act(row: TableRow, action: TableAction) {
    if (readOnly || !onSubmit) return;
    setAnswer({ row: row.index, action: action.id });
    onSubmit(JSON.stringify({ action: action.id, row: row.id, label: action.label }));
  }

  const colCount = columns.length + (hasDetail ? 1 : 0) + (hasActions ? 1 : 0);
  const cellPad: CSSProperties = { padding: '10px 12px', borderBottom: `1px solid ${BORDER}`, verticalAlign: 'middle' };
  const headBg = 'var(--ag-surface, #ffffff)';
  const muted = 'var(--ag-on-surface-variant, #64748b)';
  const summary = [rows.length === 0 ? null : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`, caption].filter(Boolean).join(' · ');

  return (
    // No card around it: a title line, then the table in one thin frame.
    <div className="ag-artifact ag-table" data-artifact-type="Table" style={{ padding: '4px 0' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 14.5, fontWeight: 600 }}>{title}</span>
        {summary && <span style={{ fontSize: 12, color: muted }}>{summary}</span>}
      </div>
      <div style={{ overflow: 'auto', maxHeight: 420, border: `1px solid ${BORDER}`, borderRadius: 12 }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
          <thead>
            <tr>
              {hasDetail && <th aria-label="Details" style={{ ...cellPad, position: 'sticky', top: 0, zIndex: 1, background: headBg, width: 18, padding: '6px 0 6px 10px' }} />}
              {columns.map((c, i) => {
                const active = sort?.col === i;
                return (
                  <th
                    key={i}
                    scope="col"
                    aria-sort={active ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}
                    onClick={c.sortable ? () => toggleSort(i) : undefined}
                    style={{
                      ...cellPad,
                      position: 'sticky',
                      top: 0,
                      zIndex: 1,
                      background: headBg,
                      textAlign: textAlign(c.align),
                      fontWeight: 500,
                      fontSize: 12,
                      color: muted,
                      whiteSpace: 'nowrap',
                      cursor: c.sortable ? 'pointer' : 'default',
                      userSelect: 'none',
                    }}
                  >
                    {c.label}
                    {c.sortable && (
                      <span aria-hidden style={{ marginLeft: 4, opacity: active ? 0.8 : 0.25, fontSize: 10 }}>
                        {active && sort!.dir === -1 ? '▼' : '▲'}
                      </span>
                    )}
                  </th>
                );
              })}
              {hasActions && <th aria-label="Actions" style={{ ...cellPad, position: 'sticky', top: 0, right: 0, zIndex: 2, background: headBg }} />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={Math.max(colCount, 1)} style={{ padding: '16px 10px', textAlign: 'center', opacity: 0.55 }}>
                  {emptyText}
                </td>
              </tr>
            )}
            {groups.map((g, gi) => (
              <Fragment key={gi}>
                {g.name != null && (
                  <tr data-group={g.name}>
                    <td colSpan={colCount} style={{ padding: '14px 12px 4px', fontSize: 12, fontWeight: 600, color: muted, borderBottom: `1px solid ${BORDER}` }}>
                      {g.name}
                      <span style={{ fontWeight: 400, opacity: 0.7 }}> · {g.rows.length}</span>
                    </td>
                  </tr>
                )}
                {g.rows.map(({ row, cells }) => {
                  const expandable = row.detail != null;
                  const isOpen = open.has(row.index);
                  const bg: string | undefined = undefined;
                  const actions = [...tableActions, ...row.actions];
                  const nodes: ReactNode[] = [
                    <tr
                      key={`r${row.index}`}
                      data-row={row.id}
                      aria-expanded={expandable ? isOpen : undefined}
                      onClick={expandable ? () => toggleDetail(row.index) : undefined}
                      style={{ background: bg, cursor: expandable ? 'pointer' : undefined }}
                    >
                      {hasDetail && (
                        <td style={{ ...cellPad, padding: '6px 0 6px 10px', width: 18, opacity: 0.55 }}>
                          {expandable && (
                            <span aria-hidden style={{ display: 'inline-block', transition: 'transform .15s', transform: isOpen ? 'rotate(90deg)' : undefined }}>
                              ›
                            </span>
                          )}
                        </td>
                      )}
                      {cells.map((cell, ci) => (
                        <td key={ci} style={{ ...cellPad, textAlign: textAlign(columns[ci]!.align), whiteSpace: cell.kind === 'widget' ? undefined : 'nowrap' }}>
                          <CellView cell={cell} registry={registry} />
                        </td>
                      ))}
                      {hasActions && (
                        // Kept at the right edge while the cells scroll sideways: in a narrow chat the buttons stay in sight.
                        <td style={{ ...cellPad, textAlign: 'right', whiteSpace: 'nowrap', position: 'sticky', right: 0, background: bg ?? 'var(--ag-surface, #fff)' }}>
                          <span style={{ display: 'inline-flex', gap: 4 }}>
                            {actions.map((a, ai) => {
                              const chosen = answer?.row === row.index && answer.action === a.id;
                              return (
                                <button
                                  key={ai}
                                  type="button"
                                  disabled={readOnly}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    act(row, a);
                                  }}
                                  style={{ ...buttonStyle(a.tone, readOnly && !chosen), fontWeight: chosen ? 600 : undefined }}
                                >
                                  {chosen ? `✓ ${a.label}` : a.label}
                                </button>
                              );
                            })}
                          </span>
                        </td>
                      )}
                    </tr>,
                  ];
                  if (expandable && isOpen) {
                    nodes.push(
                      <tr key={`d${row.index}`} data-detail={row.id} style={{ background: bg }}>
                        <td colSpan={colCount} style={{ ...cellPad, padding: '8px 12px 10px 28px', whiteSpace: 'normal' }}>
                          <DetailView detail={row.detail} registry={registry} />
                        </td>
                      </tr>,
                    );
                  }
                  return nodes;
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
