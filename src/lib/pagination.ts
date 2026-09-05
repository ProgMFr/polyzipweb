export const FILE_PAGE_SIZE = 100;

export function paginate(total: number, requestedPage: number, pageSize = FILE_PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(0, Math.min(requestedPage, pageCount - 1));
  const start = page * pageSize;
  return { page, pageCount, start, end: Math.min(total, start + pageSize) };
}
