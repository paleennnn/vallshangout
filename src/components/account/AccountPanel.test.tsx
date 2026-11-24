// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  push: vi.fn(),
  router: null as unknown,
  ctx: { supabase: null as unknown, session: null as unknown, restored: true },
  auth: {
    updateUser: vi.fn(),
    verifyOtp: vi.fn(),
    refreshSession: vi.fn(),
    signInWithOtp: vi.fn(),
    signOut: vi.fn(),
  },
  profileName: 'Budi',
  updates: [] as string[],
  updateError: null as null | { message: string },
}));
h.router = { push: h.push };

vi.mock('next/navigation', () => ({ useRouter: () => h.router }));
vi.mock('@/components/SupabaseProvider', () => ({ useSupabase: () => h.ctx }));
vi.mock('@/lib/turnstile', () => ({ getTurnstileToken: vi.fn(async () => 'tok') }));

import { AccountPanel } from './AccountPanel';

const sb = {
  auth: h.auth,
  from: (table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: h.profileName }, error: null }) }) }),
    update: (payload: Record<string, unknown>) => ({
      eq: () => {
        h.updates.push(`${table}:${JSON.stringify(payload)}`);
        const p = Promise.resolve({ error: h.updateError }) as Promise<unknown> & { select: () => Promise<unknown> };
        p.select = async () => ({ data: [{ id: 'u1' }], error: h.updateError });
        return p;
      },
    }),
  }),
};

const anon = { user: { id: 'u1', is_anonymous: true, email: undefined } };
const permanent = { user: { id: 'u1', is_anonymous: false, email: 'budi@contoh.com' } };

beforeEach(() => {
  h.push.mockReset();
  for (const fn of Object.values(h.auth)) fn.mockReset().mockResolvedValue({ error: null });
  h.profileName = 'Budi';
  h.updates.length = 0;
  h.updateError = null;
  h.ctx.supabase = sb;
  h.ctx.session = anon;
  h.ctx.restored = true;
});
afterEach(cleanup);

const section = (title: string) => screen.getByRole('heading', { name: title }).closest('section')!;
const q = (title: string) => ({
  email: () => section(title).querySelector('input[type="email"]') as HTMLInputElement,
  code: () => section(title).querySelector('input[inputmode="numeric"]') as HTMLInputElement,
  btn: (name: RegExp | string) => Array.from(section(title).querySelectorAll('button')).find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? ''))) as HTMLButtonElement,
});

