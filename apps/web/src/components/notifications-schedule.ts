import React from 'react';
import type { ChannelSummary, QuietHours, SubscriptionSummary } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import type { NotificationsClient, SubscriptionDraft } from '../lib/notifications-client.js';
import { useToast } from './Toasts.js';

export type ProjectChoices = () => Promise<ReadonlyArray<{ id: string; name: string }>>;

export function failure(error: unknown, fallback: string): string {
  const detail =
    typeof error === 'object' && error !== null
      ? (error as { detail?: unknown }).detail
      : undefined;
  return typeof detail === 'string' ? detail : fallback;
}

export const PRESETS = [
  { id: 'daily', label: 'Daily 09:00', cadence: 'daily' as const, weekday: 1 },
  { id: 'weekly', label: 'Weekly, Monday 09:00', cadence: 'weekly' as const, weekday: 1 },
  { id: 'custom', label: 'Custom', cadence: 'custom' as const, weekday: 1 },
];

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** What the schedule form says, for a new report and for one being edited. */
export const SCHEDULE_COPY = {
  create: { done: 'Report scheduled', failed: 'Could not schedule it' },
  update: { done: 'Report updated', failed: 'Could not update it' },
} as const;

/** Updates the report being edited, or creates one; an API with no update creates. */
export function saveSubscription(
  client: NotificationsClient,
  editing: string | null,
  draft: SubscriptionDraft,
): Promise<SubscriptionSummary> {
  return editing !== null && client.updateSubscription !== undefined
    ? client.updateSubscription(editing, draft)
    : client.createSubscription(draft);
}

/** `HH:MM` from a cron's minute and hour fields, for editing a daily or weekly schedule. */
export function timeOfCron(cron: string): string {
  const [minute = '0', hour = '9'] = cron.trim().split(/\s+/u);
  const pad = (value: string) => (/^\d{1,2}$/u.test(value) ? value.padStart(2, '0') : null);
  const h = pad(hour);
  const m = pad(minute);
  return h === null || m === null ? '09:00' : `${h}:${m}`;
}

export function useScheduleForm({
  client,
  projects,
  channels,
  onChanged,
  version,
}: {
  client: NotificationsClient;
  projects: ProjectChoices | undefined;
  channels: ChannelSummary[];
  onChanged: () => void;
  version: number;
}) {
  const toast = useToast();
  const subscriptions = useResource(() => client.listSubscriptions(), [client, version]);
  const [preset, setPreset] = React.useState<(typeof PRESETS)[number]['id']>('daily');
  const [channelId, setChannelId] = React.useState('');
  const [projectId, setProjectId] = React.useState('');
  const projectList = useResource(() => (projects ? projects() : Promise.resolve([])), [projects]);
  const choices = projectList.status === 'ready' ? projectList.value : [];
  const [time, setTime] = React.useState('09:00');
  const [cronExpr, setCronExpr] = React.useState('0 9 * * 1-5');
  const [timezone, setTimezone] = React.useState(browserTimezone);
  const [audience, setAudience] = React.useState<SubscriptionDraft['audience']>('general');
  const [format, setFormat] = React.useState<SubscriptionDraft['format']>('chat');
  const [quietHours, setQuietHours] = React.useState<QuietHours | null>(null);
  /** The subscription the form is editing, or `null` for a new one (plan Wave 1 task 4). */
  const [editing, setEditing] = React.useState<string | null>(null);
  const id = React.useId();
  const chosen = PRESETS.find((entry) => entry.id === preset) ?? PRESETS[0];
  const target = channelId === '' ? (channels[0]?.id ?? '') : channelId;
  const edit = (subscription: SubscriptionSummary) => {
    setEditing(subscription.id);
    setPreset(subscription.cadence);
    setChannelId(subscription.channelId);
    setProjectId(subscription.projectId ?? '');
    setTime(timeOfCron(subscription.cronExpr));
    setCronExpr(subscription.cronExpr);
    setTimezone(subscription.timezone);
    setAudience(subscription.audience);
    setFormat(subscription.format);
    setQuietHours(subscription.quietHours);
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const draft: SubscriptionDraft = {
      channelId: target,
      cadence: chosen?.cadence ?? 'daily',
      time,
      weekday: chosen?.weekday ?? 1,
      timezone,
      audience,
      format,
      ...(chosen?.cadence === 'custom' ? { cronExpr } : {}),
      ...(projectId === '' ? {} : { projectId }),
      ...(quietHours === null || quietHours.start === quietHours.end ? {} : { quietHours }),
    };
    const copy = editing === null ? SCHEDULE_COPY.create : SCHEDULE_COPY.update;
    saveSubscription(client, editing, draft)
      .then((saved) => {
        toast({ tone: 'success', title: copy.done, description: saved.describe });
        setEditing(null);
        onChanged();
      })
      .catch((error: unknown) =>
        toast({
          tone: 'danger',
          title: copy.failed,
          description: failure(error, 'The request failed'),
        }),
      );
  };
  const remove = (subscriptionId: string) => {
    client
      .deleteSubscription(subscriptionId)
      .then(onChanged)
      .catch((error: unknown) =>
        toast({
          tone: 'danger',
          title: 'Could not remove it',
          description: failure(error, 'The request failed'),
        }),
      );
  };
  return {
    subscriptions,
    preset,
    setPreset,
    projectId,
    setProjectId,
    choices,
    time,
    setTime,
    cronExpr,
    setCronExpr,
    timezone,
    setTimezone,
    audience,
    setAudience,
    format,
    setFormat,
    quietHours,
    setQuietHours,
    editing,
    setEditing,
    id,
    chosen,
    target,
    setChannelId,
    edit,
    remove,
    submit,
  };
}
