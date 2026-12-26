import { Link } from "react-router-dom";
import { TriageEmpty, TriageTube } from "../../components/ui/triage";
import type { NeedsAttentionItem } from "./types";
import styles from "./NeedsAttentionPanel.module.css";

/**
 * Labs the platform owner has to act on. Amber for money owed, neutral for a
 * lab that is already frozen; red stays with clinical results.
 */
export function NeedsAttentionPanel({
  items,
}: {
  items: NeedsAttentionItem[];
}): JSX.Element {
  return (
    <section
      className={["lg:col-span-4", styles.panel].join(" ")}
      aria-labelledby="needs-attention-title"
    >
      <div className={styles.head}>
        <h2 id="needs-attention-title" className={styles.title}>
          Needs attention
        </h2>
        {items.length > 0 ? (
          <span className={styles.count}>{items.length} open</span>
        ) : null}
      </div>

      {items.length === 0 ? (
        <TriageEmpty
          title="Nothing needs you"
          body="Every lab has a payment on record and none is overdue or suspended."
        />
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const tone = item.severity === "high" ? "failure" : "delay";
            return (
              <li key={item.id} className={styles.row} data-tone={tone}>
                <span className={styles.edge}>
                  <TriageTube tone={tone} />
                </span>
                <div className={styles.text}>
                  <p className={styles.name}>{item.title}</p>
                  <p className={styles.detail}>{item.detail}</p>
                  {item.tenant_id ? (
                    <Link
                      to={
                        item.subscription_id
                          ? `/platform/subscriptions/${item.subscription_id}`
                          : `/platform/tenants/${item.tenant_id}`
                      }
                      className={styles.action}
                    >
                      {item.action}
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
