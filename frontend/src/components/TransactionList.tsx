'use client';

import { useState, useMemo, useEffect } from 'react';
import { formatCurrency, formatDate, getCategoryColor, CATEGORY_COLORS, appNavigate } from '@/lib/utils';
import {
  Edit2, Trash2, X, Utensils, Film, ShoppingBag, Car, Zap, Home,
  HeartPulse, PiggyBank, CircleEllipsis, ArrowDownLeft, ArrowUpRight,
  Search, Users, Filter, SlidersHorizontal, ArrowUpDown, Coffee
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Spinner } from './ui/Spinner';
import { motion, AnimatePresence } from 'framer-motion';
import { useHorizontalSwipe } from '@/hooks/useHorizontalSwipe';
import { soundFX } from '@/lib/soundFx';

const PAGE_SIZE = 60;
const TYPE_TAB_ORDER: Array<'all' | 'debit' | 'credit'> = ['all', 'debit', 'credit'];

interface Transaction {
  id: string;
  date: string;
  merchant_clean: string;
  merchant_raw?: string;
  amount: number;
  category: string;
  type?: 'debit' | 'credit';
  source?: string;
}

const CategoryIcon = ({ category, className, isCredit }: { category: string; className?: string; isCredit?: boolean }) => {
  if (isCredit) {
    return <ArrowDownLeft className={cn('text-emerald-400', className)} />;
  }
  switch (category) {
    case 'Chai & Snacks': return <Coffee className={className} />;
    case 'Food & Dining': return <Utensils className={className} />;
    case 'Entertainment': return <Film className={className} />;
    case 'Shopping': return <ShoppingBag className={className} />;
    case 'Transport': return <Car className={className} />;
    case 'Utilities': return <Zap className={className} />;
    case 'Housing': return <Home className={className} />;
    case 'Health & Fitness': return <HeartPulse className={className} />;
    case 'Savings': return <PiggyBank className={className} />;
    default: return <CircleEllipsis className={className} />;
  }
};

