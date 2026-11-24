import { getTurnstileToken } from '@/lib/turnstile';

/** Opsi captcha untuk panggilan Auth bila Turnstile dikonfigurasi; kosong bila tidak. */
export async function captchaOptions(): Promise<{ captchaToken?: string }> {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  return siteKey ? { captchaToken: await getTurnstileToken(siteKey) } : {};
}
