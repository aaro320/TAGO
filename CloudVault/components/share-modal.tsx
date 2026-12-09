'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Link2, Lock, Trash2, X } from 'lucide-react';
import { browser } from '@/lib/supabase';
import { Button } from './ui/button';

export type ShareTarget =
  | { kind: 'file'; file: { id: string; name: string } }
  | { kind: 'folder'; folder: { id: string; name: string } };

export type PublicShare = {
  id: string;
  file_id: string;
  token: string;
  expires_at: string | null;
  created_at: string;
  passcode_hash: string | null;
};

type ShareDetail = {
  recipient_id: string;
  email: string;
  display_name: string;
  permission: string;
};

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function ShareModal({
  target,
  busy,
  publicShares,
  onClose,
  onNotify,
  run,
}: {
  target: ShareTarget;
  busy: boolean;
  publicShares: PublicShare[];
  onClose: () => void;
  onNotify: (msg: string) => void;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const s = useMemo(() => browser(), []);
  const [details, setDetails] = useState<ShareDetail[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [recipient, setRecipient] = useState('');
  const [permission, setPermission] = useState('viewer');
  const [expiryHours, setExpiryHours] = useState('168');
  const [passcode, setPasscode] = useState('');

  const itemId = target.kind === 'file' ? target.file.id : target.folder.id;
  const itemName = target.kind === 'file' ? target.file.name : target.folder.name;

  const loadDetails = useCallback(async () => {
    setLoadingDetails(true);
    try {
      const rpcName =
        target.kind === 'file'
          ? 'get_file_shares_details'
          : 'get_folder_shares_details';
      const param =
        target.kind === 'file'
          ? { p_file_id: itemId }
          : { p_folder_id: itemId };
      const rows = check(await s.rpc(rpcName, param)) as ShareDetail[] | null;
      setDetails(rows || []);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e));
      setDetails([]);
    } finally {
      setLoadingDetails(false);
    }
  }, [itemId, onNotify, s, target.kind]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (target.kind === 'file') {
        check(
          await s.rpc('share_file', {
            p_id: itemId,
            p_email: recipient,
            p_permission: permission,
          })
        );
      } else {
        check(
          await s.rpc('share_folder', {
            p_folder_id: itemId,
            p_email: recipient,
            p_permission: permission,
          })
        );
      }
      setRecipient('');
      onNotify('Sharing permission saved');
    });
    await loadDetails();
  }

  async function handleUpdatePermission(recipientId: string, nextPerm: string) {
    await run(async () => {
      if (target.kind === 'file') {
        check(
          await s.rpc('update_file_share_permission', {
            p_file_id: itemId,
            p_recipient_id: recipientId,
            p_permission: nextPerm,
          })
        );
      } else {
        check(
          await s.rpc('update_folder_share_permission', {
            p_folder_id: itemId,
            p_recipient_id: recipientId,
            p_permission: nextPerm,
          })
        );
      }
      onNotify('Permission updated');
    });
    await loadDetails();
  }

  async function handleRevoke(recipientId: string) {
    await run(async () => {
      if (target.kind === 'file') {
        check(
          await s
            .from('file_shares')
            .delete()
            .eq('file_id', itemId)
            .eq('recipient_id', recipientId)
        );
      } else {
        check(
          await s
            .from('folder_shares')
            .delete()
            .eq('folder_id', itemId)
            .eq('recipient_id', recipientId)
        );
      }
      onNotify('Access revoked');
    });
    await loadDetails();
  }

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    if (target.kind !== 'file') return;
    await run(async () => {
      const hours = Number(expiryHours);
      const res = await fetch('/api/public-shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: itemId,
          expiresInHours: hours > 0 ? hours : null,
          passcode: passcode.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        share?: { token: string };
        error?: string;
      };
      if (!res.ok || !json.share) {
        throw new Error(json.error || 'Failed to create public link');
      }
      setPasscode('');
      const url = `${location.origin}/share/${json.share.token}`;
      try {
        await navigator.clipboard.writeText(url);
        onNotify('Public link created and copied');
      } catch {
        onNotify('Public link created');
      }
    });
  }

  async function copyLink(token: string) {
    const url = `${location.origin}/share/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      onNotify('Link copied to clipboard');
    } catch {
      onNotify(url);
    }
  }

  const fileLinks =
    target.kind === 'file'
      ? publicShares.filter((x) => x.file_id === itemId)
      : [];

  return (
    <section
      role="dialog"
      aria-modal="true"
      className="max-h-[92vh] w-full max-w-2xl overflow-auto rounded-3xl border border-white/10 bg-white p-5 shadow-2xl dark:bg-[#111a2e] md:p-6"
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.2em] text-violet-500">
            {target.kind === 'folder' ? 'Share folder tree' : 'Share file'}
          </p>
          <h2 className="mt-1 truncate text-lg font-bold">{itemName}</h2>
        </div>
        <button
          type="button"
          className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X />
        </button>
      </div>

      {/* Account-based sharing */}
      <form className="grid gap-3" onSubmit={(e) => void handleAdd(e)}>
        <label className="grid gap-1.5 text-sm font-medium">
          Registered recipient email
          <input
            type="email"
            required
            placeholder="colleague@example.com"
            className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-white/5"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <select
            className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-white/10 dark:bg-[#151d31]"
            value={permission}
            onChange={(e) => setPermission(e.target.value)}
          >
            <option value="viewer">Viewer — preview and download</option>
            <option value="editor">Editor — also rename</option>
          </select>
          <Button disabled={busy} className="rounded-xl bg-violet-600 text-white">
            Share {target.kind}
          </Button>
        </div>
      </form>

      {/* Collaborator list */}
      <div className="mt-6">
        <h3 className="text-sm font-semibold">Collaborators</h3>
        {loadingDetails ? (
          <p className="mt-2 text-xs text-slate-400">Loading collaborators…</p>
        ) : details.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">
            No registered collaborators yet.
          </p>
        ) : (
          <div className="mt-2 divide-y divide-slate-100 dark:divide-white/10">
            {details.map((d) => (
              <div
                key={d.recipient_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {d.display_name || d.email}
                  </p>
                  {d.display_name && (
                    <p className="truncate text-[11px] text-slate-400">{d.email}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Permission for ${d.email}`}
                    disabled={busy}
                    value={d.permission}
                    onChange={(e) =>
                      void handleUpdatePermission(d.recipient_id, e.target.value)
                    }
                    className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs dark:border-white/10 dark:bg-[#151d31]"
                  >
                    <option value="viewer">Viewer</option>
                    <option value="editor">Editor</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy}
                    className="font-semibold text-rose-500 hover:underline"
                    onClick={() => void handleRevoke(d.recipient_id)}
                  >
                    Revoke
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Public / expiring share links (files only) */}
      {target.kind === 'file' && (
        <div className="mt-6 border-t border-slate-100 pt-5 dark:border-white/10">
          <div className="mb-3 flex items-center gap-2">
            <Link2 size={16} className="text-violet-500" />
            <h3 className="text-sm font-semibold">Public read-only link</h3>
          </div>
          <form
            className="grid gap-2 sm:grid-cols-3"
            onSubmit={(e) => void handleCreateLink(e)}
          >
            <select
              aria-label="Link expiration"
              value={expiryHours}
              onChange={(e) => setExpiryHours(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-white/10 dark:bg-[#151d31]"
            >
              <option value="24">Expires in 24 hours</option>
              <option value="168">Expires in 7 days</option>
              <option value="720">Expires in 30 days</option>
              <option value="0">Never expires</option>
            </select>
            <input
              type="password"
              placeholder="Optional passcode"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-white/10 dark:bg-white/5"
            />
            <Button
              type="submit"
              disabled={busy}
              className="h-10 rounded-xl bg-indigo-600 text-xs text-white"
            >
              Create link
            </Button>
          </form>

          {fileLinks.length > 0 && (
            <div className="mt-3 space-y-2">
              {fileLinks.map((l) => {
                const expired =
                  Boolean(l.expires_at) &&
                  new Date(l.expires_at!).getTime() <= Date.now();
                return (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-mono text-[11px]">
                        {l.passcode_hash && <Lock size={12} className="shrink-0 text-amber-500" />}
                        <span className="truncate">/share/{l.token}</span>
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {expired
                          ? 'Expired'
                          : l.expires_at
                            ? `Expires ${new Date(l.expires_at).toLocaleString()}`
                            : 'No expiration'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyLink(l.token)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium hover:bg-slate-100 dark:border-white/10 dark:bg-white/10"
                      >
                        <span className="flex items-center gap-1">
                          <Copy size={12} /> Copy
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label="Revoke public link"
                        onClick={() =>
                          void run(async () => {
                            check(
                              await s.from('public_shares').delete().eq('id', l.id)
                            );
                            onNotify('Public link revoked');
                          })
                        }
                        className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
