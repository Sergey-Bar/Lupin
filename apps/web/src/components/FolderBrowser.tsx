import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  FolderOpen,
} from '@lupin/ui';
import { explain, type SettingsClient, type FolderListing } from '../lib/settings-client.js';
import { Bdi } from './Bidi.js';

export function FolderBrowser({
  client,
  initialPath,
  onSelect,
  onClose,
}: {
  client: SettingsClient;
  initialPath: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [path, setPath] = useState(initialPath);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    void client
      .browseFolders(path || undefined)
      .then((next) => {
        if (live) {
          setListing(next);
          setLoading(false);
        }
      })
      .catch((failure: unknown) => {
        if (live) {
          setError(explain(failure, 'Folders could not be loaded.'));
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [client, path, attempt]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Choose a project folder</DialogTitle>
          <DialogDescription>
            Browse folders on the machine running Lupin. Select your project root; files are not
            uploaded.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPath('');
                setAttempt((value) => value + 1);
              }}
            >
              Home
            </Button>
            {listing?.roots.map((root) => (
              <Button type="button" variant="outline" key={root} onClick={() => setPath(root)}>
                <Bdi>{root}</Bdi>
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={!listing?.parent || loading}
              onClick={() => {
                if (listing?.parent) setPath(listing.parent);
              }}
            >
              Up one folder
            </Button>
          </div>
          <p className="break-all text-sm text-fg-muted">
            <Bdi>{listing?.path ?? path}</Bdi>
          </p>
          {loading ? (
            <p role="status">Loading folders…</p>
          ) : error ? (
            <div role="alert">
              <p>{error}</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Try again
              </Button>
            </div>
          ) : (
            <div
              aria-label="Folders"
              className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border p-2"
            >
              {listing?.folders.length === 0 ? (
                <p className="p-3 text-sm text-fg-muted">
                  No subfolders. You can select this folder.
                </p>
              ) : null}
              {listing?.folders.map((folder) => (
                <button
                  type="button"
                  key={folder.path}
                  onClick={() => setPath(folder.path)}
                  className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-border-focus"
                >
                  <FolderOpen size={18} aria-hidden="true" className="shrink-0 text-accent" />
                  <Bdi>{folder.name}</Bdi>
                </button>
              ))}
            </div>
          )}
          {listing?.truncated ? (
            <p className="text-sm text-fg-muted">
              Showing the first 1,000 folders. Enter a more specific path in the project form if
              yours is missing.
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={loading || error !== null || listing === null}
            onClick={() => {
              if (listing) onSelect(listing.path);
            }}
          >
            Select this folder
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