describe('<AccountPanel /> keadaan', () => {
  it('layanan tidak tersedia', () => {
    h.ctx.supabase = null;
    render(<AccountPanel />);
    expect(screen.getByText(/Layanan akun sedang tidak tersedia/)).toBeTruthy();
  });

  it('sesi belum dipulihkan: menunggu', () => {
    h.ctx.restored = false;
    render(<AccountPanel />);
    expect(screen.getByText('Memuat…')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Nama tampilan' })).toBeNull();
  });

  it('belum ada sesi: hanya bisa masuk (tanpa nama dan tanpa hubungkan), tanpa kotak persetujuan', () => {
    h.ctx.session = null;
    render(<AccountPanel />);
    expect(screen.getByText(/belum punya akun di browser ini/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Nama tampilan' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Hubungkan email' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Masuk dengan email' })).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('akun anonim: peringatan jelas, nama tampilan terisi, dan dua cara memakai email', async () => {
    render(<AccountPanel />);
    expect(screen.getByText('Akunmu belum diamankan')).toBeTruthy();
    expect(screen.getByText(/hangout dan hak host-mu hilang/)).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText(/Nama yang dilihat teman/) as HTMLInputElement).value).toBe('Budi'));
    expect(screen.getByRole('heading', { name: 'Hubungkan email' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Masuk dengan email' })).toBeTruthy();
  });

  it('akun terhubung: menampilkan email, tanpa peringatan dan tanpa bagian hubungkan atau masuk', async () => {
    h.ctx.session = permanent;
    render(<AccountPanel />);
    expect(screen.getByText('budi@contoh.com')).toBeTruthy();
    expect(screen.queryByText('Akunmu belum diamankan')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Hubungkan email' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Masuk dengan email' })).toBeNull();
    expect(screen.getByRole('button', { name: /Keluar/ })).toBeTruthy();
  });
});

describe('<AccountPanel /> nama tampilan', () => {
  it('menyimpan ke profil dan ke semua baris peserta, lalu memberi tahu', async () => {
    render(<AccountPanel />);
    const input = (await screen.findByLabelText(/Nama yang dilihat teman/)) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('Budi'));
    fireEvent.change(input, { target: { value: '  Budi  Santoso ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan nama' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Nama tersimpan, dan sudah berubah di semua room/);
    expect(h.updates).toEqual(['profiles:{"display_name":"Budi Santoso"}', 'hangout_participants:{"name":"Budi Santoso"}']);
    expect(input.value).toBe('Budi Santoso');
  });

  it('nama kosong tidak bisa disimpan', async () => {
    render(<AccountPanel />);
    const input = (await screen.findByLabelText(/Nama yang dilihat teman/)) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('Budi'));
    fireEvent.change(input, { target: { value: '   ' } });
    expect((screen.getByRole('button', { name: 'Simpan nama' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('gagal menyimpan: pesan galat', async () => {
    h.updateError = { message: 'jaringan' };
    render(<AccountPanel />);
    const input = (await screen.findByLabelText(/Nama yang dilihat teman/)) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('Budi'));
    fireEvent.change(input, { target: { value: 'Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan nama' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Gagal menyimpan nama/);
  });
});

describe('<AccountPanel /> menghubungkan email', () => {
  const link = q('Hubungkan email');

  it('kirim kode, masukkan kode, lalu akun menjadi terhubung', async () => {
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: '  Budi@Contoh.com ' } });
    fireEvent.click(link.btn('Kirim kode'));

    expect(await screen.findByText(/Kode dikirim ke/)).toBeTruthy();
    expect(h.auth.updateUser).toHaveBeenCalledWith({ email: 'budi@contoh.com' });
    fireEvent.change(link.code(), { target: { value: '123456' } });
    fireEvent.click(link.btn('Hubungkan email'));

    expect((await screen.findByText(/Email terhubung\. Sekarang kamu bisa masuk dari perangkat lain/)).getAttribute('role')).toBe('status');
    expect(h.auth.verifyOtp).toHaveBeenCalledWith({ email: 'budi@contoh.com', token: '123456', type: 'email_change' });
    expect(h.auth.refreshSession).toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Hubungkan email' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Masuk dengan email' })).toBeNull();
  });

  it('format email salah: pesan, tanpa memanggil server', async () => {
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: 'bukan-email' } });
    fireEvent.click(link.btn('Kirim kode'));
    expect((await screen.findByText('Format email belum benar.')).getAttribute('role')).toBe('alert');
    expect(h.auth.updateUser).not.toHaveBeenCalled();
  });

  it('email sudah dipakai akun lain: penjelasan, dan tetap di langkah email', async () => {
    h.auth.updateUser.mockResolvedValue({ error: { code: 'email_exists' } });
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: 'budi@contoh.com' } });
    fireEvent.click(link.btn('Kirim kode'));
    expect((await screen.findByText(/sudah dipakai akun lain/)).getAttribute('role')).toBe('alert');
    expect(screen.queryByText(/Kode dikirim ke/)).toBeNull();
  });

  it('kode salah: pesan galat dan bisa dicoba lagi', async () => {
    h.auth.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired' } });
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: 'budi@contoh.com' } });
    fireEvent.click(link.btn('Kirim kode'));
    await screen.findByText(/Kode dikirim ke/);
    fireEvent.change(link.code(), { target: { value: '000000' } });
    fireEvent.click(link.btn('Hubungkan email'));
    expect((await screen.findByText(/Kode salah atau sudah kedaluwarsa/)).getAttribute('role')).toBe('alert');
    expect(h.auth.refreshSession).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Hubungkan email' })).toBeTruthy();
  });

  it('kode yang bukan angka 6 sampai 10 digit ditolak sebelum dikirim', async () => {
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: 'budi@contoh.com' } });
    fireEvent.click(link.btn('Kirim kode'));
    await screen.findByText(/Kode dikirim ke/);
    fireEvent.change(link.code(), { target: { value: '123' } });
    fireEvent.click(link.btn('Hubungkan email'));
    expect(await screen.findByText('Kode terdiri dari 6 sampai 10 angka.')).toBeTruthy();
    expect(h.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it('kirim ulang dikunci selama hitung mundur; ganti email kembali ke langkah awal', async () => {
    render(<AccountPanel />);
    fireEvent.change(link.email(), { target: { value: 'budi@contoh.com' } });
    fireEvent.click(link.btn('Kirim kode'));
    await screen.findByText(/Kode dikirim ke/);
    const resend = link.btn(/Kirim ulang/);
    expect(resend.textContent).toMatch(/Kirim ulang \(\d+\)/);
    expect(resend.disabled).toBe(true);
    fireEvent.click(link.btn('Ganti email'));
    expect(link.email()).toBeTruthy();
    expect(screen.queryByText(/Kode dikirim ke/)).toBeNull();
  });
});

