"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MdArchive, MdFolderOpen, MdSettings, MdShortText } from "react-icons/md";

import { useWorkspace } from "@/context/workspace-context";

import { navigationRoutes } from "./navigation-routes";

const routeIcons = [MdArchive, MdFolderOpen, MdShortText, MdSettings] as const;

export function MobileNavigation() {
  const pathname = usePathname();
  const { locale, t } = useWorkspace();

  return (
    <nav
      className="mobile-nav"
      aria-label={locale === "ar" ? "التنقل الرئيسي" : "Primary navigation"}
    >
      {navigationRoutes.map(({ href, label }, index) => {
        const Icon = routeIcons[index];
        const active = pathname === href || pathname.startsWith(`${href}/`);

        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            <Icon aria-hidden="true" />
            <span>{t(label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
