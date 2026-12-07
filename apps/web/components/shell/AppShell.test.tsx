import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { SessionResponse } from '@ohmypos/api-contracts';
import { AppShell } from './AppShell';

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
vi.mock('@/hooks/useMediaQuery', () => ({
  useIsMobile: () => false,
  useIsRail: () => false,
}));
// The shell's own layout is under test, not its navigation.
vi.mock('./Sidebar', () => ({ Sidebar: () => null }));
vi.mock('./Topbar', () => ({ Topbar: () => null }));

const user = {
  role: 'OWNER',
  tenantStatus: 'ACTIVE',
} as unknown as SessionResponse;

describe('AppShell › main overflow per variant', () => {
  it('back-office <main> clips without becoming a scroll container (DEBT-088)', () => {
    render(<AppShell user={user}>page</AppShell>);
    const main = screen.getByRole('main');
    // overflow-y-auto/hidden would make <main> the sticky ancestor while
    // the window does the scrolling, so sticky elements would never hold.
    expect(main.className).toContain('overflow-x-clip');
    expect(main.className).not.toMatch(/overflow-y-(auto|hidden|scroll)/);
    expect(main.className).not.toContain('overflow-x-hidden');
  });

  it('POS <main> still scrolls inside the one-viewport shell', () => {
    render(
      <AppShell user={user} variant="pos">
        page
      </AppShell>,
    );
    expect(screen.getByRole('main').className).toContain('overflow-y-auto');
  });
});
