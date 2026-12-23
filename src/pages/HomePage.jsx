import React, { useState, useEffect } from 'react';
import { EventCard } from '@/components/events/EventCard';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Video, BookOpen, Calendar, ShieldCheck, Zap, ArrowRight, UploadCloud, Star, CheckCircle, FileText, ImageIcon, ClipboardList, Warehouse } from 'lucide-react';
import { format, isAfter, isBefore, startOfDay, endOfDay, isSameMonth, isSameYear } from 'date-fns';
import Navigation from '@/components/Navigation';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import Footer from '@/components/Footer';
import { supabase } from '@/lib/supabaseClient';
import { useMediaConfig } from '@/contexts/MediaConfigContext';
import { useSiteBranding } from '@/contexts/SiteBrandingContext';
import { useMarketingContent } from '@/contexts/MarketingContentContext';

const getComputedStatus = (event) => {
  if (!event.start_date || !event.end_date) return 'upcoming';
  const now = new Date();
  const start = startOfDay(new Date(event.start_date));
  const end = endOfDay(new Date(event.end_date));
  if (isBefore(now, start)) return 'upcoming';
  if (isAfter(now, end)) return 'completed';
  return 'ongoing';
};

const formatDateRange = (startStr, endStr) => {
  if (!startStr) return '';
  const start = new Date(startStr);
  const end = endStr ? new Date(endStr) : null;
  if (!end || startStr === endStr) return format(start, 'MMM d, yyyy');
  if (isSameMonth(start, end) && isSameYear(start, end)) {
    return `${format(start, 'MMM d')}-${format(end, 'd, yyyy')}`;
  }
  if (isSameYear(start, end)) {
    return `${format(start, 'MMM d')} - ${format(end, 'MMM d, yyyy')}`;
  }
  return `${format(start, 'MMM d, yyyy')} - ${format(end, 'MMM d, yyyy')}`;
};

const getAssociationLabel = (associations) => {
  if (!associations) return '';
  if (Array.isArray(associations)) return associations.join(', ');
  if (typeof associations === 'string') return associations;
  return '';
};


