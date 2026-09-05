import { describe, expect, it } from "vitest";

import { FILE_PAGE_SIZE, paginate } from "./pagination";

describe("file pagination", () => {
  it("partitions10,000 entries into at most100 mounted rows per page without gaps", () => {
    expect(FILE_PAGE_SIZE).toBe(100);
    const entries = Array.from({ length: 10_000 }, (_, index) => index);
    const visited: number[] = [];
    for (let requested = 0; requested < 100; requested += 1) {
      const page = paginate(entries.length, requested);
      expect(page.pageCount).toBe(100);
      expect(page.page).toBe(requested);
      expect(page.start).toBe(requested * FILE_PAGE_SIZE);
      expect(page.end - page.start).toBeLessThanOrEqual(100);
      visited.push(...entries.slice(page.start, page.end));
    }
    expect(visited).toEqual(entries);
  });

  it.each([-100, -1, 0, 1, 99, 100, 10_000])("keeps requested page %s in bounds for10,000 entries", (requested) => {
    const page = paginate(10_000, requested);
    expect(page.page).toBeGreaterThanOrEqual(0);
    expect(page.page).toBeLessThan(page.pageCount);
    expect(page.start).toBeGreaterThanOrEqual(0);
    expect(page.end).toBeLessThanOrEqual(10_000);
    expect(page.end - page.start).toBe(100);
  });

  it("returns a single empty page for empty or newly cleared lists", () => {
    expect(paginate(0, 99)).toEqual({ page: 0, pageCount: 1, start: 0, end: 0 });
  });

  it("clamps to the previous page when deleting the only row from the last page", () => {
    expect(paginate(201, 2)).toEqual({ page: 2, pageCount: 3, start: 200, end: 201 });
    expect(paginate(200, 2)).toEqual({ page: 1, pageCount: 2, start: 100, end: 200 });
    expect(paginate(100, 2)).toEqual({ page: 0, pageCount: 1, start: 0, end: 100 });
    expect(paginate(0, 2)).toEqual({ page: 0, pageCount: 1, start: 0, end: 0 });
  });

  it("bounds a partial final page and permits smaller page sizes", () => {
    expect(paginate(125, 1)).toEqual({ page: 1, pageCount: 2, start: 100, end: 125 });
    expect(paginate(125, 9, 50)).toEqual({ page: 2, pageCount: 3, start: 100, end: 125 });
  });
});
