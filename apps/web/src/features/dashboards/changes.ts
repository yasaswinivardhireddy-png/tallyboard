import type { Dashboard, Widget } from '@tallyboard/core';

/**
 * Edits to a dashboard as pure functions. They find a widget by its id and not by its position, so they still do the
 * right thing when they are applied to a newer version after a conflict.
 */
export type Change = (dashboard: Dashboard) => Dashboard;

export const rename =
  (name: string, description: string): Change =>
  (dashboard) => ({ ...dashboard, name, description });

export const updateWidget =
  (id: string, patch: Partial<Pick<Widget, 'title' | 'size'>>): Change =>
  (dashboard) => ({
    ...dashboard,
    widgets: dashboard.widgets.map((widget) => (widget.id === id ? { ...widget, ...patch } : widget)),
  });

export const removeWidget =
  (id: string): Change =>
  (dashboard) => ({ ...dashboard, widgets: dashboard.widgets.filter((widget) => widget.id !== id) });

/** Puts a widget at a position, or at the end when the dashboard has become shorter. */
export const insertWidget =
  (widget: Widget, position = Number.POSITIVE_INFINITY): Change =>
  (dashboard) => {
    const others = dashboard.widgets.filter((w) => w.id !== widget.id);
    return { ...dashboard, widgets: others.toSpliced(Math.min(position, others.length), 0, widget) };
  };

export const moveWidget =
  (id: string, step: -1 | 1): Change =>
  (dashboard) => {
    const from = dashboard.widgets.findIndex((widget) => widget.id === id);
    const widget = dashboard.widgets[from];
    if (!widget) return dashboard;
    const to = Math.max(0, Math.min(from + step, dashboard.widgets.length - 1));
    return insertWidget(widget, to)(dashboard);
  };
