import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Table, tableAsks } from '../src/artifacts/components/data/Table.js';
import { buildArtifactsRegistry } from '../src/artifacts/registry.js';
import { isDisplayWidget } from '../src/artifacts/widget-registry.js';
import { ChatMessageBubble } from '../src/chat/components/ChatMessageBubble.js';
import type { ChatMessage } from '../src/chat/chat-models.js';

const columns = [
  { label: 'Name' },
  { label: 'Amount', type: 'number' },
  { label: 'State', type: 'status' },
  { label: 'Link', type: 'link' },
  { label: 'Done', type: 'progress' },
];

function bodyRows(container: HTMLElement): string[] {
  return [...container.querySelectorAll('tr[data-row]')].map((tr) => tr.getAttribute('data-row')!);
}

describe('Table widget', () => {
  it('renders title, caption, headers, rows and each cell type', () => {
    const { container } = render(
      <Table
        props={{
          title: 'Invoices',
          caption: 'This month',
          columns,
          rows: [
            { id: 'a', cells: ['Acme', 1234567, { label: 'Paid', tone: 'success' }, 'https://acme.test/inv', 40] },
            { id: 'b', cells: ['Globex', 12, 'Late', { label: 'Open', href: 'https://globex.test' }, 100] },
            { id: 'c', cells: ['Initech', 'n/a', '🔴 Blocked'] },
            { id: 'd', cells: 'not an array' },
          ],
        }}
      />,
    );
    expect(screen.getByText('Invoices')).toBeInTheDocument();
    expect(screen.getByText('This month')).toBeInTheDocument();
    for (const c of columns) expect(screen.getByRole('columnheader', { name: new RegExp(c.label) })).toBeInTheDocument();
    expect(container.querySelector('tr[data-row="a"]')!.children[1]!.textContent).toBe((1234567).toLocaleString());
    expect(screen.getByText('Paid').getAttribute('data-tone')).toBe('success');
    expect(screen.getByText('Late').getAttribute('data-tone')).toBe('neutral');
    expect(screen.getByText('Blocked').getAttribute('data-tone')).toBe('danger');
    expect(screen.getByText('https://acme.test/inv').closest('a')!.getAttribute('href')).toBe('https://acme.test/inv');
    expect(screen.getByText('Open').closest('a')!.getAttribute('href')).toBe('https://globex.test');
    expect(screen.getAllByRole('progressbar').map((p) => p.getAttribute('aria-valuenow'))).toEqual(['40', '100']);
    expect(screen.getByText('n/a')).toBeInTheDocument();
    expect(bodyRows(container)).toEqual(['a', 'b', 'c', 'd']);
    expect(screen.getByText('4 rows')).toBeInTheDocument();
  });

  it('shows the empty text when there is no row', () => {
    render(<Table props={{ title: 'T', columns, rows: [] }} />);
    expect(screen.getByText('No rows')).toBeInTheDocument();
    render(<Table props={{ title: 'T', columns, emptyText: 'Nothing due' }} />);
    expect(screen.getByText('Nothing due')).toBeInTheDocument();
  });

  it('sorts a column, and reverses the order on the second click', () => {
    const { container } = render(
      <Table
        props={{
          title: 'T',
          columns: [{ label: 'Name' }, { label: 'Amount', type: 'number' }],
          rows: [
            { id: 'x', cells: ['x', 100] },
            { id: 'y', cells: ['y', 9] },
            { id: 'z', cells: ['z', 20] },
          ],
        }}
      />,
    );
    const header = screen.getByRole('columnheader', { name: /Amount/ });
    fireEvent.click(header);
    expect(bodyRows(container)).toEqual(['y', 'z', 'x']);
    fireEvent.click(header);
    expect(bodyRows(container)).toEqual(['x', 'z', 'y']);
  });

  it('shows group headers with their count, and sorts within each group', () => {
    const { container } = render(
      <Table
        props={{
          title: 'T',
          columns: [{ label: 'Name' }],
          rows: [
            { id: 'b1', cells: ['b'], group: 'Beta' },
            { id: 'a1', cells: ['z'], group: 'Alpha' },
            { id: 'b2', cells: ['a'], group: 'Beta' },
          ],
        }}
      />,
    );
    const groups = [...container.querySelectorAll('tr[data-group]')];
    expect(groups.map((g) => g.getAttribute('data-group'))).toEqual(['Beta', 'Alpha']);
    expect(within(groups[0] as HTMLElement).getByText('(2)')).toBeInTheDocument();
    expect(bodyRows(container)).toEqual(['b1', 'b2', 'a1']);
    fireEvent.click(screen.getByRole('columnheader', { name: /Name/ }));
    expect(bodyRows(container)).toEqual(['b2', 'b1', 'a1']);
  });

  it('opens and closes a row detail on click', () => {
    const { container } = render(
      <Table
        props={{
          title: 'T',
          columns: [{ label: 'Name' }],
          rows: [
            { id: 'r', cells: ['Row'], detail: { text: 'Some **detail**' } },
            { id: 'w', cells: ['Widget'], detail: { widget: { type: 'KeyValue', props: { items: [{ key: 'K', value: 'V' }] } } } },
          ],
        }}
        registry={buildArtifactsRegistry()}
      />,
    );
    expect(screen.queryByText('detail')).toBeNull();
    fireEvent.click(screen.getByText('Row'));
    expect(screen.getByText('detail').tagName).toBe('STRONG');
    fireEvent.click(screen.getByText('Widget'));
    expect(screen.getByText('K')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Row'));
    expect(screen.queryByText('detail')).toBeNull();
    expect(container.querySelectorAll('tr[data-detail]')).toHaveLength(1);
  });

  it('draws a nested display widget in a cell, and only the type name of an asking or unknown one', () => {
    render(
      <Table
        props={{
          title: 'T',
          columns: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
          rows: [
            {
              cells: [
                { widget: { type: 'MetricCard', props: { title: 'M', value: '42' } } },
                { widget: { type: 'ChoiceCard', props: { options: [] } } },
                { widget: { type: 'Nope', props: {} } },
              ],
            },
          ],
        }}
        registry={buildArtifactsRegistry()}
      />,
    );
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('ChoiceCard')).toBeInTheDocument();
    expect(screen.getByText('Nope')).toBeInTheDocument();
  });

  it('answers an action with its id, row and label, then goes read-only', () => {
    const onSubmit = vi.fn();
    render(
      <Table
        props={{
          title: 'T',
          columns: [{ label: 'Name' }],
          actions: [{ id: 'approve', label: 'Approve', tone: 'primary' }],
          rows: [
            { id: 'r1', cells: ['One'], actions: [{ id: 'reject', label: 'Reject', tone: 'danger' }] },
            { id: 'r2', cells: ['Two'] },
          ],
          __onSubmit: onSubmit,
        }}
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(JSON.parse(onSubmit.mock.calls[0]![0] as string)).toEqual({ action: 'reject', row: 'r1', label: 'Reject' });
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' })[1]!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('Table display rule', () => {
  const registry = buildArtifactsRegistry();
  const plain = { title: 'T', columns: [{ label: 'A' }], rows: [{ cells: ['x'] }] };
  const tableActions = { ...plain, actions: [{ id: 'go', label: 'Go' }] };
  const rowActions = { ...plain, rows: [{ cells: ['x'], actions: [{ id: 'go', label: 'Go' }] }] };

  it('is display without actions, and asks with actions on the table or a row', () => {
    expect(tableAsks(plain)).toBe(false);
    expect(tableAsks({ ...plain, actions: [] })).toBe(false);
    expect(isDisplayWidget(registry['Table'], plain)).toBe(true);
    expect(isDisplayWidget(registry['Table'], tableActions)).toBe(false);
    expect(isDisplayWidget(registry['Table'], rowActions)).toBe(false);
    // Every other widget keeps its rule whatever the props.
    expect(isDisplayWidget(registry['KeyValue'], tableActions)).toBe(true);
    expect(isDisplayWidget(registry['ChoiceCard'], plain)).toBe(false);
  });

  it('is dimmed in the chat once answered only when it carries actions', () => {
    const message = (widgetProps: Record<string, unknown>): ChatMessage =>
      ({ id: 'm', role: 'assistant', text: '', timestamp: new Date(), metadata: { widgetType: 'Table', widgetProps } }) as unknown as ChatMessage;
    const { container, rerender } = render(<ChatMessageBubble message={message(plain)} widgetRegistry={registry} enabled={false} />);
    expect((container.querySelector('.ag-chat-widget-block') as HTMLElement).style.opacity).toBe('');
    rerender(<ChatMessageBubble message={message(rowActions)} widgetRegistry={registry} enabled={false} />);
    expect((container.querySelector('.ag-chat-widget-block') as HTMLElement).style.opacity).toBe('0.55');
  });
});
