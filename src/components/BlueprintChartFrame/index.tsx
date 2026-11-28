'use client';

import { useRef, useState } from 'react';
import {
  Area,
  AreaChart,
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
} from 'recharts';
import { Download } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { exportToCsv } from '@/lib/exportCsv';
import { formatInrCompact } from '@/lib/formatters';

interface DataPoint {
  label: string;
  [key: string]: string | number;
}

interface Series {
  key: string;
  name: string;
  color?: string;
}

interface Props {
  title: string;
  data: DataPoint[];
  series: Series[];
  yAxisFormat?: 'inr' | 'pct' | 'number';
  chartType?: 'line' | 'area' | 'bar';
  csvFilename?: string;
  className?: string;
}

const BLUEPRINT_COLORS = [
  'var(--ad-blue)',
  'var(--ad-ink)',
  'var(--ad-positive)',
  'var(--ad-warning)',
  'var(--ad-muted)',
];

function resolveCssVarsInSvg(svgText: string, rootStyles: CSSStyleDeclaration): string {
  return svgText.replace(/var\((--ad-[a-z0-9-]+)(?:,[^)]+)?\)/gi, (_full, varName: string) => {
    const val = rootStyles.getPropertyValue(varName).trim();
    return val || '#7584FF';
  });
}

export function BlueprintChartFrame({
  title,
  data,
  series,
  yAxisFormat = 'inr',
  chartType = 'line',
  csvFilename,
  className,
}: Props) {
  const [showTable, setShowTable] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const chartBoxRef = useRef<HTMLDivElement>(null);

  function formatY(v: number) {
    if (yAxisFormat === 'inr') return formatInrCompact(v);
    if (yAxisFormat === 'pct') return `${v.toFixed(1)}%`;
    return v.toLocaleString('en-IN');
  }

  async function handleExportPng() {
    const container = chartBoxRef.current;
    if (!container) return;
    const svg = container.querySelector('.recharts-wrapper svg') as SVGSVGElement | null;
    if (!svg) return;

    setExportingPng(true);
    try {
      const rect = svg.getBoundingClientRect();
      const w = Math.max(640, Math.round(rect.width || 640));
      const h = Math.max(280, Math.round(rect.height || 280));
      const padTop = 36;
      const scale = 2;

      const rootStyles = getComputedStyle(document.documentElement);
      const bgColor = rootStyles.getPropertyValue('--ad-sheet').trim() || '#1C1C1A';
      const inkColor = rootStyles.getPropertyValue('--ad-ink').trim() || '#F5F5F1';

      const cloned = svg.cloneNode(true) as SVGSVGElement;
      cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      cloned.setAttribute('width', String(w));
      cloned.setAttribute('height', String(h));

      const rawXml = new XMLSerializer().serializeToString(cloned);
      const resolvedXml = resolveCssVarsInSvg(rawXml, rootStyles);
      const svgBlob = new Blob([resolvedXml], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);

      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('SVG render failed'));
          img.src = svgUrl;
        });

        const canvas = document.createElement('canvas');
        canvas.width = w * scale;
        canvas.height = (h + padTop) * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.scale(scale, scale);
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, w, h + padTop);

        ctx.fillStyle = inkColor;
        ctx.font = '500 13px system-ui, sans-serif';
        ctx.fillText(title, 16, 22);
        ctx.drawImage(img, 0, padTop, w, h);

        const pngBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/png'),
        );
        if (!pngBlob) return;

        const pngUrl = URL.createObjectURL(pngBlob);
        const baseName = (csvFilename ?? 'arthadvisor-chart.csv').replace(/\.csv$/i, '');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${baseName}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(pngUrl);
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } finally {
      setExportingPng(false);
    }
  }

  const axisTick = {
    fontSize: 11,
    fontFamily: 'var(--font-ibm-plex-mono)',
    fill: 'var(--ad-graphite)',
  };

  const tooltipStyle = {
    background: 'color-mix(in srgb, var(--ad-paper) 94%, transparent)',
    backdropFilter: 'blur(8px)',
    color: 'var(--ad-ink)',
    border: '1px solid var(--ad-blue-border)',
    borderRadius: '8px',
    boxShadow: '0 14px 36px -10px rgba(0, 0, 0, 0.72)',
    padding: '8px 12px',
    fontSize: '12px',
    fontFamily: 'var(--font-ibm-plex-mono)',
  };

  const tooltipLabelStyle = {
    color: 'var(--ad-muted)',
    fontSize: '11px',
    marginBottom: '4px',
  };

  const barCursorStyle = {
    fill: 'color-mix(in srgb, var(--ad-blue) 12%, transparent)',
    stroke: 'var(--ad-blue-border)',
    strokeWidth: 1,
    radius: 4,
  };

  const lineCursorStyle = {
    stroke: 'var(--ad-blue)',
    strokeWidth: 1,
    strokeDasharray: '4 3',
  };

  function formatTooltipValue(v: unknown, name: unknown): [string, string] {
    const formatted =
      typeof v === 'number' && Number.isFinite(v) ? formatY(v) : String(v ?? '—');
    return [formatted, String(name ?? '')];
  }

  return (
    <div className={`artha-sheet ${className ?? ''}`}>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <span className="artha-eyebrow block text-[10px]">BLUEPRINT PLOT</span>
          <h3 className="font-medium text-sm text-[var(--ad-ink)]">{title}</h3>
        </div>
        <div className="flex items-center gap-2 artha-no-print">
          {data.length > 0 && !showTable && (
            <button
              type="button"
              onClick={handleExportPng}
              disabled={exportingPng}
              className="artha-btn-outline text-xs px-3"
              aria-label={`Download ${title} chart as PNG`}
            >
              <Reicon icon={Download} size={14} />
              {exportingPng ? 'Saving…' : 'PNG'}
            </button>
          )}
          {csvFilename && data.length > 0 && (
            <button
              type="button"
              onClick={() => exportToCsv(csvFilename, data)}
              className="artha-btn-outline text-xs px-3"
            >
              <Reicon icon={Download} size={14} />
              CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowTable((t) => !t)}
            className="artha-chip text-xs"
            aria-pressed={showTable}
          >
            {showTable ? 'Show Chart' : 'Data Table'}
          </button>
        </div>
      </div>

      <div
        ref={chartBoxRef}
        className={!showTable ? 'w-full h-[280px]' : 'hidden print:block w-full h-[280px]'}
      >
        <ResponsiveContainer width="100%" height={280}>
          {chartType === 'bar' ? (
            <BarChart data={data} margin={{ top: 6, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-ink)" strokeOpacity={0.08} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: 'var(--ad-rule)' }} minTickGap={24} />
              <YAxis tickFormatter={formatY} tick={axisTick} tickLine={false} axisLine={false} width={72} />
              <Tooltip
                cursor={barCursorStyle}
                contentStyle={tooltipStyle}
                labelStyle={tooltipLabelStyle}
                itemStyle={{ color: 'var(--ad-ink)' }}
                formatter={formatTooltipValue}
              />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {series.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.name}
                  fill={s.color ?? BLUEPRINT_COLORS[i % BLUEPRINT_COLORS.length]}
                  activeBar={{ stroke: 'var(--ad-ink)', strokeWidth: 1, fillOpacity: 0.92 }}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          ) : chartType === 'area' ? (
            <AreaChart data={data} margin={{ top: 6, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-ink)" strokeOpacity={0.08} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: 'var(--ad-rule)' }} minTickGap={24} />
              <YAxis tickFormatter={formatY} tick={axisTick} tickLine={false} axisLine={false} width={72} />
              <Tooltip
                cursor={lineCursorStyle}
                contentStyle={tooltipStyle}
                labelStyle={tooltipLabelStyle}
                itemStyle={{ color: 'var(--ad-ink)' }}
                formatter={formatTooltipValue}
              />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {series.map((s, i) => {
                const color = s.color ?? BLUEPRINT_COLORS[i % BLUEPRINT_COLORS.length];
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={color}
                    fill={color}
                    fillOpacity={0.12}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                );
              })}
            </AreaChart>
          ) : (
            <LineChart data={data} margin={{ top: 6, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--ad-ink)" strokeOpacity={0.08} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: 'var(--ad-rule)' }} minTickGap={24} />
              <YAxis tickFormatter={formatY} tick={axisTick} tickLine={false} axisLine={false} width={72} />
              <Tooltip
                cursor={lineCursorStyle}
                contentStyle={tooltipStyle}
                labelStyle={tooltipLabelStyle}
                itemStyle={{ color: 'var(--ad-ink)' }}
                formatter={formatTooltipValue}
              />
              {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
              {series.map((s, i) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color ?? BLUEPRINT_COLORS[i % BLUEPRINT_COLORS.length]}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      <div className={showTable ? 'overflow-x-auto max-h-[320px]' : 'hidden print:block overflow-x-auto mt-4'}>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[var(--ad-rule)]">
              <th className="text-left py-2 pr-4 font-medium text-[var(--ad-muted)]">Period</th>
              {series.map((s) => (
                <th key={s.key} className="text-right py-2 pr-4 font-medium text-[var(--ad-muted)]">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, i) => (
              <tr key={i} className="border-b border-[var(--ad-rule)]/60 hover:bg-[var(--ad-tile)]">
                <td className="py-2 pr-4 artha-mono text-[var(--ad-graphite)]">{row.label}</td>
                {series.map((s) => (
                  <td key={s.key} className="py-2 pr-4 text-right artha-num">
                    {typeof row[s.key] === 'number' ? formatY(row[s.key] as number) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
