"use client";

import { useSyncExternalStore } from "react";

import { useTerminalStatusValue } from "@/context/terminal-status-context";

import styles from "./circuit-background.module.css";

const CIRCUITS = [
  "M0 150H220V230H470L550 310H820V390H1160V220H1600",
  "M1600 680H1380V590H1100L1020 510H740V650H430V760H0",
  "M480 0V130H600V260L720 380V540H900V900",
  "M1240 900V760H1120V620H940L820 500H620V420H0",
  "M0 340H300V460H520V560H660",
  "M1600 350H1400V450H1200V540H1080",
  "M250 900V720H360V570H500",
  "M1020 0V120H900V240H780",
] as const;

const NODES = [
  [220, 150], [220, 230], [470, 230], [550, 310], [820, 310], [820, 390],
  [1160, 390], [1160, 220], [1380, 680], [1380, 590], [1100, 590], [1020, 510],
  [740, 510], [740, 650], [430, 650], [430, 760], [480, 130], [600, 130],
  [600, 260], [720, 380], [720, 540], [900, 540], [1240, 760], [1120, 760],
  [1120, 620], [940, 620], [820, 500], [620, 500], [620, 420], [300, 340],
  [300, 460], [520, 460], [520, 560], [1400, 350], [1400, 450], [1200, 450],
  [1200, 540], [250, 720], [360, 720], [360, 570], [1020, 120], [900, 120],
  [900, 240],
] as const;

function subscribeToVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function isPageHidden() {
  return document.visibilityState !== "visible";
}

function serverIsHidden() {
  return true;
}

/** Original vector circuit with CSS-only current travelling through four routes. */
export function CircuitBackground({ reduceMotion = false }: { reduceMotion?: boolean }) {
  const hidden = useSyncExternalStore(subscribeToVisibility, isPageHidden, serverIsHidden);
  const { state } = useTerminalStatusValue();
  const paused = hidden || reduceMotion || state === "working";

  return (
    <div className={styles.background} aria-hidden="true" data-paused={paused}>
      <svg
        className={styles.board}
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <g className={styles.traces}>
          {CIRCUITS.map((path) => <path key={path} d={path} />)}
        </g>
        <g className={styles.nodes}>
          {NODES.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="5" />)}
        </g>
        <g className={styles.signals}>
          {CIRCUITS.slice(0, 4).map((path, index) => (
            <path key={path} d={path} pathLength="1" data-signal={index + 1} />
          ))}
        </g>
      </svg>
    </div>
  );
}
