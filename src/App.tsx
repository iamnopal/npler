import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Edit3,
  Images,
  LogIn,
  LogOut,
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
import { LoginModal } from './components/LoginModal';
import { MediaThumb } from './components/MediaThumb';
import { StarRating } from './components/StarRating';
import { VisitedDateControl } from './components/VisitedDateInput';
import {
  auth,
  checkIsAdminUid,
  extractFriendlyFirestoreError,
  reloadCurrentUser,
  sendVerificationEmailToCurrentUser,
  signOutUser,
} from './lib/firebase';
import {
  createCityFirestore,
  createMediaRecordFirestore,
  createPlaceFirestore,
  deleteCityFirestore,
  deleteMediaRecordFirestore,
  deletePlaceFirestore,
  generateMediaId,
  renameCityFirestore,
  seedStarterDataToFirestore,
  subscribeTravelDatabase,
  updatePlaceDetailsFirestore,
  updatePlaceRatingFirestore,
  updatePlaceVisitedDateFirestore,
} from './lib/firestoreStore';
import {
  deleteFileFromNextcloud,
  isNextcloudProxyConfigured,
  MEDIA_FILE_ACCEPT,
  uploadFileToNextcloud,
} from './lib/nextcloudClient';
import type { CityColumn, TravelDatabase } from './types';

const STORAGE_NAME_KEY = 'npler_travel_contributor_v1';

interface ToastMessage {
  id: number;
  kind: 'ok' | 'err';
  text: string;
}

