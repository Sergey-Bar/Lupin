import React from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@lupin/ui';
import type { CampaignPlanItem, CampaignPreset } from '@lupin/shared-contracts';
import type { QaClient } from '../lib/qa-client.js';
import type { RegisteredProject } from '../lib/qa.js';

/**
 * "Run everything" confirmation, showing the plan the server will run.
 *
 * The list is fetched from `GET …/campaigns/plan`, which uses the same planner the start
 * route uses. Rebuilding it here from the scan was a second authority: the scan knows every
 * package script, while the server plans the project's declared commands, so the dialog
 * could show commands the server would refuse or omit. Each row shows its argv as tokens.
 */
export function ConfirmCampaign({
  qa,
  project,
  preset,
  onClose,
  onStarted,
}: {
  qa: QaClient;
  project: RegisteredProject;
  preset: CampaignPreset | null;
  onClose: () => void;
  onStarted: (campaignId: string) => void;
}): React.ReactElement {
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [planned, setPlanned] = React.useState<readonly CampaignPlanItem[] | null>(null);

  React.useEffect(() => {
    if (preset === null) return;
    let live = true;
    setPlanned(null);
    setError(null);
    void qa
      .getCampaignPlan(project.id, preset)
      .then((preview) => {
        if (live) setPlanned(preview.planned);
      })
      .catch((caught: unknown) => {
        if (live) setError(caught instanceof Error ? caught.message : String(caught));
      });
    return () => {
      live = false;
    };
  }, [qa, project.id, preset]);

  const confirm = async (): Promise<void> => {
    if (preset === null) return;
    setPending(true);
    setError(null);
    try {
      const campaign = await qa.startCampaign(project.id, { preset });
      onClose();
      onStarted(campaign.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={preset !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      data-testid="confirm-campaign"
    >
      {preset === null ? null : (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Run everything?</DialogTitle>
            <DialogDescription>
              {planned === null
                ? 'Reading the plan the repository declares…'
                : `${String(planned.length)} command${planned.length === 1 ? '' : 's'} the repository declares, in this order, after you confirm. Each runs on the runner host with the runner's permissions.`}
            </DialogDescription>
          </DialogHeader>
          <ol aria-label="Planned suites" className="max-h-72 space-y-2 overflow-y-auto">
            {(planned ?? []).map((item) => (
              <li key={item.commandId} className="min-w-0">
                <p className="text-xs uppercase tracking-wide text-fg-muted">{item.suite}</p>
                <ol aria-label={item.commandId} className="flex flex-wrap gap-1.5">
                  {item.argv.map((token, index) => (
                    <li
                      key={`${String(index)}-${token}`}
                      className="rounded border border-border-default bg-surface-muted px-1.5 py-0.5 tabular-nums text-xs text-fg"
                    >
                      {token}
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-fg-muted">from {item.evidence}</p>
              </li>
            ))}
          </ol>
          {error === null ? null : (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose} className="min-h-11">
              Cancel
            </Button>
            <Button
              onClick={() => void confirm()}
              disabled={pending || planned === null || planned.length === 0}
              className="min-h-11"
            >
              Run everything
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
