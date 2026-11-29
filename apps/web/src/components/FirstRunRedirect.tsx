import { useEffect, useRef } from 'react';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { createSettingsClient } from '../lib/settings-client.js';
import { setupPutOff, shouldOpenSetup } from '../lib/first-run.js';

/** Check every app entry, including bookmarked Runs; never persist a skip on automatic entry. */
export function FirstRunRedirect() {
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const checked = useRef(false);
  useEffect(() => {
    if (
      checked.current ||
      !path.startsWith('/dashboard') ||
      path.startsWith('/dashboard/settings') ||
      path === '/dashboard/setup' ||
      path === '/dashboard/pair'
    )
      return;
    checked.current = true;
    let live = true;
    let settled = false;
    void createSettingsClient()
      .getOnboarding()
      .then((progress) => {
        settled = true;
        if (live && shouldOpenSetup(progress, setupPutOff()))
          void navigate({ to: '/dashboard/setup', replace: true });
      })
      .catch(() => {
        settled = true;
      });
    return () => {
      live = false;
      if (!settled) checked.current = false;
    };
  }, [path, navigate]);
  return null;
}
