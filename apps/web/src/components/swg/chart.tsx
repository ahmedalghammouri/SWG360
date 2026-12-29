'use client';

/**
 * Thin ECharts wrapper with the product palette and theme-aware text colours.
 * Charts are loaded on the client only (no SSR) to keep pages light.
 */
import dynamic from 'next/dynamic';
import { useTheme } from 'next-themes';
import type { EChartsOption } from 'echarts';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false, loading: () => <div className="h-full w-full animate-pulse rounded-lg bg-muted/40" /> });

export const PALETTE = ['#1f8a5c', '#f5b800', '#2a78d6', '#e34948', '#7c5cd6', '#0ea5a4', '#eb6834', '#64748b'];

export function Chart({ option, height = 240 }: { option: EChartsOption; height?: number }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const text = dark ? 'rgba(226,232,240,0.75)' : 'rgba(30,41,59,0.75)';
  const grid = dark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.15)';
  const axis = { axisLabel: { color: text, fontSize: 11 }, axisLine: { lineStyle: { color: grid } }, splitLine: { lineStyle: { color: grid } } };
  const merged: EChartsOption = {
    color: PALETTE,
    textStyle: { fontFamily: 'inherit', color: text },
    grid: { left: 8, right: 12, top: 24, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', backgroundColor: dark ? '#0f1d17' : '#fff', borderColor: grid, textStyle: { color: dark ? '#e2e8f0' : '#0f172a', fontSize: 12 } },
    legend: { textStyle: { color: text, fontSize: 11 }, top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10 },
    ...option,
    // Partial legend/tooltip/grid settings keep the theme defaults they do not name.
    ...(option.legend && !Array.isArray(option.legend) ? { legend: { textStyle: { color: text, fontSize: 11 }, top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, ...(option.legend as object) } } : {}),
    ...(option.tooltip && !Array.isArray(option.tooltip) ? { tooltip: { trigger: 'axis', backgroundColor: dark ? '#0f1d17' : '#fff', borderColor: grid, textStyle: { color: dark ? '#e2e8f0' : '#0f172a', fontSize: 12 }, ...(option.tooltip as object) } } : {}),
    xAxis: Array.isArray(option.xAxis) ? option.xAxis : option.xAxis ? { ...axis, ...(option.xAxis as object) } : undefined,
    yAxis: Array.isArray(option.yAxis) ? option.yAxis : option.yAxis ? { ...axis, ...(option.yAxis as object) } : undefined,
  } as EChartsOption;
  // A chart is drawn left to right in every language: on a right-to-left page the canvas would
  // otherwise put the sign of a number after it ("10%-").
  return <div dir="ltr"><ReactECharts option={merged} style={{ height, width: '100%' }} notMerge lazyUpdate /></div>;
}
