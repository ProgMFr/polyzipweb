import type { ReactNode } from "react";
import {
  MdCheckCircleOutline,
  MdErrorOutline,
  MdInfoOutline,
  MdWarningAmber,
} from "react-icons/md";

export type StatusTone = "success" | "error" | "warning" | "info";

export interface StatusBannerProps {
  children: ReactNode;
  tone?: StatusTone;
  action?: ReactNode;
}

const icons = {
  success: MdCheckCircleOutline,
  error: MdErrorOutline,
  warning: MdWarningAmber,
  info: MdInfoOutline,
};

export function StatusBanner({ children, tone = "success", action }: StatusBannerProps) {
  const Icon = icons[tone];
  return (
    <div
      className="status-banner"
      data-tone={tone}
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
    >
      <Icon className="status-banner__icon" aria-hidden="true" />
      <div className="status-banner__message">{children}</div>
      {action ? <div className="status-banner__action">{action}</div> : null}
    </div>
  );
}