const HomePage = () => {
  const [liveShows, setLiveShows] = useState([]);
  const { toast } = useToast();
  const { config: mediaConfig } = useMediaConfig();
  const { branding } = useSiteBranding();
  const { content: marketingContent } = useMarketingContent();

  useEffect(() => {
    const fetchShows = async () => {
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('start_date', { ascending: true });

      if (error) {
        console.error('Failed to load events for home page:', error);
      }

      // Also include published shows & pattern books (same source as /events).
      //
      // This used to read the projects table directly, which handed a signed-out
      // visitor every show's full record — including each exhibitor's booking with
      // their name, email and phone — just to draw three cards. The RPC returns
      // only the card fields, and applies the published + has-dates filter itself.
      const { data: projData } = await supabase.rpc('list_public_events');
      const projEvents = (projData || []).map((p) => ({
        id: p.id,
        name: p.projectName || p.showName || 'Untitled',
        start_date: p.startDate,
        end_date: p.endDate,
        location: p.location || '',
        associations: p.associations || null,
        thumbnail_url: p.coverUrl || null,
        coverColor: p.coverColor || null,
        project: { status: p.status },
        pattern_book_id: p.id,
      }));

      // Merge with events-table rows, skipping any project already represented there.
      const eventIds = new Set((data || []).map((e) => e.id));
      const allEvents = [...(data || []), ...projEvents.filter((p) => !eventIds.has(p.id))];

      // Keep the full event objects (live/upcoming, top 3) so the shared EventCard can render them.
      const visible = allEvents
        .map((event) => ({ event, status: getComputedStatus(event) }))
        .filter(({ status }) => status === 'ongoing' || status === 'upcoming')
        .sort((a, b) => {
          if (a.status === b.status) return 0;
          return a.status === 'ongoing' ? -1 : 1;
        })
        .slice(0, 3)
        .map(({ event }) => event);

      setLiveShows(visible);
    };

    fetchShows();
  }, []);
  const handleWatchLive = show => {
    toast({
      title: `Redirecting to ${show.name}`,
      description: "🚧 Live stream feature is not yet implemented."
    });
  };
  const handleOpenBook = show => {
    toast({
      title: `Opening pattern book for ${show.name}`,
      description: "🚧 Live pattern book feature is not yet implemented."
    });
  };
  const backgroundImageUrl = branding?.background_url || mediaConfig.home_page?.url;
  
  const heroCards = [
    {
      icon: BookOpen,
      tag: 'For Management & Judges',
      title: 'Pattern Book Builder',
      text: 'Create, organize, and publish pattern books and official score sheets.',
      cta: 'Build Pattern Books',
      to: '/pattern-book-builder',
    },
    {
      icon: ClipboardList,
      tag: 'For Show Managers',
      title: 'Horse Show Management',
      text: 'Manage show schedules, live scoring, results, staffing, travel, and event financials.',
      cta: 'Manage Your Horse Show',
      to: '/horse-show-manager',
    },
    {
      icon: Warehouse,
      tag: 'For Stalling & Grounds',
      title: 'Stalling & Grounds Management',
      text: 'Manage stalling, RV reservations, supply sales, deliveries, and grounds operations.',
      cta: 'Manage Stalling & Grounds',
      to: '/horse-show-manager/housing-grounds-manager',
    },
    {
      icon: Star,
      tag: 'For Pattern Designers',
      title: 'Pattern Creator Program',
      text: 'Share your expertise, creativity, and ability to design patterns with shows across the industry.',
      cta: 'Share Your Patterns',
      to: '/contributor-portal',
    },
  ];

  return (
    <div className="bg-background min-h-screen">
      <Navigation />

      <main>
        {/* 1. HERO */}
        <section className="relative overflow-hidden bg-background">
          {backgroundImageUrl && (
            <>
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[380px] bg-cover bg-left"
                style={{ backgroundImage: `url(${backgroundImageUrl})` }}
              />
              {/* Fade the photo into the page so the text stays easy to read */}
              <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[380px] bg-gradient-to-r from-background/0 via-background/85 to-background" />
              <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[380px] bg-background/60 lg:hidden" />
              <div aria-hidden="true" className="absolute inset-x-0 top-[250px] h-[130px] bg-gradient-to-b from-transparent to-background" />
            </>
          )}

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 pb-12">
            <div className="lg:ml-[28%] text-center">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold italic text-foreground tracking-tight leading-tight">
                The{' '}
                <span className="relative inline-block">
                  All-in-One
                  <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true" className="absolute left-0 -bottom-2 w-full h-2 text-primary">
                    <path d="M2 9 Q100 -2 198 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                </span>{' '}
                Horse Show Management Platform
              </h1>
              <p className="mt-6 text-2xl sm:text-3xl font-extrabold italic text-primary">
                Simplify Your Operations. Elevate Your Horse Shows.
              </p>
              <p className="mt-5 max-w-2xl mx-auto text-base sm:text-lg text-foreground/80">
                Plan, run, and manage successful horse shows — from patterns and scoring to staff management,
                stalling, supply sales, financial tracking, and venue operations. Everything you need, all in one connected platform.
              </p>
            </div>

            <div className="mt-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-0">
              {heroCards.map((card, i) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.title}
                    className={`flex flex-col items-center text-center px-0 lg:px-6 ${i > 0 ? 'lg:border-l lg:border-border' : ''}`}
                  >
                    <div className="flex items-center justify-center gap-3 flex-wrap">
                      <Icon className="h-10 w-10 text-primary" strokeWidth={1.75} />
                      <span className="text-xs font-semibold text-primary border border-primary/40 rounded-full px-3 py-1 bg-background/80">
                        {card.tag}
                      </span>
                    </div>
                    <h2 className="mt-4 text-2xl font-extrabold text-foreground leading-tight">{card.title}</h2>
                    <p className="mt-3 text-sm sm:text-base text-foreground/80 flex-1">{card.text}</p>
                    <Button asChild size="lg" className="mt-6 w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90 whitespace-nowrap px-4 text-sm xl:text-base">
                      <Link to={card.to}>{card.cta} <ArrowRight className="ml-2 h-5 w-5" /></Link>
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="py-16 sm:py-24 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
                Live & Upcoming Shows
              </h2>
              <p className="mt-4 max-w-2xl mx-auto text-lg text-muted-foreground">
                Watch live events and access pattern books in real-time.
              </p>
            </div>
            {liveShows.length === 0 ? (
              <p className="text-center text-muted-foreground">No live or upcoming shows right now.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {liveShows.map((show) => <EventCard key={show.id} event={show} />)}
              </div>
            )}
            <div className="mt-10 text-center">
              <Button asChild size="lg" variant="outline" className="rounded-full">
                <Link to="/events">View all events <ArrowRight className="ml-2 h-5 w-5" /></Link>
              </Button>
            </div>
          </div>
        </section>

        <section className="pt-16 sm:pt-20 pb-12 sm:pb-14 px-4 sm:px-6 lg:px-8 bg-secondary/80">
          <div className="max-w-7xl mx-auto text-center">
            <h2 className="text-3xl font-extrabold text-foreground tracking-tight">
              Advertise with EquiPatterns
            </h2>
            <p className="mt-4 max-w-2xl mx-auto text-lg text-muted-foreground">
              Reach riders, trainers, and fans — in the arena and online.
            </p>
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((num) => {
                const ad = marketingContent.ads.find(a => a.slot === `ad_${num}` && a.is_active);
                if (!ad) {
                  return (
                    <div key={num} className="h-40 bg-muted/50 border border-dashed border-border rounded-lg flex items-center justify-center text-muted-foreground text-sm">
                      Ad Placement {num}
                    </div>
                  );
                }
                const card = (
                  <div className="rounded-lg overflow-hidden border border-border bg-background">
                    {ad.image_url ? (
                      <div className="h-40">
                        <img src={ad.image_url} alt={ad.title || `Ad ${num}`} className="w-full h-full object-cover" />
                      </div>
                    ) : (
                      <div className="h-40 flex flex-col items-center justify-center bg-muted/50 p-4 text-center">
                        <p className="font-semibold text-foreground">{ad.title}</p>
                      </div>
                    )}
                    {(ad.title || ad.description) && (
                      <div className="px-3 py-2 text-center">
                        {ad.title && <p className="font-semibold text-sm text-foreground">{ad.title}</p>}
                        {ad.description && <p className="text-xs text-muted-foreground mt-0.5">{ad.description}</p>}
                      </div>
                    )}
                  </div>
                );
                return (
                  <div key={num}>
                    {ad.link_url ? (
                      <a href={ad.link_url} target="_blank" rel="noopener noreferrer" className="block hover:shadow-lg transition-shadow duration-200">
                        {card}
                      </a>
                    ) : card}
                  </div>
                );
              })}
            </div>

            {/* VenCoHQ "Coming Soon" promo */}
            <a
              href="https://vencohq.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-10 block rounded-xl overflow-hidden border border-primary/30 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-900 text-white hover:shadow-xl transition-shadow duration-200"
            >
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-6 sm:px-10 py-8 text-center sm:text-left">
                <div>
                  <p className="text-xs font-semibold tracking-widest text-blue-300 uppercase">Coming Soon</p>
                  <p className="mt-1 text-2xl sm:text-3xl font-extrabold">
                    VenCo<span className="text-blue-400">HQ</span>
                    <span className="block sm:inline sm:ml-3 text-lg sm:text-xl font-semibold text-white/90">Your Venue. Connected.</span>
                  </p>
                  <p className="mt-1 text-sm text-white/80">The all-in-one venue management platform.</p>
                </div>
                <span className="inline-flex items-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground whitespace-nowrap">
                  Visit VenCoHQ <ArrowRight className="ml-2 h-4 w-4" />
                </span>
              </div>
            </a>

            {marketingContent.announcements.filter(a => a.is_active).length > 0 && (
              <div className="mt-8 space-y-3">
                {marketingContent.announcements.filter(a => a.is_active).map(ann => (
                  <div key={ann.id} className="bg-primary/10 border border-primary/20 rounded-lg p-4 text-center">
                    <p className="font-semibold text-foreground">{ann.title}</p>
                    {ann.description && <p className="text-sm text-muted-foreground mt-1">{ann.description}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
      
      <Footer />
    </div>
  );
};

export default HomePage;