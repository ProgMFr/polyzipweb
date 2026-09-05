import type { HTMLAttributes, ReactNode } from "react";

export interface AppPanelProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
}

export function AppPanel({ children, className = "", ...props }: AppPanelProps) {
  return <div {...props} className={`app-panel${className ? ` ${className}` : ""}`}>{children}</div>;
}
