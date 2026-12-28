import { useMemo, type ReactNode } from 'react';
import { Dialog, Icon } from '@/ui/components';
import { availableRegions } from '../rpg/sectorRegions';
import {
  ENCOUNTER_REGIONS, encounterOdds, timeSlotAt, TIME_SLOT_LABELS, type TimeSlotId, wildSky, WILD_WEATHER_LABELS,
} from '../rpg/wildEncounter';
import type { WeatherPreset } from '../render/look';
import { RARITY_LABELS } from '../rpg/petIV';
import './survey-map.css';

export interface RegionPickerProps {
  time?: TimeSlotId;
  weather?: WeatherPreset;
  level: number;
  onPick: (regionId: string) => void;
  onClose: () => void;
}

// Six small, static landscape plates. All use the same 100 × 140 drawing frame.
const plates: Record<string, ReactNode> = {
  'qinglan-meadow': <>
    <circle cx="66" cy="42" r="17" fill="#fff6c6" />
    <path fill="#fff9dd" d="M0 50q6-9 16-5 5-18 20-7 10-2 15 10L0 52Zm50 7q7-5 16-3 11-11 21-3l13-3v11Z"/>
    <path fill="#458b8c" d="M0 81l25-10 7 3 19-14 15 12 25-11 9 8v33H0Z"/>
    <path fill="#bad368" d="M0 78q29-10 100 11v51H0Z"/>
    <path fill="#639d57" d="M0 112q51-29 100-28v56H0Z"/>
    <path fill="#ebd476" d="M55 84q25 4 8 9-58 13 5 47h23q-74-33-27-45 20-7-9-11Z"/>
    <path fill="#276455" d="M13 46 2 78h6L0 93h10v8h6v-8h13l-9-15h5Zm70 22-9 23h5l-8 14h25l-8-14h5Z"/>
    <path fill="#2a704a" d="M0 112q25 4 51 28H0Zm100-7q-21 0-36 14l25 21h11Z"/>
    <path fill="#ffed8c" d="M14 105l2 6 5 2-5 2-2 6-2-6-5-2 5-2ZM28 118l2 4 4 2-4 2-2 4-2-4-4-2 4-2ZM77 109l2 4 4 2-4 2-2 4-2-4-4-2 4-2Z"/>
  </>,
  'crescent-shoal': <>
    <path fill="#ffeaae" d="M67 14a24 24 0 1 0 20 33 25 25 0 0 1-20-33Z"/>
    <path fill="#fff4cf" d="M19 18l2 7 5 2-5 2-2 7-2-7-5-2 5-2ZM38 44l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z"/>
    <path fill="#244e81" d="M0 63l10 5 17-7 17 12 25-11 31 6v17H0Z"/>
    <path fill="#197fa4" d="M0 75h100v65H0Z"/>
    <path fill="#ffebc8" d="M53 84H34l19-29zm3-22 13 22H56ZM0 99h33L0 103Zm44 5h47l-37 4Z"/>
    <path fill="#183860" d="M29 87h46l-9 7H37Z"/>
    <path fill="#4accbd" d="M0 94q20 20 100 4v42H0Z"/>
    <path fill="#fff9df" d="M0 112q68 5 100-11v39H0Z"/>
    <path fill="#ebbf83" d="M0 117q56 9 100-11v34H0Z"/>
  </>,
  'moss-ravine': <>
    <path fill="#70ac9b" d="M0 19l27 16 6 29 37-12 30-38v126H0Z"/>
    <path fill="#337877" d="M0 29 19 46l5 24 21 1 7 25 27-14 21-44v102H0Z"/>
    <path fill="#255659" d="M0 126 21 79l20-3 27-22L100 19v121H0Z"/>
    <path fill="#adf7e6" d="M41 75l20-17-1 19 10 42H30Z"/>
    <path fill="#5ebdbb" d="M48 70l10-8-8 61H34Z"/>
    <path fill="#469974" d="M0 93l16-9 26 8-18 22 26 26H0Zm100-30L70 81l-5 21 35 23Z"/>
    <path fill="#67d4be" d="M0 124q56-25 100-5v21H0Z"/>
    <path fill="#e2f9d6" d="M0 53q23-8 70-5L0 58Zm100 18L38 65l62-3ZM8 125q9-6 20-5 3-10 16-5 14-11 28 4l17 4Z"/>
  </>,
  'wind-spires': <>
    <path fill="#fff6d8" d="M0 62q15-18 36-12 10-13 31 5l33 6v10H0Z"/>
    <path fill="#6086ae" d="m0 92 28-20 11 7 8-26 13-4 7 28 33-25v88H0Z"/>
    <path fill="#33567f" d="M0 117 21 84l14-2 8 39 25-23 7-41 8-2 17 34v51H0Z"/>
    <path fill="#fdf6e5" d="M43 65l4-12 13-4 3 16-9-5-6 9Zm19 28q13-9 20-6 11-12 18-10v17ZM0 112q11-14 24-12 12-16 35 9l41 3v10H0Z"/>
    <path fill="none" stroke="#243f65" strokeWidth="3.5" strokeLinecap="round" d="M22 31q10-1 16 6 6-12 15-13M64 19q7 1 11 6 4-9 12-10"/>
  </>,
  'ember-cavern': <>
    <circle cx="63" cy="40" r="22" fill="#ffdb85"/>
    <path fill="#be5641" d="M0 80l21-16 22 9 18-11 39 10v68H0Z"/>
    <path fill="#633743" d="M0 113l22-27 12-32 15-2 15 27 36 23v38H0Z"/>
    <path fill="#fc823e" d="m12 106 17-27 5-25 15-2 9 16-11-6 4 18-12-14-4 12-6-2-4 11Z"/>
    <path fill="#ffe189" d="m31 62 3-8 15-2 5 9-12-5ZM0 109l59-3-12 10 53 4-67 8 16-17Z"/>
    <path fill="#46263d" d="M100 82 85 73 69 101l3 17 28-13ZM0 113l38 13 1 14H0Z"/>
    <path fill="#ffcf6d" d="M22 31l3 8-6-4ZM41 23l2 10-5-3Zm34 64 6-8-1 10Z"/>
  </>,
  'deep-tide': <>
    <path fill="#83f7ef" opacity=".22" d="M0 12 79 0 0 101Zm85 0h15L24 140Z"/>
    <path fill="#122e5e" d="M0 79q19 4 32 42l40-20 28-49v88H0Z"/>
    <g fill="none" stroke="#91eee1" strokeWidth="2.4">
      <path d="M35 69q-9 17 1 24t-3 22m12-50q12 12 2 27t2 13m10-36q-6 5 2 15t5 25"/>
      <circle cx="76" cy="28" r="7"/><circle cx="26" cy="33" r="3"/><circle cx="82" cy="65" r="3"/>
    </g>
    <path fill="#b1fcda" d="M23 73q-2-35 29-33 22 2 20 28-10 7-20 1-10 9-19 1Z"/>
    <path fill="#39c3cb" d="M23 65q25-9 49-3v6q-9 8-20 1-10 9-19 1l-10 3Z"/>
    <path fill="#fff" d="M32 55q4-12 17-11L34 58Z"/>
  </>,
};

