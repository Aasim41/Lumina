'use client';

import { useState, useEffect } from 'react';
import { cn } from '@/lib/utils';

export function MiniCalendar() {
  const [currentDate] = useState(new Date());
  const [days, setDays] = useState<{ day: number; isCurrentMonth: boolean; isToday: boolean }[]>([]);

  useEffect(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const today = new Date();
    const isCurrentMonthActual = today.getMonth() === month && today.getFullYear() === year;

    const calendarDays = [];

    for (let i = firstDay - 1; i >= 0; i--) {
      calendarDays.push({ day: daysInPrevMonth - i, isCurrentMonth: false, isToday: false });
    }

    for (let i = 1; i <= daysInMonth; i++) {
      calendarDays.push({
        day: i,
        isCurrentMonth: true,
        isToday: isCurrentMonthActual && i === today.getDate(),
      });
    }

    const remainingDays = 42 - calendarDays.length;
    for (let i = 1; i <= remainingDays; i++) {
      calendarDays.push({ day: i, isCurrentMonth: false, isToday: false });
    }

    setDays(calendarDays);
  }, [currentDate]);

  const daysLeft = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate() - currentDate.getDate();

  return (
    <div className="bg-[#121826] rounded-2xl p-4 border border-white/[0.07]">
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-sm font-display font-semibold text-white">
          {currentDate.toLocaleDateString('default', { month: 'long', year: 'numeric' })}
        </h3>
        <span className="text-xs text-slate-400">{daysLeft} days left</span>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => (
          <div key={day} className="text-[10px] font-medium text-slate-500 uppercase">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map((d, i) => (
          <div
            key={i}
            className={cn(
              'h-7 flex items-center justify-center text-xs rounded-lg transition-colors tabular-nums',
              d.isToday ? 'bg-emerald-500 text-slate-950 font-bold' : '',
              !d.isCurrentMonth ? 'text-slate-600' : d.isToday ? '' : 'text-slate-200',
              d.isCurrentMonth && !d.isToday ? 'hover:bg-white/[0.05]' : ''
            )}
          >
            {d.day}
          </div>
        ))}
      </div>
    </div>
  );
}
