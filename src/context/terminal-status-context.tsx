"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

export interface TerminalStatus {
  state: "ready" | "working" | "error" | "success";
  fileCount?: number;
  totalBytes?: number;
  detail?: string;
}

interface OwnedStatus extends TerminalStatus {
  owner: string;
}

interface StatusActions {
  publish: (status: OwnedStatus) => void;
  clear: (owner: string) => void;
}

const idle: TerminalStatus = { state: "ready" };
const StatusContext = createContext<TerminalStatus>(idle);
const StatusActionsContext = createContext<StatusActions | null>(null);

/** Separate read/write contexts keep live footer updates out of the file tables. */
export function TerminalStatusProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<OwnedStatus | null>(null);
  const publish = useCallback((next: OwnedStatus) => {
    setStatus((previous) =>
      previous?.owner === next.owner && previous.state === next.state &&
      previous.fileCount === next.fileCount && previous.totalBytes === next.totalBytes &&
      previous.detail === next.detail ? previous : next,
    );
  }, []);
  const clear = useCallback((owner: string) => {
    setStatus((previous) => previous?.owner === owner ? null : previous);
  }, []);
  const actions = useMemo(() => ({ publish, clear }), [publish, clear]);

  return (
    <StatusActionsContext value={actions}>
      <StatusContext value={status ?? idle}>{children}</StatusContext>
    </StatusActionsContext>
  );
}

/** Metadata only: never publish file contents, passwords, or archive buffers. */
export function useTerminalStatus({ state, fileCount, totalBytes, detail }: TerminalStatus) {
  const actions = useContext(StatusActionsContext);
  const owner = useId();
  useEffect(() => {
    actions?.publish({ owner, state, fileCount, totalBytes, detail });
  }, [actions, owner, state, fileCount, totalBytes, detail]);
  useEffect(() => () => actions?.clear(owner), [actions, owner]);
}

export function useTerminalStatusValue() {
  return useContext(StatusContext);
}
