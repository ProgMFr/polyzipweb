"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useWorkspace } from "@/context/workspace-context";
import { navigationRoutes } from "./navigation-routes";
import { ScrambleNavLink } from "./scramble-nav-link";

export function TerminalHeader() {
  const pathname = usePathname();
  const { locale, setLocale, reduceMotion, t } = useWorkspace();

  return (
    <header className="terminal-header">
      <Link className="terminal-brand" href="/" aria-label="PolyZip">
        <Image
          src="/brand/polyzip-logo-nightwire.png"
          alt=""
          width={32}
          height={32}
          sizes="32px"
          priority
        />
        <span className="terminal-brand__wordmark" aria-hidden="true">
          <span>Poly</span><strong>Zip</strong>
        </span>
      </Link>
      <nav className="terminal-nav" aria-label={locale === "ar" ? "التنقل الرئيسي" : "Primary navigation"}>
        {navigationRoutes.map(({ href, label }) => (
          <ScrambleNavLink
            key={`${href}:${locale}`}
            href={href}
            label={t(label)}
            active={pathname === href || pathname.startsWith(`${href}/`)}
            reduceMotion={reduceMotion}
          />
        ))}
      </nav>
      <div className="terminal-header__meta">
        <div className="terminal-languages" role="group" aria-label={t("settings.language.title")} dir="ltr">
          <button type="button" lang="en" aria-pressed={locale === "en"} onClick={() => setLocale("en")}>EN</button>
          <span aria-hidden="true">/</span>
          <button type="button" lang="ar" aria-pressed={locale === "ar"} onClick={() => setLocale("ar")}>العربية</button>
        </div>
        <span
          className="terminal-author"
          dir="ltr"
          aria-label="Developer: Muhamed Farqad"
        >
          <span className="terminal-author__role">Developer</span>
          <span className="terminal-author__separator" aria-hidden="true">//</span>
          <strong className="terminal-author__name">Muhamed Farqad</strong>
        </span>
      </div>
    </header>
  );
}
