'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { timeZones, timezoneError } from '@/features/backups/model/schedule-check';

type MenuPlace = { top: number; left: number; width: number; maxHeight: number; upward: boolean };

function menuPlace(input: HTMLInputElement): MenuPlace {
  const bounds = (input.closest('dialog') ?? document.documentElement).getBoundingClientRect();
  const field = input.getBoundingClientRect();
  const gap = 4;
  const below = bounds.bottom - field.bottom - gap - 8;
  const above = field.top - bounds.top - gap - 8;
  const upward = below < 160 && above > below;
  return {
    left: field.left, width: field.width,
    maxHeight: Math.max(96, Math.min(224, upward ? above : below)),
    top: upward ? field.top - gap : field.bottom + gap, upward,
  };
}

export function TimezoneField({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? timeZones.filter((zone) => zone.toLowerCase().includes(needle)) : timeZones;
  }, [query]);

  useLayoutEffect(() => {
    const input = field.current;
    if (!open || !input) return;
    const update = () => setPlace(menuPlace(input));
    update();
    const scroller = input.closest('dialog');
    scroller?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      scroller?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [open, query]);

  useEffect(() => { field.current?.setCustomValidity(timezoneError(value)); }, [value]);

  useEffect(() => {
    const menu = list.current;
    const option = document.getElementById(`${listId}-${active}`);
    if (!open || !menu || !option) return;
    const menuBox = menu.getBoundingClientRect();
    const optionBox = option.getBoundingClientRect();
    if (optionBox.top < menuBox.top) menu.scrollTop -= menuBox.top - optionBox.top;
    else if (optionBox.bottom > menuBox.bottom) menu.scrollTop += optionBox.bottom - menuBox.bottom;
  }, [active, listId, open, place, shown]);

  function choose(zone: string) {
    onChange(zone);
    setQuery('');
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + (open ? 1 : 0), Math.max(shown.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (shown[active]) choose(shown[active]);
    } else if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  }

  const host = field.current?.closest('dialog') ?? (typeof document === 'undefined' ? null : document.body);
  return <div className="zone-field">
    <input type="hidden" name="timezone" value={value} />
    <input ref={field} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-invalid={Boolean(timezoneError(value))}
      aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
      value={open ? query : value} placeholder="Поиск"
      onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0); }}
      onFocus={() => { setQuery(''); setOpen(true); setActive(Math.max(0, timeZones.indexOf(value))); }}
      onBlur={() => { setOpen(false); setQuery(''); }}
      onKeyDown={onKeyDown} />
    {open && place && host && createPortal(<ul ref={list} id={listId} role="listbox" className="zone-list" style={{
      top: place.top, left: place.left, width: place.width, maxHeight: place.maxHeight, transform: place.upward ? 'translateY(-100%)' : undefined,
    }}>
      {shown.length === 0 && <li className="zone-empty">Нет такого пояса</li>}
      {shown.map((zone, index) => <li key={zone} id={`${listId}-${index}`} role="option" aria-selected={zone === value}
        data-active={index === active || undefined} onMouseDown={(event) => { event.preventDefault(); choose(zone); }}
        onMouseEnter={() => setActive(index)}>{zone}</li>)}
    </ul>, host)}
  </div>;
}
