'use client';

import { useState, useMemo, useEffect } from 'react';
import { useTheme, useWallpaper } from '@/lib/theme';
import { WALLPAPERS, rollNewWallpapers } from '@/lib/wallpapers';
import { SectionHeader } from './SettingsControls';

const ROLLED_STORAGE_KEY = 'rolledWallpapers';

export default function AppearanceSection() {
  const { theme, setTheme, themes } = useTheme();
  const { wallpaper, opacity, setWallpaper, setOpacity } = useWallpaper();
  const [wallpapers, setWallpapers] = useState(WALLPAPERS);
  const [rolling, setRolling] = useState(false);
  const [category, setCategory] = useState('All');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(ROLLED_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setWallpapers(parsed);
        }
      }
    } catch {
      // ignore invalid storage
    }
  }, []);

  const handleRollWallpapers = async () => {
    if (rolling) return;
    setRolling(true);
    try {
      const next = await rollNewWallpapers(wallpapers.map((w) => w.id));
      setWallpapers(next);
      setCategory('All');
      try {
        localStorage.removeItem(ROLLED_STORAGE_KEY);
        localStorage.setItem(ROLLED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    } finally {
      setRolling(false);
    }
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(wallpapers.map((w) => w.cat)))],
    [wallpapers],
  );

  const filteredWallpapers = useMemo(
    () => (category === 'All' ? wallpapers : wallpapers.filter((w) => w.cat === category)),
    [category, wallpapers],
  );

  return (
    <div className="space-y-5">
      {/* Theme Gallery */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <SectionHeader
          title="Color Theme"
          description="Pick a dashboard palette. Changes apply immediately and are saved on this device."
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {themes.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`group relative rounded-xl border p-3 text-left transition-all ${
                  active
                    ? 'border-blue-500 bg-blue-500/10 ring-2 ring-blue-500/30'
                    : 'border-gray-700/80 bg-gray-900/40 hover:border-gray-500'
                }`}
              >
                <div
                  className="h-14 w-full rounded-lg mb-2.5 border border-white/10 shadow-inner"
                  style={{ background: t.swatch }}
                />
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs sm:text-sm font-medium text-gray-200 truncate">{t.name}</span>
                  {active && (
                    <span className="shrink-0 rounded-full bg-blue-500/20 text-blue-300 px-1.5 py-0.5 text-[10px] font-semibold">
                      Active
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Wallpaper Picker */}
      <section className="rounded-2xl border border-gray-700/80 bg-gray-800/50 p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-tight">Backdrop Wallpaper</h2>
            <p className="text-gray-400 text-xs mt-1 leading-relaxed">
              Subtle background imagery rendered behind translucent dashboard panels.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRollWallpapers}
            disabled={rolling}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors shrink-0"
          >
            <svg
              className={`w-3.5 h-3.5 ${rolling ? 'animate-spin' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
            {rolling ? 'Rolling…' : 'Roll Wallpapers'}
          </button>
        </div>

        {/* Opacity control */}
        <div className="rounded-xl border border-gray-700/80 bg-gray-900/50 px-4 py-3 flex items-center gap-4 mb-4">
          <span className="text-xs font-medium text-gray-300 whitespace-nowrap">Backdrop Opacity</span>
          <input
            type="range"
            min="0"
            max="60"
            step="1"
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="flex-1 accent-blue-500 cursor-pointer"
          />
          <span className="text-xs font-semibold text-gray-200 w-10 tabular-nums text-right">
            {opacity}%
          </span>
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap gap-1.5 mb-4">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                category === cat
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-900/60 border border-gray-700 text-gray-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Wallpaper Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={() => setWallpaper('')}
            className={`relative aspect-video rounded-xl border flex flex-col items-center justify-center text-xs font-medium transition-all ${
              !wallpaper
                ? 'border-blue-500 bg-blue-500/10 text-blue-200 ring-2 ring-blue-500/30'
                : 'border-gray-700/80 bg-gray-900/40 text-gray-400 hover:border-gray-500'
            }`}
          >
            <span>No Wallpaper</span>
          </button>

          {filteredWallpapers.map((w) => {
            const active = wallpaper === w.url;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => setWallpaper(w.url)}
                title={w.cat}
                className={`group relative aspect-video rounded-xl overflow-hidden border transition-all ${
                  active
                    ? 'border-blue-500 ring-2 ring-blue-500/40'
                    : 'border-gray-700/80 hover:border-gray-500'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={w.thumb}
                  alt={w.cat}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                {active && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-sm font-semibold">
                    ✓ Selected
                  </span>
                )}
                <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/65 backdrop-blur-sm text-[10px] text-gray-200 px-1.5 py-0.5">
                  {w.cat}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
