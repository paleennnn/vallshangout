import type { Metadata } from 'next';
import { AccountPanel } from '@/components/account/AccountPanel';

export const metadata: Metadata = {
  title: 'Akun',
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return <AccountPanel />;
}
