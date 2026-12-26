import { pkr } from "./billing";

/** An amount on a console screen. It never wraps and is never cut short. */
export function Money({
  value,
  className = "",
}: {
  value: string | number | null | undefined;
  className?: string;
}): JSX.Element {
  return (
    <span className={`font-mono whitespace-nowrap ${className}`}>
      {pkr(value)}
    </span>
  );
}
