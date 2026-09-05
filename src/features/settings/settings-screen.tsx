"use client";

import { useId } from "react";

import { AppPanel } from "@/components/ui/app-panel";
import { SectionHeader } from "@/components/ui/section-header";
import { useTerminalStatus } from "@/context/terminal-status-context";
import {
  type CleanupSchedule,
  type OperationRecord,
  type OperationStatus,
  useWorkspace,
} from "@/context/workspace-context";
import { formatDateTime, type Locale, type TranslationKey } from "@/lib/i18n";

import styles from "./settings-screen.module.css";

const languageOptions: ReadonlyArray<{
  value: Locale;
  labelKey: TranslationKey;
  nativeLabel: string;
}> = [
  { value: "en", labelKey: "settings.language.en", nativeLabel: "English" },
  { value: "ar", labelKey: "settings.language.ar", nativeLabel: "العربية" },
];

const cleanupOptions: ReadonlyArray<{
  value: CleanupSchedule;
  labelKey: TranslationKey;
}> = [
  { value: "oneHour", labelKey: "settings.cleanup.oneHour" },
  { value: "oneDay", labelKey: "settings.cleanup.oneDay" },
  { value: "oneWeek", labelKey: "settings.cleanup.oneWeek" },
  { value: "never", labelKey: "settings.cleanup.never" },
];

function historyStatusClass(status: OperationStatus): string {
  if (status === "completed") return styles.statusCompleted;
  if (status === "failed") return styles.statusFailed;
  return styles.statusCancelled;
}

function translate(locale: Locale, english: string, arabic: string) {
  return locale === "ar" ? arabic : english;
}

function HistoryItem({ record }: { record: OperationRecord }) {
  const { locale, t } = useWorkspace();
  const operation = t(`operation.kind.${record.kind}`);
  const status = t(`operation.status.${record.status}`);
  const date = new Date(record.timestamp);

  return (
    <li className={styles.historyItem}>
      <span className={styles.historyTitle}>{operation}</span>
      <bdi className={styles.fileName} title={record.fileName}>
        {record.fileName || "—"}
      </bdi>
      <span className={`${styles.historyStatus} ${historyStatusClass(record.status)}`}>
        {status}
      </span>
      <time className={styles.timestamp} dateTime={date.toISOString()}>
        {formatDateTime(locale, date)}
      </time>
    </li>
  );
}

