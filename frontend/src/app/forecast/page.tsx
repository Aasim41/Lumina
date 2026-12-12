'use client';

import { useRef } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { BottomNav } from '@/components/BottomNav';
import { ForecastChart } from '@/components/ForecastChart';
import { useExpenseData } from '@/hooks/useExpenseData';
import { usePageEntrance } from '@/hooks/usePageEntrance';
import { formatCurrency, getCategoryColor, appBack } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Spinner';
import { ArrowLeft } from 'lucide-react';

export default function ForecastPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const { forecast, loading } = useExpenseData({
    includeForecast: true,
    includeCategories: false,
    includeTrends: false,
    includeSubscriptions: false,
  });

  usePageEntrance(pageRef, { enabled: !loading });

  return (
    <AuthGuard>
      <div ref={pageRef} className="min-h-screen bg-[#070C09] pb-24">
        <header className="gsap-header px-5 pb-4 pt-14 safe-pt sticky top-0 z-20 bg-[#070C09] border-b border-white/[0.06] mb-5 flex items-center gap-3">
          <button
            onClick={() => appBack('/')}
            className="p-2 rounded-xl bg-[#111114] border border-white/[0.08] text-white transition-colors active:scale-95 cursor-pointer"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-display font-bold text-white">Next Month Estimate</h1>
            <p className="text-slate-400 text-xs">Expected spending based on past months</p>
          </div>
        </header>

        <div className="px-4 space-y-5 pb-6">
          {loading ? (
            <div className="flex justify-center p-12">
              <Spinner className="w-8 h-8 text-primary" />
            </div>
          ) : forecast ? (
            <>
              {forecast?.last_month_predicted && forecast?.last_month_actual && (
                <div className="bg-[#111114] p-5 rounded-2xl border border-white/[0.07]">
                  <h3 className="text-xs font-medium text-slate-400 mb-3">Last Month Accuracy</h3>
                  <div className="flex justify-between items-center mb-3">
                    <div>
                      <p className="text-xs text-slate-400">Expected</p>
                      <p className="text-lg font-bold text-white tabular-nums">{formatCurrency(forecast.last_month_predicted)}</p>
                    </div>
                    <div className="text-slate-500">→</div>
                    <div>
                      <p className="text-xs text-slate-400">Actual</p>
                      <p className="text-lg font-bold text-white tabular-nums">{formatCurrency(forecast.last_month_actual)}</p>
                    </div>
                  </div>
                  <div className="h-2 bg-[#000000] rounded-full overflow-hidden">
                    <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${Math.min(forecast.accuracy_percent, 100)}%` }} />
                  </div>
                  <p className="text-center mt-2 text-xs font-semibold text-cyan-400">{forecast.accuracy_percent}% accurate</p>
                </div>
              )}

              <Card className="p-5">
                <h3 className="text-xs font-medium text-slate-400 mb-1">Expected next month</h3>
                <div className="text-3xl font-display font-bold text-white mb-2 tabular-nums">
                  {formatCurrency(forecast.predicted_next_month)}
                </div>
                <div className="text-xs text-slate-400">
                  Typical range: {formatCurrency(forecast.confidence_low)} – {formatCurrency(forecast.confidence_high)}
                </div>
              </Card>

              {forecast.historical && forecast.historical.length > 0 && (
                <ForecastChart 
                  historical={forecast.historical}
                  projected={forecast.projected}
                  confidenceLow={forecast.confidence_low}
                  confidenceHigh={forecast.confidence_high}
                />
              )}

              {forecast.per_category && forecast.per_category.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold pl-1 text-slate-300">By Category</h3>
                  {forecast.per_category
                    .sort((a: any, b: any) => b.predicted_amount - a.predicted_amount)
                    .map((cat: any) => (
                    <Card key={cat.category} className="p-4 flex justify-between items-center">
                      <div className="flex items-center">
                        <div 
                          className="w-2.5 h-2.5 rounded-full mr-3" 
                          style={{ backgroundColor: getCategoryColor(cat.category) }} 
                        />
                        <span className="text-sm font-medium text-white">{cat.category}</span>
                      </div>
                      <span className="font-display font-semibold text-sm tabular-nums">
                        {formatCurrency(cat.predicted_amount)}
                      </span>
                    </Card>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="text-center p-10 bg-[#111114] border border-white/[0.07] rounded-2xl">
              <p className="text-slate-400 text-sm">Add more expenses to see next month&apos;s estimate.</p>
            </div>
          )}
        </div>
      </div>
      <BottomNav />
    </AuthGuard>
  );
}
