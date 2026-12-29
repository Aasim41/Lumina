'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gift, Plus, ExternalLink, X, Image as ImageIcon, CheckCircle2, Heart, ArrowLeft } from 'lucide-react';
import { AuthGuard } from '@/components/AuthGuard';
import { BottomNav } from '@/components/BottomNav';
import { getWishlist, createWishlistItem, markWishlistPurchased, deleteWishlistItem } from '@/lib/api';
import { formatCurrency, appBack } from '@/lib/utils';
import { usePageEntrance } from '@/hooks/usePageEntrance';
import { CardListSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import toast from 'react-hot-toast';

export default function WishlistPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  usePageEntrance(pageRef, { enabled: !loading });
  
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [priority, setPriority] = useState('medium');
  const [imageUrl, setImageUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const fetchWishlist = async () => {
    try {
      const data = await getWishlist();
      setItems(data);
    } catch (e) {
      toast.error('Failed to load wishlist');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWishlist();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !price) return;
    setIsSubmitting(true);
    try {
      await createWishlistItem({ 
        name, 
        price: parseFloat(price), 
        priority, 
        image_url: imageUrl, 
        link_url: linkUrl 
      });
      toast.success('Added to Dream Board!');
      setIsModalOpen(false);
      setName(''); setPrice(''); setPriority('medium'); setImageUrl(''); setLinkUrl('');
      fetchWishlist();
    } catch (e) {
      toast.error('Failed to add item');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePurchase = async (id: string) => {
    const previous = items;
    setItems(previous.map(it => (it.id === id ? { ...it, is_purchased: 'true' } : it)));
    try {
      await markWishlistPurchased(id);
      toast.success('Congratulations on your purchase!', { icon: '🎉' });
    } catch (e) {
      setItems(previous);
      toast.error('Failed to mark as purchased');
    }
  };

  const handleDelete = async (id: string) => {
    const previous = items;
    setItems(previous.filter(it => it.id !== id));
    try {
      await deleteWishlistItem(id);
      toast.success('Item removed');
    } catch (e) {
      setItems(previous);
      toast.error('Failed to delete item');
    }
  };

  return (
    <AuthGuard>
      <div ref={pageRef} className="min-h-screen bg-[#0B080E] pb-24 text-white font-sans">
        <header className="gsap-header px-6 pb-6 pt-14 safe-pt bg-[#0B080E] border-b border-white/[0.06] sticky top-0 z-10">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-3">
              <button
                onClick={() => appBack('/')}
                className="p-2 rounded-xl bg-[#111114] border border-white/[0.08] text-white transition-colors active:scale-95 cursor-pointer"
                title="Go Back"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-3xl font-display font-bold flex items-center gap-2">Dream Board <Heart className="w-6 h-6 text-pink-500 fill-pink-500" /></h1>
                <p className="text-sm text-text-secondary mt-1">Goals fueled by your Secret Vault</p>
              </div>
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="p-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-white rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="px-4 pt-4">
          {loading ? (
            <CardListSkeleton count={3} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Gift className="w-7 h-7 text-pink-400" />}
              title="Your wishlist is empty"
              description="Add something you're saving up to buy using your Secret Vault."
              actionLabel="Add Item"
              onAction={() => setIsModalOpen(true)}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
              {items.map((item) => {
                return (
                  <div
                    key={item.id}
                    className={`gsap-stagger rounded-2xl overflow-hidden border relative group transition-colors ${
                      item.is_purchased === 'true' 
                        ? 'bg-[#111114]/60 border-white/[0.05] opacity-60' 
                        : 'bg-[#111114] border-white/[0.08]'
                    }`}
                  >
                    {/* Image Header */}
                    <div className="h-36 w-full bg-[#000000] relative">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover opacity-85"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[#18181C]">
                          <ImageIcon className="w-10 h-10 text-slate-600" />
                        </div>
                      )}
                      
                      {/* Priority Badge */}
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#000000]/80 border border-white/10 text-white">
                        {item.priority} Priority
                      </div>
                      
                      {/* Delete Button */}
                      <button onClick={() => handleDelete(item.id)} className="absolute top-3 right-3 p-1.5 bg-rose-500/80 rounded-full text-white cursor-pointer">
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-5">
                      <div className="flex justify-between items-start mb-2">
                        <h3 className="font-bold text-lg leading-tight line-clamp-2 pr-2">{item.name}</h3>
                        {item.link_url && (
                          <a href={item.link_url} target="_blank" rel="noopener noreferrer" className="p-1.5 bg-white/5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 shrink-0">
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                      </div>
                      <p className="font-bold text-2xl text-zinc-100 tabular-nums mb-4">
                        {formatCurrency(item.price)}
                      </p>

                      {item.is_purchased === 'true' ? (
                        <div className="flex items-center justify-center gap-2 bg-green-500/10 text-green-400 font-bold py-3 rounded-xl border border-green-500/20">
                          <CheckCircle2 className="w-5 h-5" /> Acquired!
                        </div>
                      ) : (
                        <button 
                          onClick={() => handlePurchase(item.id)}
                          className="btn-12 w-full py-3 text-xs"
                        >
                          <span>Mark as Purchased</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <BottomNav />

      {/* Add Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[999] flex items-end justify-center">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsModalOpen(false)} className="absolute inset-0 bg-black/80 " />
            <motion.div 
              initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 100 }}
              className="w-full bg-[#1f2937] p-6 rounded-t-3xl shadow-2xl relative z-10 max-h-[85vh] flex flex-col"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold flex items-center gap-2">Add to Dream Board <Gift className="w-5 h-5 text-pink-500" /></h2>
                <button onClick={() => setIsModalOpen(false)} className="p-2 bg-white/5 rounded-full"><X className="w-5 h-5" /></button>
              </div>
              
              <form onSubmit={handleSubmit} className="overflow-y-auto pb-6 space-y-4">
                <div>
                  <label className="text-xs text-text-secondary uppercase font-bold tracking-wider mb-1 block">Item Name</label>
                  <input type="text" required value={name} onChange={e => setName(e.target.value)} placeholder="MacBook Pro, PS5, etc." className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-pink-500" />
                </div>
                
                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-xs text-text-secondary uppercase font-bold tracking-wider mb-1 block">Price</label>
                    <input type="number" required value={price} onChange={e => setPrice(e.target.value)} placeholder="0.00" className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-pink-500" />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-text-secondary uppercase font-bold tracking-wider mb-1 block">Priority</label>
                    <select value={priority} onChange={e => setPriority(e.target.value)} className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-pink-500 appearance-none">
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs text-text-secondary uppercase font-bold tracking-wider mb-1 block">Image URL (Optional)</label>
                  <input type="url" value={imageUrl} onChange={e => setImageUrl(e.target.value)} placeholder="https://example.com/image.png" className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-pink-500 text-sm" />
                </div>

                <div>
                  <label className="text-xs text-text-secondary uppercase font-bold tracking-wider mb-1 block">Product Link (Optional)</label>
                  <input type="url" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://amazon.com/..." className="w-full bg-black/20 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-pink-500 text-sm" />
                </div>

                {imageUrl && (
                  <div className="h-32 w-full rounded-xl overflow-hidden border border-white/10">
                    <img
                      src={imageUrl}
                      alt="Preview"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                    />
                  </div>
                )}

                <button type="submit" disabled={isSubmitting} className="btn-12 w-full py-3.5 text-sm mt-4">
                  <span>{isSubmitting ? 'Saving...' : 'Add to Board'}</span>
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </AuthGuard>
  );
}