export function SettingsScreen() {
  const {
    locale,
    setLocale,
    reduceMotion,
    setReduceMotion,
    cleanupSchedule,
    history,
    clearHistory,
    t,
  } = useWorkspace();
  const languageGroupName = useId();
  const reduceMotionDescriptionId = useId();
  const cleanupHintId = useId();
  useTerminalStatus({
    state: "ready",
    detail: translate(locale, "Session preferences", "تفضيلات الجلسة"),
  });

  return (
    <main className={styles.screen} aria-labelledby="settings-title">
      <header className={styles.pageHeader}>
        <h1 id="settings-title">{t("settings.title")}</h1>
        <p>{t("settings.description")}</p>
      </header>

      <AppPanel
        className={`${styles.panel} ${styles.preferencesPanel}`}
        role="region"
        aria-label={t("settings.preferences.title")}
        tabIndex={0}
      >
        <SectionHeader
          title={t("settings.preferences.title")}
          subtitle={t("settings.preferences.description")}
        />

        <div className={styles.settingBlock}>
          <div className={styles.settingCopy}>
            <span className={styles.settingTitle}>{t("settings.language.title")}</span>
            <span className={styles.settingDescription}>
              {t("settings.language.description")}
            </span>
          </div>
          <div
            className={styles.languageOptions}
            role="radiogroup"
            aria-label={t("settings.language.title")}
          >
            {languageOptions.map((option) => {
              const selected = option.value === locale;
              return (
                <label className={styles.languageOption} key={option.value}>
                  <input
                    className={styles.nativeControl}
                    type="radio"
                    name={languageGroupName}
                    value={option.value}
                    checked={selected}
                    aria-label={t(option.labelKey)}
                    onChange={() => setLocale(option.value)}
                  />
                  <span className={styles.controlMark} aria-hidden="true" dir="ltr">
                    {selected ? "[x]" : "[ ]"}
                  </span>
                  <span
                    lang={option.value}
                    dir={option.value === "ar" ? "rtl" : "ltr"}
                  >
                    {option.nativeLabel}
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className={styles.divider} />

        <div className={styles.settingBlock}>
          <label className={styles.motionOption}>
            <input
              className={styles.nativeControl}
              type="checkbox"
              role="switch"
              checked={reduceMotion}
              aria-checked={reduceMotion}
              aria-label={t("settings.reduceMotion.title")}
              aria-describedby={reduceMotionDescriptionId}
              onChange={(event) => setReduceMotion(event.currentTarget.checked)}
            />
            <span className={styles.controlMark} aria-hidden="true" dir="ltr">
              {reduceMotion ? "[x]" : "[ ]"}
            </span>
            <span className={styles.settingCopy}>
              <span className={styles.settingTitle}>{t("settings.reduceMotion.title")}</span>
              <span className={styles.settingDescription} id={reduceMotionDescriptionId}>
                {t("settings.reduceMotion.description")}
              </span>
            </span>
          </label>
        </div>

        <div className={`${styles.divider} ${styles.cleanupDivider}`} />

        <div className={`${styles.settingBlock} ${styles.cleanupBlock}`}>
          <div className={styles.settingCopy}>
            <label className={styles.settingTitle} htmlFor="cleanup-schedule">
              {t("settings.cleanup.title")} — {translate(locale, "inactive", "غير مفعّل")}
            </label>
            <span className={styles.settingDescription} id={cleanupHintId}>
              {translate(
                locale,
                "Automatic cleanup is not implemented. Your saved preference has no effect on files in this version.",
                "التنظيف التلقائي غير متاح بعد. تفضيلك المحفوظ لا يؤثر على الملفات في هذا الإصدار.",
              )}
            </span>
          </div>
          <select
            id="cleanup-schedule"
            className={styles.select}
            value={cleanupSchedule}
            disabled
            aria-describedby={cleanupHintId}
          >
            {cleanupOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </div>
      </AppPanel>

      <AppPanel
        className={`${styles.panel} ${styles.securityPanel}`}
        role="region"
        aria-label={t("settings.security.title")}
        tabIndex={0}
      >
        <SectionHeader
          title={t("settings.security.title")}
          subtitle={t("settings.security.description")}
        />

        <p className={styles.privacyNotice}>{t("app.localOnly")}</p>

        <dl className={styles.securityList}>
          <div>
            <dt>{t("settings.security.local.title")}</dt>
            <dd>{t("settings.security.local.description")}</dd>
          </div>
          <div>
            <dt>{t("settings.security.password.title")}</dt>
            <dd>{t("settings.security.password.description")}</dd>
          </div>
        </dl>
      </AppPanel>

      <AppPanel
        className={`${styles.panel} ${styles.historyPanel}`}
        role="region"
        aria-label={t("settings.history.title")}
        tabIndex={0}
      >
        <SectionHeader
          title={t("settings.history.title")}
          subtitle={t("settings.history.description")}
          action={
            history.length > 0 ? (
              <button
                className={styles.clearButton}
                type="button"
                aria-label={t("settings.history.clearLabel")}
                onClick={clearHistory}
              >
                <span aria-hidden="true">[</span>
                <span>{t("settings.history.clear")}</span>
                <span aria-hidden="true">]</span>
              </button>
            ) : undefined
          }
        />

        {history.length === 0 ? (
          <div className={styles.emptyHistory}>
            <p>{t("settings.history.empty")}</p>
          </div>
        ) : (
          <div>
            <div className={styles.historyColumns} aria-hidden="true">
              <span>{translate(locale, "Operation", "العملية")}</span>
              <span>{translate(locale, "File", "الملف")}</span>
              <span>{translate(locale, "Status", "الحالة")}</span>
              <span>{translate(locale, "Time", "الوقت")}</span>
            </div>
            <ol className={styles.historyList} aria-label={t("settings.history.title")}>
              {history.slice(0, 5).map((record) => (
                <HistoryItem key={record.id} record={record} />
              ))}
            </ol>
          </div>
        )}
      </AppPanel>

      <footer className={styles.aboutPanel}>
        <span className={styles.aboutTitle}>{t("settings.about.version")}</span>
        <span className={styles.aboutDescription}>{t("settings.about.platform")}</span>
        <span className={styles.assetCredit}>
          {translate(locale, "Circuit pattern:", "نمط الدوائر:")}{" "}
          <a href="https://heropatterns.com/" target="_blank" rel="noreferrer">Hero Patterns / Steve Schoger</a>
          {" · "}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
          {" · "}{translate(locale, "recolored", "أُعيد تلوينه")}
        </span>
      </footer>
    </main>
  );
}
