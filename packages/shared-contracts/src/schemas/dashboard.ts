import { z } from 'zod/v4';

/**
 * Saved dashboards (QA OS W6).
 *
 * A widget names a type and, for a metric widget, a metric id from the catalog; `markdown`
 * carries the text a note widget shows. The layout is part of each widget's config rather
 * than a separate grid document, so a dashboard is one value a request validates.
 */
export const DASHBOARD_WIDGET_TYPES = [
  'trend',
  'bar',
  'pie',
  'stat',
  'list',
  'heatmap',
  'markdown',
] as const;

export const DashboardWidgetSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(DASHBOARD_WIDGET_TYPES),
  title: z.string().min(1).max(200),
  /** A metric id from the catalog; `null` for a markdown widget. */
  metric: z.string().min(1).max(200).nullable().optional(),
  markdown: z.string().max(8000).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});
export type DashboardWidget = z.infer<typeof DashboardWidgetSchema>;

const DashboardFields = {
  name: z.string().min(1).max(200),
  slug: z
    .string()
    .min(1)
    .max(80)
    .refine(
      (value) =>
        /^[a-z0-9-]+$/u.test(value) &&
        !value.startsWith('-') &&
        !value.endsWith('-') &&
        !value.includes('--'),
      'a slug is lower-case words joined by single hyphens',
    ),
  projectId: z.string().uuid().nullable().optional(),
  widgets: z.array(DashboardWidgetSchema).max(50),
};

export const DashboardBodySchema = z.object({
  name: DashboardFields.name,
  slug: DashboardFields.slug,
  projectId: DashboardFields.projectId,
  widgets: DashboardFields.widgets.default([]),
});
export type DashboardBody = z.infer<typeof DashboardBodySchema>;

/** A patch names only what changes; it must not reset `widgets` to the creation default. */
export const DashboardPatchSchema = z.object(DashboardFields).partial();
export type DashboardPatch = z.infer<typeof DashboardPatchSchema>;

export const DashboardViewSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid().nullable(),
  name: z.string().min(1),
  slug: z.string().min(1),
  config: z.object({ widgets: z.array(DashboardWidgetSchema) }),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DashboardView = z.infer<typeof DashboardViewSchema>;

export const DashboardsResponseSchema = z.object({ dashboards: z.array(DashboardViewSchema) });
