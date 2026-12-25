'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  ClipboardCheck,
  FolderOpen,
  CreditCard,
  LayoutDashboard,
  Menu,
  Mic,
  RotateCcw,
  UserRound,
  X,
} from 'lucide-react';
import { UPDATE_PASSWORD_PATH } from '@/lib/auth/email-links.mjs';
import type { HeaderSummary } from '@/lib/b1b2/types';
import ReportProblemButton from './ReportProblemButton';
import SignOutButton from './SignOutButton';

const BAND_LABEL: Record<string, string> = {
  B1_low: 'B1 Low',
  B1_mid: 'B1 Mid',
  B1_high: 'B1 High',
  B1_plus: 'B1+',
  B2_entry: 'B2 Entry',
  B2_developing: 'B2 Developing',
  B2_solid: 'B2 Solid',
};

const STAFF_ITEMS = [
  { href: '/curriculum', label: 'Curriculum', icon: BookOpen },
  { href: '/assessments', label: 'Assessments', icon: ClipboardCheck },
  { href: '/teacher', label: 'Teacher', icon: ClipboardCheck },
];

export default function AppHeader({ summary, week, pricingEnabled }: { summary: HeaderSummary; week: number; pricingEnabled: boolean }) {
  const [currentWeek, setCurrentWeek] = useState(week);
  useEffect(() => {
    const updateWeek = (event: Event) => { if (!summary.signedIn) setCurrentWeek((event as CustomEvent<number>).detail); };
    window.addEventListener('learner-week', updateWeek);
    return () => window.removeEventListener('learner-week', updateWeek);
  }, [summary.signedIn]);
  const isStaff = summary.role === 'teacher' || summary.role === 'admin';
  const navItems = [
    { href: `/week/${summary.signedIn ? week : currentWeek}`, label: 'This week', icon: BookOpen },
    { href: '/labs', label: 'Practice', icon: Mic },
    { href: '/review', label: 'Review', icon: RotateCcw },
    { href: '/portfolio', label: 'My work', icon: FolderOpen },
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(isStaff ? STAFF_ITEMS : []),
    ...(pricingEnabled ? [{ href: '/pricing', label: 'Pricing', icon: CreditCard }] : []),
  ];
  const pathname = usePathname();
  const isLoginPage = pathname === '/login';
  // One switch for both sizes: on a phone ☰ opens the whole menu with Account at
  // the end; on a wider screen the links are always there and it opens Account.
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const closeMenu = () => setMenuOpen(false);
  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      const buttons = headerRef.current?.querySelectorAll<HTMLElement>('[data-menu-button]') ?? [];
      Array.from(buttons).find((button) => button.offsetParent)?.focus();
    }
    function onPointerDown(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  return (
    <header ref={headerRef} className="sticky top-0 z-30 border-b border-stone-200/80 bg-[#faf9f6]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-5">
          <Link href="/" className="group flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-indigo-800 text-xs font-bold tracking-tight text-white shadow-xs ring-1 ring-indigo-900/10 transition group-hover:scale-[1.03]">
              FS
            </span>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="text-sm font-bold tracking-tight text-stone-900">Fluency Studio</span>
              <span className="hidden rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-stone-600 sm:inline-flex">
                B1 → B2
              </span>
            </div>
          </Link>
        </div>

        {/* Single responsive navigation list in the DOM (never duplicated) */}
        {!isLoginPage && (
          <nav
            aria-label="Main navigation"
            className={`${
              menuOpen ? 'flex' : 'hidden'
            } order-3 w-full flex-wrap items-center gap-1 border-t border-stone-200/70 pt-2 md:order-2 md:flex md:w-auto md:flex-nowrap md:border-t-0 md:pt-0`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMenu}
                  aria-label={item.label}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-stone-900 text-white shadow-2xs'
                      : 'text-stone-600 hover:bg-stone-200/60 hover:text-stone-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 opacity-80" strokeWidth={2} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}

        <div className="order-2 flex items-center gap-2 md:order-3">
          {isLoginPage ? (
            <>
              <Link
                href="/onboarding/placement"
                className="inline-flex min-h-11 items-center rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
              >
                Placement check
              </Link>
              <Link
                href="/"
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:bg-stone-200/60 hover:text-stone-900"
              >
                Overview
              </Link>
            </>
          ) : summary.signedIn ? (
            <>
              <Link
                href="/dashboard"
                className="hidden items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1 text-xs shadow-2xs transition hover:border-indigo-300 lg:flex"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span className="font-semibold text-indigo-700">{BAND_LABEL[summary.band] ?? 'B1 Low'}</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/onboarding/placement"
                className="inline-flex min-h-11 items-center rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
              >
                Placement check
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-11 items-center rounded-lg bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-800"
              >
                Sign in
              </Link>
            </>
          )}

          {!isLoginPage && (
            <button
              type="button"
              data-menu-button
              data-hide-during-placement
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-controls="account-menu"
              className="hidden min-h-11 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 md:inline-flex"
            >
              <UserRound aria-hidden="true" className="h-4 w-4" />
              {summary.signedIn ? 'Account' : 'Help'}
            </button>
          )}
          {!isLoginPage && (
            <button
              type="button"
              data-menu-button
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 md:hidden"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          )}
        </div>

        {menuOpen && !isLoginPage && (
          <section
            id="account-menu"
            data-hide-during-placement
            aria-label={summary.signedIn ? 'Account' : 'Help'}
            className="order-4 flex w-full flex-wrap items-center gap-2 border-t border-stone-200/70 pt-2 md:justify-end"
          >
            <p className="mr-auto text-small font-semibold text-ink md:mr-2">
              {summary.signedIn ? <>Account <span className="font-normal text-ink-soft">· Level {BAND_LABEL[summary.band] ?? 'B1 Low'}</span></> : 'Help'}
            </p>
            <ReportProblemButton onOpen={closeMenu} className="inline-flex min-h-11 items-center rounded-lg px-3 text-small font-semibold text-primary hover:bg-primary-soft" />
            {summary.signedIn && (
              <Link href={UPDATE_PASSWORD_PATH} onClick={closeMenu} className="inline-flex min-h-11 items-center rounded-lg px-3 text-small font-semibold text-primary hover:bg-primary-soft">
                Change my password
              </Link>
            )}
            {summary.signedIn && <SignOutButton />}
          </section>
        )}
      </div>
    </header>
  );
}
