"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { MdKey, MdVisibility, MdVisibilityOff } from "react-icons/md";

import { AppPanel } from "@/components/ui/app-panel";
import { PasswordStrength } from "@/components/ui/password-strength";
import { TerminalFeedbackDialog } from "@/components/ui/terminal-feedback-dialog";
import { useTerminalStatus } from "@/context/terminal-status-context";
import { useWorkspace } from "@/context/workspace-context";
import { useVaultOperations } from "@/hooks/use-vault-operations";
import { operationStageLabel } from "@/lib/operation-log";
import { formatBytes } from "@/lib/formatters";
import { copyText } from "@/lib/browser/download";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "@/lib/text-vault/limits";

import styles from "./text-vault-screen.module.css";

type Mode = "hide" | "reveal";
const OUTPUT_PREVIEW_CHARACTERS = 8_000;
const CUSTOM_DECOY = "custom";

const decoys = [
  "Hello from PolyZip",
  "دار دور",
  "زار داوود دار ورود",
  "السلام عليكم ورحمة الله",
] as const;

function CommandLabel({ children }: { children: ReactNode }) {
  return <><span aria-hidden="true">[</span><span>{children}</span><span aria-hidden="true">]</span></>;
}

export function TextVaultScreen() {
  const { locale } = useWorkspace();
  const s = (english: string, arabic: string) => (locale === "ar" ? arabic : english);
  const [mode, setMode] = useState<Mode>("hide");
  const [input, setInput] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [decoyPreset, setDecoyPreset] = useState<string>(decoys[0]);
  const [customDecoy, setCustomDecoy] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const { run, cancel, busy, progress, steps, clearSteps } = useVaultOperations();
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [completion, setCompletion] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editRevision = useRef(0);
  const inputCharacterLimit = mode === "hide" ? MAX_TEXT_MESSAGE_BYTES : MAX_TEXT_CARRIER_CHARACTERS;
  const decoy = decoyPreset === CUSTOM_DECOY ? customDecoy.trim() : decoyPreset;

  useTerminalStatus({
    state: busy ? "working" : error ? "error" : output ? "success" : "ready",
    detail: mode === "hide" ? s("Hide mode", "وضع الإخفاء") : s("Reveal mode", "وضع الإظهار"),
  });

  const inputLimitMessage = (targetMode: Mode = mode) => targetMode === "hide"
    ? s("Message is over the 256 KiB limit.", "الرسالة أكبر من حد 256 KiB.")
    : s("Encoded text is over the 2,097,152-character limit. Nothing was cut.", "النص المشفّر أكبر من حد 2,097,152 حرفاً. لم يُحذف منه شيء.");

  useEffect(() => () => {
    editRevision.current += 1;
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const canProcess = useMemo(
    () => input.trim().length > 0 && password.length > 0 && !busy,
    [busy, input, password],
  );

  const switchMode = (next: Mode) => {
    if (busy) return;
    editRevision.current += 1;
    setMode(next);
    setConfirmation("");
    setOutput("");
    // Keep the user's full carrier when switching to Hide. A smaller mode
    // limit must never silently trim encrypted input already in the field.
    const nextLimit = next === "hide" ? MAX_TEXT_MESSAGE_BYTES : MAX_TEXT_CARRIER_CHARACTERS;
    setError(input.length > nextLimit ? inputLimitMessage(next) : null);
    setNotice(null);
    setCompletion(null);
    setCopied(false);
  };

  const paste = async () => {
    if (busy) return;
    const revision = ++editRevision.current;
    try {
      const value = await navigator.clipboard.readText();
      if (value && revision === editRevision.current) {
        if (value.length > inputCharacterLimit) {
          setError(inputLimitMessage());
          return;
        }
        setInput(value);
        setOutput("");
        setError(null);
      }
    } catch {
      if (revision === editRevision.current) {
        setError(s("Clipboard access was blocked by the browser.", "منع المتصفح الوصول إلى الحافظة."));
      }
    }
  };

  const process = async () => {
    if (busy) return;
    clearSteps();
    editRevision.current += 1;
    setError(null);
    setNotice(null);
    setCompletion(null);
    setCopied(false);
    if (input.length > inputCharacterLimit) {
      setError(inputLimitMessage());
      return;
    }
    if (!input.trim() || !password) {
      setError(s("Enter text and a password.", "أدخل النص وكلمة المرور."));
      return;
    }
    if (mode === "hide" && !decoy) {
      setError(s("Enter custom decoy text.", "أدخل نص التمويه المخصص."));
      return;
    }
    if (mode === "hide" && password !== confirmation) {
      setError(s("Password confirmation does not match.", "تأكيد كلمة المرور غير متطابق."));
      return;
    }

    setOutput("");
    try {
      const result = await run((client, controls) => mode === "hide"
        ? client.hideText({ message: input.trim(), password, decoy }, controls)
        : client.revealText({ text: input, password }, controls));
      if (result === undefined) return;
      setOutput(result);
      setPassword("");
      setConfirmation("");
      setCompletion(mode === "hide"
        ? s("Encoded text ready. Copy the full result from Output.", "النص المشفّر جاهز. انسخ النتيجة كاملة من قسم النتيجة.")
        : s("Message unlocked. Read it in Output.", "فُتحت الرسالة. ستجدها في قسم النتيجة."));
    } catch (cause) {
      setOutput("");
      setError(
        cause instanceof Error
          ? cause.message
          : s("Text processing failed.", "فشلت معالجة النص."),
      );
    }
  };

  const copyOutput = async () => {
    const revision = editRevision.current;
    try {
      await copyText(output);
      if (revision !== editRevision.current) return;
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1_500);
    } catch {
      if (revision === editRevision.current) {
        setError(s("Clipboard access was blocked by the browser.", "منع المتصفح الوصول إلى الحافظة."));
      }
    }
  };

  const closeFeedback = () => {
    clearSteps();
    if (busy) {
      editRevision.current += 1;
      cancel();
    }
    setError(null);
    setNotice(null);
    setCompletion(null);
  };

  const cancelProcessing = () => {
    editRevision.current += 1;
    cancel();
    setError(null);
    setCompletion(null);
    setNotice(s("Operation cancelled.", "تم إلغاء العملية."));
  };

  return (
    <main className={"screen screen--wide " + styles.screen}>
      <header className="screen-heading">
        <h1>{s("Hidden text", "النص المخفي")}</h1>
      </header>

      <div className={styles.modeBar}>
        <div className={styles.segmented} role="group" aria-label={s("Mode", "الوضع")}>
          <span className={styles.modeLabel}>{s("Mode:", "الوضع:")}</span>
          <button
            className={mode === "hide" ? styles.segmentActive : styles.segment}
            type="button"
            onClick={() => switchMode("hide")}
            aria-pressed={mode === "hide"}
            disabled={busy}
          >
            <CommandLabel>{s("Hide", "إخفاء")}</CommandLabel>
          </button>
          <button
            className={mode === "reveal" ? styles.segmentActive : styles.segment}
            type="button"
            onClick={() => switchMode("reveal")}
            aria-pressed={mode === "reveal"}
            disabled={busy}
          >
            <CommandLabel>{s("Reveal", "إظهار")}</CommandLabel>
          </button>
        </div>
        <p className={styles.modeHint}>{mode === "hide"
          ? s("Encrypt a message and blend it into the decoy text.", "شفّر رسالة وادمجها داخل نص التمويه.")
          : s("Paste encoded text and enter its password.", "الصق النص المشفّر وأدخل كلمة مروره.")}</p>
      </div>

      <div className={styles.workspace}>
        <AppPanel
          className={styles.editorPanel}
          role="region"
          aria-label={s("Text input and protection controls", "إدخال النص وعناصر الحماية")}
          tabIndex={0}
        >
          <fieldset className={`${styles.frame} ${styles.inputFrame}`}>
            <legend><h2>{s("Input", "الإدخال")}</h2></legend>
            <div className={styles.bufferToolbar}>
              <span className={styles.bufferLabel}>{s("Message or encoded text", "الرسالة أو النص المشفر")}</span>
              <div className={styles.bufferActions}>
                <button className={styles.textButton} type="button" onClick={paste} disabled={busy}>
                  <CommandLabel>{s("Paste", "لصق")}</CommandLabel>
                </button>
                <button
                  className={styles.textButton}
                  type="button"
                  onClick={() => {
                    editRevision.current += 1;
                    setInput("");
                    setOutput("");
                    setError(null);
                    setNotice(null);
                    setCompletion(null);
                  }}
                  disabled={busy}
                >
                  <CommandLabel>{s("Clear", "مسح")}</CommandLabel>
                </button>
              </div>
            </div>

            <textarea
              className={styles.message}
              value={input}
              maxLength={inputCharacterLimit}
              onPaste={(event) => {
                editRevision.current += 1;
                const field = event.currentTarget;
                const pasted = event.clipboardData.getData("text/plain");
                const selectedLength = field.selectionEnd - field.selectionStart;
                const nextLength = field.value.length - selectedLength + pasted.length;
                if (nextLength > inputCharacterLimit) {
                  // Native maxlength can otherwise truncate a carrier before
                  // onChange observes it, making a valid encrypted text corrupt.
                  event.preventDefault();
                  setError(inputLimitMessage());
                }
              }}
              onChange={(event) => {
                editRevision.current += 1;
                const value = event.target.value;
                if (value.length > inputCharacterLimit) {
                  setError(inputLimitMessage());
                  // Preserve oversized Reveal input across a mode switch while
                  // allowing incremental deletion, but never additional growth.
                  if (value.length < input.length) {
                    setInput(value);
                    setOutput("");
                  }
                  return;
                }
                setInput(value);
                setOutput("");
                setError(null);
              }}
              rows={7}
              disabled={busy}
              placeholder={s("Message or encoded text", "الرسالة أو النص المشفر")}
              aria-label={s("Message or encoded text", "الرسالة أو النص المشفر")}
              aria-describedby="text-input-limit"
              dir="auto"
              spellCheck={false}
            />
            <p className={styles.limit} id="text-input-limit">{mode === "hide"
              ? s("Message limit: 256 KiB of UTF-8 text.", "حد الرسالة: 256 KiB من نص UTF-8.")
              : s("Encoded text limit: 2,097,152 characters. Pasted text is never truncated.", "حد النص المشفر: 2,097,152 حرفاً. لا يُقتطع النص الملصق.")}</p>
          </fieldset>

          <fieldset className={styles.frame}>
            <legend><h2>{s("Protection", "الحماية")}</h2></legend>
            {mode === "hide" ? (
              <div className={styles.decoyFields}>
                <label className="field">
                  <span>{s("Visible decoy text", "نص التمويه الظاهر")}</span>
                  <select
                    value={decoyPreset}
                    onChange={(event) => setDecoyPreset(event.target.value)}
                    disabled={busy}
                    dir="auto"
                  >
                    {decoys.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                    <option value={CUSTOM_DECOY}>{s("Custom decoy…", "تمويه مخصص…")}</option>
                  </select>
                </label>

                {decoyPreset === CUSTOM_DECOY ? (
                  <label className="field">
                    <span>{s("Custom decoy text", "نص التمويه المخصص")}</span>
                    <input
                      type="text"
                      value={customDecoy}
                      onChange={(event) => setCustomDecoy(event.target.value)}
                      placeholder={s("Type the text people will see", "اكتب النص الذي سيظهر للآخرين")}
                      disabled={busy}
                      required
                      dir="auto"
                      spellCheck
                    />
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className={styles.passwordGrid}>
              <label className="field">
                <span>{s("Password", "كلمة المرور")}</span>
                <span className="input-with-icon">
                  <MdKey aria-hidden />
                  <input
                    type={passwordVisible ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-label={s("Password", "كلمة المرور")}
                    autoComplete={mode === "hide" ? "new-password" : "current-password"}
                    disabled={busy}
                  />
                  <button
                    className="input-icon-button"
                    type="button"
                    onClick={() => setPasswordVisible((value) => !value)}
                    aria-label={s("Toggle password visibility", "تبديل إظهار كلمة المرور")}
                  >
                    {passwordVisible ? <MdVisibilityOff aria-hidden /> : <MdVisibility aria-hidden />}
                  </button>
                </span>
              </label>

              {mode === "hide" ? (
                <label className="field">
                  <span>{s("Confirm password", "تأكيد كلمة المرور")}</span>
                  <span className="input-with-icon">
                    <MdKey aria-hidden />
                    <input
                      type={passwordVisible ? "text" : "password"}
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                      aria-label={s("Confirm password", "تأكيد كلمة المرور")}
                      autoComplete="new-password"
                      disabled={busy}
                    />
                  </span>
                </label>
              ) : null}
            </div>
            {mode === "hide" ? <PasswordStrength password={password} /> : null}
          </fieldset>
        </AppPanel>

        <AppPanel
          className={styles.outputPanel}
          role="region"
          aria-label={s("Text output and processing", "نتيجة النص ومعالجته")}
          tabIndex={0}
        >
          <fieldset className={styles.outputFrame}>
            <legend><h2>{s("Output", "النتيجة")}</h2></legend>
            <div className={styles.bufferToolbar}>
              <span className={styles.bufferState} role="status">{output
                ? s("Output ready", "النتيجة جاهزة") : s("No output yet", "لا توجد نتيجة بعد")}</span>
              <button className={styles.textButton} type="button" onClick={copyOutput} disabled={!output || busy}>
                <CommandLabel>{copied ? s("Copied", "تم النسخ") : s("Copy", "نسخ")}</CommandLabel>
              </button>
            </div>
            {output ? (
              <pre className={styles.output} dir="auto" tabIndex={0} aria-label={s("Text output", "نتيجة النص")}>
                {output.slice(0, OUTPUT_PREVIEW_CHARACTERS)}
              </pre>
            ) : (
              <div className={styles.emptyOutput}>
                <p>{mode === "hide"
                  ? s("Encoded text appears here.", "يظهر النص المشفّر هنا.")
                  : s("Your message appears here.", "تظهر رسالتك هنا.")}</p>
                <p>{s("Add text and a password, then run.", "أضف النص وكلمة المرور، ثم شغّل العملية.")}</p>
              </div>
            )}
            <p className={styles.outputHint}>{output.length > OUTPUT_PREVIEW_CHARACTERS
              ? s("Preview shortened. Copy still includes every character.", "المعاينة مختصرة، لكن النسخ يشمل كل حرف.")
              : s("Copy keeps the invisible characters that carry the message.", "يحافظ النسخ على الأحرف غير المرئية التي تحمل الرسالة.")}</p>
          </fieldset>
        </AppPanel>
      </div>

      <div
        ref={actionBarRef}
        className={`app-panel ${styles.actionBar}`}
        role="region"
        aria-label={s("Text processing actions", "إجراءات معالجة النص")}
        tabIndex={-1}
      >
        <p>{s("Encryption runs on this device. Nothing is uploaded.", "يعمل التشفير على هذا الجهاز. لا يتم رفع أي نص.")}</p>
        <button className="primary-button" type="button" onClick={process} disabled={!canProcess}>
          <CommandLabel>{s("Process text", "معالجة النص")}</CommandLabel>
        </button>
      </div>

      <TerminalFeedbackDialog
        operation={mode === "hide" ? "hide-text" : "reveal-text"}
        steps={steps}
        progress={progress && progress.totalBytes > 0 ? progress.processedBytes / progress.totalBytes : undefined}
        detail={busy && progress && progress.totalBytes > 0 ? `${formatBytes(progress.processedBytes)} / ${formatBytes(progress.totalBytes)}` : undefined}
        open={busy || error !== null || notice !== null || completion !== null}
        locale={locale}
        state={busy ? "processing" : error ? "error" : completion ? "success" : "info"}
        label={busy
          ? (progress ? operationStageLabel(progress.stage, locale) : s("Working on text…", "جارٍ العمل على النص…"))
          : error ?? completion ?? notice ?? ""}
        onClose={closeFeedback}
        onCancel={busy ? cancelProcessing : undefined}
        returnFocusRef={actionBarRef}
      />
    </main>
  );
}
