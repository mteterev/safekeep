'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiFailure, errorText, sessionEnded } from '@/shared/api/client';
import { Brand } from '@/shared/ui/brand';
import { authApi, type User } from '@/features/auth/api';
import { LoginForm } from '@/features/auth/login-form';
import { Button } from '@/shared/ui/button';

const groups = [
  { label: 'Резервное копирование', items: [['/backups', 'Задания'], ['/nodes', 'Ноды'], ['/storages', 'S3-хранилища']] },
  { label: 'Управление', items: [['/admins', 'Администраторы'], ['/telegram', 'Telegram'], ['/panel-backup', 'Копия панели']] },
];

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 55rem)');
    const apply = () => setNarrow(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  return narrow;
}

export function PanelShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const narrow = useNarrow();
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<User | null>();
  const [setup, setSetup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const menu = narrow && menuOpen;

  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  async function checkSession() {
    setError('');
    try {
      setUser((await authApi.session()).user);
    } catch (failure) {
      if (!(failure instanceof ApiFailure) || failure.status !== 401) { setError(errorText(failure)); return; }
      try {
        setSetup((await authApi.setupStatus()).required);
        setUser(null);
      } catch (setupFailure) { setError(errorText(setupFailure)); }
    }
  }

  useEffect(() => {
    checkSession();
    const reset = () => { setSetup(false); setUser(null); setError(''); };
    window.addEventListener(sessionEnded, reset);
    return () => window.removeEventListener(sessionEnded, reset);
  }, []);

  useEffect(() => { setMenuOpen(false); }, [pathname, narrow]);

  useEffect(() => {
    if (!menu) return;
    const drawer = document.getElementById('main-menu');
    const items = () => [...drawer?.querySelectorAll<HTMLElement>('a, button') ?? []].filter((item) => !item.hidden);
    drawer?.querySelector<HTMLElement>('.sidebar-nav a')?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') { closeMenu(); return; }
      if (event.key !== 'Tab') return;
      const focusable = items();
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKey); };
  }, [menu]);

  async function signOut() {
    setBusy(true);
    setError('');
    try { await authApi.signOut(); setUser(null); }
    catch (failure) { if (!(failure instanceof ApiFailure && failure.status === 401)) setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  if (user === null) return <LoginForm setup={setup} onLogin={(account) => { setSetup(false); setUser(account); }} onSetupClosed={() => setSetup(false)} />;
  if (user === undefined) return <main className="login-screen"><section className="login-panel">
    <Brand />
    {error ? <><p role="alert" className="error">{error}</p><Button onClick={checkSession}>Повторить</Button></> : <p className="session-loading" role="status">Открываем панель…</p>}
  </section></main>;

  return <div className="panel-shell" data-menu={menu ? 'open' : 'closed'}>
    <a className="skip-link" href="#content">К содержимому</a>
    <header className="app-bar">
      <Button ref={menuButton} type="button" className="menu-button" aria-expanded={menu} aria-controls="main-menu" onClick={() => setMenuOpen((open) => !open)}>
        <span className="menu-glyph" aria-hidden="true" />
        <span className="visually-hidden">{menu ? 'Закрыть меню' : 'Открыть меню'}</span>
      </Button>
      <Link href="/backups" className="brand-link" aria-label="Safekeep, задания" onClick={() => setMenuOpen(false)}><Brand /></Link>
    </header>
    <Button type="button" className="menu-backdrop" tabIndex={-1} hidden={!menu} aria-label="Закрыть меню" onClick={closeMenu} />
    <aside id="main-menu" className="sidebar" inert={narrow && !menu}>
      <div className="drawer-bar">
        <Link href="/backups" className="brand-link" aria-label="Safekeep, задания" onClick={() => setMenuOpen(false)}><Brand /></Link>
        <Button type="button" className="menu-button" onClick={closeMenu}>
          <span className="visually-hidden">Закрыть меню</span>
          <span aria-hidden="true">×</span>
        </Button>
      </div>
      <nav className="sidebar-nav" aria-label="Основное меню">
        {groups.map((group) => <div className="nav-group" key={group.label}>
          <p>{group.label}</p>
          <ul>{group.items.map(([href, label]) => <li key={href}>
            <Link href={href} aria-current={pathname === href ? 'page' : undefined} onClick={() => setMenuOpen(false)}>{label}</Link>
          </li>)}</ul>
        </div>)}
      </nav>
      <div className="sidebar-account">
        <span className="account-login" title={user.login}>{user.login}</span>
        <Button className="sign-out" disabled={busy} onClick={signOut}>Выйти</Button>
        {error && <p className="sidebar-error" role="alert">{error}</p>}
      </div>
    </aside>
    <div className="panel-content" id="content" tabIndex={-1} inert={menu}>{children}</div>
  </div>;
}
