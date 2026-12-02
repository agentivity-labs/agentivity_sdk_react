import type { ReactNode } from 'react';

/**
 * Builds a React node from a props map — the generative-UI equivalent of the
 * Flutter SDK's `AgUiComponentBuilder`.
 *
 * A builder left as a plain function is taken for a widget that asks the person
 * something (a choice, a form): it can be answered while its question is open,
 * then renders dimmed and inert. Wrap a widget that only shows something in
 * {@link displayWidget} so that it never does.
 */
export type AgUiComponentBuilder = ((props: Record<string, unknown>) => ReactNode) & {
  /** `false` marks a display-only widget. See {@link displayWidget}. */
  interactive?: boolean;
  /**
   * For a display widget that asks only when its props say so (a table with action buttons):
   * returns `true` when these props make it a question. See {@link displayWidget}.
   */
  asksWhen?: (props: Record<string, unknown>) => boolean;
};

/**
 * Maps component names to builders for generative UI. The agent "renders" a
 * component by calling a tool whose name matches a key here, or by emitting a
 * CUSTOM event — {@link ChatController} turns either into a `ChatMessage`
 * carrying `metadata.widgetType`/`widgetProps`, and `ChatMessageBubble`
 * resolves it through this registry.
 *
 * ```ts
 * const registry: AgUiWidgetRegistry = {
 *   WeatherCard: displayWidget((props) => <WeatherCard city={props.city as string} />),
 *   ChoiceCard: (props) => <ChoiceCard {...props} />,
 * };
 * ```
 */
export type AgUiWidgetRegistry = Record<string, AgUiComponentBuilder>;

/**
 * Marks a widget as display-only: a chart, a report card, a cover image — anything
 * the person looks at (or follows a link from) rather than answers.
 *
 * `options.asksWhen` makes it a question for the props it returns `true` for (a table
 * whose rows carry action buttons asks; one without any only shows).
 *
 * A display widget stays fully visible and usable for the whole conversation. Without
 * this, the chat treats the widget as a question: once it is not the one being asked,
 * it is dimmed and its links and buttons stop responding, which is wrong for a result
 * the person came for.
 */
export function displayWidget(
  builder: (props: Record<string, unknown>) => ReactNode,
  options: { asksWhen?: (props: Record<string, unknown>) => boolean } = {},
): AgUiComponentBuilder {
  return Object.assign((props: Record<string, unknown>) => builder(props), { interactive: false, asksWhen: options.asksWhen });
}

/**
 * Whether a registry entry is display-only: declared with {@link displayWidget}, and — when it
 * asks only for some props (`asksWhen`) and the props are given — these props do not make it ask.
 */
export function isDisplayWidget(builder: AgUiComponentBuilder | undefined, props?: Record<string, unknown>): boolean {
  if (builder?.interactive !== false) return false;
  return !(props && builder.asksWhen?.(props));
}