export function RegionPicker({ level, time, weather, onPick, onClose }: RegionPickerProps) {
  const timeSlot = time ?? timeSlotAt(new Date());
  const unlockedIds = useMemo(
    () => new Set(availableRegions(level).map((region) => region.id)),
    [level],
  );
  const rows = useMemo(
    () => ENCOUNTER_REGIONS.map((region) => ({ region, odds: encounterOdds(region.id, timeSlot, weather) })),
    [timeSlot, weather],
  );

  return (
    <Dialog open onClose={onClose} title="野外探索" wide
      eyebrow={`${TIME_SLOT_LABELS[timeSlot]}${weather ? ' · ' + WILD_WEATHER_LABELS[wildSky(timeSlot, weather)] : ''}　可前往 ${unlockedIds.size}/${rows.length}　驯灵师 Lv.${level}`} bodyScroll>
      <div className="survey-map">
        {rows.map(({ region, odds }) => {
          const unlocked = unlockedIds.has(region.id);
          return (
            <button key={region.id} type="button" disabled={!unlocked}
              className="survey-map__site" data-site={region.id} onClick={() => onPick(region.id)}>
              <svg viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice"
                className="survey-map__plate" aria-hidden="true">{plates[region.id]}</svg>
              <span className="survey-map__copy">
                <strong>{region.name}<small>Lv.{region.minLevel}–{region.maxLevel}</small></strong>
                <span>{region.desc}</span>
                <span className="survey-map__odds">
                  {!unlocked ? <><Icon name="lock" size={14} /> 驯灵师 Lv.{region.requiredLevel} 解锁</> :
                    odds.length === 0 ? '当前时段无出没' : odds.map(entry => (
                      <span key={entry.rarity}>{RARITY_LABELS[entry.rarity]} {(entry.chance * 100).toFixed(0)}%</span>
                    ))}
                </span>
              </span>
              {unlocked && <Icon name="chevron-right" size={17} />}
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
