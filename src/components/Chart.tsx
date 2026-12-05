import { SparkLineChart } from "@mui/x-charts/SparkLineChart";
import { countLabel, type Download, type Period } from "../domain/packages";

export default function Chart({
  name,
  series,
  height = 180,
  period,
}: {
  name: string;
  series: Download[];
  period: Period;
  height?: number;
}) {
  if (!series.length) return <p>No download history available.</p>;
  return (
    <div
      className="chart"
      role="img"
      aria-label={"Download history for " + name}
    >
      <SparkLineChart
        height={height}
        colors={["#087963"]}
        showTooltip
        showHighlight
        data={series.map((point) => point.downloads)}
        xAxis={{
          scaleType: "time",
          data: series.map((point) => new Date(point.day)),
          valueFormatter: (value) =>
            countLabel(value.toISOString().slice(0, 10), period),
        }}
      />
    </div>
  );
}
