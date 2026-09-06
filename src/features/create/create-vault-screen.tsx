"use client";

import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MdDeleteOutline,
  MdDownload,
  MdFolderOpen,
  MdLockOutline,
  MdRemove,
  MdVisibility,
  MdVisibilityOff,
} from "react-icons/md";

import { AppPanel } from "@/components/ui/app-panel";
import { FilePagination } from "@/components/ui/file-pagination";
import { Modal } from "@/components/ui/modal";
import { PasswordStrength } from "@/components/ui/password-strength";
import { SectionHeader } from "@/components/ui/section-header";
import { TerminalFeedbackDialog } from "@/components/ui/terminal-feedback-dialog";
import { useTerminalStatus } from "@/context/terminal-status-context";
import { useWorkspace } from "@/context/workspace-context";
import { useVaultOperations } from "@/hooks/use-vault-operations";
import { downloadBlob } from "@/lib/browser/download";
import { formatBytes } from "@/lib/formatters";
import { paginate } from "@/lib/pagination";
import { operationStageLabel } from "@/lib/operation-log";
import { MAX_HIDDEN_FILE_BYTES, MAX_COVER_BYTES } from "@/lib/vault/limits";
import type {
  BrowserFileSource,
} from "@/lib/vault/browser-vault";

import { appendSources } from "./file-selection";
import styles from "./create-vault-screen.module.css";

const coverTypes = [
  {
    key: "image",
    accept: "image/*",
    titleKey: "create.type.image",
  },
  {
    key: "pdf",
    accept: ".pdf,application/pdf",
    titleKey: "create.type.pdf",
  },
  {
    key: "video",
    accept: "video/*",
    titleKey: "create.type.video",
  },
  {
    key: "audio",
    accept: "audio/*",
    titleKey: "create.type.audio",
  },
] as const;

