"use client";

import { useWorkspace } from "@/context/workspace-context";
import { paginate } from "@/lib/pagination";

interface FilePaginationProps {
  total: number;
  page: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

export function FilePagination({ total, page, onPageChange, disabled }: FilePaginationProps) {
  const { locale } = useWorkspace();
  const range = paginate(total, page);
  if (range.pageCount <= 1) return null;

  return (
    <nav className="inline-actions" aria-label={locale === "ar" ? "صفحات الملفات" : "File pages"}>
      <button
        className="secondary-button"
        type="button"
        disabled={disabled || range.page === 0}
        onClick={() => onPageChange(range.page - 1)}
      >
        {locale === "ar" ? "السابق" : "Previous"}
      </button>
      <span role="status">
        {`${range.start + 1}–${range.end} / ${total}`}
      </span>
      <button
        className="secondary-button"
        type="button"
        disabled={disabled || range.page + 1 === range.pageCount}
        onClick={() => onPageChange(range.page + 1)}
      >
        {locale === "ar" ? "التالي" : "Next"}
      </button>
    </nav>
  );
}
