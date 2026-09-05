"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { IconType } from "react-icons";
import { MdFolderCopy, MdLockOpen, MdTextFields } from "react-icons/md";

import { useWorkspace } from "@/context/workspace-context";

interface DockItem {
  href: string;
  label: string;
  icon: IconType;
}

export function FloatingDock() {
  const pathname = usePathname();
  const { locale, t } = useWorkspace();
  const items: DockItem[] = [
    { href: "/create", label: t("nav.create"), icon: MdFolderCopy },
    { href: "/extract", label: t("nav.extract"), icon: MdLockOpen },
    { href: "/text-vault", label: t("nav.textVault"), icon: MdTextFields },
  ];

  return (
    <nav
      className="floating-dock"
      aria-label={locale === "ar" ? "التنقل الرئيسي" : "Primary navigation"}
    >
      <div className="floating-dock__surface">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              className={`floating-dock__item${active ? " is-active" : ""}`}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={item.label}
              title={item.label}
            >
              <Icon className="floating-dock__icon" aria-hidden="true" />
              <span className="floating-dock__label">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