export function CreateVaultScreen() {
  const { locale, t, addHistory } = useWorkspace();
  const [selectedCoverType, setSelectedCoverType] = useState<(typeof coverTypes)[number]["key"]>("image");
  const [cover, setCover] = useState<File | null>(null);
  const [sources, setSources] = useState<BrowserFileSource[]>([]);
  const [encryptionEnabled, setEncryptionEnabled] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const { run, cancel, busy, progress, steps, clearSteps } = useVaultOperations();
  const [page, setPage] = useState(0);
  const [activeSourcePath, setActiveSourcePath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; fileName: string } | null>(null);
  const [resultNoticeOpen, setResultNoticeOpen] = useState(false);
  const reviewAction = useRef<HTMLButtonElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const sourceButtons = useRef(new Map<string, HTMLButtonElement>());

  const totalBytes = useMemo(
    () => sources.reduce((total, source) => total + source.file.size, 0),
    [sources],
  );
  const canReview = Boolean(cover && sources.length > 0 && !busy);
  const pageRange = paginate(sources.length, page);
  const pageSources = sources.slice(pageRange.start, pageRange.end);
  const activePath = pageSources.some((source) => source.path === activeSourcePath)
    ? activeSourcePath
    : pageSources[0]?.path ?? null;
  const selectedCover = coverTypes.find((type) => type.key === selectedCoverType)!;
  const passwordsMatch = confirmation.length > 0 && password === confirmation;
  const feedbackOpen = busy || Boolean(error || notice || (result && resultNoticeOpen));

  const closeFeedback = () => {
    clearSteps();
    if (busy) cancel();
    setError(null);
    setNotice(null);
    setResultNoticeOpen(false);
  };

  const cancelOperation = () => {
    cancel();
    setError(null);
    setResultNoticeOpen(false);
    setNotice(locale === "ar" ? "تم إلغاء العملية. لم يتم إنشاء ملف." : "Operation cancelled. No file was created.");
  };

  useTerminalStatus({
    state: busy ? "working" : error ? "error" : result ? "success" : "ready",
    fileCount: sources.length,
    totalBytes,
  });

  const addSources = (files: FileList | File[]) => {
    if (busy) return;
    try {
      setSources(appendSources(sources, Array.from(files)));
      setResult(null);
      setError(null);
      setNotice(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("error.generic"));
    }
  };

  const chooseSources = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) addSources(event.target.files);
    event.target.value = "";
  };

  const dropSources = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!busy && event.dataTransfer.files.length) addSources(event.dataTransfer.files);
  };

  const changeCoverType = (type: (typeof coverTypes)[number]["key"]) => {
    if (busy || type === selectedCoverType) return;
    setSelectedCoverType(type);
    setCover(null);
    setResult(null);
    setError(null);
    setNotice(null);
  };

  const chooseCover = (event: ChangeEvent<HTMLInputElement>) => {
    if (busy) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCover(file);
    setResult(null);
    setError(null);
    setNotice(null);
  };

  const removeSource = (path: string) => {
    if (busy) return;
    setSources((items) => items.filter((item) => item.path !== path));
    setResult(null);
  };

  const navigateSources = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (busy) return;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowDown": nextIndex = Math.min(index + 1, pageSources.length - 1); break;
      case "ArrowUp": nextIndex = Math.max(index - 1, 0); break;
      case "Home": nextIndex = 0; break;
      case "End": nextIndex = pageSources.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const next = pageSources[nextIndex];
    if (!next) return;
    setActiveSourcePath(next.path);
    sourceButtons.current.get(next.path)?.focus();
  };

  const validate = () => {
    if (!cover) return t("error.coverRequired");
    if (!sources.length) return t("error.filesRequired");
    if (totalBytes > MAX_HIDDEN_FILE_BYTES || cover.size > MAX_COVER_BYTES) {
      return locale === "ar"
        ? `حد الملفات المخفية ${formatBytes(MAX_HIDDEN_FILE_BYTES)}، وحد الغلاف ${formatBytes(MAX_COVER_BYTES)}.`
        : `Hidden files are limited to ${formatBytes(MAX_HIDDEN_FILE_BYTES)} total; the cover is limited to ${formatBytes(MAX_COVER_BYTES)}.`;
    }
    if (encryptionEnabled && password.length < 8) return t("error.passwordTooShort");
    if (encryptionEnabled && password !== confirmation) return t("error.passwordMismatch");
    return null;
  };

  const openReview = () => {
    const issue = validate();
    if (issue) {
      setError(issue);
      return;
    }
    setError(null);
    setReviewOpen(true);
  };

  const create = async () => {
    if (busy) return;
    const issue = validate();
    if (issue || !cover) {
      setReviewOpen(false);
      setError(issue ?? t("error.generic"));
      return;
    }
    setReviewOpen(false);
    setError(null);
    setNotice(null);
    setResult(null);
    try {
      const created = await run(
        (client, controls) => client.create({
          cover,
          sources,
          password: encryptionEnabled ? password : null,
        }, controls),
      );
      if (!created) return;
      setResult({ blob: created.blob, fileName: created.fileName });
      setResultNoticeOpen(true);
      downloadBlob(created.blob, created.fileName);
      addHistory({
        kind: "create",
        status: "completed",
        fileName: created.fileName,
      });
      setPassword("");
      setConfirmation("");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("error.generic");
      setError(message);
      addHistory({ kind: "create", status: "failed", fileName: cover.name });
    }
  };

  return (
    <main className="screen screen--wide">
      <header className="screen-heading">
        <h1>{t("create.title")}</h1>
      </header>

      <div className={styles.workspaceGrid} aria-busy={busy}>
        <AppPanel
          className={styles.configPanel}
          role="region"
          aria-label={locale === "ar" ? "إعدادات الخزنة" : "Vault configuration"}
          tabIndex={0}
        >
          <fieldset className={styles.coverFieldset} disabled={busy}>
            <legend>{t("create.coverTitle")}</legend>
            <p className={styles.fieldLabel}>{t("create.typeLabel")}</p>
            <div className={styles.coverTypes}>
              {coverTypes.map((type) => (
                <label key={type.key} className={styles.coverType}>
                  <input
                    className="sr-only"
                    type="radio"
                    name="cover-type"
                    value={type.key}
                    checked={selectedCoverType === type.key}
                    onChange={() => changeCoverType(type.key)}
                  />
                  <span className={styles.selectionMark} aria-hidden="true" dir="ltr">
                    {selectedCoverType === type.key ? "[x]" : "[ ]"}
                  </span>
                  <span>{t(type.titleKey)}</span>
                </label>
              ))}
            </div>

            <div className={styles.selectedCover}>
              <p className={styles.fieldLabel}>{t("create.selectedFile")}</p>
              <div className={styles.coverFileRow}>
                <bdi className={styles.coverName} title={cover?.name}>
                  {cover?.name ?? t("create.noCover")}
                </bdi>
                <button
                  className={styles.changeCover}
                  type="button"
                  onClick={() => coverInput.current?.click()}
                >
                  <span aria-hidden="true">[</span>
                  {cover ? t("create.changeCover") : t("common.choose")}
                  <span aria-hidden="true">]</span>
                </button>
              </div>
              {cover ? <span className={styles.coverSize} dir="ltr">{formatBytes(cover.size)}</span> : null}
            </div>
            <input
              ref={coverInput}
              type="file"
              hidden
              tabIndex={-1}
              aria-label={t("create.cover")}
              accept={selectedCover.accept}
              onChange={chooseCover}
            />
          </fieldset>

          <fieldset className={styles.protectionFieldset} disabled={busy}>
            <legend>{t("create.protectionTitle")}</legend>
            <label className={styles.protectionToggle}>
              <input
                className="sr-only"
                type="checkbox"
                checked={encryptionEnabled}
                onChange={(event) => {
                  setEncryptionEnabled(event.target.checked);
                  if (!event.target.checked) {
                    setPassword("");
                    setConfirmation("");
                    setPasswordVisible(false);
                  }
                  setResult(null);
                }}
              />
              <span className={styles.selectionMark} aria-hidden="true" dir="ltr">
                {encryptionEnabled ? "[x]" : "[ ]"}
              </span>
              <span>{t("create.passwordProtection")}</span>
            </label>
            {encryptionEnabled ? (
              <div className={styles.securityFields}>
                <label className="field">
                  <span>{t("common.password")}</span>
                  <span className={styles.passwordInput}>
                    <input
                      type={passwordVisible ? "text" : "password"}
                      aria-label={t("common.password")}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      aria-describedby="create-password-feedback"
                    />
                    <button
                      className="input-icon-button"
                      type="button"
                      onClick={() => setPasswordVisible((visible) => !visible)}
                      aria-label={
                        passwordVisible ? t("common.hidePassword") : t("common.showPassword")
                      }
                    >
                      {passwordVisible ? <MdVisibilityOff aria-hidden /> : <MdVisibility aria-hidden />}
                    </button>
                  </span>
                </label>
                <label className="field">
                  <span>{t("common.confirmPassword")}</span>
                  <input
                    type={passwordVisible ? "text" : "password"}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="new-password"
                    aria-invalid={confirmation.length > 0 && !passwordsMatch}
                    aria-describedby="create-password-feedback"
                  />
                </label>
                <div id="create-password-feedback" className={styles.passwordFeedback}>
                  {password ? <PasswordStrength password={password} /> : null}
                  {password && confirmation ? <span className={styles.feedbackSeparator} aria-hidden="true">·</span> : null}
                  {confirmation ? (
                    <span className={passwordsMatch ? styles.passwordMatch : styles.passwordMismatch}>
                      {passwordsMatch ? t("create.passwordMatch") : t("error.passwordMismatch")}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className={styles.warningCopy}>{t("create.integrityOnlyHint")}</p>
            )}
          </fieldset>
        </AppPanel>

        <section
          className={styles.manifestPane}
          onDragOver={(event) => event.preventDefault()}
          onDrop={dropSources}
          aria-label={t("create.protectedContent")}
        >
          <AppPanel
            className={styles.filesPanel}
            role="region"
            aria-label={locale === "ar" ? "الملفات والإجراءات" : "Files and actions"}
            tabIndex={0}
          >
            <div className={styles.filesFrame}>
            <SectionHeader
              title={t("create.manifestTitle")}
              action={
                <div className={styles.fileActions}>
                  <button
                    className={styles.addFiles}
                    type="button"
                    onClick={() => filesInput.current?.click()}
                    disabled={busy}
                  >
                    <span aria-hidden="true">[</span>
                    {t("create.addFiles")}
                    <span aria-hidden="true">]</span>
                  </button>
                  <button
                    className={`icon-button ${styles.utilityAction}`}
                    type="button"
                    onClick={() => folderInput.current?.click()}
                    title={t("create.addFolder")}
                    aria-label={t("create.addFolder")}
                    disabled={busy}
                  >
                    <MdFolderOpen aria-hidden />
                  </button>
                  <button
                    className={`icon-button ${styles.utilityAction}`}
                    type="button"
                    onClick={() => {
                      setSources([]);
                      setResult(null);
                      setActiveSourcePath(null);
                      setPage(0);
                    }}
                    disabled={!sources.length || busy}
                    title={t("common.clear")}
                    aria-label={t("common.clear")}
                  >
                    <MdDeleteOutline aria-hidden />
                  </button>
                </div>
              }
            />
            <input
              ref={filesInput}
              type="file"
              hidden
              tabIndex={-1}
              aria-label={t("create.addFiles")}
              multiple
              disabled={busy}
              onChange={chooseSources}
            />
            <input
              ref={(node) => {
                folderInput.current = node;
                node?.setAttribute("webkitdirectory", "");
              }}
              type="file"
              hidden
              tabIndex={-1}
              aria-label={t("create.addFolder")}
              multiple
              disabled={busy}
              onChange={chooseSources}
            />

            <div
              className={styles.manifestScroll}
              role="region"
              aria-label={t("create.manifestTitle")}
              tabIndex={0}
            >
              <table className={styles.manifest} aria-label={t("create.manifestTitle")}>
                <colgroup>
                  <col className={styles.nameColumn} />
                  <col className={styles.typeColumn} />
                  <col className={styles.sizeColumn} />
                  <col className={styles.removeColumn} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">{t("create.nameColumn")}</th>
                    <th scope="col">{t("create.typeColumn")}</th>
                    <th scope="col">{t("create.sizeColumn")}</th>
                    <th scope="col"><span className="sr-only">{t("common.remove")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {pageSources.map((source, index) => {
                    const active = source.path === activePath;
                    const formattedSize = formatBytes(source.file.size);
                    const extension = source.file.name.includes(".")
                      ? source.file.name.split(".").pop()?.toUpperCase()
                      : undefined;
                    return (
                      <tr key={source.path} data-active={active}>
                        <th scope="row">
                          <button
                            ref={(node) => {
                              if (node) sourceButtons.current.set(source.path, node);
                              else sourceButtons.current.delete(source.path);
                            }}
                            className={styles.sourceButton}
                            type="button"
                            aria-pressed={active}
                            tabIndex={active ? 0 : -1}
                            disabled={busy}
                            onClick={() => setActiveSourcePath(source.path)}
                            onFocus={() => setActiveSourcePath(source.path)}
                            onKeyDown={(event) => navigateSources(event, index)}
                            title={source.path}
                          >
                            <bdi>{source.path}</bdi>
                          </button>
                        </th>
                        <td data-label={t("create.typeColumn")}><bdi>{extension || t("common.file")}</bdi></td>
                        <td data-label={t("create.sizeColumn")} className={styles.fileSize} title={formattedSize}><bdi>{formattedSize}</bdi></td>
                        <td className={styles.removeCell}>
                          <button
                            className={styles.removeSource}
                            type="button"
                            aria-label={`${t("common.remove")} ${source.path}`}
                            tabIndex={active ? 0 : -1}
                            disabled={busy}
                            onClick={() => removeSource(source.path)}
                          >
                            <span aria-hidden="true">[</span>
                            <MdRemove aria-hidden />
                            <span aria-hidden="true">]</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!sources.length ? (
                <button
                  className={styles.emptyDrop}
                  type="button"
                  disabled={busy}
                  onClick={() => filesInput.current?.click()}
                >
                  <span>{t("create.noFiles")}</span>
                  <span>{t("create.dropFiles")}</span>
                </button>
              ) : null}
            </div>

            <FilePagination total={sources.length} page={pageRange.page} onPageChange={setPage} disabled={busy} />
            {sources.length > 0 ? (
              <div className={styles.manifestFooter}>
                <div className={styles.capacitySummary}>
                  <span>{t("create.filesTotal")} {sources.length} {t("common.files")}</span>
                  <span dir="ltr">
                    <bdi>{formatBytes(totalBytes)}</bdi> / <bdi>{formatBytes(MAX_HIDDEN_FILE_BYTES)}</bdi>
                  </span>
                </div>
                <progress
                  className={styles.capacityProgress}
                  max={MAX_HIDDEN_FILE_BYTES}
                  value={Math.min(totalBytes, MAX_HIDDEN_FILE_BYTES)}
                  aria-label={locale === "ar" ? "سعة الملفات المخفية المستخدمة" : "Hidden-file capacity used"}
                  aria-valuetext={`${formatBytes(totalBytes)} / ${formatBytes(MAX_HIDDEN_FILE_BYTES)}`}
                />
              </div>
            ) : null}
            </div>
          </AppPanel>
        </section>
      </div>

      <div className={styles.actionStrip}>
        <p>{t("create.localOnly")}</p>
        <div className="inline-actions">
          {result && !feedbackOpen ? (
            <button className="secondary-button" type="button" onClick={() => downloadBlob(result.blob, result.fileName)}>
              <MdDownload aria-hidden />{t("common.download")}
            </button>
          ) : null}
          <button ref={reviewAction} className="primary-button" type="button" onClick={openReview} disabled={!canReview}>
            <span aria-hidden="true">[</span>
            {t("create.reviewAction")}
            <span aria-hidden="true">]</span>
          </button>
        </div>
      </div>

      <TerminalFeedbackDialog
        operation="create"
        steps={steps}
        open={feedbackOpen}
        locale={locale}
        state={busy ? "processing" : error ? "error" : notice ? "info" : "success"}
        label={busy
          ? (progress ? operationStageLabel(progress.stage, locale) : (locale === "ar" ? "جارٍ تجهيز الخزنة" : "Preparing vault"))
          : error ?? notice ?? t("create.createdVerified")}
        progress={progress && progress.totalBytes > 0 ? progress.processedBytes / progress.totalBytes : undefined}
        detail={busy && progress && progress.totalBytes > 0 ? `${formatBytes(progress.processedBytes)} / ${formatBytes(progress.totalBytes)}` : undefined}
        onClose={closeFeedback}
        onCancel={cancelOperation}
        returnFocusRef={reviewAction}
        actions={!busy && !error && !notice && result ? (
          <button className="secondary-button" type="button" onClick={() => downloadBlob(result.blob, result.fileName)}>
            <MdDownload aria-hidden />{t("common.download")}
          </button>
        ) : undefined}
      />

      <Modal
        open={reviewOpen}
        returnFocusRef={reviewAction}
        title={t("create.reviewTitle")}
        closeLabel={t("common.close")}
        onClose={() => setReviewOpen(false)}
        actions={
          <>
            <button className="secondary-button" type="button" onClick={() => setReviewOpen(false)}>
              {t("common.cancel")}
            </button>
            <button className="primary-button" type="button" onClick={create}>
              <MdLockOutline aria-hidden />
              {t("create.start")}
            </button>
          </>
        }
      >
        <dl className={styles.reviewList}>
          <div>
            <dt>{t("create.cover")}</dt>
            <dd>{cover?.name}</dd>
          </div>
          <div>
            <dt>{t("create.hiddenFiles")}</dt>
            <dd>{`${sources.length} · ${formatBytes(totalBytes)}`}</dd>
          </div>
          <div>
            <dt>{t("common.security")}</dt>
            <dd>{encryptionEnabled ? t("create.passwordProtected") : t("create.integrityOnly")}</dd>
          </div>
          <div>
            <dt>{t("common.destination")}</dt>
            <dd>{locale === "ar" ? "تنزيلات المتصفح" : "Browser downloads"}</dd>
          </div>
        </dl>
        <p className="muted">
          {locale === "ar"
            ? "تستخدم الملفات الكبيرة تخزيناً مؤقتاً خاصاً بالمتصفح، بما فيه بيانات غير مشفرة أثناء المعالجة. يُنظف عند الانتهاء أو الإلغاء؛ وتُزال بقايا التعطل عند الاستخدام التالي. لا يتم رفع ملفاتك."
            : "Large files use private temporary browser storage, including plaintext during processing. Working files are cleaned after use or cancellation; crash leftovers are cleaned on the next use. Nothing is uploaded."}
        </p>
      </Modal>
    </main>
  );
}
