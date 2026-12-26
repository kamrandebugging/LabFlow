import { useTranslation } from "react-i18next";
import { Ban, Circle, Lock, type LucideIcon } from "lucide-react";
import { FLAG_ICON } from "../ui/flags";
import styles from "../ResultEntryScreen.module.css";
import {
  entryFlag,
  isCritical,
  isMissing,
  type TestParamEntry,
} from "./entryModel";

interface MapState {
  Icon: LucideIcon;
  tone: string;
  label: string;
}

function stateOf(p: TestParamEntry): MapState {
  if (p.saved)
    return { Icon: Lock, tone: "saved", label: "results:entry.map_saved" };
  if (p.unableToPerform)
    return { Icon: Ban, tone: "unable", label: "results:entry.map_unable" };
  if (isMissing(p))
    return { Icon: Circle, tone: "empty", label: "results:entry.map_empty" };
  const tone = isCritical(p) ? "critical" : (entryFlag(p) ?? "normal");
  return {
    Icon: FLAG_ICON[tone],
    tone,
    label:
      entryFlag(p) === null && tone === "normal"
        ? "results:entry.map_entered"
        : `common:status.flag.${tone}`,
  };
}

/** Every ordered test at a glance; pressing one jumps to its value box. */
export function EntryMap({
  params,
  onJump,
}: {
  params: TestParamEntry[];
  onJump: (id: string) => void;
}): JSX.Element {
  const { t } = useTranslation(["results", "common"]);
  return (
    <ul className={styles.map} aria-label={t("results:entry.ordered_tests")}>
      {params.map((p) => {
        const { Icon, tone, label } = stateOf(p);
        return (
          <li key={p.id}>
            <button
              type="button"
              className={styles.mapItem}
              disabled={p.saved !== null || p.unableToPerform}
              onClick={() => onJump(p.id)}
            >
              <Icon
                role="img"
                aria-label={t(label)}
                className={styles.mapIcon}
                data-tone={tone}
              />
              <bdi dir="ltr">{p.name}</bdi>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
