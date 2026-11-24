import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/turnstile', () => ({ getTurnstileToken: vi.fn(async () => 'token-captcha') }));

import {
  authErrorMessage,
  confirmEmailLink,
  confirmSignIn,
  requestEmailLink,
  requestSignInCode,
  saveDisplayName,
  validateCode,
  validateEmail,
  validateName,
} from './account';

describe('validateName', () => {
  it('dirapikan: spasi ganda dan tepi dibuang', () => {
    expect(validateName('  Febyan   Valentino ')).toEqual({ ok: true, value: 'Febyan Valentino' });
  });
  it('kosong ditolak; 40 karakter boleh, 41 tidak', () => {
    expect(validateName('   ').ok).toBe(false);
    expect(validateName('x'.repeat(40)).ok).toBe(true);
    expect(validateName('x'.repeat(41))).toMatchObject({ ok: false, error: expect.stringMatching(/maksimal 40/) });
  });
});

describe('validateEmail', () => {
  it('dinormalkan ke huruf kecil tanpa spasi tepi', () => {
    expect(validateEmail('  Budi@Contoh.COM ')).toEqual({ ok: true, value: 'budi@contoh.com' });
  });
  it('format yang jelas salah ditolak', () => {
    for (const bad of ['', 'budi', 'budi@', '@contoh.com', 'budi@contoh', 'bu di@contoh.com', `${'a'.repeat(250)}@x.com`]) {
      expect(validateEmail(bad).ok).toBe(false);
    }
  });
});

describe('validateCode', () => {
  it('6 sampai 10 angka; spasi diabaikan', () => {
    expect(validateCode('123 456')).toEqual({ ok: true, value: '123456' });
    expect(validateCode('12345678')).toEqual({ ok: true, value: '12345678' });
  });
  it('terlalu pendek, terlalu panjang, atau bukan angka ditolak', () => {
    for (const bad of ['', '12345', '12345678901', '12a456', '12-456']) expect(validateCode(bad).ok).toBe(false);
  });
});

describe('authErrorMessage', () => {
  it('email sudah dipakai akun lain (hanya relevan saat menghubungkan)', () => {
    expect(authErrorMessage({ code: 'email_exists' }, 'link')).toMatch(/sudah dipakai akun lain.*tidak ikut pindah/);
    expect(authErrorMessage({ message: 'A user with this email address has already been registered' }, 'link')).toMatch(/sudah dipakai akun lain/);
  });
  it('email belum terhubung ke akun mana pun saat masuk', () => {
    expect(authErrorMessage({ code: 'otp_disabled' }, 'signin')).toMatch(/belum terhubung ke akun mana pun/);
    expect(authErrorMessage({ message: 'Signups not allowed for otp' }, 'signin')).toMatch(/belum terhubung/);
  });
  it('terlalu sering meminta kode', () => {
    expect(authErrorMessage({ code: 'over_email_send_rate_limit' }, 'link')).toMatch(/Terlalu sering/);
    expect(authErrorMessage({ status: 429 }, 'signin')).toMatch(/Terlalu sering/);
    expect(authErrorMessage({ message: 'For security purposes, you can only request this after 42 seconds' }, 'signin')).toMatch(/Terlalu sering/);
  });
  it('kode salah atau kedaluwarsa', () => {
    expect(authErrorMessage({ code: 'otp_expired' }, 'verify')).toMatch(/Kode salah atau sudah kedaluwarsa/);
    expect(authErrorMessage({ message: 'Token has expired or is invalid' }, 'verify')).toMatch(/Kode salah atau sudah kedaluwarsa/);
  });
  it('captcha gagal dan jaringan putus', () => {
    expect(authErrorMessage({ code: 'captcha_failed' }, 'signin')).toMatch(/Verifikasi keamanan gagal/);
    expect(authErrorMessage({ name: 'AuthRetryableFetchError' }, 'link')).toMatch(/Tidak bisa menghubungi server/);
    expect(authErrorMessage(new TypeError('Failed to fetch'), 'link')).toMatch(/Tidak bisa menghubungi server/);
  });
  it('galat tak dikenal diganti pesan umum, tidak membocorkan teks mentah', () => {
    const m = authErrorMessage({ message: 'internal: stack trace xyz' }, 'link');
    expect(m).toBe('Terjadi kesalahan. Coba lagi.');
    expect(authErrorMessage(undefined, 'link')).toBe('Terjadi kesalahan. Coba lagi.');
  });
});

