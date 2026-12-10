"use client";

import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCents } from "@/lib/money";

/**
 * The charting layer for the reports screen.
 *
 * Recharts draws the shapes; everything here is about feeding it numbers and
 * colours. Two decisions keep the charts plain and trustworthy (Anthony's
 * call): every animation is switched off (`isAnimationActive={false}`) so a
 * chart appears instantly, and colour is never the only signal — each chart
 * sits next to a list or summary that carries the same numbers in text.
 *
 * The colours are read from the CSS variables the rest of the app uses, so dark
 * mode (D21) follows the operating system with no `dark:` variants here. They
 * are read after mount because Recharts renders on the client: a CSS variable
 * is a browser value, not something the server can resolve.
 */

type ChartTheme = {
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  danger: string;
  grid: string;
  tick: string;
  surface: string;
  ink: string;
  line: string;
};

// The light-mode values, used until the browser reports the real ones.
const DEFAULT_THEME: ChartTheme = {
  chart1: "#4f46e5",
  chart2: "#f59e0b",
  chart3: "#059669",
  chart4: "#9333ea",
  danger: "#b91c1c",
  grid: "#e5e5e5",
  tick: "#525252",
  surface: "#ffffff",
  ink: "#171717",
  line: "#e5e5e5",
};

function readTheme(): ChartTheme {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string =>
    styles.getPropertyValue(name).trim() || fallback;

  return {
    chart1: read("--chart-1", DEFAULT_THEME.chart1),
    chart2: read("--chart-2", DEFAULT_THEME.chart2),
    chart3: read("--chart-3", DEFAULT_THEME.chart3),
    chart4: read("--chart-4", DEFAULT_THEME.chart4),
    danger: read("--danger", DEFAULT_THEME.danger),
    grid: read("--line", DEFAULT_THEME.grid),
    tick: read("--ink-muted", DEFAULT_THEME.tick),
    surface: read("--surface", DEFAULT_THEME.surface),
    ink: read("--ink", DEFAULT_THEME.ink),
    line: read("--line", DEFAULT_THEME.line),
  };
}

/**
 * The resolved chart colours, read once on the client.
 *
 * The values come from `document.documentElement`, which only exists in the
 * browser, so the initializer returns the light defaults during server render
 * and the real (possibly dark) values on the client. Recharts renders its SVG
 * only after the client has mounted, so the colours never appear in the
 * server HTML and there is no hydration mismatch.
 */
function useChartTheme(): ChartTheme {
  const [theme] = useState<ChartTheme>(() =>
    typeof window === "undefined" ? DEFAULT_THEME : readTheme(),
  );
  return theme;
}

/** The hover tooltip styling, in the theme's colours. */
function tooltipStyle(theme: ChartTheme) {
  return {
    contentStyle: {
      background: theme.surface,
      border: `1px solid ${theme.line}`,
      borderRadius: 8,
      fontSize: 12,
      color: theme.ink,
    },
    labelStyle: { color: theme.ink, fontWeight: 600 },
    cursor: { fill: theme.grid, opacity: 0.4 },
  };
}

/** A tooltip's number, formatted once at the render edge. */
function formatValue(value: unknown): string {
  return formatCents(Number(value));
}

/** Compact axis labels: $1,200 → $1.2k, so a value axis stays narrow. */
function compactCents(cents: number): string {
  const dollars = cents / 100;
  const abs = Math.abs(dollars);
  const sign = dollars < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1)}m`;
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  }
  return formatCents(cents);
}

function axisTick(theme: ChartTheme) {
  return { fill: theme.tick, fontSize: 12 };
}

type NamedAmount = { name: string; spendCents: number };

export function SpendByCategoryChart({ rows }: { rows: NamedAmount[] }) {
  const theme = useChartTheme();
  const height = Math.max(180, rows.length * 34 + 24);

  return (
    <div
      role="img"
      aria-label="Bar chart of spending by category, longest bar is most spent"
    >
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ top: 4, right: 8, bottom: 4, left: 8 }}
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="name"
            width={120}
            tickLine={false}
            axisLine={false}
            tick={axisTick(theme)}
          />
          <Tooltip {...tooltipStyle(theme)} formatter={formatValue} />
          <Bar
            dataKey="spendCents"
            fill={theme.chart1}
            barSize={16}
            radius={3}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

type TrendDatum = { label: string; inCents: number; outCents: number };

export function TrendChart({ points }: { points: TrendDatum[] }) {
  const theme = useChartTheme();

  return (
    <div
      role="img"
      aria-label="Line chart of money in and out over the last six months"
    >
      <p className="sr-only">
        {points
          .map(
            (point) =>
              `${point.label}: in ${formatCents(point.inCents)}, out ${formatCents(point.outCents)}`,
          )
          .join(". ")}
      </p>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart
          data={points}
          margin={{ top: 8, right: 12, bottom: 4, left: 8 }}
        >
          <CartesianGrid
            stroke={theme.grid}
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={axisTick(theme)}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={56}
            tick={axisTick(theme)}
            tickFormatter={compactCents}
          />
          <Tooltip {...tooltipStyle(theme)} formatter={formatValue} />
          <Legend wrapperStyle={{ fontSize: 12, color: theme.tick }} />
          <Line
            type="monotone"
            dataKey="inCents"
            name="In"
            stroke={theme.chart3}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="outCents"
            name="Out"
            stroke={theme.danger}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

type ComparisonDatum = {
  name: string;
  thisMonthCents: number;
  lastMonthCents: number;
};

export function ComparisonChart({ rows }: { rows: ComparisonDatum[] }) {
  const theme = useChartTheme();
  const height = Math.max(180, rows.length * 34 + 24);

  return (
    <div
      role="img"
      aria-label="Bar chart comparing this month's spend with last month's, by category"
    >
      <p className="sr-only">
        {rows
          .map(
            (row) =>
              `${row.name}: this month ${formatCents(row.thisMonthCents)}, last month ${formatCents(row.lastMonthCents)}`,
          )
          .join(". ")}
      </p>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ top: 8, right: 8, bottom: 4, left: 8 }}
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="name"
            width={120}
            tickLine={false}
            axisLine={false}
            tick={axisTick(theme)}
          />
          <Tooltip {...tooltipStyle(theme)} formatter={formatValue} />
          <Legend wrapperStyle={{ fontSize: 12, color: theme.tick }} />
          <Bar
            dataKey="thisMonthCents"
            name="This month"
            fill={theme.chart1}
            barSize={8}
            radius={2}
            isAnimationActive={false}
          />
          <Bar
            dataKey="lastMonthCents"
            name="Last month"
            fill={theme.chart4}
            barSize={8}
            radius={2}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
