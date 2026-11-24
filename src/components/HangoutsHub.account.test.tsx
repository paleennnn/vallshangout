// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  ctx: { supabase: null as unknown, session: null as unknown, restored: true, ensureSession: vi.fn() },
  items: [] as unknown[],
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/hangouts' }));
vi.mock('@/components/SupabaseProvider', () => ({ useSupabase: () => h.ctx }));

import { HangoutsHub } from './HangoutsHub';

const KEY = 'vh:nudge-account:v1';
const hangout = { id: 'h1', title: 'Malming', status: 'planning', scheduled_at: null, invite_code: 'ABCD2345' };
const DAY = 24 * 3600_000;

h.ctx.supabase = {
  from: (table: string) => {
    if (table === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Anon' }, error: null }) }) }) };
    const q = { select: () => q, order: () => q, limit: () => q, then: (r: (v: unknown) => unknown) => r({ data: h.items, error: null }) };
    return q;
  },
};

beforeEach(() => {
  localStorage.clear();
  h.items = [hangout];
  h.ctx.session = { user: { id: 'u1', is_anonymous: true } };
});
afterEach(cleanup);

describe('<HangoutsHub /> ajakan mengamankan akun', () => {
  it('akun anonim yang sudah punya hangout: ajakan dengan tautan ke /akun', async () => {
    render(<HangoutsHub />);
    expect(await screen.findByText(/Hangout kamu tersimpan di browser ini saja/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Amankan akun' }).getAttribute('href')).toBe('/akun');
  });

  it('ditutup: hilang, dan tidak muncul lagi selama 14 hari', async () => {
    const first = render(<HangoutsHub />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tutup pengingat' }));
    expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull();
    expect(Number(localStorage.getItem(KEY))).toBeGreaterThan(Date.now() - 5000);
    first.unmount();

    render(<HangoutsHub />);
    await screen.findByText('Malming');
    expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull();
  });

  it('muncul lagi setelah 14 hari', async () => {
    localStorage.setItem(KEY, String(Date.now() - 15 * DAY));
    render(<HangoutsHub />);
    expect(await screen.findByText(/tersimpan di browser ini saja/)).toBeTruthy();
  });

  it('belum 14 hari: tetap tersembunyi', async () => {
    localStorage.setItem(KEY, String(Date.now() - 13 * DAY));
    render(<HangoutsHub />);
    await screen.findByText('Malming');
    expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull();
  });

  it('akun sudah terhubung: tanpa ajakan', async () => {
    h.ctx.session = { user: { id: 'u1', is_anonymous: false, email: 'budi@contoh.com' } };
    render(<HangoutsHub />);
    await screen.findByText('Malming');
    expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull();
  });

  it('belum punya hangout: tanpa ajakan (belum ada yang perlu diamankan)', async () => {
    h.items = [];
    render(<HangoutsHub />);
    await screen.findByText(/Belum ada\. Buat hangout/);
    expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull();
  });

  it('penyimpanan browser tidak tersedia: ajakan tetap tampil dan bisa ditutup untuk sesi ini', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    render(<HangoutsHub />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tutup pengingat' }));
    await waitFor(() => expect(screen.queryByText(/tersimpan di browser ini saja/)).toBeNull());
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it('tautan kelola akun selalu ada', async () => {
    h.ctx.session = { user: { id: 'u1', is_anonymous: false, email: 'a@b.co' } };
    render(<HangoutsHub />);
    expect(await screen.findByRole('link', { name: 'Kelola akun dan nama tampilan' })).toBeTruthy();
  });
});
