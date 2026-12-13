import React from 'react';
import { createQaClient, type QaClient } from '../lib/qa-client.js';
import { useResource } from './useResource.js';

/**
 * A run's project as a person names it. A run carries only the id its CI job set, and a UUID
 * in a Project column tells a reader nothing; the registry has the name. A project the
 * registry does not hold is "Unknown project", and an unread registry a dash: never the id.
 */
export function useProjectName(qa?: Pick<QaClient, 'listProjects'>): (id: string) => string {
  const client = React.useMemo(() => qa ?? createQaClient(), [qa]);
  const projects = useResource(() => client.listProjects(), [client]);
  return (id) => {
    if (projects.status !== 'ready') return '—';
    const project = projects.value.find((entry) => entry.id === id || entry.slug === id);
    return project?.name ?? 'Unknown project';
  };
}
