// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => h.path }));

import { SiteHeader } from './SiteHeader';

afterEach(cleanup);

describe('<SiteHeader /> tautan akun', () => {
  it('ada ikon Akun yang menuju /akun', () => {
    h.path = '/';
    render(<SiteHeader />);
    expect(screen.getByRole('link', { name: 'Akun' }).getAttribute('href')).toBe('/akun');
  });

  it('ditandai sebagai halaman aktif hanya di /akun', () => {
    h.path = '/akun';
    const { unmount } = render(<SiteHeader />);
    expect(screen.getByRole('link', { name: 'Akun' }).getAttribute('aria-current')).toBe('page');
    unmount();
    h.path = '/calculator';
    render(<SiteHeader />);
    expect(screen.getByRole('link', { name: 'Akun' }).getAttribute('aria-current')).toBeNull();
  });
});
