import { useTranslation } from "react-i18next";

import { useProjectStore } from "../../store/projectStore";

/** Waarschuwing dat de getoonde uitkomst bij oudere invoer hoort. */
export function StaleResultBanner() {
  const { t } = useTranslation();
  const stale = useProjectStore((s) => s.result !== null && s.resultStale);
  if (!stale) return null;
  return (
    <div
      role="alert"
      className="rounded-md border border-[var(--theme-warning-border)] bg-[var(--theme-warning-bg)] px-4 py-3 text-sm font-medium text-[var(--theme-warning-text)]"
    >
      {t("resultStale")}
    </div>
  );
}
