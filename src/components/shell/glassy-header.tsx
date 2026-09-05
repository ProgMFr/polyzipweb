"use client";

import Image from "next/image";
import Link from "next/link";
import { MdCode, MdSettings } from "react-icons/md";

export interface GlassyHeaderProps {
  subtitle: string;
  settingsLabel: string;
  settingsSelected?: boolean;
}

export function GlassyHeader({
  subtitle,
  settingsLabel,
  settingsSelected = false,
}: GlassyHeaderProps) {
  return (
    <header className="glassy-header">
      <div className="glassy-header__inner">
        <Link className="glassy-header__brand" href="/create" aria-label="PolyZip">
          <Image
            className="glassy-header__logo"
            src="/brand/polyzip-logo.png"
            alt=""
            width={48}
            height={48}
            sizes="48px"
            priority
          />
          <span className="glassy-header__brand-copy">
            <strong>PolyZip</strong>
            <span>{subtitle}</span>
          </span>
        </Link>

        <div className="glassy-header__actions">
          <span className="developer-badge" aria-label="Developer: Muhamed Farqad">
            <MdCode aria-hidden="true" />
            <span>Muhamed Farqad</span>
          </span>
          <Link
            className={`icon-button glassy-header__settings${
              settingsSelected ? " is-active" : ""
            }`}
            href="/settings"
            aria-label={settingsLabel}
            title={settingsLabel}
            aria-current={settingsSelected ? "page" : undefined}
          >
            <MdSettings aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