interface TransactionListProps {
  transactions: Transaction[];
  onUpdate: (id: string, category: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  loading?: boolean;
}

const ALL_CATEGORIES = [
  'All',
  'Chai & Snacks',
  'Food & Dining',
  'Shopping',
  'Transport',
  'Entertainment',
  'Utilities',
  'Housing',
  'Health & Fitness',
  'Savings',
];

const QUICK_TAGS = ['#work', '#trip', '#reimbursable', '#personal', '#food', '#shopping', '#bills'];

export function TransactionList({ transactions, onUpdate, onDelete, loading }: TransactionListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'debit' | 'credit'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [sortBy, setSortBy] = useState<'latest' | 'highest' | 'lowest'>('latest');
  const [dateRange, setDateRange] = useState<'all' | 'this_week' | 'this_month' | 'last_90_days'>('all');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [typeDir, setTypeDir] = useState<1 | -1>(1);

  const switchFilterType = (next: 'all' | 'debit' | 'credit') => {
    if (next === filterType) return;
    setTypeDir(TYPE_TAB_ORDER.indexOf(next) > TYPE_TAB_ORDER.indexOf(filterType) ? 1 : -1);
    setFilterType(next);
    soundFX.playTap();
  };

  const innerListSwipe = useHorizontalSwipe({
    stopPropagationOnTrigger: false,
    onSwipeLeft: () => {
      const idx = TYPE_TAB_ORDER.indexOf(filterType);
      if (idx < TYPE_TAB_ORDER.length - 1) {
        if (typeof window !== 'undefined') {
          (window as any).__luminaInnerSwipeHandledAt = Date.now();
        }
        switchFilterType(TYPE_TAB_ORDER[idx + 1]);
      }
    },
    onSwipeRight: () => {
      const idx = TYPE_TAB_ORDER.indexOf(filterType);
      if (idx > 0) {
        if (typeof window !== 'undefined') {
          (window as any).__luminaInnerSwipeHandledAt = Date.now();
        }
        switchFilterType(TYPE_TAB_ORDER[idx - 1]);
      }
    },
  });

  const isTxnCredit = (t: Transaction) => t.type === 'credit' || ['Income', 'Salary', 'Refund'].includes(t.category);

  // Filtered & Sorted transactions
  const filtered = useMemo(() => {
    let result = transactions.filter(t => {
      // 1. Type filter
      if (filterType === 'credit' && !isTxnCredit(t)) return false;
      if (filterType === 'debit' && isTxnCredit(t)) return false;

      // 2. Category filter
      if (selectedCategory !== 'All' && t.category !== selectedCategory) return false;

      // 3. Date range filter
      if (dateRange !== 'all') {
        const txDate = new Date(t.date || 0);
        const now = new Date();
        if (dateRange === 'this_week') {
          const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          if (txDate < weekAgo) return false;
        } else if (dateRange === 'this_month') {
          const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
          if (txDate < firstOfMonth) return false;
        } else if (dateRange === 'last_90_days') {
          const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
          if (txDate < ninetyDaysAgo) return false;
        }
      }

      // 4. Amount range filter
      const minVal = parseFloat(minAmount);
      const maxVal = parseFloat(maxAmount);
      if (!isNaN(minVal) && t.amount < minVal) return false;
      if (!isNaN(maxVal) && t.amount > maxVal) return false;

      // 5. Multi-tag filter
      if (selectedTag) {
        const cleanTag = selectedTag.replace('#', '').toLowerCase();
        const mClean = (t.merchant_clean || '').toLowerCase();
        const mRaw = (t.merchant_raw || '').toLowerCase();
        const cat = (t.category || '').toLowerCase();
        if (!mClean.includes(cleanTag) && !mRaw.includes(cleanTag) && !cat.includes(cleanTag)) {
          return false;
        }
      }

      // 6. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const mClean = (t.merchant_clean || '').toLowerCase();
        const mRaw = (t.merchant_raw || '').toLowerCase();
        const cat = (t.category || '').toLowerCase();
        const amt = String(t.amount);
        if (!mClean.includes(q) && !mRaw.includes(q) && !cat.includes(q) && !amt.includes(q)) {
          return false;
        }
      }

      return true;
    });

    // Sort
    if (sortBy === 'highest') {
      result = [...result].sort((a, b) => b.amount - a.amount);
    } else if (sortBy === 'lowest') {
      result = [...result].sort((a, b) => a.amount - b.amount);
    } else {
      result = [...result].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }

    return result;
  }, [transactions, filterType, selectedCategory, searchQuery, sortBy, dateRange, minAmount, maxAmount, selectedTag]);

