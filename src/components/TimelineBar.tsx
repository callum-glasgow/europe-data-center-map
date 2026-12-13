import { memo, useEffect, useMemo, useState } from 'react';
import { Moon, Pause, Play, Sun } from 'lucide-react';
import type { GridMix12hFile } from '../types/schema';
import type { MapColorMode } from './MapCanvas';

interface TimelineBarProps {
  gridMix: GridMix12hFile;
  timelineIndex: number;
  colorMode: MapColorMode;
  drawerOpen: boolean;
  onChangeIndex: (idx: number) => void;
  onChangeColorMode: (mode: MapColorMode) => void;
}

export const TimelineBar = memo(function TimelineBar({
  gridMix,
  timelineIndex,
  colorMode,
  drawerOpen,
  onChangeIndex,
  onChangeColorMode,
}: TimelineBarProps) {
  const [playing, setPlaying] = useState(false);

  const maxIndex = Math.max(0, gridMix.days * 2 - 1);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      onChangeIndex(timelineIndex >= maxIndex ? 0 : timelineIndex + 1);
    }, 140);
    return () => window.clearInterval(id);
  }, [playing, timelineIndex, maxIndex, onChangeIndex]);

  const currentLabel = useMemo(() => {
    const startDt = new Date(`${gridMix.startDate}T00:00:00Z`);
    const dayOffset = Math.floor(timelineIndex / 2);
    const isDay = timelineIndex % 2 === 0;
    const dt = new Date(startDt.getTime() + dayOffset * 86400_000);
    const formatted = dt.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
    return { formatted, isDay };
  }, [gridMix.startDate, timelineIndex]);

  const jumpToMonthDay = (monthIndex: number, isDay: boolean) => {
    const startDt = new Date(`${gridMix.startDate}T00:00:00Z`);
    for (let d = 0; d < gridMix.days; d++) {
      const dt = new Date(startDt.getTime() + d * 86400_000);
      if (dt.getUTCMonth() === monthIndex && dt.getUTCDate() === 15) {
        onChangeIndex(Math.min(maxIndex, d * 2 + (isDay ? 0 : 1)));
        if (colorMode === 'provider' || colorMode === 'drought') {
          onChangeColorMode('carbon');
        }
        return;
      }
    }
  };

  const handleTogglePlay = () => {
    if (!playing && (colorMode === 'provider' || colorMode === 'drought')) {
      onChangeColorMode('carbon');
    }
    setPlaying((p) => !p);
  };

  const ukCi = Math.round(gridMix.countries.UK?.carbonIntensity[timelineIndex] ?? 0);
  const ieCi = Math.round(gridMix.countries.IE?.carbonIntensity[timelineIndex] ?? 0);
  const esCi = Math.round(gridMix.countries.ES?.carbonIntensity[timelineIndex] ?? 0);

  return (
    <div
      className={`pointer-events-none absolute bottom-4 left-4 z-20 flex justify-center transition-all ${
        drawerOpen ? 'right-[460px]' : 'right-4'
      }`}
    >
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-slate-200/90 bg-white/95 py-2 pr-4 pl-2.5 text-xs shadow-lg shadow-slate-900/5 backdrop-blur-md">
        <button
          type="button"
          onClick={handleTogglePlay}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-800"
          title={playing ? 'Pause timeline' : 'Play 12-hour year timeline'}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </button>

        {/* Fixed-width icon + date slot so changing dates never shift the slider track */}
        <div
          className="flex w-[84px] shrink-0 items-center gap-1.5 font-medium text-slate-900 tabular-nums"
          title={currentLabel.isDay ? 'Daytime (06:00–18:00 local)' : 'Nighttime (18:00–06:00 local)'}
        >
          {currentLabel.isDay ? (
            <Sun className="h-4 w-4 shrink-0 text-amber-500" aria-label="Daytime" />
          ) : (
            <Moon className="h-4 w-4 shrink-0 text-indigo-600" aria-label="Nighttime" />
          )}
          <span className="inline-block w-[58px] whitespace-nowrap text-left">
            {currentLabel.formatted}
          </span>
        </div>

        {/* Constant fixed-width slider track */}
        <input
          type="range"
          min={0}
          max={maxIndex}
          value={timelineIndex}
          onChange={(e) => {
            const v = Number(e.target.value);
            onChangeIndex(v);
            if (colorMode === 'provider' || colorMode === 'drought') {
              onChangeColorMode('carbon');
            }
          }}
          className="timeline-slider w-[210px] shrink-0 cursor-pointer sm:w-[250px]"
          aria-label="12-hour timeline scrubber"
        />

        <div className="hidden shrink-0 items-center gap-1 text-[11px] text-slate-400 lg:flex">
          <button
            type="button"
            onClick={() => jumpToMonthDay(0, false)}
            className="rounded px-1.5 py-0.5 hover:bg-slate-100 hover:text-slate-800"
            title="Jump to 15 Jan (Night)"
          >
            Jan
          </button>
          <button
            type="button"
            onClick={() => jumpToMonthDay(6, true)}
            className="rounded px-1.5 py-0.5 hover:bg-slate-100 hover:text-slate-800"
            title="Jump to 15 Jul (Day heatwave)"
          >
            Jul
          </button>
        </div>

        {/* Fixed-width numeric slots so changing intensities never shift pill width */}
        <div className="hidden shrink-0 items-center gap-2 border-l border-slate-200 pl-3 text-[11px] text-slate-500 tabular-nums xl:flex">
          <span>
            UK <strong className="inline-block w-[24px] text-right font-semibold text-slate-800">{ukCi}</strong>
          </span>
          <span>
            IE <strong className="inline-block w-[24px] text-right font-semibold text-slate-800">{ieCi}</strong>
          </span>
          <span>
            ES <strong className="inline-block w-[24px] text-right font-semibold text-slate-800">{esCi}</strong>
          </span>
        </div>
      </div>
    </div>
  );
});
