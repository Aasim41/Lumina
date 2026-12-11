'use client';

import { AnimatedCounter } from './AnimatedCounter';
import { formatCurrency } from '@/lib/utils';
import { Receipt } from 'lucide-react';

interface TodaySpendingCardProps {
  spentToday: number;
  balanceLeftToday?: number;
  dailyAllowance?: number;
  todayTxCount: number;
  onInfoClick?: (title: string, message: string, icon: any) => void;
}

export function TodaySpendingCard({
  spentToday = 0,
  todayTxCount = 0,
  onInfoClick,
}: TodaySpendingCardProps) {
  return (
    <div
      onClick={() =>
        onInfoClick?.(
          'Spent Today',
          `You spent ${formatCurrency(spentToday)} across ${todayTxCount} expense${todayTxCount === 1 ? '' : 's'} today.`,
          <Receipt className="w-5 h-5 text-emerald-400" />
        )
      }
      className="mt-3 p-4 rounded-2xl bg-[#111114] border border-white/[0.07] flex items-center justify-between cursor-pointer hover:border-white/15 active:scale-[0.99] transition-all select-none"
    >
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-400 flex items-center justify-center shrink-0">
          <Receipt className="w-4 h-4" />
        </div>
        <div>
          <p className="text-xs font-medium text-slate-400">Spent today</p>
          <p className="text-[11px] text-slate-500">
            {todayTxCount} {todayTxCount === 1 ? 'expense' : 'expenses'}
          </p>
        </div>
      </div>

      <div className="text-lg font-display font-bold text-white tabular-nums">
        <AnimatedCounter value={spentToday} />
      </div>
    </div>
  );
}
