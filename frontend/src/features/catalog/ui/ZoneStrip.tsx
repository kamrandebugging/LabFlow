import { Trans, useTranslation } from "react-i18next";
import { zonesFor, type Zone, type ZoneLimits } from "./zones";
import styles from "./ZoneStrip.module.css";

/** A limit in words, with only its numbers in the figure face. */
export function LimitText({
  textKey,
  values,
  unit,
}: Pick<Zone, "textKey" | "values"> & { unit?: string }): JSX.Element {
  // A unit belongs to the number, so it sits inside the same left-to-right run.
  const suffix = unit && Object.keys(values).length > 0 ? ` ${unit}` : "";
  return (
    <Trans
      i18nKey={textKey}
      values={{ ...values, unit: suffix }}
      components={{
        r: <bdi dir="ltr" />,
        n: <span className={styles.number} />,
        u: <span className={styles.unit} />,
      }}
    />
  );
}

/**
 * One range as a strip of bands, low to high, like the scale on an analyser
 * printout. Every band carries its name and its limit, so colour is never the
 * only sign. It runs left to right in both languages, as numbers do.
 */
export function ZoneStrip({
  limits,
  unit,
  label,
  past = false,
}: {
  limits: ZoneLimits;
  unit: string;
  label: string;
  past?: boolean;
}): JSX.Element {
  const { t, i18n } = useTranslation("settings");
  const textDir = i18n.resolvedLanguage === "ur" ? "rtl" : "ltr";
  return (
    <div className={styles.frame} data-past={past || undefined}>
      <ul dir="ltr" className={styles.strip} aria-label={label}>
        {zonesFor(limits).map((zone) => (
          <li
            key={zone.id}
            className={[styles.zone, styles[zone.tone]].join(" ")}
            data-zone={zone.id}
          >
            <span className={styles.name} dir={textDir}>
              {t(`settings:ranges.zone_name_${zone.id}`)}
            </span>{" "}
            <span className={styles.limit} dir={textDir}>
              <LimitText
                textKey={zone.textKey}
                values={zone.values}
                unit={unit}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
