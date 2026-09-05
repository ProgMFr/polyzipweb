"use client";

import { useWorkspace } from "@/context/workspace-context";

export interface PasswordStrengthProps {
  password: string;
}

export function getPasswordStrength(value: string) {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d|[^A-Za-z0-9]/.test(value)) score += 1;
  return score;
}

export function PasswordStrength({ password }: PasswordStrengthProps) {
  const { locale } = useWorkspace();
  const labels =
    locale === "ar"
      ? { weak: "ضعيفة", fair: "متوسطة", strong: "قوية", aria: "قوة كلمة المرور" }
      : { weak: "Weak", fair: "Fair", strong: "Strong", aria: "Password strength" };
  const score = getPasswordStrength(password);
  const tone = score <= 1 ? "weak" : score === 2 ? "fair" : "strong";
  const label = labels[tone];

  return (
    <div
      className="password-strength"
      data-tone={tone}
      role="meter"
      aria-label={labels.aria}
      aria-valuemin={0}
      aria-valuemax={4}
      aria-valuenow={score}
      aria-valuetext={label}
    >
      <span className="password-strength__track" aria-hidden="true">
        <span className="password-strength__fill" style={{ width: `${(score / 4) * 100}%` }} />
      </span>
      <span className="password-strength__label">{label}</span>
    </div>
  );
}
