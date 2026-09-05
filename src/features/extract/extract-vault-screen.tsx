"use client";

import {
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MdKey, MdVisibility, MdVisibilityOff } from "react-icons/md";

import { AppPanel } from "@/components/ui/app-panel";
import { FilePagination } from "@/components/ui/file-pagination";
import { Modal } from "@/components/ui/modal";
import { TerminalFeedbackDialog } from "@/components/ui/terminal-feedback-dialog";
import { useTerminalStatus } from "@/context/terminal-status-context";
import { useWorkspace } from "@/context/workspace-context";
import { useVaultOperations } from "@/hooks/use-vault-operations";
import { downloadBlob } from "@/lib/browser/download";
import { baseName, fileExtension, formatBytes } from "@/lib/formatters";
import {
  MAX_RASTER_PREVIEW_BYTES,
  type ArchiveEntryMetadata,
  type OpenedVaultMetadata,
} from "@/lib/operations";
import { paginate } from "@/lib/pagination";
import { operationStageLabel } from "@/lib/operation-log";
import { VaultError } from "@/lib/vault/errors";
import { MAX_HIDDEN_FILE_BYTES } from "@/lib/vault/limits";
import type {
  VaultAnalysis,
} from "@/lib/vault/browser-vault";

import styles from "./extract-vault-screen.module.css";

const previewImageTypes = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp"]);
const previewTextTypes = new Set(["txt", "md", "json", "csv", "log", "xml", "yaml", "yml"]);

interface PreviewState {
  entry: ArchiveEntryMetadata;
  kind: "image" | "text" | "unsupported";
  url?: string;
  text?: string;
  offset?: number;
  nextOffset?: number | null;
  endOffset?: number;
  pageStarts?: number[];
  tooLarge?: boolean;
}

function CommandLabel({ children }: { children: ReactNode }) {
  return <><span aria-hidden="true">[</span><span>{children}</span><span aria-hidden="true">]</span></>;
}