  // Reset visible window when filters change
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [filterType, selectedCategory, searchQuery, sortBy, dateRange, minAmount, maxAmount, selectedTag]);

  // Aggregate stats of filtered results
  const stats = useMemo(() => {
    let totalOutflow = 0;
    let totalInflow = 0;
    for (const t of filtered) {
      if (isTxnCredit(t)) {
        totalInflow += t.amount;
      } else {
        totalOutflow += t.amount;
      }
    }
    return { totalOutflow, totalInflow, count: filtered.length };
  }, [filtered]);

  const visibleTransactions = useMemo(
    () => (filtered.length > visibleLimit ? filtered.slice(0, visibleLimit) : filtered),
    [filtered, visibleLimit]
  );

  // Group visible transactions by date
  const grouped = useMemo(() => {
    const acc: Record<string, Transaction[]> = {};
    for (const txn of visibleTransactions) {
      const dateStr = formatDate(txn.date);
      if (!acc[dateStr]) acc[dateStr] = [];
      acc[dateStr].push(txn);
    }
    return acc;
  }, [visibleTransactions]);

  if (loading) {
    return (
      <div className="flex justify-center p-8">
        <Spinner className="w-8 h-8 text-primary" />
      </div>
    );
  }

  const handleCategoryChange = async (id: string, newCategory: string) => {
    setUpdatingId(id);
    try {
      await onUpdate(id, newCategory);
    } finally {
      setUpdatingId(null);
      setEditingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('Are you sure you want to delete this transaction?')) {
      setUpdatingId(id);
      try {
        await onDelete(id);
      } finally {
        setUpdatingId(null);
      }
    }
  };

  const handleSplitClick = (txn: Transaction) => {
    const merchant = encodeURIComponent(txn.merchant_clean || 'Expense');
    const amount = encodeURIComponent(txn.amount);
    appNavigate(`/splits?merchant=${merchant}&amount=${amount}`);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
    setFilterType('all');
    setSortBy('latest');
    setDateRange('all');
    setMinAmount('');
    setMaxAmount('');
    setSelectedTag(null);
  };

  const activeAdvancedFilterCount = (dateRange !== 'all' ? 1 : 0) + (minAmount || maxAmount ? 1 : 0) + (selectedTag ? 1 : 0);
  const isAnyFilterActive = searchQuery || selectedCategory !== 'All' || filterType !== 'all' || sortBy !== 'latest' || activeAdvancedFilterCount > 0;

  return (
    <div className="space-y-3 pb-20 select-none">
      {/* Search Input Bar */}
      <div className="relative mb-3">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40" />
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search by store, category, amount..."
          className="w-full bg-white/5 border border-white/10 rounded-2xl pl-10 pr-9 py-2.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-white/30 focus:ring-1 focus:ring-white/20 transition-all"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Filter Tabs & Advanced Controls */}
      <div className="flex items-center justify-between gap-2 mb-2">
        {/* Type Filter Pills with Flowing Glider: All / Expense / Income */}
        <div className="relative flex p-0.5 bg-white/5 border border-white/10 rounded-xl">
          {[
            { id: 'all' as const, label: 'All', activeClass: 'text-white', pillClass: 'bg-white/15 border border-white/20' },
            { id: 'debit' as const, label: 'Expense', activeClass: 'text-rose-300', pillClass: 'bg-rose-500/20 border border-rose-500/35' },
            { id: 'credit' as const, label: 'Income', activeClass: 'text-emerald-300', pillClass: 'bg-emerald-500/20 border border-emerald-500/35' },
          ].map(tab => {
            const active = filterType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchFilterType(tab.id)}
                className={`relative z-10 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                  active ? tab.activeClass : 'text-white/50 hover:text-white'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="tx-type-glider"
                    transition={{ type: 'spring', stiffness: 430, damping: 32 }}
                    className={`absolute inset-0 rounded-lg -z-10 ${tab.pillClass}`}
                  />
                )}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Advanced Filter Toggle Button */}
          <button
            type="button"
            onClick={() => setIsFilterDrawerOpen(!isFilterDrawerOpen)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              isFilterDrawerOpen || activeAdvancedFilterCount > 0
                ? 'bg-white/15 border-white/30 text-white shadow-sm'
                : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
            {activeAdvancedFilterCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-white text-black font-black text-[9px] flex items-center justify-center">
                {activeAdvancedFilterCount}
              </span>
            )}
          </button>

          {/* Sort Dropdown */}
          <div className="relative shrink-0">
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              className="bg-[#111114] border border-white/[0.08] rounded-xl text-[11px] font-medium py-1.5 px-2.5 text-slate-200 focus:outline-none focus:border-white/30 cursor-pointer appearance-none pr-6"
            >
              <option value="latest" className="bg-[#111114]">Latest</option>
              <option value="highest" className="bg-[#111114]">Highest</option>
              <option value="lowest" className="bg-[#111114]">Lowest</option>
            </select>
            <ArrowUpDown className="w-3 h-3 text-white/40 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Advanced Filter Drawer */}
      <AnimatePresence>
        {isFilterDrawerOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3.5 bg-white/5 border border-white/10 rounded-2xl space-y-3 mb-2 text-xs">
              {/* Date Range Selector */}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/50 block mb-1.5">Date Period</span>
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { id: 'all', label: 'All Time' },
                    { id: 'this_week', label: 'This Week' },
                    { id: 'this_month', label: 'This Month' },
                    { id: 'last_90_days', label: 'Last 90d' },
                  ].map(r => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setDateRange(r.id as any)}
                      className={`py-1 px-1.5 rounded-lg text-center font-medium text-[10px] transition-all cursor-pointer ${
                        dateRange === r.id
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 shadow-sm'
                          : 'bg-black/20 text-white/60 hover:text-white border border-white/5'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount Range Slider / Inputs */}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/50 block mb-1.5">Amount Range (₹)</span>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40 text-[10px]">₹</span>
                    <input
                      type="number"
                      placeholder="Min"
                      value={minAmount}
                      onChange={e => setMinAmount(e.target.value)}
                      className="w-full bg-black/20 border border-white/10 rounded-xl pl-6 pr-2 py-1 text-xs text-white placeholder-white/30 focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                  <span className="text-white/40 text-xs">to</span>
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40 text-[10px]">₹</span>
                    <input
                      type="number"
                      placeholder="Max"
                      value={maxAmount}
                      onChange={e => setMaxAmount(e.target.value)}
                      className="w-full bg-black/20 border border-white/10 rounded-xl pl-6 pr-2 py-1 text-xs text-white placeholder-white/30 focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                  {(minAmount || maxAmount) && (
                    <button
                      type="button"
                      onClick={() => { setMinAmount(''); setMaxAmount(''); }}
                      className="p-1.5 bg-white/10 rounded-xl text-white/60 hover:text-white"
                      title="Clear amount filter"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {/* Quick Amount Presets */}
                <div className="flex gap-1.5 mt-1.5">
                  {[
                    { label: '< ₹500', min: '', max: '500' },
                    { label: '₹500 - ₹2k', min: '500', max: '2000' },
                    { label: '₹2k - ₹10k', min: '2000', max: '10000' },
                    { label: '> ₹10k', min: '10000', max: '' },
                  ].map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => { setMinAmount(p.min); setMaxAmount(p.max); }}
                      className="text-[9px] px-2 py-0.5 rounded-full bg-white/5 hover:bg-white/15 text-white/60 hover:text-white border border-white/5 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tag Filters */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/50">Smart Tags</span>
                  {selectedTag && (
                    <button
                      type="button"
                      onClick={() => setSelectedTag(null)}
                      className="text-[10px] text-emerald-400 hover:text-emerald-300"
                    >
                      Clear tag
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TAGS.map(tag => {
                    const isSelected = selectedTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedTag(isSelected ? null : tag)}
                        className={`text-[10px] px-2.5 py-1 rounded-xl font-medium transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-purple-500/20 text-purple-300 border border-purple-500/50 shadow-sm'
                            : 'bg-black/20 text-white/60 hover:text-white border border-white/5 hover:bg-white/10'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Category Filter Pills (Horizontal Scroll) */}
      <div className="flex gap-1.5 overflow-x-auto pb-1.5 scrollbar-hide -mx-1 px-1">
        {ALL_CATEGORIES.map(cat => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-all border shrink-0 cursor-pointer ${
              selectedCategory === cat
                ? 'bg-white/15 text-white border-white/30 shadow-sm'
                : 'bg-white/5 text-white/60 border-white/5 hover:text-white hover:bg-white/10'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Filter Summary Stats Banner */}
      <div className="flex items-center justify-between text-[11px] text-text-secondary px-1 py-1">
        <span>
          Showing <strong className="text-white">{stats.count}</strong> transaction{stats.count !== 1 ? 's' : ''}
          {stats.totalOutflow > 0 && (
            <span className="text-white/80 ml-1.5 font-semibold">(Total: ₹{stats.totalOutflow.toLocaleString('en-IN')})</span>
          )}
        </span>

        {isAnyFilterActive && (
          <button
            onClick={clearFilters}
            className="text-zinc-300 hover:text-white font-semibold text-[11px] cursor-pointer"
          >
            Reset
          </button>
        )}
      </div>

      {/* Swipeable Transaction Groups (All <-> Expense <-> Income, passes edge swipes to Home/Budget) */}
      <div
        data-inner-swipe-left={filterType !== 'credit' ? 'true' : undefined}
        data-inner-swipe-right={filterType !== 'all' ? 'true' : undefined}
        onTouchStart={innerListSwipe.onTouchStart}
        onTouchEnd={innerListSwipe.onTouchEnd}
        className="space-y-3 min-h-[42vh]"
      >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={filterType}
          initial={{ opacity: 0.4, x: typeDir * 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0.4, x: typeDir * -20 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3"
        >
      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="text-center p-10 bg-[#111114] border border-white/[0.07] rounded-2xl mt-4">
          <p className="text-slate-400 text-sm mb-3">No expenses found.</p>
          {isAnyFilterActive && (
            <button
              onClick={clearFilters}
              className="btn-12 px-4 py-2 text-xs"
            >
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      ) : (
        Object.entries(grouped).map(([date, txns]: [string, any]) => (
          <div key={date}>
            <h4 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2 px-2 sticky top-0 bg-[#000000] py-1 z-10">
              {date}
            </h4>
            <ul
              className="bg-[#111114] border border-white/[0.07] rounded-2xl overflow-hidden divide-y divide-white/[0.05]"
            >
              {txns.map((txn: Transaction) => {
                const isCredit = isTxnCredit(txn);

                return (
                  <li
                    key={txn.id}
                    className="p-3.5 hover:bg-white/5 transition-colors relative group"
                  >
                    <div className="flex justify-between items-center gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Transaction Icon */}
                        <div
                          className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                            isCredit
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                              : 'bg-white/5 border-white/10 text-white/70'
                          }`}
                        >
                          {isCredit ? (
                            <ArrowDownLeft className="w-5 h-5 text-emerald-400" />
                          ) : (
                            <CategoryIcon category={txn.category} className="w-5 h-5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-xs text-white truncate">
                            {txn.merchant_clean}
                          </p>

                          {editingId === txn.id ? (
                            <div className="mt-1 flex items-center space-x-2">
                              <select
                                className="bg-[#18181C] border border-white/15 rounded-md text-[10px] p-1 text-white focus:outline-none focus:ring-1 focus:ring-emerald-400"
                                value={txn.category}
                                onChange={e => handleCategoryChange(txn.id, e.target.value)}
                                disabled={updatingId === txn.id}
                              >
                                {isCredit ? (
                                  <>
                                    <option value="Income">Income</option>
                                    <option value="Salary">Salary</option>
                                    <option value="Refund">Refund / Cashback</option>
                                    <option value="Miscellaneous">Miscellaneous</option>
                                  </>
                                ) : (
                                  Object.keys(CATEGORY_COLORS).map(cat => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))
                                )}
                              </select>
                              <button
                                onClick={() => setEditingId(null)}
                                className="p-1 text-text-secondary hover:text-white rounded"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 mt-0.5">
                              <div
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-medium cursor-pointer hover:opacity-80 transition-opacity gap-1 ${
                                  isCredit
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20'
                                    : ''
                                }`}
                                style={
                                  isCredit
                                    ? {}
                                    : {
                                        backgroundColor: `${getCategoryColor(txn.category)}20`,
                                        color: getCategoryColor(txn.category),
                                      }
                                }
                                onClick={() => setEditingId(txn.id)}
                              >
                                <span>{txn.category}</span>
                              </div>

                              {/* Split Bill Shortcut Button for Debits */}
                              {!isCredit && (
                                <button
                                  onClick={() => handleSplitClick(txn)}
                                  className="inline-flex items-center gap-1 text-[9px] text-purple-300/80 hover:text-purple-300 px-1.5 py-0.5 rounded-full bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/20 transition-colors"
                                  title="Split this bill with friends"
                                >
                                  <Users className="w-2.5 h-2.5" />
                                  <span>Split</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-end shrink-0 pl-2">
                        <span
                          className={`font-display font-bold text-sm ${
                            isCredit ? 'text-emerald-400' : 'text-white'
                          }`}
                        >
                          {isCredit ? `+${formatCurrency(txn.amount)}` : `-${formatCurrency(txn.amount)}`}
                        </span>

                        <div className="flex space-x-1.5 mt-1 opacity-80 md:opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => handleDelete(txn.id)}
                            className="p-1.5 text-white/40 hover:text-rose-400 active:text-rose-400 active:scale-95 rounded-lg transition-all min-w-[32px] min-h-[32px] flex items-center justify-center cursor-pointer"
                            disabled={updatingId === txn.id}
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {updatingId === txn.id && (
                      <div className="absolute inset-0 bg-background/50 flex items-center justify-center z-10 rounded-2xl">
                        <Spinner className="w-4 h-4 text-primary" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}

      {filtered.length > visibleTransactions.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit(prev => prev + PAGE_SIZE)}
            className="btn-12 px-5 py-2 text-xs"
          >
            <span>Show More ({filtered.length - visibleTransactions.length} remaining)</span>
          </button>
        </div>
      )}
        </motion.div>
      </AnimatePresence>
      </div>
    </div>
  );
}
