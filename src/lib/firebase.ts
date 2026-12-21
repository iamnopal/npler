import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const DEFAULT_ADMIN_EMAIL =
  (import.meta.env.VITE_ADMIN_EMAIL as string | undefined)?.trim() ||
  'admin@laraseastudio.co-id.id';

const ADMIN_DOMAIN = DEFAULT_ADMIN_EMAIL.includes('@')
  ? DEFAULT_ADMIN_EMAIL.split('@')[1]
  : 'laraseastudio.co-id.id';

export function resolveLoginEmail(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed === 'admin') return DEFAULT_ADMIN_EMAIL;
  if (trimmed.includes('@')) return trimmed;
  const safeUser = trimmed.replace(/[^a-z0-9._-]+/g, '');
  return safeUser ? `${safeUser}@${ADMIN_DOMAIN}` : '';
}

const ADMIN_UIDS = new Set<string>(['TlhebtexDUeTXZ3M4MNRVKcw8A02']);

export async function checkIsAdminUid(uid: string): Promise<boolean> {
  if (ADMIN_UIDS.has(uid)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function extractFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    const msg = parsed.error || raw;
    if (msg.includes('Quota exceeded') || msg.includes('Free daily')) {
      return 'Kuota harian Firestore sedang penuh. Kuota akan direset besok.';
    }
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      return 'Akses ditolak. Pastikan Anda sudah masuk dengan akun yang emailnya terverifikasi.';
    }
    return msg;
  } catch {
    if (raw.includes('Quota exceeded') || raw.includes('Free daily')) {
      return 'Kuota harian Firestore sedang penuh. Kuota akan direset besok.';
    }
    if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
      return 'Akses ditolak. Pastikan Anda sudah masuk dengan akun yang emailnya terverifikasi.';
    }
    return raw;
  }
}

export function formatFirebaseAuthError(err: unknown, attemptedEmail?: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" belum didaftarkan di Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Login Email/Password belum diaktifkan di Firebase Console → Authentication → Sign-in method.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return attemptedEmail
        ? `Login ditolak oleh Firebase (${firebaseConfig.projectId}) untuk akun "${attemptedEmail}". Periksa di Firebase Console → Authentication → Users apakah email & password akun tersebut sudah sama persis (atau reset password akun itu).`
        : 'Username atau password tidak cocok dengan akun di Firebase Console → Authentication → Users.';
    case 'auth/invalid-email':
      return 'Format username atau email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/popup-closed-by-user':
      return 'Jendela login Google ditutup sebelum selesai.';
    case 'auth/popup-blocked':
      return 'Popup login Google diblokir browser.';
    default:
      return err instanceof Error ? err.message : 'Gagal masuk ke akun.';
  }
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithUsernameOrEmail(
  identifier: string,
  password: string
): Promise<User> {
  const email = resolveLoginEmail(identifier);
  if (!email) throw new Error('Masukkan username atau email terlebih dahulu.');
  if (!password) throw new Error('Masukkan password terlebih dahulu.');
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  if (!auth.currentUser) throw new Error('Belum ada pengguna yang masuk.');
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}
