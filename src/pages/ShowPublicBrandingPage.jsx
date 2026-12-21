import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Globe, Loader2 } from 'lucide-react';
import SectionAdminButton from '@/components/show/SectionAdminButton';
import Navigation from '@/components/Navigation';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import BookPublicPageSection from '@/components/pbb/BookPublicPageSection';

/**
 * Event & Public Branding Links, opened straight from the show page. It edits the same
 * saved record as Stalling & Grounds Manager and the Pattern Book's last step.
 */
const ShowPublicBrandingPage = () => {
  const { showId } = useParams();
  const navigate = useNavigate();
  const [show, setShow] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    supabase.from('projects').select('id, project_name, status').eq('id', showId).maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setShow(data || null);
        setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [showId]);

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Event &amp; Public Branding</title></Helmet>
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="mx-auto max-w-7xl px-4 py-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground hover:text-foreground" onClick={() => navigate(`/horse-show-manager/show/${showId}`)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to show
            </Button>
            <SectionAdminButton showId={showId} sectionKey="publicBranding" />
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Globe className="h-6 w-6 text-blue-600" />
            Event &amp; Public Branding Links
          </h1>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">
            What the public sees for this show. The same information appears in Stalling &amp; Grounds Manager and the Pattern Book.
          </p>
          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !show ? (
            <p className="py-10 text-center text-muted-foreground">Show not found.</p>
          ) : (
            <BookPublicPageSection
              standalone
              formData={{ linkedProjectId: show.id, showName: show.project_name, status: show.status }}
              setFormData={() => {}}
            />
          )}
        </main>
      </div>
    </>
  );
};

export default ShowPublicBrandingPage;
