import {
  Cloud,
  CloudOff,
  Edit3,
  Images,
  MapPin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CityCollageModal } from './components/CityCollageModal';
import { CityCollagePreview } from './components/CityCollagePreview';
import { EditPlaceModal } from './components/EditPlaceModal';
import { LightboxModal, type LightboxEntry } from './components/LightboxModal';
import { MediaThumb } from './components/MediaThumb';
import { StarRating } from './components/StarRating';
import { VisitedDateControl } from './components/VisitedDateInput';
import type { CityColumn, PlaceItem, TravelDatabase } from './types';

const STORAGE_CACHE_KEY = 'larasea_travel_cache_v1';
const STORAGE_NAME_KEY = 'larasea_travel_contributor_v1';

interface ToastMessage {
  id: number;
  kind: 'ok' | 'err';
  text: string;
}

export default function App() {
  const [db, setDb] = useState<TravelDatabase>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as TravelDatabase;
        if (Array.isArray(parsed.cities) && Array.isArray(parsed.places)) {
          return parsed;
        }
      }
    } catch {
      // ignore corrupted cache
    }
    return { cities: [], places: [], updatedAt: '' };
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Contributor identity (optional, no login required so everyone can contribute)
  const [contributor, setContributor] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_NAME_KEY) || '';
    } catch {
      return '';
    }
  });

  // Quick-add form right on the front page
  const [placeName, setPlaceName] = useState('');
  const [selectedCityId, setSelectedCityId] = useState('');
  const [creatingNewCityMode, setCreatingNewCityMode] = useState(false);
  const [newCityInput, setNewCityInput] = useState('');
  const [placeNotes, setPlaceNotes] = useState('');
  const [placeRating, setPlaceRating] = useState<number | null>(null);
  const [placeVisitedDate, setPlaceVisitedDate] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [submittingPlace, setSubmittingPlace] = useState(false);
  const quickAddNameRef = useRef<HTMLInputElement | null>(null);
  const quickAddFileRef = useRef<HTMLInputElement | null>(null);

  // Search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [ratingFilter, setRatingFilter] = useState<'all' | 'rated' | 'unrated'>('all');
  const [cityFilterId, setCityFilterId] = useState<string>('all');

  // Inline deletion / city edit states
  const [confirmDeletePlaceId, setConfirmDeletePlaceId] = useState<string | null>(null);
  const [confirmDeleteCityId, setConfirmDeleteCityId] = useState<string | null>(null);
  const [editingCityId, setEditingCityId] = useState<string | null>(null);
  const [editingCityName, setEditingCityName] = useState('');
  const [uploadingPlaceId, setUploadingPlaceId] = useState<string | null>(null);

  // Modals
  const [showAddCityModal, setShowAddCityModal] = useState(false);
  const [modalCityName, setModalCityName] = useState('');
  const [savingCity, setSavingCity] = useState(false);

  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [collageModalOpen, setCollageModalOpen] = useState(false);
  const [collageCity, setCollageCity] = useState<CityColumn | null>(null);

  const [lightboxState, setLightboxState] = useState<{
    entries: LightboxEntry[];
    index: number | null;
  }>({ entries: [], index: null });

  const pushToast = useCallback((kind: 'ok' | 'err', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const commitDb = useCallback((next: TravelDatabase) => {
    setDb(next);
    try {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, contributor);
    } catch {
      // ignore storage errors
    }
  }, [contributor]);

  const fetchData = useCallback(async () => {
    try {
      const resp = await fetch('/api/data');
      if (!resp.ok) throw new Error('Gagal memuat daftar perjalanan.');
      const data = (await resp.json()) as TravelDatabase;
      commitDb(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Koneksi ke server terputus.');
    } finally {
      setLoading(false);
    }
  }, [commitDb]);

  // Initial load + live WebSocket sync across all visitors
  useEffect(() => {
    void fetchData();

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    let failCount = 0;

    const connect = () => {
      if (disposed || failCount >= 3) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socketUrl = `${protocol}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(socketUrl);
        ws.onopen = () => {
          failCount = 0;
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if ((msg.type === 'data:init' || msg.type === 'data:updated') && msg.data) {
              commitDb(msg.data as TravelDatabase);
              setLoading(false);
              setLoadError(null);
            }
          } catch {
            // ignore malformed payloads
          }
        };
        ws.onclose = () => {
          failCount += 1;
          if (!disposed && failCount < 3) {
            reconnectTimer = setTimeout(connect, 2500 * failCount);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        failCount += 1;
      }
    };

    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible') {
        void fetchData();
      }
    };

    connect();
    window.addEventListener('focus', handleVisibilityRefresh);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener('focus', handleVisibilityRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      ws?.close();
    };
  }, [commitDb, fetchData]);

  // Keep selected city synced with available cities
  useEffect(() => {
    if (!selectedCityId && db.cities.length > 0) {
      setSelectedCityId(db.cities[0].id);
    } else if (selectedCityId && !db.cities.some((c) => c.id === selectedCityId)) {
      setSelectedCityId(db.cities[0]?.id || '');
    }
  }, [db.cities, selectedCityId]);

  const activeEditingPlace = useMemo(
    () => db.places.find((p) => p.id === editingPlaceId) || null,
    [db.places, editingPlaceId]
  );

  // Derived metrics (real counts only)
  const stats = useMemo(() => {
    const cityCount = db.cities.length;
    const placeCount = db.places.length;
    let mediaCount = 0;
    let backedUpCount = 0;
    let ratingSum = 0;
    let ratedCount = 0;
    for (const p of db.places) {
      mediaCount += p.media.length;
      for (const m of p.media) {
        if (m.nextcloudStatus === 'backed_up') backedUpCount += 1;
      }
      if (p.rating !== null) {
        ratingSum += p.rating;
        ratedCount += 1;
      }
    }
    const avgRating = ratedCount > 0 ? (ratingSum / ratedCount).toFixed(1) : '—';
    return { cityCount, placeCount, mediaCount, backedUpCount, ratedCount, avgRating };
  }, [db.cities, db.places]);

  // Filtered cities & places
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleCities = useMemo(() => {
    return db.cities.filter((city) => {
      if (cityFilterId !== 'all' && city.id !== cityFilterId) return false;
      if (!normalizedQuery && ratingFilter === 'all') return true;
      // When searching or filtering by rating, show cities with matching places OR matching city name
      const cityPlaces = db.places.filter((p) => p.cityId === city.id);
      const cityNameMatches =
        normalizedQuery.length > 0 && city.name.toLowerCase().includes(normalizedQuery);
      const hasMatchingPlace = cityPlaces.some((p) => {
        const qOk =
          !normalizedQuery ||
          p.name.toLowerCase().includes(normalizedQuery) ||
          p.notes.toLowerCase().includes(normalizedQuery) ||
          p.addedBy.toLowerCase().includes(normalizedQuery);
        const rOk =
          ratingFilter === 'all' ||
          (ratingFilter === 'rated' && p.rating !== null) ||
          (ratingFilter === 'unrated' && p.rating === null);
        return qOk && rOk;
      });
      return cityNameMatches || hasMatchingPlace;
    });
  }, [db.cities, db.places, cityFilterId, normalizedQuery, ratingFilter]);

  // API Mutations
  const handleUploadMedia = useCallback(
    async (placeId: string, files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setUploadingPlaceId(placeId);
      try {
        const formData = new FormData();
        formData.append('uploadedBy', contributor.trim() || 'Anonim');
        for (const f of list) {
          formData.append('files', f);
        }
        const resp = await fetch(`/api/places/${placeId}/media`, {
          method: 'POST',
          body: formData,
        });
        const payload = await resp.json();
        if (!resp.ok) {
          throw new Error(payload.error || 'Gagal mengunggah media.');
        }
        if (payload.data) commitDb(payload.data);
        pushToast('ok', `${list.length} media berhasil ditambahkan.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengunggah media.';
        pushToast('err', msg);
        throw err;
      } finally {
        setUploadingPlaceId(null);
      }
    },
    [commitDb, contributor, pushToast]
  );

  const handleQuickAddPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = placeName.trim();
    if (!trimmedName) {
      pushToast('err', 'Masukkan nama tempat terlebih dahulu.');
      quickAddNameRef.current?.focus();
      return;
    }

    const useNewCity = creatingNewCityMode || db.cities.length === 0;
    const trimmedNewCity = newCityInput.trim();
    if (useNewCity && !trimmedNewCity) {
      pushToast('err', 'Masukkan nama kota baru.');
      return;
    }
    if (!useNewCity && !selectedCityId) {
      pushToast('err', 'Pilih kota tujuan atau tambahkan kota baru.');
      return;
    }

    setSubmittingPlace(true);
    try {
      const resp = await fetch('/api/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          cityId: useNewCity ? undefined : selectedCityId,
          cityName: useNewCity ? trimmedNewCity : undefined,
          notes: placeNotes.trim(),
          addedBy: contributor.trim() || 'Anonim',
          rating: placeRating,
          visitedDate: placeVisitedDate,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload.error || 'Gagal menambahkan tempat.');
      }
      if (payload.data) commitDb(payload.data);
      if (payload.city?.id) setSelectedCityId(payload.city.id);

      // If user also attached photo/video right from the front page, upload immediately
      if (pendingFiles.length > 0 && payload.place?.id) {
        await handleUploadMedia(payload.place.id, pendingFiles);
      } else {
        pushToast('ok', `"${trimmedName}" ditambahkan ke ${payload.city?.name || 'daftar'}.`);
      }

      setPlaceName('');
      setPlaceNotes('');
      setPlaceRating(null);
      setPlaceVisitedDate(null);
      setPendingFiles([]);
      setNewCityInput('');
      setCreatingNewCityMode(false);
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menyimpan tempat.');
    } finally {
      setSubmittingPlace(false);
    }
  };

  const handleUpdateRating = async (placeId: string, rating: number | null) => {
    // Optimistic update
    setDb((prev) => ({
      ...prev,
      places: prev.places.map((p) => (p.id === placeId ? { ...p, rating } : p)),
    }));
    try {
      const resp = await fetch(`/api/places/${placeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal memperbarui rating.');
      if (payload.data) commitDb(payload.data);
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal memperbarui rating.');
      void fetchData();
    }
  };

  const handleUpdateVisitedDate = async (placeId: string, visitedDate: string | null) => {
    setDb((prev) => ({
      ...prev,
      places: prev.places.map((p) => (p.id === placeId ? { ...p, visitedDate } : p)),
    }));
    try {
      const resp = await fetch(`/api/places/${placeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitedDate }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal menyimpan tanggal kunjungan.');
      if (payload.data) commitDb(payload.data);
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menyimpan tanggal kunjungan.');
      void fetchData();
    }
  };

  const handleSavePlaceEdit = async (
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
  ) => {
    const resp = await fetch(`/api/places/${placeId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await resp.json();
    if (!resp.ok) throw new Error(result.error || 'Gagal menyimpan perubahan.');
    if (result.data) commitDb(result.data);
    pushToast('ok', `Perubahan "${payload.name}" disimpan.`);
  };

  const handleDeletePlace = async (placeId: string) => {
    try {
      const resp = await fetch(`/api/places/${placeId}`, { method: 'DELETE' });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal menghapus tempat.');
      if (payload.data) commitDb(payload.data);
      setConfirmDeletePlaceId(null);
      pushToast('ok', 'Tempat berhasil dihapus.');
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menghapus tempat.');
    }
  };

  const handleDeleteMedia = async (placeId: string, mediaId: string) => {
    try {
      const resp = await fetch(`/api/places/${placeId}/media/${mediaId}`, {
        method: 'DELETE',
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal menghapus media.');
      if (payload.data) commitDb(payload.data);
      setLightboxState((prev) => ({
        ...prev,
        entries: prev.entries.filter((entry) => entry.media.id !== mediaId),
      }));
      pushToast('ok', 'Media dihapus.');
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menghapus media.');
    }
  };

  const handleCreateCity = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = modalCityName.trim();
    if (!trimmed) return;
    setSavingCity(true);
    try {
      const resp = await fetch('/api/cities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, createdBy: contributor.trim() || 'Anonim' }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal menambah kota.');
      if (payload.data) commitDb(payload.data);
      if (payload.city?.id) setSelectedCityId(payload.city.id);
      setModalCityName('');
      setShowAddCityModal(false);
      pushToast(
        'ok',
        payload.alreadyExisted
          ? `Kota "${trimmed}" sudah ada di papan.`
          : `Kolom kota "${trimmed}" ditambahkan.`
      );
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menambah kota.');
    } finally {
      setSavingCity(false);
    }
  };

  const handleRenameCity = async (cityId: string) => {
    const trimmed = editingCityName.trim();
    if (!trimmed) {
      setEditingCityId(null);
      return;
    }
    try {
      const resp = await fetch(`/api/cities/${cityId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal mengubah nama kota.');
      if (payload.data) commitDb(payload.data);
      setEditingCityId(null);
      pushToast('ok', `Nama kota diubah menjadi "${trimmed}".`);
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal mengubah nama kota.');
    }
  };

  const handleDeleteCity = async (cityId: string) => {
    try {
      const resp = await fetch(`/api/cities/${cityId}`, { method: 'DELETE' });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || 'Gagal menghapus kota.');
      if (payload.data) commitDb(payload.data);
      setConfirmDeleteCityId(null);
      pushToast('ok', 'Kolom kota dihapus.');
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal menghapus kota.');
    }
  };

  const focusQuickAddForCity = (cityId: string) => {
    setCreatingNewCityMode(false);
    setSelectedCityId(cityId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => quickAddNameRef.current?.focus(), 250);
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#111827] flex flex-col">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single wordmark */}
          <a
            href="#daftar-kota"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Travel List Npl&amp;Er
          </a>

          {/* Zone 2 & 3: Nav links grouped neatly closer to primary CTA */}
          <div className="flex items-center gap-6 shrink-0">
            <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600">
              <a
                href="#daftar-kota"
                className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Daftar Kota
              </a>
              <button
                type="button"
                onClick={() => {
                  setCollageCity(null);
                  setCollageModalOpen(true);
                }}
                className="transition-colors hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Galeri
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setShowAddCityModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Kota
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {/* Compact Editorial Intro + Live Metrics */}
        <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between border-b border-slate-200/80 pb-5">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              Daftar Perjalanan Bersama
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Tempat list yang akan dan sudah kita kunjungi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
            <span>
              <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {stats.cityCount}
              </strong>{' '}
              kota
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {stats.placeCount}
              </strong>{' '}
              tempat
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {stats.mediaCount}
              </strong>{' '}
              foto &amp; video
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Rating rata-rata{' '}
              <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                {stats.avgRating}
              </strong>
            </span>
          </div>
        </section>

        {/* Mobile Quick Links for Secondary Panels */}
        <div className="flex md:hidden items-center gap-4 overflow-x-auto pb-1 text-xs font-medium text-slate-600">
          <button
            type="button"
            onClick={() => {
              setCollageCity(null);
              setCollageModalOpen(true);
            }}
            className="underline-offset-4 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Galeri
          </button>
        </div>

        {/* Front-Page Quick Add Place Panel */}
        <section
          aria-label="Tambah tempat langsung dari halaman depan"
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <form onSubmit={handleQuickAddPlace} className="space-y-3.5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-4">
                <label
                  htmlFor="quick-place-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Nama Tempat
                </label>
                <input
                  ref={quickAddNameRef}
                  id="quick-place-name"
                  type="text"
                  value={placeName}
                  onChange={(e) => setPlaceName(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: Pantai Melasti, Kafe Tuku..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                />
              </div>

              <div className="md:col-span-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="quick-city-select"
                    className="text-xs font-medium text-slate-700"
                  >
                    Kota
                  </label>
                  <button
                    type="button"
                    onClick={() => setCreatingNewCityMode((v) => !v)}
                    className="text-[11px] font-medium text-[#0F4C5C] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {creatingNewCityMode ? 'Pilih yang ada' : '+ Kota baru'}
                  </button>
                </div>
                {creatingNewCityMode || db.cities.length === 0 ? (
                  <input
                    id="quick-city-select"
                    type="text"
                    value={newCityInput}
                    onChange={(e) => setNewCityInput(e.target.value)}
                    maxLength={60}
                    placeholder="Ketik nama kota baru..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                  />
                ) : (
                  <select
                    id="quick-city-select"
                    value={selectedCityId}
                    onChange={(e) => setSelectedCityId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                  >
                    {db.cities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="quick-place-notes"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Catatan Singkat (Opsional)
                </label>
                <input
                  id="quick-place-notes"
                  type="text"
                  value={placeNotes}
                  onChange={(e) => setPlaceNotes(e.target.value)}
                  maxLength={500}
                  placeholder="Tips jam berkunjung atau menu..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                />
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="quick-contributor"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Nama Anda
                </label>
                <input
                  id="quick-contributor"
                  type="text"
                  value={contributor}
                  onChange={(e) => setContributor(e.target.value)}
                  maxLength={40}
                  placeholder="Mis. Raka"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Rating:</span>
                  <StarRating value={placeRating} onChange={setPlaceRating} size="sm" />
                </div>

                <div className="flex items-center gap-2">
                  <VisitedDateControl
                    value={placeVisitedDate}
                    onChange={setPlaceVisitedDate}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={quickAddFileRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = e.target.files ? Array.from(e.target.files) : [];
                      if (files.length > 0) setPendingFiles((prev) => [...prev, ...files].slice(0, 10));
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => quickAddFileRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {pendingFiles.length > 0
                      ? `${pendingFiles.length} file dipilih`
                      : 'Foto / Video'}
                  </button>
                  {pendingFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPendingFiles([])}
                      aria-label="Hapus pilihan file"
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingPlace}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-4 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {submittingPlace ? 'Menyimpan...' : 'Tambah Tempat'}
              </button>
            </div>
          </form>
        </section>

        {/* Search & Filter Toolbar */}
        <section
          id="daftar-kota"
          className="flex flex-wrap items-center justify-between gap-3 pt-1"
        >
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama tempat, kota, atau catatan..."
              aria-label="Cari nama tempat"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cityFilterId}
              onChange={(e) => setCityFilterId(e.target.value)}
              aria-label="Filter berdasarkan kota"
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
            >
              <option value="all">Semua Kota ({db.cities.length})</option>
              {db.cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'rated', label: 'Ada Bintang' },
                  { id: 'unrated', label: 'Kosong' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRatingFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    ratingFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* City Columns Board */}
        {loadError && db.cities.length === 0 ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-10 text-center">
            <p className="text-sm font-medium text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchData()}
              className="mt-3 rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white hover:bg-rose-800 cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : loading && db.cities.length === 0 ? (
          <div className="flex gap-5 overflow-x-auto pb-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-96 w-[320px] shrink-0 animate-pulse rounded-2xl border border-slate-200 bg-white p-4"
              />
            ))}
          </div>
        ) : visibleCities.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <MapPin className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {normalizedQuery || ratingFilter !== 'all'
                ? 'Tidak ada tempat yang cocok dengan pencarian'
                : 'Belum ada kolom kota'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {normalizedQuery || ratingFilter !== 'all'
                ? 'Coba ubah kata kunci pencarian atau reset filter.'
                : 'Tambahkan kota pertama untuk mulai menyusun daftar perjalanan bersama.'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (normalizedQuery || ratingFilter !== 'all' || cityFilterId !== 'all') {
                  setSearchQuery('');
                  setRatingFilter('all');
                  setCityFilterId('all');
                } else {
                  setShowAddCityModal(true);
                }
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3B47] cursor-pointer"
            >
              {normalizedQuery || ratingFilter !== 'all' || cityFilterId !== 'all'
                ? 'Reset Filter'
                : 'Tambah Kota Pertama'}
            </button>
          </div>
        ) : (
          <section
            aria-label="Kolom daftar tempat per kota"
            className="board-scroll flex items-start gap-5 overflow-x-auto pb-6"
          >
            {visibleCities.map((city) => {
              const allCityPlaces = db.places.filter((p) => p.cityId === city.id);
              const displayedPlaces = allCityPlaces.filter((p) => {
                const qOk =
                  !normalizedQuery ||
                  city.name.toLowerCase().includes(normalizedQuery) ||
                  p.name.toLowerCase().includes(normalizedQuery) ||
                  p.notes.toLowerCase().includes(normalizedQuery) ||
                  p.addedBy.toLowerCase().includes(normalizedQuery);
                const rOk =
                  ratingFilter === 'all' ||
                  (ratingFilter === 'rated' && p.rating !== null) ||
                  (ratingFilter === 'unrated' && p.rating === null);
                return qOk && rOk;
              });

              // Collect all photos & videos from every place in this city for the city collage
              const collageEntries: LightboxEntry[] = [];
              for (const place of allCityPlaces) {
                for (const media of place.media) {
                  collageEntries.push({
                    media,
                    placeId: place.id,
                    placeName: place.name,
                    cityName: city.name,
                  });
                }
              }

              return (
                <article
                  key={city.id}
                  className="flex w-[328px] shrink-0 flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                >
                  {/* City Header */}
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingCityId === city.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRenameCity(city.id);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editingCityName}
                            onChange={(e) => setEditingCityName(e.target.value)}
                            maxLength={60}
                            className="h-8 w-full rounded-md border border-[#0F4C5C] px-2 text-sm font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-[#0F4C5C] px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                          >
                            OK
                          </button>
                        </form>
                      ) : (
                        <>
                          <h2 className="truncate text-lg font-semibold tracking-tight text-slate-900">
                            {city.name}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                            {allCityPlaces.length} tempat · {collageEntries.length} media
                          </p>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCollageCity(city);
                          setCollageModalOpen(true);
                        }}
                        title={`Buka kolase ${city.name}`}
                        aria-label={`Buka kolase ${city.name}`}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0F4C5C] cursor-pointer"
                      >
                        <Images className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCityId(city.id);
                          setEditingCityName(city.name);
                        }}
                        title={`Ubah nama ${city.name}`}
                        aria-label={`Ubah nama ${city.name}`}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteCityId(confirmDeleteCityId === city.id ? null : city.id)
                        }
                        title={`Hapus kota ${city.name}`}
                        aria-label={`Hapus kota ${city.name}`}
                        className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {confirmDeleteCityId === city.id && (
                    <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs">
                      <span className="text-rose-800">Hapus kota &amp; isinya?</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleDeleteCity(city.id)}
                          className="rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCityId(null)}
                          className="rounded bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  )}

                  {/* City Photo & Video Collage */}
                  <div className="mb-4">
                    <CityCollagePreview
                      cityName={city.name}
                      entries={collageEntries}
                      onOpenCollage={() => {
                        setCollageCity(city);
                        setCollageModalOpen(true);
                      }}
                    />
                  </div>

                  {/* Automatically Numbered Places List */}
                  <div className="space-y-0 divide-y divide-slate-100">
                    {displayedPlaces.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        Belum ada tempat di kota ini.
                      </p>
                    ) : (
                      displayedPlaces.map((place, index) => {
                        const orderLabel = String(index + 1).padStart(2, '0');
                        const placeLightboxEntries: LightboxEntry[] = place.media.map((m) => ({
                          media: m,
                          placeId: place.id,
                          placeName: place.name,
                          cityName: city.name,
                        }));
                        const isUploadingHere = uploadingPlaceId === place.id;

                        return (
                          <div key={place.id} className="py-3.5 first:pt-1 last:pb-2">
                            <div className="flex items-start gap-2.5">
                              {/* Auto sequential number */}
                              <span className="mt-0.5 font-mono text-xs font-medium tabular-nums text-slate-400 shrink-0">
                                {orderLabel}
                              </span>

                              <div className="min-w-0 flex-1 space-y-2">
                                <div>
                                  <h3 className="text-sm font-semibold leading-snug text-slate-900">
                                    {place.name}
                                  </h3>
                                  {place.notes && (
                                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 line-clamp-2">
                                      {place.notes}
                                    </p>
                                  )}
                                  <p className="mt-1 text-[11px] text-slate-400">
                                    Oleh {place.addedBy}
                                  </p>
                                </div>

                                {/* Flexible Star Rating + Optional Visited Date */}
                                <div className="space-y-1">
                                  <StarRating
                                    value={place.rating}
                                    onChange={(next) => void handleUpdateRating(place.id, next)}
                                    size="sm"
                                  />
                                  <div>
                                    <VisitedDateControl
                                      value={place.visitedDate}
                                      onChange={(next) => void handleUpdateVisitedDate(place.id, next)}
                                    />
                                  </div>
                                </div>

                                {/* Media thumbnails per place */}
                                {place.media.length > 0 && (
                                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                                    {place.media.slice(0, 4).map((media, mIdx) => (
                                      <button
                                        key={media.id}
                                        type="button"
                                        onClick={() =>
                                          setLightboxState({
                                            entries: placeLightboxEntries,
                                            index: mIdx,
                                          })
                                        }
                                        title={`${media.originalName} (${
                                          media.nextcloudStatus === 'backed_up'
                                            ? 'Tersimpan di Nextcloud'
                                            : media.nextcloudStatus === 'pending'
                                            ? 'Sedang proses backup'
                                            : media.nextcloudStatus === 'failed'
                                            ? 'Backup Nextcloud gagal'
                                            : 'Tersimpan lokal'
                                        })`}
                                        className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/80 transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
                                      >
                                        <MediaThumb
                                          item={media}
                                          alt={place.name}
                                          className="h-full w-full"
                                        />
                                        <span
                                          className="pointer-events-none absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-black/55 text-white"
                                          aria-hidden="true"
                                        >
                                          {media.nextcloudStatus === 'backed_up' ? (
                                            <Cloud className="h-2.5 w-2.5 text-emerald-300" />
                                          ) : (
                                            <CloudOff className="h-2.5 w-2.5 text-slate-200" />
                                          )}
                                        </span>
                                      </button>
                                    ))}
                                    {place.media.length > 4 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLightboxState({
                                            entries: placeLightboxEntries,
                                            index: 4,
                                          })
                                        }
                                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-mono text-xs font-medium text-slate-600 hover:bg-slate-200 cursor-pointer"
                                      >
                                        +{place.media.length - 4}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Place action row */}
                                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] font-medium text-slate-500">
                                  <label className="inline-flex items-center gap-1 transition-colors hover:text-[#0F4C5C] cursor-pointer">
                                    <Upload className="h-3 w-3" />
                                    <span>{isUploadingHere ? 'Mengunggah...' : 'Foto/Video'}</span>
                                    <input
                                      type="file"
                                      accept="image/*,video/*"
                                      multiple
                                      disabled={isUploadingHere}
                                      className="hidden"
                                      onChange={(e) => {
                                        if (e.target.files && e.target.files.length > 0) {
                                          void handleUploadMedia(place.id, e.target.files);
                                          e.target.value = '';
                                        }
                                      }}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => setEditingPlaceId(place.id)}
                                    className="inline-flex items-center gap-1 transition-colors hover:text-slate-900 cursor-pointer"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    Edit
                                  </button>
                                  {confirmDeletePlaceId === place.id ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeletePlace(place.id)}
                                        className="text-rose-600 hover:underline cursor-pointer"
                                      >
                                        Ya, hapus
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeletePlaceId(null)}
                                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                      >
                                        Batal
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeletePlaceId(place.id)}
                                      className="inline-flex items-center gap-1 transition-colors hover:text-rose-600 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      Hapus
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Quick shortcut at bottom of column */}
                  <button
                    type="button"
                    onClick={() => focusQuickAddForCity(city.id)}
                    className="mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-200 text-xs font-medium text-slate-600 transition-colors hover:border-[#0F4C5C]/40 hover:bg-slate-50 hover:text-[#0F4C5C] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Tambah tempat di {city.name}
                  </button>
                </article>
              );
            })}

            {/* Add new city column card */}
            <button
              type="button"
              onClick={() => setShowAddCityModal(true)}
              className="flex min-h-[200px] w-[260px] shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/50 px-5 py-8 text-center transition-colors hover:border-[#0F4C5C]/50 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                <Plus className="h-5 w-5" />
              </span>
              <span className="text-sm font-semibold text-slate-800">Tambah Kota Baru</span>
              <span className="text-xs text-slate-500">
                Otomatis membuat kolom &amp; kolase baru
              </span>
            </button>
          </section>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <span>Travel List Npl&amp;Er</span>
        </div>
      </footer>

      {/* Add City Modal */}
      {showAddCityModal && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Kota Baru"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddCityModal(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900">Tambah Kota Baru</h2>
              <button
                type="button"
                onClick={() => setShowAddCityModal(false)}
                aria-label="Tutup modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCity} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Kota
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  maxLength={60}
                  value={modalCityName}
                  onChange={(e) => setModalCityName(e.target.value)}
                  placeholder="Contoh: Lombok, Malang, Makassar..."
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCityModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCity}
                  className="rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3B47] disabled:opacity-60 cursor-pointer"
                >
                  {savingCity ? 'Menambahkan...' : 'Buat Kolom Kota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Place Modal */}
      <EditPlaceModal
        place={activeEditingPlace}
        cities={db.cities}
        onClose={() => setEditingPlaceId(null)}
        onSave={handleSavePlaceEdit}
        onUploadMedia={handleUploadMedia}
        onDeleteMedia={handleDeleteMedia}
        onDeletePlace={handleDeletePlace}
      />

      {/* City Collage Modal */}
      <CityCollageModal
        isOpen={collageModalOpen}
        city={collageCity}
        cities={db.cities}
        places={db.places}
        onClose={() => setCollageModalOpen(false)}
        onOpenLightbox={(entries, index) => setLightboxState({ entries, index })}
        onUploadMedia={handleUploadMedia}
      />

      {/* Fullscreen Lightbox */}
      <LightboxModal
        entries={lightboxState.entries}
        activeIndex={lightboxState.index}
        onClose={() => setLightboxState({ entries: [], index: null })}
        onNavigate={(nextIndex) => setLightboxState((prev) => ({ ...prev, index: nextIndex }))}
        onDeleteMedia={handleDeleteMedia}
      />

      {/* Non-blocking Toasts */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-xs"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
                toast.kind === 'ok'
                  ? 'border-slate-200 bg-slate-900 text-white'
                  : 'border-rose-200 bg-rose-600 text-white'
              }`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
