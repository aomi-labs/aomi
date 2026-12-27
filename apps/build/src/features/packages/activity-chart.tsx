import { ago, plural, Spark } from "@aomi-labs/widget/controls";

/** Bars for one count, hour by hour, the last bar this hour. */
export function HourlyChart({
  values,
  noun,
  height,
  className,
  format = (value) => plural(value, noun),
}: {
  values: readonly (number | null)[] | null | undefined;
  /** What is counted, singular: `chat`. */
  noun: string;
  height?: number;
  className?: string;
  format?: (value: number) => string;
}) {
  if (!values?.length) return null;
  return (
    <Spark
      label={`${noun} by hour, last ${plural(values.length, "hour")}`}
      values={values}
      at={(hour) => ago(Date.now() / 1000 - (values.length - 1 - hour) * 3600)}
      format={format}
      height={height}
      className={className}
    />
  );
}
