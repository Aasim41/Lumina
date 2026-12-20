'use client';

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { 
  LayoutDashboard, 
  Receipt, 
  Plus, 
  PieChart, 
  MoreHorizontal, 
  Target, 
  Users, 
  Landmark, 
  TrendingUp, 
  Sparkles, 
  X
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { appNavigate } from '@/lib/utils';
import { createTransaction } from '@/lib/api';
import { soundFX } from '@/lib/soundFx';
import toast from 'react-hot-toast';

const ManualEntryForm = dynamic(
  () => import('./ManualEntryForm').then(m => m.ManualEntryForm),
  { ssr: false }
);

const MORE_TABS = [
  { name: 'Goals', href: '/goals/', path: '/goals', icon: Target, color: '#f59e0b', desc: 'Savings targets' },
  { name: 'Splits', href: '/splits/', path: '/splits', icon: Users, color: '#10b981', desc: 'Split bills with friends' },
  { name: 'Loans', href: '/debts/', path: '/debts', icon: Landmark, color: '#3b82f6', desc: 'EMIs & money owed' },
  { name: 'Trends', href: '/analytics/', path: '/analytics', icon: TrendingUp, color: '#06b6d4', desc: 'Spending patterns' },
];

const GLIDER_STYLES = [
  { bg: 'rgba(255, 255, 255, 0.08)' },
  { bg: 'rgba(255, 255, 255, 0.08)' },
  { bg: 'rgba(16, 185, 129, 0.16)' },
  { bg: 'rgba(255, 255, 255, 0.08)' },
  { bg: 'rgba(255, 255, 255, 0.08)' },
];

export function BottomNav() {
  const pathname = usePathname() || '/';
  const [moreOpen, setMoreOpen] = useState(false);
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [quickInitialData, setQuickInitialData] = useState<any>(undefined);
  const [gliderFlowing, setGliderFlowing] = useState(false);
  const gliderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOpenAdd = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.amount) {
        setQuickInitialData({
          amount: detail.amount,
          merchant: Number(detail.amount) <= 25 ? 'Chai & Snacks' : '',
          category: Number(detail.amount) <= 25 ? 'Chai & Snacks' : '',
          type: 'debit',
        });
      } else {
        setQuickInitialData(undefined);
      }
      setIsAddExpenseOpen(true);
    };
    window.addEventListener('lumina_open_add_expense', handleOpenAdd);
    return () => window.removeEventListener('lumina_open_add_expense', handleOpenAdd);
  }, []);

  const handleCreateTransaction = async (data: any) => {
    try {
      await createTransaction(data);
      soundFX.playChaChing();
      toast.success('Transaction logged successfully');
      setIsAddExpenseOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to log transaction');
    }
  };

  // Dismiss More Sheet when Android back button / gesture is pressed
  useEffect(() => {
    if (!moreOpen) return;
    const handleBack = (e: Event) => {
      e.preventDefault();
      setMoreOpen(false);
    };
    window.addEventListener('lumina_modal_back_pressed', handleBack);
    return () => window.removeEventListener('lumina_modal_back_pressed', handleBack);
  }, [moreOpen]);

  // Normalize current path
  const cleanPath = pathname.replace(/^\/+/, '').replace(/\/+$/, '').replace(/(^|\/)index\.html$/, '');
  const normalizedPath = cleanPath ? `/${cleanPath}` : '/';
  
  // Check if a "more" page is active
  const isMorePageActive = MORE_TABS.some(t => normalizedPath.startsWith(t.path));
  
  // Compute active glider index (5 buttons):
  // 0: Home, 1: Expenses, 2: UPI (dynamic action), 3: Budget, 4: More
  let activeIndex = 0;
  if (normalizedPath === '/') {
    activeIndex = 0;
  } else if (normalizedPath.startsWith('/transactions')) {
    activeIndex = 1;
  } else if (normalizedPath.startsWith('/budget')) {
    activeIndex = 3;
  } else if (isMorePageActive) {
    activeIndex = 4;
  }

  const activeStyle = GLIDER_STYLES[activeIndex] || GLIDER_STYLES[0];

  const getIndexForPath = useCallback((path: string): number => {
    if (path === '/') return 0;
    if (path.startsWith('/transactions')) return 1;
    if (path.startsWith('/budget')) return 3;
    if (MORE_TABS.some(t => path.startsWith(t.path))) return 4;
    return activeIndex;
  }, [activeIndex]);

  const navigateWithFlow = useCallback((href: string, targetPath: string, viaSwipe: boolean = false) => {
    const toIndex = getIndexForPath(targetPath);
    const dir: -1 | 1 = toIndex >= activeIndex ? 1 : -1;

    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(
          'lumina_nav_transition',
          JSON.stringify({
            fromIndex: activeIndex,
            toIndex,
            dir,
            viaSwipe,
            ts: Date.now(),
          })
        );
      } catch {}
    }

    if (gliderRef.current) {
      setGliderFlowing(true);
      gliderRef.current.style.transition =
        'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.22s ease, box-shadow 0.22s ease';
      gliderRef.current.style.transform = `translateX(${toIndex * 100}%) scaleX(1.06)`;
    }

    if (viaSwipe && typeof document !== 'undefined') {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        mainEl.style.transition = 'transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease';
        mainEl.style.transform = `translate3d(${dir > 0 ? -18 : 18}px, 0, 0)`;
        mainEl.style.opacity = '0.78';
      }
      window.setTimeout(() => appNavigate(href), 95);
    } else {
      appNavigate(href);
    }
  }, [activeIndex, getIndexForPath]);

  // Animate navbar glider smoothly across route loads & slide incoming screen
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || !gliderRef.current) return;
    let parsed: { fromIndex?: number; toIndex?: number; dir?: number; viaSwipe?: boolean; ts?: number } | null = null;
    try {
      const raw = sessionStorage.getItem('lumina_nav_transition');
      if (raw) {
        parsed = JSON.parse(raw);
        sessionStorage.removeItem('lumina_nav_transition');
      }
    } catch {}

    const gliderEl = gliderRef.current;
    if (!parsed || !parsed.ts || Date.now() - parsed.ts > 2000 || parsed.fromIndex === undefined || parsed.fromIndex === activeIndex) {
      gliderEl.style.transform = `translateX(${activeIndex * 100}%)`;
      return;
    }

    const fromIdx = parsed.fromIndex;
    const dir = parsed.dir ?? (activeIndex >= fromIdx ? 1 : -1);

    // Position glider at previous tab on frame 0, then flow smoothly to active tab
    gliderEl.style.transition = 'none';
    gliderEl.style.transform = `translateX(${fromIdx * 100}%) scaleX(1.08)`;
    setGliderFlowing(true);

    if (parsed.viaSwipe) {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        const cls = dir > 0 ? 'nav-flow-enter-right' : 'nav-flow-enter-left';
        mainEl.classList.add(cls);
        window.setTimeout(() => mainEl.classList.remove(cls), 320);
      }
    }

    const rafId = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!gliderRef.current) return;
        gliderRef.current.style.transition =
          'transform 0.44s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.25s ease, box-shadow 0.25s ease';
        gliderRef.current.style.transform = `translateX(${activeIndex * 100}%) scaleX(1)`;
      });
    });

    const clearTimer = window.setTimeout(() => setGliderFlowing(false), 560);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(clearTimer);
    };
  }, [activeIndex]);

  const handleTabClick = (e: React.MouseEvent, href: string, path: string) => {
    e.preventDefault();
    if ((normalizedPath === '/' && path === '/') || (path !== '/' && normalizedPath === path)) {
      return;
    }
    navigateWithFlow(href, path, false);
  };

  // Horizontal swipe navigation between Home <-> Expenses <-> Budget
  useEffect(() => {
    const PRIMARY_TABS: Array<{ path: string; href: string; navIndex: number }> = [
      { path: '/', href: '/', navIndex: 0 },
      { path: '/transactions', href: '/transactions/', navIndex: 1 },
      { path: '/budget', href: '/budget/', navIndex: 3 },
    ];

    const currentIdx = PRIMARY_TABS.findIndex(t =>
      t.path === '/' ? normalizedPath === '/' : normalizedPath.startsWith(t.path)
    );
    if (currentIdx === -1) return;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let tracking = false;
    let draggingHorizontal = false;

    const hasHorizontalScrollAncestor = (el: HTMLElement | null): boolean => {
      let cur: HTMLElement | null = el;
      while (cur && cur !== document.body) {
        if (
          cur.hasAttribute('data-no-swipe') ||
          cur.classList.contains('overflow-x-auto') ||
          cur.classList.contains('overflow-x-scroll')
        ) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };

    const resetGlider = () => {
      if (!gliderRef.current) return;
      gliderRef.current.style.transition = 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1)';
      gliderRef.current.style.transform = `translateX(${activeIndex * 100}%) scaleX(1)`;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (moreOpen || isAddExpenseOpen || e.touches.length !== 1) {
        tracking = false;
        draggingHorizontal = false;
        return;
      }
      if (document.querySelector('[role="dialog"], .fixed.inset-0')) {
        tracking = false;
        draggingHorizontal = false;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('input, textarea, select, canvas, [data-no-swipe]')) {
        tracking = false;
        draggingHorizontal = false;
        return;
      }
      if (hasHorizontalScrollAncestor(target)) {
        tracking = false;
        draggingHorizontal = false;
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTime = Date.now();
      tracking = true;
      draggingHorizontal = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1 || !gliderRef.current) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (!draggingHorizontal) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
          tracking = false;
          return;
        }
        if (Math.abs(dx) >= 14 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          draggingHorizontal = true;
        } else {
          return;
        }
      }

      // Preview glider motion live toward adjacent primary tab while dragging
      const swipeEl = e.target as HTMLElement | null;
      if (dx < 0 && swipeEl?.closest?.('[data-inner-swipe-left="true"]')) return;
      if (dx > 0 && swipeEl?.closest?.('[data-inner-swipe-right="true"]')) return;

      const goingNext = dx < 0 && currentIdx < PRIMARY_TABS.length - 1;
      const goingPrev = dx > 0 && currentIdx > 0;
      if (!goingNext && !goingPrev) return;

      const targetTab = goingNext ? PRIMARY_TABS[currentIdx + 1] : PRIMARY_TABS[currentIdx - 1];
      const progress = Math.min(Math.abs(dx) / 140, 0.9);
      const previewIdx = activeIndex + (targetTab.navIndex - activeIndex) * progress;
      const stretch = 1 + Math.sin(progress * Math.PI) * 0.14;

      gliderRef.current.style.transition = 'none';
      gliderRef.current.style.transform = `translateX(${previewIdx * 100}%) scaleX(${stretch.toFixed(3)})`;
    };

    const onTouchEnd = (e: TouchEvent) => {
      const wasDragging = draggingHorizontal;
      draggingHorizontal = false;
      if (!tracking || e.changedTouches.length !== 1) {
        if (wasDragging) resetGlider();
        return;
      }
      tracking = false;

      const endX = e.changedTouches[0].clientX;
      const endY = e.changedTouches[0].clientY;
      const dx = endX - startX;
      const dy = endY - startY;
      const dt = Date.now() - startTime;

      if (dt > 650 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) {
        if (wasDragging) resetGlider();
        return;
      }

      if (Date.now() - ((window as any).__luminaInnerSwipeHandledAt || 0) < 120) {
        if (wasDragging) resetGlider();
        return;
      }

      if (dx < 0 && currentIdx < PRIMARY_TABS.length - 1) {
        const nextTab = PRIMARY_TABS[currentIdx + 1];
        navigateWithFlow(nextTab.href, nextTab.path, true);
      } else if (dx > 0 && currentIdx > 0) {
        const prevTab = PRIMARY_TABS[currentIdx - 1];
        navigateWithFlow(prevTab.href, prevTab.path, true);
      } else if (wasDragging) {
        resetGlider();
      }
    };

    const onTouchCancel = () => {
      if (draggingHorizontal) resetGlider();
      tracking = false;
      draggingHorizontal = false;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [normalizedPath, activeIndex, moreOpen, isAddExpenseOpen, navigateWithFlow]);



  return (
    <>
      {/* More Sheet Overlay */}
      <AnimatePresence>
        {moreOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 z-[90]"
              onClick={() => setMoreOpen(false)}
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="fixed bottom-0 left-0 right-0 z-[95] px-4 pb-8"
              style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom, 1rem))' }}
            >
              <div className="mx-auto max-w-md bg-[#111114] rounded-3xl border border-white/[0.08] p-5 shadow-2xl">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-base font-display font-bold text-white">More</h3>
                  <button 
                    onClick={() => setMoreOpen(false)}
                    className="p-2 bg-white/5 rounded-full hover:bg-white/10 transition-colors"
                  >
                    <X className="w-4 h-4 text-white/60" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {MORE_TABS.map((item) => {
                    const Icon = item.icon;
                    const isActive = normalizedPath.startsWith(item.path);
                    return (
                      <a
                        key={item.name}
                        href={item.href}
                        onClick={(e) => {
                          setMoreOpen(false);
                          handleTabClick(e, item.href, item.path);
                        }}
                        className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-colors active:scale-95 cursor-pointer ${
                          isActive 
                            ? 'bg-[#1D1D22] border-white/15' 
                            : 'bg-[#18181C] border-white/[0.06] hover:bg-[#1D1D22]'
                        }`}
                      >
                        <div 
                          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${item.color}20` }}
                        >
                          <Icon className="w-4 h-4" style={{ color: item.color }} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{item.name}</p>
                          <p className="text-[10px] text-white/40 truncate">{item.desc}</p>
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 5-Button Bottom Navigation Bar (Centered Add Expense Quick-Log) */}
      <nav 
        className="fixed bottom-0 left-0 right-0 z-50 px-3 sm:px-4 pointer-events-none flex justify-center pb-1.5 safe-pb"
      >
        <div className="glass-radio-group w-full max-w-md relative pointer-events-auto">
          {/* Button 1: Home */}
          <a 
            href="/"
            onClick={(e) => handleTabClick(e, '/', '/')}
            className="flex-1 flex flex-col items-center justify-center text-[10px] p-2 cursor-pointer font-semibold tracking-wide relative z-10 h-16 transition-all duration-300 select-none touch-manipulation"
            style={{ 
              color: activeIndex === 0 ? '#fff' : 'var(--text)', 
              transform: activeIndex === 0 ? 'translateY(-2px)' : 'none' 
            }}
          >
            <LayoutDashboard className="w-5 h-5 mb-1" strokeWidth={activeIndex === 0 ? 2.5 : 2} />
            <span>Home</span>
          </a>

          {/* Button 2: Expenses */}
          <a 
            href="/transactions/"
            onClick={(e) => handleTabClick(e, '/transactions/', '/transactions')}
            className="flex-1 flex flex-col items-center justify-center text-[10px] p-2 cursor-pointer font-semibold tracking-wide relative z-10 h-16 transition-all duration-300 select-none touch-manipulation"
            style={{ 
              color: activeIndex === 1 ? '#fff' : 'var(--text)', 
              transform: activeIndex === 1 ? 'translateY(-2px)' : 'none' 
            }}
          >
            <Receipt className="w-5 h-5 mb-1" strokeWidth={activeIndex === 1 ? 2.5 : 2} />
            <span>Expenses</span>
          </a>

          {/* Button 3: Add Expense (Central Action Button) */}
          <button
            type="button"
            onClick={() => {
              setQuickInitialData(undefined);
              setIsAddExpenseOpen(true);
            }}
            className="flex-1 flex flex-col items-center justify-center text-[10px] p-1.5 cursor-pointer font-bold tracking-wide relative z-10 h-16 transition-transform select-none touch-manipulation text-zinc-200 hover:text-white active:scale-95"
            title="Add Expense"
          >
            <div className="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-950 flex items-center justify-center mb-0.5">
              <Plus className="w-4 h-4" strokeWidth={2.75} />
            </div>
            <span className="text-[10px] font-bold text-zinc-200">Add</span>
          </button>

          {/* Button 4: Budget */}
          <a 
            href="/budget/"
            onClick={(e) => handleTabClick(e, '/budget/', '/budget')}
            className="flex-1 flex flex-col items-center justify-center text-[10px] p-2 cursor-pointer font-semibold tracking-wide relative z-10 h-16 transition-all duration-300 select-none touch-manipulation"
            style={{ 
              color: activeIndex === 3 ? '#fff' : 'var(--text)', 
              transform: activeIndex === 3 ? 'translateY(-2px)' : 'none' 
            }}
          >
            <PieChart className="w-5 h-5 mb-1" strokeWidth={activeIndex === 3 ? 2.5 : 2} />
            <span>Budget</span>
          </a>

          {/* Button 5: More */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex-1 flex flex-col items-center justify-center text-[10px] p-2 cursor-pointer font-semibold tracking-wide relative z-10 h-16 transition-all duration-300 select-none touch-manipulation"
            style={{ 
              color: activeIndex === 4 ? '#fff' : 'var(--text)', 
              transform: activeIndex === 4 ? 'translateY(-2px)' : 'none' 
            }}
          >
            <MoreHorizontal className="w-5 h-5 mb-1" strokeWidth={activeIndex === 4 ? 2.5 : 2} />
            <span>More</span>
          </button>

          {/* Animated Glider Indicator */}
          <div 
            ref={gliderRef}
            className={`glass-glider pointer-events-none ${gliderFlowing ? 'glass-glider-flowing' : ''}`}
            style={{
              transform: `translateX(${activeIndex * 100}%)`,
              backgroundColor: activeStyle.bg,
            }}
          />
        </div>
      </nav>

      {/* Global Add Expense Modal */}
      {isAddExpenseOpen && (
        <ManualEntryForm
          isOpen={isAddExpenseOpen}
          initialData={quickInitialData}
          onClose={() => {
            setIsAddExpenseOpen(false);
            setQuickInitialData(undefined);
          }}
          onSubmit={handleCreateTransaction}
        />
      )}
    </>
  );
}
