import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';

// Shown to a Section Admin who opens a section they were not given (for example by typing its address).
const SectionNoAccess = ({ showId }) => {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="container mx-auto px-4 py-16 max-w-xl text-center">
        <Lock className="h-10 w-10 text-muted-foreground mx-auto mb-4" />
        <h1 className="text-xl font-bold mb-2">You don't have access to this section</h1>
        <p className="text-sm text-muted-foreground mb-6">
          You are an admin for other sections of this show. Ask the show owner or an admin to add this section in Manage Access.
        </p>
        <Button variant="outline" onClick={() => navigate(showId ? `/horse-show-manager/show/${showId}` : '/horse-show-manager')}>
          Back to the show
        </Button>
      </main>
    </div>
  );
};

export default SectionNoAccess;
