"use client";

import Link from "next/link";

import { useTerminalStatus } from "@/context/terminal-status-context";
import { useWorkspace } from "@/context/workspace-context";
import type { TranslationKey } from "@/lib/i18n";

import styles from "./intro-screen.module.css";

const steps: ReadonlyArray<{ title: TranslationKey; description: TranslationKey }> = [
  { title: "intro.step.create.title", description: "intro.step.create.description" },
  { title: "intro.step.send.title", description: "intro.step.send.description" },
  { title: "intro.step.extract.title", description: "intro.step.extract.description" },
];

const facts: readonly TranslationKey[] = [
  "intro.fact.local",
  "intro.fact.limit",
  "intro.fact.password",
];

export function IntroScreen() {
  const { t } = useWorkspace();
  useTerminalStatus({ state: "ready", detail: t("intro.status") });

  return (
    <main className={`screen ${styles.screen}`} aria-labelledby="intro-title">
      <section className={styles.hero} aria-labelledby="intro-title">
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>{t("intro.eyebrow")}</p>
          <h1 id="intro-title">{t("intro.title")}</h1>
          <p className={styles.summary}>{t("intro.summary")}</p>
          <div className={styles.primaryActions}>
            <Link className="primary-button" href="/create">
              <span aria-hidden="true">[</span>
              <span>{t("intro.createAction")}</span>
              <span aria-hidden="true">]</span>
            </Link>
            <Link className="secondary-button" href="/extract">
              <span aria-hidden="true">[</span>
              <span>{t("intro.extractAction")}</span>
              <span aria-hidden="true">]</span>
            </Link>
          </div>
        </div>

        <aside className={styles.facts} aria-labelledby="intro-before-title">
          <h2 id="intro-before-title">{t("intro.beforeTitle")}</h2>
          <ul aria-labelledby="intro-before-title">
            {facts.map((fact) => (
              <li key={fact}>
                <span className={styles.factMark} aria-hidden="true">[ok]</span>
                <span>{t(fact)}</span>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <section className={styles.workflow} aria-labelledby="intro-how-title">
        <h2 id="intro-how-title">{t("intro.howTitle")}</h2>
        <ol className={styles.steps} aria-labelledby="intro-how-title">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className={styles.stepNumber} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h3>{t(step.title)}</h3>
                <p>{t(step.description)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.textRoute} aria-labelledby="intro-text-title">
        <div>
          <h2 id="intro-text-title">{t("intro.textTitle")}</h2>
          <p>{t("intro.textDescription")}</p>
        </div>
        <Link className="text-button" href="/text-vault">
          <span aria-hidden="true">[</span>
          <span>{t("intro.textAction")}</span>
          <span aria-hidden="true">]</span>
        </Link>
      </section>
    </main>
  );
}
