'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { cn, formatCurrency, getCategoryColor } from '@/lib/utils';
import { CategoryIcon } from '@/components/CategoryIcon';
import { soundFX } from '@/lib/soundFx';
import { Plus, Trash2, Tv, Music, Cloud, Dumbbell, Wifi, Smartphone, X } from 'lucide-react';

interface MiniCalendarProps {
  subscriptions?: Array<{
    id?: string;
    merchant: string;
    amount: number;
    billing_day: number;
    category?: string;
  }>;
  onAddSubscription?: () => void;
  onDeleteSubscription?: (id: string) => void;
}

function SubscriptionBadgeIcon({ merchant, category, className }: { merchant: string; category?: string; className?: string }) {
  const m = (merchant || '').toLowerCase();
  if (/netflix|prime|hotstar|disney|youtube|sonyliv|zee5|jiocinema|hulu|apple tv/.test(m)) {
    return <Tv className={className} />;
  }
  if (/spotify|apple music|wynk|gaana|jiosaavn|tidal/.test(m)) {
    return <Music className={className} />;
  }
  if (/icloud|google one|dropbox|onedrive|chatgpt|openai|notion|adobe/.test(m)) {
    return <Cloud className={className} />;
  }
  if (/gym|cult|fitness|health/.test(m)) {
    return <Dumbbell className={className} />;
  }
  if (/jiofiber|airtel|act|broadband|wifi|internet/.test(m)) {
    return <Wifi className={className} />;
  }
  if (/jio|airtel|vi|postpaid|recharge|mobile/.test(m)) {
    return <Smartphone className={className} />;
  }
  return <CategoryIcon category={category || 'Miscellaneous'} className={className} />;
}

