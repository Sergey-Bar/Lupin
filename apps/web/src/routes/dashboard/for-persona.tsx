import React from 'react';
import { createRoute, useNavigate } from '@tanstack/react-router';
import { Route as dashboardRoute } from '../dashboard.js';
import { NowPage } from './now.js';
import { usePreferences } from '../../theme/preferences.js';
import { personaById } from '../../lib/personas.js';

/**
 * A shareable way into Home as one persona: `/dashboard/for/qa-lead`.
 *
 * Hidden from the sidebar and the tabs, because a persona is a way of reading the same page,
 * not another place. Opening it stores the choice and renders Home; an id this build does not
 * know redirects to `/dashboard/now` rather than inventing a persona. The selector on Home
 * points here so the address carries the choice.
 */
export const Route = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/for/$persona',
  component: function ForPersonaRoute() {
    const { persona: raw } = Route.useParams();
    const persona = personaById(raw);
    const { update } = usePreferences();
    const navigate = useNavigate();
    React.useEffect(() => {
      if (persona === undefined) {
        void navigate({ to: '/dashboard/now' });
        return;
      }
      update({ persona: persona.id });
    }, [navigate, persona, update]);
    return persona === undefined ? null : <NowPage />;
  },
});