/** Klien palsu yang mencatat panggilan dan urutannya. */
function fakeClient(over: { profileRows?: unknown[]; profileError?: unknown; roomsError?: unknown; authError?: unknown } = {}) {
  const calls: string[] = [];
  const rows = over.profileRows ?? [{ id: 'u1' }];
  const sb = {
    from(table: string) {
      return {
        update(payload: Record<string, unknown>) {
          return {
            eq(col: string, val: unknown) {
              calls.push(`${table}.update ${JSON.stringify(payload)} where ${col}=${val}`);
              const error = table === 'profiles' ? over.profileError ?? null : over.roomsError ?? null;
              const p = Promise.resolve({ error }) as Promise<{ error: unknown }> & { select: () => Promise<unknown> };
              p.select = async () => ({ data: rows, error });
              return p;
            },
          };
        },
      };
    },
    auth: {
      updateUser: vi.fn(async (a: unknown) => (calls.push(`updateUser ${JSON.stringify(a)}`), { error: over.authError ?? null })),
      verifyOtp: vi.fn(async (a: unknown) => (calls.push(`verifyOtp ${JSON.stringify(a)}`), { error: over.authError ?? null })),
      refreshSession: vi.fn(async () => (calls.push('refreshSession'), {})),
      signInWithOtp: vi.fn(async (a: unknown) => (calls.push(`signInWithOtp ${JSON.stringify(a)}`), { error: over.authError ?? null })),
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}

describe('saveDisplayName', () => {
  it('memperbarui profil lalu semua baris peserta milikmu, dengan nama yang sudah dirapikan', async () => {
    const { sb, calls } = fakeClient();
    expect(await saveDisplayName(sb, 'u1', '  Budi  Santoso ')).toBe('Budi Santoso');
    expect(calls).toEqual([
      'profiles.update {"display_name":"Budi Santoso"} where id=u1',
      'hangout_participants.update {"name":"Budi Santoso"} where user_id=u1',
    ]);
  });

  it('nama tidak valid: tanpa menyentuh database', async () => {
    const { sb, calls } = fakeClient();
    await expect(saveDisplayName(sb, 'u1', '  ')).rejects.toThrow(/tidak boleh kosong/);
    expect(calls).toEqual([]);
  });

  it('profil gagal diperbarui: berhenti sebelum mengubah nama di room', async () => {
    const { sb, calls } = fakeClient({ profileError: { message: 'denied' } });
    await expect(saveDisplayName(sb, 'u1', 'Budi')).rejects.toThrow(/Gagal menyimpan nama: denied/);
    expect(calls).toHaveLength(1);
  });

  it('profil tidak ditemukan (nol baris berubah)', async () => {
    const { sb } = fakeClient({ profileRows: [] });
    await expect(saveDisplayName(sb, 'u1', 'Budi')).rejects.toThrow(/Profilmu belum ditemukan/);
  });

  it('nama di room gagal diperbarui: pesan menjelaskan bahwa profil sudah tersimpan', async () => {
    const { sb } = fakeClient({ roomsError: { message: 'jaringan' } });
    await expect(saveDisplayName(sb, 'u1', 'Budi')).rejects.toThrow(/Nama profil tersimpan, tetapi nama di room gagal/);
  });
});

describe('alur email', () => {
  const snapshot = { ...process.env };
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
  afterEach(() => {
    process.env = { ...snapshot };
  });

  it('menghubungkan email: updateUser lalu verifikasi tipe email_change dan segarkan sesi', async () => {
    const { sb, calls } = fakeClient();
    await requestEmailLink(sb, 'budi@contoh.com');
    await confirmEmailLink(sb, 'budi@contoh.com', '123456');
    expect(calls).toEqual([
      'updateUser {"email":"budi@contoh.com"}',
      'verifyOtp {"email":"budi@contoh.com","token":"123456","type":"email_change"}',
      'refreshSession',
    ]);
  });

  it('kode salah: galat berbahasa Indonesia dan sesi tidak disegarkan', async () => {
    const { sb, calls } = fakeClient({ authError: { code: 'otp_expired' } });
    await expect(confirmEmailLink(sb, 'budi@contoh.com', '000000')).rejects.toThrow(/Kode salah atau sudah kedaluwarsa/);
    expect(calls).not.toContain('refreshSession');
  });

  it('email sudah terdaftar saat menghubungkan', async () => {
    const { sb } = fakeClient({ authError: { code: 'email_exists' } });
    await expect(requestEmailLink(sb, 'budi@contoh.com')).rejects.toThrow(/sudah dipakai akun lain/);
  });

  it('masuk: tidak membuat akun baru untuk email yang tidak dikenal, dan captcha ikut bila dikonfigurasi', async () => {
    const { sb, calls } = fakeClient();
    await requestSignInCode(sb, 'budi@contoh.com');
    expect(calls[0]).toBe('signInWithOtp {"email":"budi@contoh.com","options":{"shouldCreateUser":false}}');

    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = 'site-key';
    await requestSignInCode(sb, 'budi@contoh.com');
    expect(calls[1]).toBe('signInWithOtp {"email":"budi@contoh.com","options":{"shouldCreateUser":false,"captchaToken":"token-captcha"}}');
  });

  it('konfirmasi masuk memakai tipe email (bukan email_change)', async () => {
    const { sb, calls } = fakeClient();
    await confirmSignIn(sb, 'budi@contoh.com', '654321');
    expect(calls).toEqual(['verifyOtp {"email":"budi@contoh.com","token":"654321","type":"email"}']);
  });

  it('email belum terhubung saat masuk', async () => {
    const { sb } = fakeClient({ authError: { code: 'otp_disabled' } });
    await expect(requestSignInCode(sb, 'asing@contoh.com')).rejects.toThrow(/belum terhubung ke akun mana pun/);
  });
});
