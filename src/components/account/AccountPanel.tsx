'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Check, LogOut, TriangleAlert } from 'lucide-react';
import { useSupabase } from '@/components/SupabaseProvider';
import { field, fieldLabel, primary, secondary } from '@/components/room/ui';
import {
  NAME_MAX,
  confirmEmailLink,
  confirmSignIn,
  requestEmailLink,
  requestSignInCode,
  saveDisplayName,
  validateCode,
  validateEmail,
} from '@/lib/auth/account';
import { errorMessage } from '@/lib/errors';

const box = 'space-y-3 rounded-card border border-line bg-surface p-4';
const RESEND_SECONDS = 60;

function Note({ kind, children }: { kind: 'ok' | 'error'; children: ReactNode }) {
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className={`rounded-xl px-3 py-2 text-sm ${kind === 'error' ? 'bg-danger-bg text-danger' : 'bg-success-bg text-success'}`}>
      {children}
    </p>
  );
}

/** Dua langkah: isi email, lalu masukkan kode yang dikirim ke email itu. Dipakai untuk menghubungkan dan untuk masuk. */
function EmailCodeFlow({
  title,
  intro,
  requestLabel,
  confirmLabel,
  gate,
  gateOk = true,
  onRequest,
  onConfirm,
  onDone,
}: {
  title: string;
  intro: ReactNode;
  requestLabel: string;
  confirmLabel: string;
  gate?: ReactNode;
  gateOk?: boolean;
  onRequest: (email: string) => Promise<void>;
  onConfirm: (email: string, code: string) => Promise<void>;
  onDone: () => void;
}) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function send() {
    const v = validateEmail(email);
    if (!v.ok) return setError(v.error);
    setBusy(true);
    setError(null);
    try {
      await onRequest(v.value);
      setEmail(v.value);
      setStep('code');
      setCode('');
      setCooldown(RESEND_SECONDS);
    } catch (e) {
      setError(errorMessage(e, 'Gagal mengirim kode'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    const v = validateCode(code);
    if (!v.ok) return setError(v.error);
    setBusy(true);
    setError(null);
    try {
      await onConfirm(email, v.value);
      onDone();
    } catch (e) {
      setError(errorMessage(e, 'Gagal memeriksa kode'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={box}>
      <h2 className="font-semibold">{title}</h2>
      {step === 'email' ? (
        <>
          <p className="text-sm text-muted">{intro}</p>
          {gate}
          <label className="block space-y-1">
            <span className={fieldLabel}>Email</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && email && gateOk && !busy && send()}
              className={field}
              placeholder="nama@email.com"
            />
          </label>
          {error && <Note kind="error">{error}</Note>}
          <button type="button" className={`${primary} w-full`} disabled={busy || !email || !gateOk} onClick={send}>
            {busy ? 'Mengirim…' : requestLabel}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm">
            Kode dikirim ke <strong className="break-all">{email}</strong>. Cek kotak masuk (dan folder spam).
          </p>
          <label className="block space-y-1">
            <span className={fieldLabel}>Kode dari email</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && code && !busy && confirm()}
              maxLength={12}
              className={`${field} text-center font-mono text-lg tracking-widest`}
              placeholder="123456"
            />
          </label>
          {error && <Note kind="error">{error}</Note>}
          <button type="button" className={`${primary} w-full`} disabled={busy || !code} onClick={confirm}>
            {busy ? 'Memeriksa…' : confirmLabel}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={secondary} disabled={busy || cooldown > 0} onClick={send}>
              {cooldown > 0 ? `Kirim ulang (${cooldown})` : 'Kirim ulang kode'}
            </button>
            <button type="button" className={secondary} disabled={busy} onClick={() => { setStep('email'); setError(null); }}>
              Ganti email
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function NameSection({ userId }: { userId: string }) {
  const { supabase } = useSupabase();
  const [name, setName] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (!active) return;
        if (data?.display_name) setName(data.display_name as string);
        setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [supabase, userId]);

  async function save() {
    if (!supabase) return;
    setBusy(true);
    setNote(null);
    try {
      const saved = await saveDisplayName(supabase, userId, name);
      setName(saved);
      setNote({ kind: 'ok', text: 'Nama tersimpan, dan sudah berubah di semua room yang kamu ikuti.' });
    } catch (e) {
      setNote({ kind: 'error', text: errorMessage(e, 'Gagal menyimpan nama') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={box}>
      <h2 className="font-semibold">Nama tampilan</h2>
      <label className="block space-y-1">
        <span className={fieldLabel}>Nama yang dilihat teman ({name.length}/{NAME_MAX})</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={NAME_MAX}
          disabled={!loaded}
          autoComplete="nickname"
          className={field}
        />
      </label>
      {note && <Note kind={note.kind}>{note.text}</Note>}
      <button type="button" className={`${primary} w-full`} disabled={busy || !loaded || !name.trim()} onClick={save}>
        {busy ? 'Menyimpan…' : 'Simpan nama'}
      </button>
    </section>
  );
}

/** Halaman akun: nama tampilan, menghubungkan email (agar akun anonim aman), masuk, dan keluar. */
export function AccountPanel() {
  const router = useRouter();
  const { supabase, session, restored } = useSupabase();
  const user = session?.user;
  const anonymous = !!user?.is_anonymous;
  const linked = !!user && !user.is_anonymous;
  const [linkedNow, setLinkedNow] = useState(false);
  const [ack, setAck] = useState(false);
  const [confirmingOut, setConfirmingOut] = useState(false);
  const [outError, setOutError] = useState<string | null>(null);

  if (!supabase) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-4 sm:p-6">
        <h1 className="text-2xl font-bold">Akun</h1>
        <p className="text-sm text-muted">Layanan akun sedang tidak tersedia. Kalkulator dan roda tetap bisa dipakai.</p>
      </main>
    );
  }
  if (!restored) {
    return (
      <main className="mx-auto max-w-xl p-4 sm:p-6">
        <h1 className="text-2xl font-bold">Akun</h1>
        <p className="mt-2 text-sm text-muted">Memuat…</p>
      </main>
    );
  }

  async function signOut() {
    setOutError(null);
    const { error } = await supabase!.auth.signOut();
    if (error) return setOutError('Gagal keluar. Coba lagi.');
    router.push('/');
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 p-4 pb-32 sm:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Akun</h1>
        <p className="text-sm text-muted">Nama tampilan dan cara masuk kembali ke hangout-mu.</p>
      </header>

      {!user && (
        <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
          Kamu belum punya akun di browser ini. Akun dibuat otomatis saat kamu membuat atau bergabung ke hangout. Kalau
          sudah pernah menghubungkan email, masuk di bawah untuk membuka hangout-mu.
        </p>
      )}

      {anonymous && (
        <div role="note" className="flex gap-3 rounded-xl border border-warning bg-warning-bg p-3 text-sm text-warning">
          <TriangleAlert size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Akunmu belum diamankan</p>
            <p>
              Sekarang akunmu anonim dan hanya tersimpan di browser ini. Kalau data browser dihapus atau kamu ganti HP,
              hangout dan hak host-mu hilang. Hubungkan email supaya bisa masuk lagi dari mana saja.
            </p>
          </div>
        </div>
      )}

      {user && <NameSection userId={user.id} />}

      {anonymous && !linkedNow && (
        <EmailCodeFlow
          title="Hubungkan email"
          intro="Kami kirim kode ke emailmu untuk memastikan itu emailmu. Hangout dan datamu tetap sama, tidak ada yang berubah."
          requestLabel="Kirim kode"
          confirmLabel="Hubungkan email"
          onRequest={(email) => requestEmailLink(supabase, email)}
          onConfirm={(email, code) => confirmEmailLink(supabase, email, code)}
          onDone={() => setLinkedNow(true)}
        />
      )}
      {linkedNow && <Note kind="ok">Email terhubung. Sekarang kamu bisa masuk dari perangkat lain dengan email itu.</Note>}

      {!linked && !linkedNow && (
        <EmailCodeFlow
          title="Masuk dengan email"
          intro="Sudah pernah menghubungkan email? Masukkan emailnya, lalu kami kirim kode untuk membuka akun itu."
          requestLabel="Kirim kode masuk"
          confirmLabel="Masuk"
          gateOk={!anonymous || ack}
          gate={
            anonymous ? (
              <label className="flex items-start gap-3 rounded-xl bg-cream p-3 text-sm">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
                <span>Saya mengerti: hangout di akun anonim ini tidak ikut pindah ke akun yang kubuka.</span>
              </label>
            ) : undefined
          }
          onRequest={(email) => requestSignInCode(supabase, email)}
          onConfirm={(email, code) => confirmSignIn(supabase, email, code)}
          onDone={() => router.push('/hangouts')}
        />
      )}

      {(linked || linkedNow) && (
        <section className={box}>
          <h2 className="font-semibold">Akun terhubung</h2>
          <p className="text-sm">
            {user?.email ? <>Masuk sebagai <strong className="break-all">{user.email}</strong>.</> : 'Akunmu sudah permanen.'}
          </p>
          {confirmingOut ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">Keluar dari akun di browser ini? Kamu bisa masuk lagi dengan email.</p>
              {outError && <Note kind="error">{outError}</Note>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={secondary} onClick={() => setConfirmingOut(false)}>Batal</button>
                <button type="button" className={primary} onClick={signOut}>
                  <Check size={16} aria-hidden="true" />
                  Ya, keluar
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={`${secondary} w-full`} onClick={() => setConfirmingOut(true)}>
              <LogOut size={16} aria-hidden="true" />
              Keluar
            </button>
          )}
        </section>
      )}
    </main>
  );
}
