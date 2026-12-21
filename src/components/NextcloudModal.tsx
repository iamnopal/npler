import { Check, Cloud, CloudOff, Copy, RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { NextcloudStatusInfo } from '../types';

interface NextcloudModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSynced: () => Promise<void>;
}

const ENV_SNIPPET = `NEXTCLOUD_URL=https://cloud.laraseastudio.co-id.id
NEXTCLOUD_USERNAME=nama_user_nextcloud
NEXTCLOUD_APP_PASSWORD=app_password_dari_nextcloud
NEXTCLOUD_BACKUP_PATH=/LaraseaTravelBackup`;

export function NextcloudModal({ isOpen, onClose, onSynced }: NextcloudModalProps) {
  const [status, setStatus] = useState<(NextcloudStatusInfo & { configError?: string | null }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/nextcloud/status');
      if (resp.ok) {
        setStatus(await resp.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      void loadStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/nextcloud/test', { method: 'POST' });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setFeedback({ kind: 'ok', text: data.message });
      } else {
        setFeedback({ kind: 'err', text: data.error || 'Tes koneksi gagal.' });
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Tidak dapat terhubung ke server aplikasi.' });
    } finally {
      setTesting(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/nextcloud/sync', { method: 'POST' });
      const data = await resp.json();
      if (data.status) setStatus(data.status);
      if (resp.ok && data.ok) {
        setFeedback({
          kind: 'ok',
          text: `Sinkronisasi selesai: ${data.synced} file berhasil dicadangkan, ${data.failed} gagal.`,
        });
        await onSynced();
      } else {
        setFeedback({ kind: 'err', text: data.error || 'Sinkronisasi gagal.' });
      }
    } catch {
      setFeedback({ kind: 'err', text: 'Tidak dapat menjalankan sinkronisasi saat ini.' });
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Backup Data Nextcloud"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Backup Data Nextcloud</h2>
            <p className="text-xs text-slate-500">
              Pencadangan WebDAV otomatis ke folder per kota di server Nextcloud Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel Nextcloud"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Status Summary */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  status?.configured
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {status?.configured ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {loading
                    ? 'Memeriksa konfigurasi...'
                    : status?.configured
                    ? `Terhubung ke ${status.urlHost}`
                    : 'Belum dikonfigurasi di server'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {status?.configured
                    ? `Akun ${status.usernameMasked} · Folder tujuan ${status.backupPath}`
                    : 'Foto dan video tetap tersimpan aman di penyimpanan lokal server sampai variabel Nextcloud diisi.'}
                </p>
                {status?.configError && (
                  <p className="mt-1 text-xs text-rose-600">{status.configError}</p>
                )}
              </div>
            </div>
          </div>

          {/* Numeric Breakdown */}
          {status && (
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Total Media</p>
                <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-slate-900">
                  {status.totalMedia}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tersimpan</p>
                <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-emerald-700">
                  {status.backedUpCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Menunggu</p>
                <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-amber-700">
                  {status.pendingCount + status.unconfiguredCount}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Gagal</p>
                <p className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-rose-700">
                  {status.failedCount}
                </p>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Cloud className="h-3.5 w-3.5" />
              {testing ? 'Menguji...' : 'Tes Koneksi'}
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={handleSync}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Sinkronkan Semua Media'}
            </button>
          </div>

          {/* Server-side Env Instructions */}
          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">
                Konfigurasi Aman di Server (.env / cPanel)
              </h3>
              <button
                type="button"
                onClick={handleCopyEnv}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#0F4C5C] hover:bg-slate-100 cursor-pointer"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Disalin' : 'Salin'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
              {ENV_SNIPPET}
            </pre>
            <p className="mt-2 text-xs text-slate-500">
              Kredensial hanya dibaca oleh server melalui environment variable sehingga password
              Nextcloud tidak pernah dikirim ke browser. Buat App Password khusus di Nextcloud
              melalui <span className="font-medium text-slate-700">Settings → Security</span>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
