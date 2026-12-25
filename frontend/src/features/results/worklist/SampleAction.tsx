import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, PackageCheck } from "lucide-react";
import type { WorklistItem } from "../types";
import desk from "../ui/desk.module.css";
import styles from "../WorklistScreen.module.css";
import { isFullyEntered, stageOf } from "./worklistModel";

export interface SampleActionProps {
  item: WorklistItem;
  /** Receiving is bench work: the server refuses a Pathologist. */
  canReceive: boolean;
  receiving: boolean;
  onReceive: (item: WorklistItem) => void;
  /** The page has one ink button; every other action is outlined. */
  emphasis?: "primary" | "secondary";
}

/** The single next step for a sample, given its stage and the user's role. */
export function SampleAction({
  item,
  canReceive,
  receiving,
  onReceive,
  emphasis = "secondary",
}: SampleActionProps): JSX.Element {
  const { t } = useTranslation("results");
  const stage = stageOf(item);
  const className = emphasis === "primary" ? desk.primary : desk.secondary;

  if (stage === "awaiting_receipt") {
    if (!canReceive) {
      return (
        <span className={styles.noAction}>
          {t("results:worklist.not_received_yet")}
        </span>
      );
    }
    return (
      <button
        type="button"
        className={className}
        disabled={receiving}
        onClick={() => onReceive(item)}
      >
        <PackageCheck className={desk.icon} aria-hidden="true" />
        <span>
          {receiving
            ? t("results:worklist.receiving")
            : t("results:worklist.receive_sample")}
        </span>
      </button>
    );
  }

  if (stage === "rejected") {
    return (
      <Link to={`/samples/${item.sample_id}`} className={desk.secondary}>
        {t("results:worklist.view_sample")}
      </Link>
    );
  }

  return (
    <Link to={`/results/entry/${item.sample_id}`} className={className}>
      <span>
        {isFullyEntered(item)
          ? t("results:worklist.view_results")
          : stage === "in_process"
            ? t("results:worklist.open_results")
            : t("results:worklist.enter_results")}
      </span>
      <ArrowRight
        className={[desk.icon, "rtl:rotate-180"].join(" ")}
        aria-hidden="true"
      />
    </Link>
  );
}