describe('<AccountPanel /> masuk dengan email', () => {
  const signin = q('Masuk dengan email');

  it('akun anonim: harus mencentang bahwa hangout tidak ikut pindah sebelum bisa meminta kode', async () => {
    render(<AccountPanel />);
    fireEvent.change(signin.email(), { target: { value: 'budi@contoh.com' } });
    expect(signin.btn('Kirim kode masuk').disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /hangout di akun anonim ini tidak ikut pindah/ }));
    expect(signin.btn('Kirim kode masuk').disabled).toBe(false);
  });

  it('masuk berhasil: tidak membuat akun baru, lalu pindah ke daftar hangout', async () => {
    render(<AccountPanel />);
    fireEvent.change(signin.email(), { target: { value: 'Budi@Contoh.com' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(signin.btn('Kirim kode masuk'));
    await screen.findAllByText(/Kode dikirim ke/);
    expect(h.auth.signInWithOtp).toHaveBeenCalledWith({ email: 'budi@contoh.com', options: { shouldCreateUser: false } });
    fireEvent.change(signin.code(), { target: { value: '654 321' } });
    fireEvent.click(signin.btn('Masuk'));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/hangouts'));
    expect(h.auth.verifyOtp).toHaveBeenCalledWith({ email: 'budi@contoh.com', token: '654321', type: 'email' });
  });

  it('tanpa sesi (perangkat baru): bisa langsung masuk tanpa kotak persetujuan', async () => {
    h.ctx.session = null;
    render(<AccountPanel />);
    fireEvent.change(signin.email(), { target: { value: 'budi@contoh.com' } });
    expect(signin.btn('Kirim kode masuk').disabled).toBe(false);
    fireEvent.click(signin.btn('Kirim kode masuk'));
    await screen.findByText(/Kode dikirim ke/);
    fireEvent.change(signin.code(), { target: { value: '123456' } });
    fireEvent.click(signin.btn('Masuk'));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/hangouts'));
  });

  it('email yang belum terhubung: dijelaskan, tidak lanjut ke langkah kode', async () => {
    h.auth.signInWithOtp.mockResolvedValue({ error: { code: 'otp_disabled' } });
    h.ctx.session = null;
    render(<AccountPanel />);
    fireEvent.change(signin.email(), { target: { value: 'asing@contoh.com' } });
    fireEvent.click(signin.btn('Kirim kode masuk'));
    expect((await screen.findByText(/belum terhubung ke akun mana pun/)).getAttribute('role')).toBe('alert');
    expect(screen.queryByText(/Kode dikirim ke/)).toBeNull();
  });
});

describe('<AccountPanel /> keluar', () => {
  beforeEach(() => {
    h.ctx.session = permanent;
  });

  it('meminta konfirmasi dulu; batal tidak keluar', async () => {
    render(<AccountPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Keluar/ }));
    expect(screen.getByText(/Keluar dari akun di browser ini/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Keluar/ })).toBeTruthy();
  });

  it('konfirmasi keluar memanggil signOut lalu ke beranda', async () => {
    render(<AccountPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Keluar/ }));
    fireEvent.click(screen.getByRole('button', { name: /Ya, keluar/ }));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/'));
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('gagal keluar: pesan dan tidak berpindah halaman', async () => {
    h.auth.signOut.mockResolvedValue({ error: { message: 'x' } });
    render(<AccountPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Keluar/ }));
    fireEvent.click(screen.getByRole('button', { name: /Ya, keluar/ }));
    expect((await screen.findByText('Gagal keluar. Coba lagi.')).getAttribute('role')).toBe('alert');
    expect(h.push).not.toHaveBeenCalled();
  });
});