export default function App() {
  const [db, setDb] = useState<TravelDatabase>({ cities: [], places: [], updatedAt: '' });
  const [loadingDb, setLoadingDb] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminUid, setIsAdminUid] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [verifyingEmail, setVerifyingEmail] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const autoOpenedLoginRef = useRef(false);
  const [seeding, setSeeding] = useState(false);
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

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, contributor);
    } catch {
      // ignore storage errors
    }
  }, [contributor]);

  // Track Firebase Auth state & auto-open login popup once on page load when signed out
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setIsAdminUid(false);
        if (!autoOpenedLoginRef.current) {
          autoOpenedLoginRef.current = true;
          setShowLoginModal(true);
        }
        return;
      }

      if (nextUser.displayName) {
        setContributor((prev) => prev || nextUser.displayName!.split(' ')[0].slice(0, 40));
      }

      if (nextUser.emailVerified) {
        setIsAdminUid(false);
      } else {
        void checkIsAdminUid(nextUser.uid).then((ok) => {
          if (active) setIsAdminUid(ok);
        });
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Subscribe live to Firestore (public non-PII travel list synced across every browser)
  useEffect(() => {
    setLoadingDb(true);
    setDbError(null);
    const unsub = subscribeTravelDatabase(
      (nextDb, flags) => {
        setDb(nextDb);
        if (flags.citiesLoaded && flags.placesLoaded && flags.mediaLoaded) {
          setLoadingDb(false);
        }
      },
      (err) => {
        setLoadingDb(false);
        setDbError(extractFriendlyFirestoreError(err));
      }
    );
    return unsub;
  }, []);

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

  const canUserWrite = Boolean(user && (user.emailVerified || isAdminUid));

  const requireSignedInUser = useCallback((): User | null => {
    if (!user) {
      setShowLoginModal(true);
      pushToast('err', 'Masuk terlebih dahulu agar perubahan tersimpan dan tidak hilang saat di-refresh.');
      return null;
    }
    if (!user.emailVerified && !isAdminUid) {
      pushToast('err', 'Akun ini belum diizinkan menulis ke Firestore. Hubungkan UID akun ke koleksi admins atau verifikasi email.');
      return null;
    }
    return user;
  }, [isAdminUid, pushToast, user]);

  const handleSendVerification = async () => {
    setVerifyingEmail(true);
    try {
      await sendVerificationEmailToCurrentUser();
      pushToast('ok', 'Link verifikasi sudah dikirim ke email Anda. Cek kotak masuk / spam.');
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal mengirim email verifikasi.');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    setVerifyingEmail(true);
    try {
      const refreshed = await reloadCurrentUser();
      if (refreshed?.emailVerified) {
        setUser(refreshed);
        pushToast('ok', 'Email sudah terverifikasi! Sekarang Anda bisa menyimpan data.');
      } else {
        pushToast('err', 'Email belum terverifikasi. Klik link di email Anda terlebih dahulu.');
      }
    } catch (err) {
      pushToast('err', err instanceof Error ? err.message : 'Gagal memeriksa status verifikasi.');
    } finally {
      setVerifyingEmail(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      pushToast('ok', 'Berhasil keluar.');
    } catch {
      pushToast('err', 'Gagal keluar dari akun.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSeedStarter = async () => {
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    setSeeding(true);
    try {
      await seedStarterDataToFirestore(activeUser);
      pushToast('ok', 'Data awal berhasil dimuat ke Firestore.');
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    } finally {
      setSeeding(false);
    }
  };

  // Nextcloud upload proxy + Firestore metadata sync
  const handleUploadMedia = useCallback(
    async (placeId: string, files: FileList | File[]) => {
      const activeUser = requireSignedInUser();
      if (!activeUser) throw new Error('Belum masuk akun Google.');
      const list = Array.from(files).slice(0, 10);
      if (list.length === 0) return;

      if (!isNextcloudProxyConfigured()) {
        const msg =
          'Proxy Nextcloud belum aktif. Atur VITE_NEXTCLOUD_PROXY_URL (nextcloud-bridge.php) agar foto/video tersimpan ke Nextcloud dan tampil di semua browser.';
        pushToast('err', msg);
        throw new Error(msg);
      }

      const place = db.places.find((p) => p.id === placeId);
      const city = place ? db.cities.find((c) => c.id === place.cityId) : undefined;
      if (!place || !city) {
        pushToast('err', 'Tempat atau kota tidak ditemukan.');
        return;
      }

      setUploadingPlaceId(placeId);
      try {
        const idToken = await activeUser.getIdToken();
        const author = contributor.trim() || activeUser.displayName || 'Anonim';
        let uploaded = 0;

        for (const file of list) {
          const mediaId = generateMediaId();
          const result = await uploadFileToNextcloud({
            file,
            citySlug: city.slug,
            cityId: city.id,
            placeId: place.id,
            mediaId,
            uploadedBy: author,
            idToken,
          });
          await createMediaRecordFirestore(activeUser, {
            id: mediaId,
            placeId: place.id,
            cityId: city.id,
            type: result.type,
            url: result.url,
            filename: result.filename,
            originalName: result.originalName,
            mimeType: result.mimeType,
            size: result.size,
            uploadedBy: author,
            nextcloudStatus: 'backed_up',
            nextcloudPath: result.nextcloudPath,
            source: 'upload',
          });
          uploaded += 1;
        }

        pushToast('ok', `${uploaded} media tersimpan di Nextcloud & tersinkron ke semua browser.`);
      } catch (err) {
        const msg = extractFriendlyFirestoreError(err);
        pushToast('err', msg);
        throw err;
      } finally {
        setUploadingPlaceId(null);
      }
    },
    [contributor, db.cities, db.places, pushToast, requireSignedInUser]
  );

  const handleQuickAddPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeUser = requireSignedInUser();
    if (!activeUser) return;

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
      const author = contributor.trim() || activeUser.displayName || 'Anonim';
      const created = await createPlaceFirestore(activeUser, db.cities, {
        name: trimmedName,
        cityId: useNewCity ? undefined : selectedCityId,
        cityName: useNewCity ? trimmedNewCity : undefined,
        notes: placeNotes.trim(),
        addedBy: author,
        rating: placeRating,
        visitedDate: placeVisitedDate,
      });

      setSelectedCityId(created.city.id);

      if (pendingFiles.length > 0) {
        if (!isNextcloudProxyConfigured()) {
          pushToast(
            'err',
            `"${trimmedName}" tersimpan ke Firestore, namun foto/video belum diunggah karena proxy Nextcloud belum aktif.`
          );
        } else {
          setUploadingPlaceId(created.placeId);
          try {
            const idToken = await activeUser.getIdToken();
            let uploaded = 0;
            for (const file of pendingFiles.slice(0, 10)) {
              const mediaId = generateMediaId();
              const res = await uploadFileToNextcloud({
                file,
                citySlug: created.city.slug,
                cityId: created.city.id,
                placeId: created.placeId,
                mediaId,
                uploadedBy: author,
                idToken,
              });
              await createMediaRecordFirestore(activeUser, {
                id: mediaId,
                placeId: created.placeId,
                cityId: created.city.id,
                type: res.type,
                url: res.url,
                filename: res.filename,
                originalName: res.originalName,
                mimeType: res.mimeType,
                size: res.size,
                uploadedBy: author,
                nextcloudStatus: 'backed_up',
                nextcloudPath: res.nextcloudPath,
                source: 'upload',
              });
              uploaded += 1;
            }
            pushToast(
              'ok',
              `"${trimmedName}" dan ${uploaded} media Nextcloud ditambahkan ke ${created.city.name}.`
            );
          } catch (uploadErr) {
            pushToast(
              'err',
              `Tempat tersimpan, namun upload Nextcloud gagal: ${extractFriendlyFirestoreError(uploadErr)}`
            );
          } finally {
            setUploadingPlaceId(null);
          }
        }
      } else {
        pushToast('ok', `"${trimmedName}" ditambahkan ke ${created.city.name}.`);
      }

      setPlaceName('');
      setPlaceNotes('');
      setPlaceRating(null);
      setPlaceVisitedDate(null);
      setPendingFiles([]);
      setNewCityInput('');
      setCreatingNewCityMode(false);
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    } finally {
      setSubmittingPlace(false);
    }
  };

  const handleUpdateRating = async (placeId: string, rating: number | null) => {
    if (!requireSignedInUser()) return;
    try {
      await updatePlaceRatingFirestore(placeId, rating);
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    }
  };

  const handleUpdateVisitedDate = async (placeId: string, visitedDate: string | null) => {
    if (!requireSignedInUser()) return;
    try {
      await updatePlaceVisitedDateFirestore(placeId, visitedDate);
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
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
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    await updatePlaceDetailsFirestore(activeUser, db.cities, placeId, payload);
    pushToast('ok', `Perubahan "${payload.name}" tersinkron ke Firestore.`);
  };

  const handleDeletePlace = async (placeId: string) => {
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    try {
      const { deletedNextcloudPaths } = await deletePlaceFirestore(db, placeId);
      setConfirmDeletePlaceId(null);
      if (deletedNextcloudPaths.length > 0 && isNextcloudProxyConfigured()) {
        const idToken = await activeUser.getIdToken();
        for (const p of deletedNextcloudPaths) {
          void deleteFileFromNextcloud({ nextcloudPath: p, idToken });
        }
      }
      pushToast('ok', 'Tempat berhasil dihapus.');
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    }
  };

  const handleDeleteMedia = async (placeId: string, mediaId: string) => {
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    try {
      const place = db.places.find((p) => p.id === placeId);
      const media = place?.media.find((m) => m.id === mediaId);
      await deleteMediaRecordFirestore(mediaId);
      if (media?.nextcloudPath && isNextcloudProxyConfigured()) {
        const idToken = await activeUser.getIdToken();
        void deleteFileFromNextcloud({ nextcloudPath: media.nextcloudPath, idToken });
      }
      setLightboxState((prev) => ({
        ...prev,
        entries: prev.entries.filter((entry) => entry.media.id !== mediaId),
      }));
      pushToast('ok', 'Media dihapus.');
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    }
  };

  const handleCreateCity = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    const trimmed = modalCityName.trim();
    if (!trimmed) return;
    setSavingCity(true);
    try {
      const res = await createCityFirestore(
        activeUser,
        db.cities,
        trimmed,
        contributor.trim() || activeUser.displayName || 'Anonim'
      );
      setSelectedCityId(res.city.id);
      setModalCityName('');
      setShowAddCityModal(false);
      pushToast(
        'ok',
        res.alreadyExisted
          ? `Kota "${trimmed}" sudah ada di papan.`
          : `Kolom kota "${trimmed}" ditambahkan.`
      );
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    } finally {
      setSavingCity(false);
    }
  };

  const handleRenameCity = async (cityId: string) => {
    if (!requireSignedInUser()) return;
    const trimmed = editingCityName.trim();
    if (!trimmed) {
      setEditingCityId(null);
      return;
    }
    try {
      await renameCityFirestore(cityId, trimmed);
      setEditingCityId(null);
      pushToast('ok', `Nama kota diubah menjadi "${trimmed}".`);
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
    }
  };

  const handleDeleteCity = async (cityId: string) => {
    const activeUser = requireSignedInUser();
    if (!activeUser) return;
    try {
      const { deletedNextcloudPaths } = await deleteCityFirestore(db, cityId);
      setConfirmDeleteCityId(null);
      if (deletedNextcloudPaths.length > 0 && isNextcloudProxyConfigured()) {
        const idToken = await activeUser.getIdToken();
        for (const p of deletedNextcloudPaths) {
          void deleteFileFromNextcloud({ nextcloudPath: p, idToken });
        }
      }
      pushToast('ok', 'Kolom kota dihapus.');
    } catch (err) {
      pushToast('err', extractFriendlyFirestoreError(err));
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

            <div className="flex items-center gap-2 shrink-0">
              {user ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={authBusy}
                  title={`Keluar dari ${user.email || 'Google'}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden sm:inline">
                    {user.displayName?.split(' ')[0] || 'Keluar'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowLoginModal(true)}
                  disabled={authBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5 text-[#0F4C5C]" />
                  Masuk
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!requireSignedInUser()) return;
                  setShowAddCityModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Kota
              </button>
            </div>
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

        {/* Auth reminder banner (only shown when signed out or unverified non-admin) */}
        {authReady && !user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <span>
              Masuk terlebih dahulu sebelum menambah atau mengedit tempat agar perubahan tersimpan
              ke Firestore dan tidak hilang saat halaman di-refresh.
            </span>
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Masuk Sekarang
            </button>
          </div>
        ) : user && !canUserWrite ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <span>
              Akun belum terhubung sebagai penulis Firestore. Tambahkan UID{' '}
              <span className="font-mono font-semibold">{user.uid}</span> ke koleksi{' '}
              <span className="font-mono">admins</span> atau verifikasi email.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={verifyingEmail}
                onClick={() => void handleSendVerification()}
                className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                Kirim Verifikasi
              </button>
              <button
                type="button"
                disabled={verifyingEmail}
                onClick={() => void handleRefreshVerification()}
                className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                Sudah Verifikasi
              </button>
            </div>
          </div>
        ) : null}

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
                    accept={MEDIA_FILE_ACCEPT}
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
        {loadingDb ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center text-xs text-slate-500">
            Menyinkronkan data perjalanan dari Firestore...
          </div>
        ) : dbError ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-10 text-center">
            <p className="text-sm font-semibold text-rose-800">Gagal memuat data Firestore</p>
            <p className="mt-1 text-xs text-rose-700">{dbError}</p>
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
                : user
                  ? 'Tambahkan kota pertama atau muat data contoh untuk mulai.'
                  : 'Masuk terlebih dahulu untuk mulai menambahkan kota & tempat.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (normalizedQuery || ratingFilter !== 'all' || cityFilterId !== 'all') {
                    setSearchQuery('');
                    setRatingFilter('all');
                    setCityFilterId('all');
                  } else if (!user) {
                    setShowLoginModal(true);
                  } else {
                    setShowAddCityModal(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3B47] cursor-pointer"
              >
                {normalizedQuery || ratingFilter !== 'all' || cityFilterId !== 'all'
                  ? 'Reset Filter'
                  : user
                    ? 'Tambah Kota Pertama'
                    : 'Masuk'}
              </button>
              {user && db.cities.length === 0 && !normalizedQuery && ratingFilter === 'all' && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeedStarter()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  {seeding ? 'Memuat...' : 'Muat Data Contoh'}
                </button>
              )}
            </div>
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
                                        title={media.originalName}
                                        className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200/80 transition-transform hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
                                      >
                                        <MediaThumb
                                          item={media}
                                          alt={place.name}
                                          className="h-full w-full"
                                        />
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
                                      accept={MEDIA_FILE_ACCEPT}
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

      {/* Login Modal (Email/Password + Google) */}
      <LoginModal
        isOpen={showLoginModal}
        onClose={() => setShowLoginModal(false)}
        onSuccess={(label) => pushToast('ok', `Masuk sebagai ${label}.`)}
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
