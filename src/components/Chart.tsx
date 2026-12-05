import { createTheme, ThemeProvider } from "@mui/material/styles";
import { LineChart } from "@mui/x-charts/LineChart";
import { SparkLineChart } from "@mui/x-charts/SparkLineChart";
import { countLabel, type Period } from "../domain/packages";

const theme = createTheme({
  palette: {
    mode: "dark",
    background: { paper: "#10151d" },
    text: { primary: "#cad1db" },
  },
});
export default function Chart({
  name,
  series,
  height = 180,
  period,
}: {
  name: string;
  series: { day: string; downloads: number | null }[];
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
      <ThemeProvider theme={theme}>
        {series.some((p) => p.downloads === null) ? (
          <LineChart
            height={height}
            xAxis={[
              { scaleType: "time", data: series.map((p) => new Date(p.day)) },
            ]}
            series={[
              {
                data: series.map((p) => p.downloads),
                color: "#a0b1c9",
                showMark: false,
              },
            ]}
          />
        ) : (
          <SparkLineChart
            height={height}
            colors={["#a0b1c9"]}
            showTooltip
            showHighlight
            data={series.map((point) => point.downloads!)}
            xAxis={{
              scaleType: "time",
              data: series.map((point) => new Date(point.day)),
              valueFormatter: (value) =>
                countLabel(value.toISOString().slice(0, 10), period),
            }}
          />
        )}
      </ThemeProvider>
    </div>
  );
}
