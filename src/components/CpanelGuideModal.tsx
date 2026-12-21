import { Check, Copy, Download, X } from 'lucide-react';
import { useState } from 'react';

interface CpanelGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const NODE_BUILD_COMMANDS = `npm install
npm run build
npm run build:server`;

const SUBDOMAIN_ENV = `NODE_ENV=production
APP_URL=https://travel.laraseastudio.co-id.id
NEXTCLOUD_URL=https://cloud.laraseastudio.co-id.id
NEXTCLOUD_USERNAME=nama_user_nextcloud
NEXTCLOUD_APP_PASSWORD=app_password_dari_nextcloud
NEXTCLOUD_BACKUP_PATH=/LaraseaTravelBackup`;

export function CpanelGuideModal({ isOpen, onClose }: CpanelGuideModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showNodeSteps, setShowNodeSteps] = useState(false);

  if (!isOpen) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Install Mudah di cPanel"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Install Mudah di cPanel
            </h2>
            <p className="text-xs text-slate-500">
              Paket siap unggah untuk subdomain{' '}
              <span className="font-mono text-slate-700">travel.laraseastudio.co-id.id</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan cPanel"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-sm text-slate-700">
          {/* Primary Easiest Option: 1-Click ZIP + install.php */}
          <section className="rounded-xl border border-[#0F4C5C]/20 bg-[#0F4C5C]/[0.04] p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-md">
                <h3 className="text-sm font-semibold text-slate-900">
                  Cara Termudah: Upload 1 File ZIP (PHP cPanel)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Tidak perlu Node.js atau terminal. Sudah termasuk frontend siap pakai, API PHP,
                  backup Nextcloud, proteksi <span className="font-mono">.htaccess</span>, dan
                  installer visual <span className="font-mono">install.php</span>.
                </p>
              </div>
              <a
                href="/api/download/cpanel-zip"
                download="larasea-travel-cpanel.zip"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0F4C5C] px-4 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                Download Paket ZIP
              </a>
            </div>

            <ol className="mt-4 space-y-2 border-t border-[#0F4C5C]/15 pt-4 text-xs leading-relaxed text-slate-700 list-decimal pl-5">
              <li>
                Di cPanel buka <strong>Domains</strong> → buat subdomain{' '}
                <span className="font-mono text-slate-900">travel.laraseastudio.co-id.id</span>{' '}
                (matikan <em>Share document root</em>), lalu jalankan <strong>AutoSSL</strong>.
              </li>
              <li>
                Buka <strong>File Manager</strong> → masuk ke folder{' '}
                <span className="font-mono text-slate-900">travel.laraseastudio.co-id.id/</span>{' '}
                → klik <strong>Upload</strong> → unggah file{' '}
                <span className="font-mono text-slate-900">larasea-travel-cpanel.zip</span> → klik
                kanan lalu <strong>Extract</strong>.
              </li>
              <li>
                Buka{' '}
                <span className="font-mono text-slate-900">
                  https://travel.laraseastudio.co-id.id/install.php
                </span>{' '}
                di browser → isi konfigurasi Nextcloud (opsional, bisa nanti) → klik{' '}
                <strong>Selesaikan Instalasi</strong> → klik <strong>Hapus install.php</strong>.
              </li>
            </ol>
          </section>

          {/* Secondary Option: Node.js App on cPanel */}
          <section className="border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setShowNodeSteps((v) => !v)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              {showNodeSteps ? 'Sembunyikan' : 'Lihat'} opsi alternatif: Setup Node.js App (WebSocket
              real-time)
            </button>

            {showNodeSteps && (
              <div className="mt-4 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <h4 className="text-xs font-semibold text-slate-900">1. Build Project</h4>
                    <button
                      type="button"
                      onClick={() => void copyText('build', NODE_BUILD_COMMANDS)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#0F4C5C] hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedKey === 'build' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'build' ? 'Disalin' : 'Salin'}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
                    {NODE_BUILD_COMMANDS}
                  </pre>
                  <p className="mt-1.5 text-xs text-slate-500">
                    Upload <span className="font-mono">dist/</span>,{' '}
                    <span className="font-mono">server.js</span>,{' '}
                    <span className="font-mono">package.json</span>, dan folder kosong{' '}
                    <span className="font-mono">data/</span> (chmod 755).
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <h4 className="text-xs font-semibold text-slate-900">
                      2. Environment Variables (Panel Node.js App)
                    </h4>
                    <button
                      type="button"
                      onClick={() => void copyText('env', SUBDOMAIN_ENV)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#0F4C5C] hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedKey === 'env' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'env' ? 'Disalin' : 'Salin'}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
                    {SUBDOMAIN_ENV}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