export function MiniCalendar({ subscriptions = [], onAddSubscription, onDeleteSubscription }: MiniCalendarProps) {
  const calendarRef = useRef<HTMLDivElement>(null);
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [days, setDays] = useState<{ day: number; isCurrentMonth: boolean; isToday: boolean }[]>([]);

  useEffect(() => {
    const syncDateIfChanged = () => {
      const now = new Date();
      setCurrentDate(prev => {
        if (
          prev.getFullYear() !== now.getFullYear() ||
          prev.getMonth() !== now.getMonth() ||
          prev.getDate() !== now.getDate()
        ) {
          return now;
        }
        return prev;
      });
    };

    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnightSync = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      midnightTimer = setTimeout(() => {
        setCurrentDate(new Date());
        scheduleMidnightSync();
      }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
    };
    scheduleMidnightSync();

    window.addEventListener('focus', syncDateIfChanged);
    document.addEventListener('visibilitychange', syncDateIfChanged);

    return () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      window.removeEventListener('focus', syncDateIfChanged);
      document.removeEventListener('visibilitychange', syncDateIfChanged);
    };
  }, []);

  const daysInCurrentMonth = useMemo(
    () => new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate(),
    [currentDate]
  );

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

  useGSAP(
    () => {
      if (days.length === 0 || !calendarRef.current) return;
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.fromTo(
          '.gsap-cal-day',
          { opacity: 0, scale: 0.85 },
          {
            opacity: 1,
            scale: 1,
            duration: 0.28,
            stagger: { amount: 0.25, from: 'start' },
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      });
      return () => mm.revert();
    },
    { scope: calendarRef, dependencies: [days.length] }
  );

  // Group subscriptions by clamped billing day in the active month
  const subsByDay = useMemo(() => {
    const map: Record<number, typeof subscriptions> = {};
    for (const sub of subscriptions) {
      const clampedDay = Math.min(Math.max(1, Number(sub.billing_day) || 1), daysInCurrentMonth);
      if (!map[clampedDay]) map[clampedDay] = [];
      map[clampedDay].push(sub);
    }
    return map;
  }, [subscriptions, daysInCurrentMonth]);

  const daysLeft = daysInCurrentMonth - currentDate.getDate();
  const selectedDaySubs = selectedDay ? (subsByDay[selectedDay] || []) : [];

  return (
    <div ref={calendarRef} className="bg-[#111114] rounded-2xl p-4 border border-white/[0.07]">
      <div className="flex justify-between items-center mb-3">
        <div>
          <h3 className="text-sm font-display font-semibold text-white">
            {currentDate.toLocaleDateString('default', { month: 'long', year: 'numeric' })}
          </h3>
          <span className="text-[11px] text-slate-500">
            {daysLeft}d left in month{subscriptions.length > 0 ? ` • ${subscriptions.length} ${subscriptions.length === 1 ? 'bill' : 'bills'}` : ''}
          </span>
        </div>
        {onAddSubscription && (
          <button
            type="button"
            onClick={() => {
              soundFX.playCoin();
              onAddSubscription();
            }}
            className="p-1.5 bg-white/[0.06] hover:bg-white/10 border border-white/[0.08] text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
            title="Add Subscription"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => (
          <div key={day} className="text-[10px] font-medium text-slate-500 uppercase">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          const daySubs = d.isCurrentMonth ? (subsByDay[d.day] || []) : [];
          const hasSubs = daySubs.length > 0;
          const isSelected = d.isCurrentMonth && selectedDay === d.day;
          const primarySub = daySubs[0];
          const accentColor = primarySub ? getCategoryColor(primarySub.category || 'Entertainment') : '#a1a1aa';

          return (
            <button
              key={i}
              type="button"
              disabled={!hasSubs}
              onClick={() => {
                if (!hasSubs) return;
                soundFX.playCoin();
                setSelectedDay(prev => (prev === d.day ? null : d.day));
              }}
              className={cn(
                'gsap-cal-day h-9 flex flex-col items-center justify-center text-[11px] rounded-lg transition-all tabular-nums relative',
                d.isToday
                  ? 'bg-white text-black font-bold'
                  : isSelected
                    ? 'bg-white/15 border border-white/30 text-white font-semibold'
                    : hasSubs
                      ? 'bg-white/[0.05] border border-white/12 text-white hover:bg-white/10 cursor-pointer'
                      : !d.isCurrentMonth
                        ? 'text-slate-700 cursor-default'
                        : 'text-slate-300 cursor-default'
              )}
              title={hasSubs ? daySubs.map(s => `${s.merchant} (${formatCurrency(s.amount)})`).join(', ') : undefined}
            >
              <span className={cn(hasSubs && 'leading-none text-[10px]')}>{d.day}</span>
              {hasSubs && primarySub && (
                <span className="mt-0.5 flex items-center gap-0.5">
                  <SubscriptionBadgeIcon
                    merchant={primarySub.merchant}
                    category={primarySub.category}
                    className="w-2.5 h-2.5"
                  />
                  {daySubs.length > 1 && (
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: d.isToday ? '#000' : accentColor }}
                    />
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Day Subscriptions Details */}
      {selectedDay && selectedDaySubs.length > 0 && (
        <div className="mt-3 pt-3 border-t border-white/[0.07] space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Bills on Day {selectedDay}</span>
            <button
              type="button"
              onClick={() => setSelectedDay(null)}
              className="p-1 text-slate-400 hover:text-white rounded-md cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {selectedDaySubs.map((sub, idx) => (
            <div
              key={sub.id || idx}
              className="flex items-center justify-between p-2.5 bg-[#18181C] border border-white/[0.06] rounded-xl"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-white/[0.06] text-slate-200 flex items-center justify-center shrink-0">
                  <SubscriptionBadgeIcon merchant={sub.merchant} category={sub.category} className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white truncate">{sub.merchant}</p>
                  <p className="text-[10px] text-slate-400">Repeats every month</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs font-semibold text-white tabular-nums">{formatCurrency(sub.amount)}</span>
                {sub.id && onDeleteSubscription && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playSoftThud();
                      onDeleteSubscription(sub.id!);
                    }}
                    className="text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                    title="Delete subscription"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
