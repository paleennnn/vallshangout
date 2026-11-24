import type { SupabaseClient } from '@supabase/supabase-js';
import { captchaOptions } from './captcha';

export const NAME_MAX = 40;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateName(raw: string): Result<string> {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Nama tidak boleh kosong.' };
  if (name.length > NAME_MAX) return { ok: false, error: `Nama maksimal ${NAME_MAX} karakter.` };
  return { ok: true, value: name };
}

export function validateEmail(raw: string): Result<string> {
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { ok: false, error: 'Format email belum benar.' };
  }
  return { ok: true, value: email };
}

/** Kode sekali pakai dari email: 6 sampai 10 digit (spasi diabaikan). */
export function validateCode(raw: string): Result<string> {
  const code = raw.replace(/\s+/g, '');
  if (!/^\d{6,10}$/.test(code)) return { ok: false, error: 'Kode terdiri dari 6 sampai 10 angka.' };
  return { ok: true, value: code };
}

type Context = 'link' | 'signin' | 'verify';
interface AuthLikeError {
  code?: string;
  status?: number;
  message?: string;
  name?: string;
}

/** Pesan galat Supabase Auth dalam bahasa Indonesia; yang tidak dikenali dibuat umum, bukan teks mentah. */
export function authErrorMessage(e: unknown, context: Context): string {
  const err = (e ?? {}) as AuthLikeError;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();

  if (code === 'email_exists' || msg.includes('already been registered') || msg.includes('already registered')) {
    return 'Email ini sudah dipakai akun lain. Pakai "Masuk dengan email" di bawah. Hangout dari akun anonim ini tidak ikut pindah.';
  }
  if (code === 'otp_disabled' || msg.includes('signups not allowed') || (context === 'signin' && msg.includes('user not found'))) {
    return 'Email ini belum terhubung ke akun mana pun. Hubungkan dulu di akun yang sedang kamu pakai.';
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || err.status === 429 || msg.includes('rate limit') || msg.includes('seconds')) {
    return 'Terlalu sering meminta kode. Tunggu beberapa saat, lalu coba lagi.';
  }
  if (code === 'otp_expired' || msg.includes('expired') || msg.includes('invalid') || code === 'invalid_credentials') {
    return context === 'verify' ? 'Kode salah atau sudah kedaluwarsa. Periksa lagi atau minta kode baru.' : 'Permintaan tidak valid. Coba lagi.';
  }
  if (code === 'captcha_failed' || msg.includes('captcha')) {
    return 'Verifikasi keamanan gagal. Muat ulang halaman lalu coba lagi.';
  }
  if (err.name === 'AuthRetryableFetchError' || msg.includes('failed to fetch') || msg.includes('network')) {
    return 'Tidak bisa menghubungi server. Periksa koneksi internetmu.';
  }
  return 'Terjadi kesalahan. Coba lagi.';
}

/**
 * Mengganti nama tampilan di profil dan di semua baris peserta milikmu (nama di room disalin saat
 * bergabung, jadi tidak ikut berubah dengan sendirinya).
 */
export async function saveDisplayName(sb: SupabaseClient, userId: string, raw: string): Promise<string> {
  const name = validateName(raw);
  if (!name.ok) throw new Error(name.error);
  const profile = await sb.from('profiles').update({ display_name: name.value }).eq('id', userId).select('id');
  if (profile.error) throw new Error(`Gagal menyimpan nama: ${profile.error.message}`);
  if (!profile.data || profile.data.length === 0) throw new Error('Profilmu belum ditemukan. Muat ulang halaman lalu coba lagi.');
  const rooms = await sb.from('hangout_participants').update({ name: name.value }).eq('user_id', userId);
  if (rooms.error) throw new Error(`Nama profil tersimpan, tetapi nama di room gagal diperbarui: ${rooms.error.message}`);
  return name.value;
}

async function check(promise: PromiseLike<{ error: unknown }>, context: Context) {
  const { error } = await promise;
  if (error) throw new Error(authErrorMessage(error, context));
}

/** Akun anonim: minta kode konfirmasi ke email yang akan dihubungkan. */
export async function requestEmailLink(sb: SupabaseClient, email: string) {
  await check(sb.auth.updateUser({ email }), 'link');
}

/** Konfirmasi kode; setelah ini akun anonim menjadi akun permanen dengan data yang sama. */
export async function confirmEmailLink(sb: SupabaseClient, email: string, code: string) {
  await check(sb.auth.verifyOtp({ email, token: code, type: 'email_change' }), 'verify');
  await sb.auth.refreshSession();
}

/** Perangkat baru atau data browser hilang: minta kode masuk ke email yang sudah terhubung. */
export async function requestSignInCode(sb: SupabaseClient, email: string) {
  const captcha = await captchaOptions();
  await check(sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, ...captcha } }), 'signin');
}

export async function confirmSignIn(sb: SupabaseClient, email: string, code: string) {
  await check(sb.auth.verifyOtp({ email, token: code, type: 'email' }), 'verify');
}
