'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronRight, ShieldAlert, X } from 'lucide-react';
import { JoinByCode } from '@/components/JoinByCode';
import { NewHangoutForm } from '@/components/NewHangoutForm';
import { useSupabase } from '@/components/SupabaseProvider';
import type { Hangout } from '@/lib/supabase/types';

const STATUS: Record<Hangout['status'], string> = {
  planning: 'Rencana',
  deciding: 'Memutuskan',
  ongoing: 'Berlangsung',
  settling: 'Patungan',
  done: 'Selesai',
};

const NUDGE_KEY = 'vh:nudge-account:v1';
const NUDGE_SNOOZE_MS = 14 * 24 * 3600_000;

/** Disembunyikan sementara setelah ditutup (14 hari); penyimpanan yang tidak tersedia dianggap belum ditutup. */
function nudgeSnoozed(): boolean {
  try {
    const at = Number(localStorage.getItem(NUDGE_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < NUDGE_SNOOZE_MS;
  } catch {
    return false;
  }
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });

/** Pusat hangout: daftar hangout milikmu, buat baru, dan gabung dengan kode. */
export function HangoutsHub() {
  const { supabase, session, restored } = useSupabase();
  const [items, setItems] = useState<Hangout[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(true); // true dulu agar tidak berkedip sebelum localStorage dibaca
  useEffect(() => setSnoozed(nudgeSnoozed()), []);

  useEffect(() => {
    if (!restored) return;
    // Tanpa sesi berarti belum pernah membuat atau bergabung: tidak perlu membuat akun anonim hanya untuk melihat daftar kosong.
    if (!supabase || !session) {
      setItems([]);
      return;
    }
    let active = true;
    supabase
      .from('hangouts')
      .select('id,title,status,scheduled_at,invite_code')
      .order('created_at', { ascending: false })
      .limit(30)
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) setError(err.message);
        else setItems((data as Hangout[] | null) ?? []);
      });
    return () => {
      active = false;
    };
  }, [restored, supabase, session]);

  const card = 'space-y-3 rounded-card border border-line bg-surface p-4 sm:p-5';

  const actions = (
    <>
      <section className={card}>
        <h2 className="font-semibold">Buat hangout baru</h2>
        <NewHangoutForm />
      </section>
      <section className={card}>
        <h2 className="font-semibold">Gabung pakai kode</h2>
        <JoinByCode />
      </section>
    </>
  );

  // Akun anonim yang sudah punya hangout: ajak menghubungkan email agar tidak hilang saat ganti HP
  const nudge =
    session?.user.is_anonymous && items && items.length > 0 && !snoozed ? (
      <div role="note" className="flex items-start gap-3 rounded-card border border-warning bg-warning-bg p-4 text-sm text-warning">
        <ShieldAlert size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-2">
          <p>
            <strong>Hangout kamu tersimpan di browser ini saja.</strong> Hubungkan email supaya tidak hilang kalau ganti HP atau
            data browser terhapus.
          </p>
          <Link href="/akun" className="inline-flex h-11 items-center rounded-control bg-brand px-4 font-semibold text-ink hover:bg-brand-hover">
            Amankan akun
          </Link>
        </div>
        <button
          type="button"
          aria-label="Tutup pengingat"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-control hover:bg-sand"
          onClick={() => {
            try {
              localStorage.setItem(NUDGE_KEY, String(Date.now()));
            } catch {
              /* penyimpanan tidak tersedia: tetap tutup untuk sesi ini */
            }
            setSnoozed(true);
          }}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    ) : null;

  const list = (
    <section className={card} aria-live="polite">
      <h2 className="font-semibold">Hangout kamu</h2>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!error && items === null && <p className="text-sm text-muted">Memuat…</p>}
      {!error && items?.length === 0 && (
        <p className="text-sm text-muted">Belum ada. Buat hangout atau gabung dengan kode dari temanmu.</p>
      )}
      {items && items.length > 0 && (
        <ul className="-mx-2 divide-y divide-line">
          {items.map((h) => (
            <li key={h.id}>
              <Link href={`/h/${h.invite_code}`} className="flex min-h-14 items-center gap-3 rounded-control px-2 py-2 hover:bg-sand">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{h.title}</span>
                  <span className="block text-sm text-muted">
                    {STATUS[h.status]}
                    {h.scheduled_at ? `, ${day(h.scheduled_at)}` : ''}
                  </span>
                </span>
                <span className="font-mono text-xs tracking-widest text-muted">{h.invite_code}</span>
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const accountLink = (
    <p className="text-center text-sm">
      <Link href="/akun" className="inline-flex min-h-11 items-center px-3 text-muted underline-offset-2 hover:underline">
        Kelola akun dan nama tampilan
      </Link>
    </p>
  );

  return (
    <div className="space-y-5">
      {nudge}
      {items && items.length > 0 ? <>{list}{actions}</> : <>{actions}{list}</>}
      {accountLink}
    </div>
  );
}
