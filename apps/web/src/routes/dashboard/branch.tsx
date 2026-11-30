import React from 'react';
import { createRoute } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { lazyPage } from '../../components/lazy-page.js';
import { createQaClient } from '../../lib/qa-client.js';

const BranchPage = lazyPage(() => import('./branch-page.js'), 'BranchPage');

/**
 * One branch's verdict at one commit: `/dashboard/branches/:branch?commit=…`.
 *
 * The commit is a query because a branch name is a path segment a person can read, and the
 * same branch has a verdict at every commit. Without a commit the page asks for the branch's
 * head verdict, and the server answers `not_configured` naming the missing input rather than
 * inventing one.
 */
export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/branches/$branch',
  validateSearch: (search: Record<string, unknown>): { commit?: string } => {
    const commit = search['commit'];
    return typeof commit === 'string' && /^[0-9a-f]{7,64}$/iu.test(commit) ? { commit } : {};
  },
  component: () => {
    const { branch } = Route.useParams();
    const { commit } = Route.useSearch();
    return <BranchPage branch={branch} commit={commit ?? ''} qa={createQaClient()} />;
  },
});
