"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Breadcrumbs from "./Breadcrumbs";
import SignOutButton from "./SignOutButton";
import KeyboardShortcuts from "./KeyboardShortcuts";
import { BreadcrumbProvider } from "./breadcrumb-context";
import { TimeZoneProvider } from "./timezone";

function NavLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = href === "/dashboard" ? pathname === "/dashboard" || pathname.startsWith("/dashboard/sessions") : pathname.startsWith(href);
  return (
    <Link href={href} className={active ? "active" : ""}>
      {children}
      {label}
    </Link>
  );
}

export default function AppShell({ email, tz, collapsed: initial = false, children }: { email: string; tz: string; collapsed?: boolean; children: React.ReactNode }) {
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
            {!peek && <Link href="/dashboard" className="brand-t">
              <svg width="22" height="14" viewBox="0 0 32 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                <polyline points="0,10 6,10 8,2 10,18 12,6 14,10 20,10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
                <line x1="20" y1="10" x2="26" y2="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.35"/>
              </svg>
              Argus
            </Link>}
            {!collapsed && toggleButton(true)}
          </div>
          <nav className="nav">
            <NavLink href="/dashboard" label="Sessions">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3.5" y1="6" x2="3.51" y2="6" /><line x1="3.5" y1="12" x2="3.51" y2="12" /><line x1="3.5" y1="18" x2="3.51" y2="18" />
              </svg>
            </NavLink>
            <NavLink href="/dashboard/analytics" label="Analytics">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v18h18" /><path d="M7 16v-4" /><path d="M12 16V8" /><path d="M17 16v-7" />
              </svg>
            </NavLink>
            <NavLink href="/dashboard/integrations" label="Integrations">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </NavLink>
            <NavLink href="/dashboard/mcp" label="MCP">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22v-5" /><path d="M9 8V2" /><path d="M15 8V2" />
                <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
              </svg>
            </NavLink>
            <NavLink href="/dashboard/functions" label="Functions">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 18 22 12 16 6" />
                <polyline points="8 6 2 12 8 18" />
              </svg>
            </NavLink>
          </nav>
        </aside>

        <div className="main-col">
          <header className="topbar">
            <div className="row">
              {collapsed && <>{toggleButton(false)}<span className="side-div" /></>}
              <Breadcrumbs />
            </div>
            <div className="row">
              <span className="muted" style={{ fontSize: 13 }}>{email}</span>
              <SignOutButton />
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
