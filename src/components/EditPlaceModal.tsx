import { Cloud, CloudOff, Clock, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MEDIA_FILE_ACCEPT, SUPPORTED_FORMATS_LABEL } from '../lib/nextcloudClient';
import type { CityColumn, MediaItem, PlaceItem } from '../types';
import { MediaThumb } from './MediaThumb';
import { StarRating } from './StarRating';

interface EditPlaceModalProps {
  place: PlaceItem | null;
  cities: CityColumn[];
  onClose: () => void;
  onSave: (
    placeId: string,
    payload: {
      name: string;
      cityId?: string;
      cityName?: string;
      notes: string;
      addedBy: string;
      rating: number | null;
      visitedDate: string | null;
    }
  ) => Promise<void>;
  onUploadMedia: (placeId: string, files: FileList) => Promise<void>;
  onDeleteMedia: (placeId: string, mediaId: string) => Promise<void>;
  onDeletePlace: (placeId: string) => Promise<void>;
}

function MediaBackupBadge({ status }: { status: MediaItem['nextcloudStatus'] }) {
  if (status === 'backed_up') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
        <Cloud className="h-3 w-3" />
        Nextcloud
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
        <Clock className="h-3 w-3" />
        Backup
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-rose-700">
        <CloudOff className="h-3 w-3" />
        Gagal
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
      <CloudOff className="h-3 w-3" />
      Lokal
    </span>
  );
}

export function EditPlaceModal({
  place,
  cities,
  onClose,
  onSave,
  onUploadMedia,
  onDeleteMedia,
  onDeletePlace,
}: EditPlaceModalProps) {
  const [name, setName] = useState('');
  const [cityId, setCityId] = useState('');
  const [newCityName, setNewCityName] = useState('');
  const [notes, setNotes] = useState('');
  const [addedBy, setAddedBy] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [visitedDate, setVisitedDate] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!place) return;
    setName(place.name);
    setCityId(place.cityId);
    setNewCityName('');
    setNotes(place.notes);
    setAddedBy(place.addedBy);
    setRating(place.rating);
    setVisitedDate(place.visitedDate || '');
    setConfirmDelete(false);
    setError('');
  }, [place]);

  if (!place) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Nama tempat wajib diisi.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(place.id, {
        name: name.trim(),
        cityId: newCityName.trim() ? undefined : cityId,
        cityName: newCityName.trim() || undefined,
        notes: notes.trim(),
        addedBy: addedBy.trim() || 'Anonim',
        rating,
        visitedDate: visitedDate.trim() ? visitedDate.trim() : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      await onUploadMedia(place.id, files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah media.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeletePlace = async () => {
    setSaving(true);
    try {
      await onDeletePlace(place.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit tempat ${place.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-900">Edit Detail Tempat</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal edit"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Nama Tempat
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Kota</label>
              <select
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
                disabled={Boolean(newCityName.trim())}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20 disabled:bg-slate-50 disabled:text-slate-400"
              >
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Atau Pindah ke Kota Baru
              </label>
              <input
                type="text"
                value={newCityName}
                onChange={(e) => setNewCityName(e.target.value)}
                placeholder="Mis. Makassar"
                maxLength={60}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Ditambahkan oleh
              </label>
              <input
                type="text"
                value={addedBy}
                onChange={(e) => setAddedBy(e.target.value)}
                maxLength={40}
                placeholder="Nama Anda"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Rating Bintang
              </label>
              <div className="flex h-10 items-center">
                <StarRating value={rating} onChange={setRating} size="md" showClearLabel />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="edit-visited-date"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Tanggal Dikunjungi (Opsional)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="edit-visited-date"
                  type="date"
                  value={visitedDate}
                  onChange={(e) => setVisitedDate(e.target.value)}
                  className="h-10 w-full sm:w-56 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                />
                {visitedDate && (
                  <button
                    type="button"
                    onClick={() => setVisitedDate('')}
                    className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                  >
                    Kosongkan
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Isi tanggal jika tempat ini sudah dikunjungi, atau kosongkan jika masih rencana.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Catatan</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={500}
                placeholder="Jam terbaik, rekomendasi menu, atau info tiket..."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
              />
            </div>
          </div>

          {/* Media section */}
          <div className="border-t border-slate-100 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Foto &amp; Video ({place.media.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Mendukung {SUPPORTED_FORMATS_LABEL} (maks. 50 MB).
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept={MEDIA_FILE_ACCEPT}
                multiple
                className="hidden"
                onChange={handleUpload}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Mengunggah...' : 'Unggah Media'}
              </button>
            </div>

            {place.media.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 py-6 text-center text-xs text-slate-500">
                Belum ada foto atau video untuk tempat ini.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {place.media.map((m) => (
                  <div key={m.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <div className="relative h-24 w-full bg-slate-100">
                      <MediaThumb item={m} alt={m.originalName} className="h-full w-full" />
                    </div>
                    <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                      <MediaBackupBadge status={m.nextcloudStatus} />
                      <button
                        type="button"
                        onClick={() => void onDeleteMedia(place.id, m.id)}
                        aria-label={`Hapus ${m.originalName}`}
                        className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              {confirmDelete ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-rose-700 font-medium">Hapus tempat ini?</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDeletePlace}
                    className="rounded-md bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700 cursor-pointer"
                  >
                    Ya, hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-md bg-slate-100 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Tempat
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
