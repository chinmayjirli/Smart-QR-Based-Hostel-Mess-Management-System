"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface ReportChartRow {
  key: string;
  label: string;
  booked: number;
  served: number;
  cancelled: number;
  noShow: number;
  guests: number;
}

export function ReportsAttendanceChart({
  rows,
  view,
}: {
  rows: ReportChartRow[];
  view: "student" | "meal" | "day";
}) {
  return (
    <div
      className="h-72 w-full min-w-0 overflow-hidden sm:h-80"
      data-testid="reports-bar-chart"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 12, right: 20, left: -16, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10 }}
            interval="preserveStartEnd"
            angle={view === "student" ? -20 : 0}
            textAnchor={view === "student" ? "end" : "middle"}
            height={view === "student" ? 56 : 30}
            tickFormatter={(val: string) =>
              view === "day" && /^\d{4}-\d{2}-\d{2}$/.test(val)
                ? val.slice(5)
                : val.length > 16
                  ? `${val.slice(0, 14)}…`
                  : val
            }
          />
          <YAxis allowDecimals={false} domain={[0, "auto"]} tick={{ fontSize: 10 }} width={36} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar dataKey="served" name="Served" fill="#1d855f" />
          <Bar dataKey="cancelled" name="Cancelled" fill="#f59e0b" />
          <Bar dataKey="noShow" name="No-Show" fill="#ef4444" />
          <Bar dataKey="guests" name="Guests" fill="#3b82f6" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
