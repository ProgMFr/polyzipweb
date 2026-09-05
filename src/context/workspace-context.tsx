"use client";

import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  createTranslator,
  defaultLocale,
  getTextDirection,
  isLocale,
  type Locale,
  type Translator,
} from "@/lib/i18n";

export type CleanupSchedule = "oneHour" | "oneDay" | "oneWeek" | "never";
export type OperationKind = "create" | "extract" | "export";
export type OperationStatus = "completed" | "failed" | "cancelled";

export interface OperationRecord {
  id: string;
  kind: OperationKind;
  status: OperationStatus;
  fileName: string;
  timestamp: number;
}

export type NewOperationRecord = Omit<OperationRecord, "id" | "timestamp"> &
  Partial<Pick<OperationRecord, "id" | "timestamp">>;

export interface WorkspaceContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  reduceMotion: boolean;
  setReduceMotion: (reduceMotion: boolean) => void;
  cleanupSchedule: CleanupSchedule;
  setCleanupSchedule: (schedule: CleanupSchedule) => void;
  history: readonly OperationRecord[];
  addHistory: (record: NewOperationRecord) => void;
  clearHistory: () => void;
  t: Translator;
}

const HISTORY_LIMIT = 20;
const DEFAULT_CLEANUP_SCHEDULE: CleanupSchedule = "oneDay";
const STORAGE_KEYS = {
  locale: "polyzip.locale",
  reduceMotion: "polyzip.reduceMotion",
  cleanupSchedule: "polyzip.cleanupSchedule",
} as const;

const cleanupSchedules = new Set<CleanupSchedule>([
  "oneHour",
  "oneDay",
  "oneWeek",
  "never",
]);

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function isCleanupSchedule(value: unknown): value is CleanupSchedule {
  return typeof value === "string" && cleanupSchedules.has(value as CleanupSchedule);
}

function createRecordId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `operation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function WorkspaceProvider({ children }: PropsWithChildren) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);
  const [reduceMotion, setReduceMotionState] = useState(false);
  const [cleanupSchedule, setCleanupScheduleState] =
    useState<CleanupSchedule>(DEFAULT_CLEANUP_SCHEDULE);
  const [history, setHistory] = useState<OperationRecord[]>([]);
  const [preferencesReady, setPreferencesReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedLocale = window.localStorage.getItem(STORAGE_KEYS.locale);
        const savedReduceMotion = window.localStorage.getItem(STORAGE_KEYS.reduceMotion);
        const savedCleanupSchedule = window.localStorage.getItem(STORAGE_KEYS.cleanupSchedule);

        if (isLocale(savedLocale)) setLocaleState(savedLocale);
        if (savedReduceMotion === "true" || savedReduceMotion === "false") {
          setReduceMotionState(savedReduceMotion === "true");
        }
        if (isCleanupSchedule(savedCleanupSchedule)) {
          setCleanupScheduleState(savedCleanupSchedule);
        }
      } catch {
        // Privacy modes may disable storage. Preferences remain valid for this tab.
      } finally {
        setPreferencesReady(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = getTextDirection(locale);
  }, [locale]);

  useEffect(() => {
    const root = document.documentElement;
    if (reduceMotion) {
      root.dataset.reduceMotion = "true";
    } else {
      delete root.dataset.reduceMotion;
    }
  }, [reduceMotion]);

  useEffect(() => {
    if (!preferencesReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.locale, locale);
    } catch {
      // Keep the selected preference in memory when storage is unavailable.
    }
  }, [locale, preferencesReady]);

  useEffect(() => {
    if (!preferencesReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.reduceMotion, String(reduceMotion));
    } catch {
      // Keep the selected preference in memory when storage is unavailable.
    }
  }, [preferencesReady, reduceMotion]);

  useEffect(() => {
    if (!preferencesReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.cleanupSchedule, cleanupSchedule);
    } catch {
      // Keep the selected preference in memory when storage is unavailable.
    }
  }, [cleanupSchedule, preferencesReady]);

  const setLocale = useCallback((nextLocale: Locale) => {
    if (isLocale(nextLocale)) setLocaleState(nextLocale);
  }, []);

  const setReduceMotion = useCallback((nextValue: boolean) => {
    setReduceMotionState(Boolean(nextValue));
  }, []);

  const setCleanupSchedule = useCallback((nextSchedule: CleanupSchedule) => {
    if (isCleanupSchedule(nextSchedule)) setCleanupScheduleState(nextSchedule);
  }, []);

  const addHistory = useCallback((record: NewOperationRecord) => {
    const nextRecord: OperationRecord = {
      id: record.id ?? createRecordId(),
      kind: record.kind,
      status: record.status,
      fileName: record.fileName,
      timestamp: record.timestamp ?? Date.now(),
    };

    setHistory((current) => [nextRecord, ...current].slice(0, HISTORY_LIMIT));
  }, []);

  const clearHistory = useCallback(() => setHistory([]), []);
  const t = useMemo(() => createTranslator(locale), [locale]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      locale,
      setLocale,
      reduceMotion,
      setReduceMotion,
      cleanupSchedule,
      setCleanupSchedule,
      history,
      addHistory,
      clearHistory,
      t,
    }),
    [
      addHistory,
      cleanupSchedule,
      clearHistory,
      history,
      locale,
      reduceMotion,
      setCleanupSchedule,
      setLocale,
      setReduceMotion,
      t,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider.");
  }

  return context;
}