export function ExtractVaultScreen() {
  const { locale, t, addHistory } = useWorkspace();
  const s = (english: string, arabic: string) => locale === "ar" ? arabic : english;
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<VaultAnalysis | null>(null);
  const [opened, setOpened] = useState<OpenedVaultMetadata | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(0);
  const [sortAscending, setSortAscending] = useState(true);
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const { run, cancel, busy, progress, steps, clearSteps } = useVaultOperations();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const previewUrl = useRef<string | null>(null);
  const feedbackOpen = busy || Boolean(error || success || notice);

  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }, []);

  const sortedEntries = useMemo(() => {
    return [...(opened?.entries ?? [])].sort((left, right) => {
        const compared = left.name.localeCompare(right.name, locale);
        return sortAscending ? compared : -compared;
      });
  }, [locale, opened?.entries, sortAscending]);

  const visibleEntries = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLocaleLowerCase();
    return sortedEntries.filter((entry) => entry.name.toLocaleLowerCase().includes(normalizedQuery));
  }, [sortedEntries, deferredQuery]);
  const pageRange = paginate(visibleEntries.length, page);
  const archiveTotals = useMemo(() => (opened?.entries ?? []).reduce((totals, entry) => {
    if (!entry.isDirectory) {
      totals.files += 1;
      totals.bytes += entry.size;
    }
    return totals;
  }, { files: 0, bytes: 0 }), [opened?.entries]);

  useTerminalStatus({
    state: busy ? "working" : error ? "error" : success ? "success" : "ready",
    fileCount: opened ? archiveTotals.files : file ? 1 : 0,
    totalBytes: opened ? archiveTotals.bytes : file?.size ?? 0,
    detail: opened ? `${selected.size} ${t("common.selected")}` : undefined,
  });

  const clearPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreview(null);
  };

  const discardSession = () => {
    cancel();
    clearPreview();
    setOpened(null);
    setSelected(new Set());
    setPassword("");
  };

  const clearFeedback = () => {
    clearSteps();
    setError(null);
    setSuccess(null);
    setNotice(null);
  };

  const closeFeedback = () => {
    // Dismissing active work cancels it; it must not immediately open a second
    // dialog or allow a late Worker response to restore the discarded session.
    if (busy) discardSession();
    clearFeedback();
  };

  const cancelOperation = () => {
    discardSession();
    clearFeedback();
    setNotice(locale === "ar"
      ? "تم إلغاء العملية وتحرير جلسة الأرشيف. افتح الملف مرة أخرى للمتابعة."
      : "Operation cancelled and archive session released. Reopen the file to continue.");
  };

  const reset = () => {
    discardSession();
    setFile(null);
    setAnalysis(null);
    setQuery("");
    setPage(0);
    clearFeedback();
  };

  const applyOpened = (value: OpenedVaultMetadata) => {
    setOpened(value);
    setAnalysis(value.analysis);
    setSelected(new Set(value.entries.filter((entry) => !entry.isDirectory).map((entry) => entry.name)));
  };

  const analyze = async (selectedFile: File) => {
    if (busy) return;
    reset();
    setFile(selectedFile);
    try {
      const result = await run(async (client, controls) => {
        const info = await client.analyze(selectedFile, controls);
        if (info.format === "clean") {
          throw new Error(locale === "ar"
            ? "لم يتم العثور على خزنة PolyZip أو أرشيف ZIP داخل هذا الملف."
            : "No PolyZip vault or ZIP archive was found in this file.");
        }
        if (!(info.withinProcessingLimit ?? info.withinMemoryLimit)) {
          throw new Error(locale === "ar"
            ? "يتجاوز الملف حدود المعالجة أو أن المتصفح لا يدعم التخزين المؤقت للملفات الكبيرة."
            : "This file exceeds the processing limits, or this browser does not support temporary storage for large files.");
        }
        const value = info.encrypted ? null : await client.open({ file: selectedFile }, controls);
        return { info, value };
      });
      if (!result) return;
      setAnalysis(result.info);
      if (result.value) applyOpened(result.value);
    } catch (cause) {
      discardSession();
      setError(cause instanceof Error ? cause.message : t("error.generic"));
    }
  };

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0];
    if (next) void analyze(next);
    event.target.value = "";
  };

  const dropFile = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const next = event.dataTransfer.files[0];
    if (next && !busy) void analyze(next);
  };

  const unlock = async () => {
    if (!file || !password || busy) return;
    clearFeedback();
    try {
      const value = await run((client, controls) => client.open({ file, password }, controls));
      if (!value) return;
      applyOpened(value);
      setPassword("");
    } catch (cause) {
      discardSession();
      setError(cause instanceof Error ? cause.message : t("error.wrongPassword"));
    }
  };

  const toggleEntry = (name: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const previewEntry = async (entry: ArchiveEntryMetadata, offset = 0, pageStarts = [0]) => {
    if (!opened || busy) return;
    clearFeedback();
    const extension = fileExtension(entry.name);
    if (previewImageTypes.has(extension) && entry.size > MAX_RASTER_PREVIEW_BYTES) {
      clearPreview();
      setPreview({ entry, kind: "unsupported", tooLarge: true });
      return;
    }
    if (!previewImageTypes.has(extension) && !previewTextTypes.has(extension)) {
      clearPreview();
      setPreview({ entry, kind: "unsupported" });
      return;
    }
    try {
      const result = await run((client, controls) => client.preview({
        sessionId: opened.sessionId,
        name: entry.name,
        kind: previewImageTypes.has(extension) ? "raster" : "text",
        offset,
      }, controls));
      if (!result) return;
      clearPreview();
      if (previewImageTypes.has(extension)) {
        const blob = new Blob([result.bytes], { type: `image/${extension === "jpg" ? "jpeg" : extension}` });
        previewUrl.current = URL.createObjectURL(blob);
        setPreview({ entry, kind: "image", url: previewUrl.current });
        return;
      }
      setPreview({
        entry,
        kind: "text",
        text: new TextDecoder("utf-8", { fatal: false }).decode(result.bytes),
        offset: result.offset,
        endOffset: result.offset + result.bytes.byteLength,
        nextOffset: result.nextOffset,
        pageStarts,
      });
    } catch (cause) {
      if (cause instanceof VaultError && cause.code === "size-limit-exceeded") {
        clearPreview();
        setPreview({ entry, kind: "unsupported", tooLarge: true });
        return;
      }
      discardSession();
      setError(cause instanceof Error ? cause.message : t("error.generic"));
    }
  };

  const exportZip = async () => {
    if (!opened || !file || busy) return;
    clearFeedback();
    try {
      const result = await run((client, controls) => client.exportZip(opened.sessionId, controls));
      if (!result) return;
      downloadBlob(result.blob, result.fileName);
      setSuccess(s("ZIP export is ready. Your browser download has started.", "ملف ZIP جاهز. بدأ التنزيل في المتصفح."));
      addHistory({ kind: "export", status: "completed", fileName: result.fileName });
    } catch (cause) {
      discardSession();
      setError(cause instanceof Error ? cause.message : t("error.generic"));
    }
  };

  const extract = async () => {
    if (!opened || !file || selected.size === 0 || busy) return;
    clearFeedback();
    try {
      const result = await run((client, controls) => client.downloadSelected({
        sessionId: opened.sessionId,
        names: Array.from(selected),
      }, controls));
      if (!result) return;
      downloadBlob(result.blob, result.fileName);
      const message = t("extract.complete");
      setSuccess(message);
      setError(null);
      addHistory({ kind: "extract", status: "completed", fileName: file.name });
    } catch (cause) {
      discardSession();
      setError(cause instanceof Error ? cause.message : t("error.generic"));
      addHistory({ kind: "extract", status: "failed", fileName: file.name });
    }
  };

  const formatLabel =
    analysis?.format === "v2"
      ? t("extract.format.v2")
      : analysis?.format === "standardZip"
        ? t("extract.format.zip")
        : t("common.unknown");

  return (
    <main className={`screen screen--wide ${styles.screen}`}>
      <header className="screen-heading">
        <h1>{t("extract.title")}</h1>
        <p>{t("extract.description")}</p>
      </header>

      <div className={styles.workspace}>
        <div onDragOver={(event) => event.preventDefault()} onDrop={dropFile}>
          <AppPanel
            className={styles.inspector}
            role="region"
            aria-label={s("Vault inspection and unlock controls", "فحص الخزنة وعناصر فتحها")}
            tabIndex={0}
          >
            <fieldset className={styles.frame}>
              <legend>{s("Vault file", "ملف الخزنة")}</legend>
              <p className={styles.fieldLabel}>{s("Selected file:", "الملف المحدد:")}</p>
              <p className={styles.fileName} dir="auto">{file?.name ?? t("extract.noVault")}</p>
              {file ? <p className={styles.fileSize}><bdi>{formatBytes(file.size)}</bdi></p> : null}
              <div className={styles.fileActions}>
                <button ref={chooseButton} className={styles.textButton} type="button" onClick={() => fileInput.current?.click()} disabled={busy}>
                  <CommandLabel>{t("common.choose")}</CommandLabel>
                </button>
                {file ? (
                  <button className={styles.textButton} type="button" onClick={reset}>
                    <CommandLabel>{t("common.clear")}</CommandLabel>
                  </button>
                ) : null}
              </div>
              <input ref={fileInput} type="file" hidden tabIndex={-1} aria-label={t("extract.chooseVault")} disabled={busy} onChange={chooseFile} />
              <p className={styles.hint}>{s("Choose a vault or ZIP, or drop it here.", "اختر خزنة أو ملف ZIP، أو أفلته هنا.")}</p>
              {file && !opened && !analysis?.encrypted && !busy ? (
                <button className={styles.textButton} type="button" onClick={() => void analyze(file)}>
                  <CommandLabel>{s("Reopen file", "إعادة فتح الملف")}</CommandLabel>
                </button>
              ) : null}
            </fieldset>

            <fieldset className={`${styles.frame} ${styles.inspectionFrame}`} data-empty={analysis ? "false" : "true"}>
              <legend>{t("extract.vaultDetails")}</legend>
              {analysis ? (
                <>
                  <dl className={styles.details}>
                    <div><dt>{s("Format", "الصيغة")}</dt><dd>{formatLabel}</dd></div>
                    <div><dt>{s("Protection", "الحماية")}</dt><dd>{analysis.encrypted ? t("extract.encrypted") : t("extract.notEncrypted")}</dd></div>
                    <div><dt>{s("Payload", "البيانات")}</dt><dd><bdi>{formatBytes(analysis.payloadLength)}</bdi></dd></div>
                    {opened ? <div><dt>{t("common.entries")}</dt><dd>{opened.entries.length}</dd></div> : null}
                  </dl>
                  {opened ? <p className={styles.verified}>{t(opened.analysis.format === "v2" ? "extract.integrityVerified" : "extract.archiveIndexed")}</p> : null}
                </>
              ) : (
                <p className={styles.hint}>{s("File details appear after inspection.", "تظهر تفاصيل الملف بعد فحصه.")}</p>
              )}
              <p className={styles.limit}>{formatBytes(MAX_HIDDEN_FILE_BYTES)} {s("hidden files · temporary storage required", "ملفات مخفية · يتطلب تخزيناً مؤقتاً")}</p>
            </fieldset>

            {analysis?.encrypted && !opened ? (
              <fieldset className={styles.frame}>
                <legend>{t("extract.unlock")}</legend>
                <p className={styles.hint}>{t("extract.unlockHint")}</p>
                <div className={styles.unlockRow}>
                  <label className="field">
                    <span>{t("common.password")}</span>
                    <span className="input-with-icon">
                      <MdKey aria-hidden />
                      <input
                        type={passwordVisible ? "text" : "password"}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") void unlock();
                        }}
                        placeholder={t("common.password")}
                        aria-label={t("common.password")}
                        autoComplete="current-password"
                        disabled={busy}
                      />
                      <button
                        className="input-icon-button"
                        type="button"
                        onClick={() => setPasswordVisible((visible) => !visible)}
                        aria-label={passwordVisible ? t("common.hidePassword") : t("common.showPassword")}
                      >
                        {passwordVisible ? <MdVisibilityOff aria-hidden /> : <MdVisibility aria-hidden />}
                      </button>
                    </span>
                  </label>
                  <button className="primary-button" type="button" onClick={unlock} disabled={!password || busy}>
                    <CommandLabel>{t("extract.unlock")}</CommandLabel>
                  </button>
                </div>
              </fieldset>
            ) : null}
          </AppPanel>
        </div>

        <AppPanel
          className={styles.entriesPanel}
          data-ready={opened ? "true" : "false"}
          role="region"
          aria-label={s("Archive contents and actions", "محتويات الأرشيف وإجراءاته")}
          tabIndex={0}
        >
          <fieldset className={`${styles.frame} ${styles.manifestFrame}`}>
            <legend>{s("Archive manifest", "محتويات الأرشيف")}</legend>
            <div className={styles.entryTools}>
              <label className={styles.searchBox}>
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(0);
                  }}
                  placeholder={t("common.search")}
                  aria-label={t("common.search")}
                  disabled={!opened || busy}
                />
              </label>
              <button className={styles.textButton} type="button" onClick={() => {
                setSortAscending((value) => !value);
                setPage(0);
              }} disabled={!opened || busy} title={sortAscending ? s("Name: A to Z", "الاسم: تصاعدي") : s("Name: Z to A", "الاسم: تنازلي")}>
                <CommandLabel>{t("common.sort")}</CommandLabel>
              </button>
              <button
                className={styles.textButton}
                type="button"
                onClick={() => setSelected(new Set(visibleEntries.filter((entry) => !entry.isDirectory).map((entry) => entry.name)))}
                title={t("common.selectAll")}
                disabled={!opened || busy || query !== deferredQuery}
              >
                <CommandLabel>{t("common.selectAll")}</CommandLabel>
              </button>
              <button className={styles.textButton} type="button" onClick={() => setSelected(new Set())} disabled={!opened || busy}>
                <CommandLabel>{t("common.clearSelection")}</CommandLabel>
              </button>
            </div>

            <div className={styles.tableViewport} role="region" aria-label={s("Scrollable archive manifest", "محتويات الأرشيف القابلة للتمرير")} tabIndex={opened?.entries.length ? 0 : undefined} aria-busy={query !== deferredQuery}>
              <table className={styles.entryTable} aria-label={s("Archive manifest", "محتويات الأرشيف")}>
                <thead>
                  <tr>
                    <th className={styles.selectionColumn} scope="col"><span className="sr-only">{t("common.selected")}</span></th>
                    <th scope="col" aria-sort={sortAscending ? "ascending" : "descending"}>{s("Name", "الاسم")}</th>
                    <th className={styles.typeColumn} scope="col">{s("Type", "النوع")}</th>
                    <th className={styles.sizeColumn} scope="col">{s("Size", "الحجم")}</th>
                    <th className={styles.previewColumn} scope="col"><span className="sr-only">{t("common.preview")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.length ? visibleEntries.slice(pageRange.start, pageRange.end).map((entry, index) => (
                    <tr className={styles.entryRow} data-selected={selected.has(entry.name)} key={entry.name}>
                      <td>
                        <label className={styles.entrySelection}>
                          <input
                            className={styles.checkbox}
                            type="checkbox"
                            onChange={() => toggleEntry(entry.name)}
                            disabled={entry.isDirectory || busy}
                            checked={selected.has(entry.name)}
                            aria-label={entry.name}
                          />
                          <span className={styles.checkboxMark} aria-hidden="true" dir="ltr">
                            {selected.has(entry.name) ? "[x]" : "[ ]"}
                          </span>
                        </label>
                      </td>
                      <td data-label={s("Name", "الاسم")}><span className={styles.entryName} dir="auto" title={entry.name} id={`archive-entry-${pageRange.start + index}`}>{entry.name}</span></td>
                      <td data-label={s("Type", "النوع")} className={styles.entryType}>{entry.isDirectory ? t("common.folder") : fileExtension(entry.name).toUpperCase() || t("common.file")}</td>
                      <td data-label={s("Size", "الحجم")} className={styles.entrySize}>
                        <bdi>{formatBytes(entry.size)}</bdi>
                        <span className="sr-only"> · {s("Compressed", "بعد الضغط")}: {formatBytes(entry.compressedSize)}</span>
                      </td>
                      <td>
                        <button
                          className={styles.textButton}
                          type="button"
                          onClick={() => void previewEntry(entry)}
                          disabled={entry.isDirectory || busy}
                          aria-describedby={`archive-entry-${pageRange.start + index}`}
                        >
                          <CommandLabel>{t("common.preview")}</CommandLabel>
                        </button>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={5} className={styles.emptyEntries}>
                      {opened ? t("extract.noEntries") : analysis?.encrypted
                        ? s("Unlock the vault to read its manifest.", "افتح الخزنة لعرض محتوياتها.")
                        : s("Choose a vault to inspect its files.", "اختر خزنة لفحص ملفاتها.")}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <FilePagination total={visibleEntries.length} page={pageRange.page} onPageChange={setPage} disabled={busy} />
            <div className={styles.manifestSummary}>
              <span>{opened
                ? `${archiveTotals.files} ${s("files", "ملفات")} · ${formatBytes(archiveTotals.bytes)} · ${selected.size} ${t("common.selected")}`
                : s("No archive open", "لا يوجد أرشيف مفتوح")}</span>
              {opened ? <button className={styles.textButton} type="button" onClick={exportZip} disabled={busy}>
                <CommandLabel>{t("extract.exportZip")}</CommandLabel>
              </button> : null}
            </div>
          </fieldset>
        </AppPanel>
      </div>

      <AppPanel className={styles.actionBar}>
        <div>
          <p>{s("Files are processed locally. Nothing is uploaded.", "تُعالج الملفات محلياً. لا يتم رفع أي شيء.")}</p>
          {opened ? <p className={styles.hint}>{s("Browser downloads: one file directly, or a ZIP for multiple files.", "تنزيلات المتصفح: ملف واحد مباشرة، أو ZIP لعدة ملفات.")}</p> : null}
        </div>
        {opened ? (
          <button className="primary-button" type="button" onClick={extract} disabled={!selected.size || busy}>
            <CommandLabel>{t("extract.extractSelected")} ({selected.size})</CommandLabel>
          </button>
        ) : null}
      </AppPanel>

      <TerminalFeedbackDialog
        operation="extract"
        steps={steps}
        open={feedbackOpen}
        locale={locale}
        state={busy ? "processing" : error ? "error" : success ? "success" : "info"}
        label={busy
          ? progress ? operationStageLabel(progress.stage, locale) : s("Processing archive locally…", "جارٍ معالجة الأرشيف محلياً…")
          : error ?? success ?? notice ?? ""}
        progress={busy && progress && progress.totalBytes > 0 ? progress.processedBytes / progress.totalBytes : undefined}
        detail={busy && progress && progress.totalBytes > 0 ? `${formatBytes(progress.processedBytes)} / ${formatBytes(progress.totalBytes)}` : undefined}
        onClose={closeFeedback}
        onCancel={busy ? cancelOperation : undefined}
        returnFocusRef={chooseButton}
      />

      <Modal
        open={Boolean(preview) && !feedbackOpen}
        title={preview ? baseName(preview.entry.name) : t("common.preview")}
        closeLabel={t("common.close")}
        onClose={clearPreview}
        returnFocusRef={chooseButton}
        actions={
          <>
            {preview?.kind === "text" ? (
              <>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy || (preview.pageStarts?.length ?? 0) <= 1}
                  onClick={() => {
                    const starts = preview.pageStarts!.slice(0, -1);
                    void previewEntry(preview.entry, starts.at(-1) ?? 0, starts);
                  }}
                >
                  <CommandLabel>{locale === "ar" ? "الصفحة السابقة" : "Previous page"}</CommandLabel>
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy || preview.nextOffset == null}
                  onClick={() => {
                    if (preview.nextOffset != null) {
                      void previewEntry(preview.entry, preview.nextOffset, [...(preview.pageStarts ?? [0]), preview.nextOffset]);
                    }
                  }}
                >
                  <CommandLabel>{locale === "ar" ? "الصفحة التالية" : "Next page"}</CommandLabel>
                </button>
              </>
            ) : null}
            <button className="secondary-button" type="button" onClick={clearPreview}>
              <CommandLabel>{t("common.close")}</CommandLabel>
            </button>
          </>
        }
      >
        {preview?.kind === "image" && preview.url ? (
          // Archive previews use short-lived object URLs, which next/image cannot optimize.
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.previewImage} src={preview.url} alt={baseName(preview.entry.name)} />
        ) : null}
        {preview?.kind === "text" ? (
          <>
            <p className="muted-copy" role="status">
              {locale === "ar" ? "معاينة محدودة (حتى 64 KiB للصفحة)" : "Bounded preview (up to 64 KiB per page)"}
              {` · ${formatBytes(preview.offset ?? 0)}–${formatBytes(preview.endOffset ?? 0)} / ${formatBytes(preview.entry.size)}`}
            </p>
            <pre className={styles.previewText} dir="auto" tabIndex={0}>{preview.text}</pre>
          </>
        ) : null}
        {preview?.kind === "unsupported" ? (
          <p>{preview.tooLarge
            ? (locale === "ar"
              ? "يتجاوز الملف حد المعاينة. يمكنك إغلاق المعاينة وتنزيل الملف كاملاً؛ حد الصور 8 MiB."
              : "This file exceeds the preview limit. Close the preview to download the complete file; images are limited to 8 MiB.")
            : `${formatBytes(preview.entry.size)} · ${t("extract.previewUnavailable")}`}</p>
        ) : null}
      </Modal>
    </main>
  );
}
