"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import ArgusMark from "./ArgusMark";
import Breadcrumbs, { type Crumbs } from "./Breadcrumbs";
import SignOutButton from "./SignOutButton";
import KeyboardShortcuts from "./KeyboardShortcuts";
import { displayName, initials } from "@/lib/people";
import WorkspaceSwitcher, { type SwitcherOrg } from "./WorkspaceSwitcher";
import { BreadcrumbProvider } from "./breadcrumb-context";
import { TimeZoneProvider } from "./timezone";
import { ArrowLeftIcon, ChartIcon, CodeIcon, GearIcon, GridIcon, LinkIcon, ListIcon, PlugIcon, UsersIcon } from "./icons";

const NAV_ICONS = {
  sessions: ListIcon, analytics: ChartIcon, integrations: LinkIcon, mcp: PlugIcon, functions: CodeIcon,
  settings: GearIcon, members: UsersIcon, workspaces: GridIcon, back: ArrowLeftIcon,
} as const;
export type NavIcon = keyof typeof NAV_ICONS;
export type NavItem = { href: string; label: string; icon: NavIcon; /** Also active on these path prefixes. */ also?: string[]; exact?: boolean };
export type Nav = { items: NavItem[]; footer: NavItem[] };

function NavLink({ item }: { item: NavItem }) {
  const pathname = usePathname();
  const match = (p: string) => (item.exact ? pathname === p : pathname === p || pathname.startsWith(`${p}/`));
  const active = match(item.href) || (item.also ?? []).some((p) => pathname.startsWith(p));
  const Icon = NAV_ICONS[item.icon];
  return (
    <Link href={item.href} className={active ? "active" : ""}>
      <Icon size={16} />
      {item.label}
    </Link>
  );
}

export default function AppShell({
  viewer,
  tz,
  collapsed: initial = false,
  home,
  nav,
  crumbs,
  switcher,
  current,
  children,
}: {
  viewer: { email: string; name: string | null; avatarUrl: string | null };
  tz: string;
  collapsed?: boolean;
  /** Where the logo goes. */
  home: string;
  nav: Nav;
  crumbs: Crumbs;
  switcher: SwitcherOrg[];
  /** Selected org / workspace slugs in the switcher. */
  current: { org: string; workspace: string | null };
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initial);
  const toggle = () => setCollapsed((c) => {
    const next = !c;
    document.cookie = `argus_sidebar=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
    return next;
  });

  // While collapsed, hovering the toggle "peeks" the sidebar over the page;
  // clicking the toggle pins it open again.
  const [peek, setPeek] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openPeek = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (collapsed) setPeek(true);
  };
  const closePeek = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setPeek(false), 180);
  };
  const pathname = usePathname();
  useEffect(() => setPeek(false), [pathname, collapsed]);

  // ⌘B / Ctrl+B or "[" toggles the sidebar (ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const combo = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b";
      const bracket = e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey;
      if (!combo && !bracket) return;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The header button opens the peek on hover; the copy inside the peek panel
  // only pins (the panel itself decides when the peek closes).
  const toggleButton = (inPanel: boolean) => (
    <button
      type="button"
      className="side-toggle"
      onClick={toggle}
      onMouseEnter={inPanel ? undefined : openPeek}
      onMouseLeave={inPanel ? undefined : closePeek}
      aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
      aria-expanded={!collapsed}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" />
      </svg>
      <span className="side-tip" role="tooltip">{collapsed ? "Show" : "Hide"} <kbd>⌘B</kbd></span>
    </button>
  );

  return (
    <TimeZoneProvider tz={tz}>
    <BreadcrumbProvider>
      <div className="app">
        <aside
          className={`sidebar${collapsed ? (peek ? " peek" : " hidden") : ""}`}
          onMouseEnter={collapsed ? openPeek : undefined}
          onMouseLeave={collapsed ? closePeek : undefined}
          aria-hidden={collapsed && !peek}
        >
          <div className="side-head">
            {peek && toggleButton(true)}
            {!peek && <Link href={home} className="brand-t">
              <ArgusMark />
              Argus
            </Link>}
            {!collapsed && toggleButton(true)}
          </div>
          <WorkspaceSwitcher orgs={switcher} current={current} />
          <nav className="nav">
            {nav.items.map((item) => <NavLink key={item.href} item={item} />)}
          </nav>
          <div className="side-foot">
            {nav.footer.length > 0 && (
              <nav className="nav">
                {nav.footer.map((item) => <NavLink key={item.href} item={item} />)}
              </nav>
            )}
            <div className="side-me">
              <span className="set-av" aria-hidden>
                {viewer.avatarUrl ? <img src={viewer.avatarUrl} alt="" referrerPolicy="no-referrer" /> : initials(viewer)}
              </span>
              <span className="side-me-t">
                <b>{displayName(viewer)}</b>
                <small>{viewer.email}</small>
              </span>
              <SignOutButton compact />
            </div>
          </div>
        </aside>

        <div className="main-col">
          <header className="topbar">
            <div className="row">
              {collapsed && <>{toggleButton(false)}<span className="side-div" /></>}
              <Breadcrumbs crumbs={crumbs} />
            </div>
          </header>
          <main className="content-wrap">{children}</main>
        </div>
        <KeyboardShortcuts />
      </div>
    </BreadcrumbProvider>
    </TimeZoneProvider>
  );
}
