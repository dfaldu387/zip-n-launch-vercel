import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';

// Shown instead of a scoring / results page to someone who is not the show's owner or an admin.
const NoResultsAccess = () => {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="container mx-auto px-4 py-16 max-w-xl text-center">
        <Lock className="h-10 w-10 text-muted-foreground mx-auto mb-4" />
        <h1 className="text-xl font-bold mb-2">Only the show owner and admins can post results</h1>
        <p className="text-sm text-muted-foreground mb-6">
          Ask the show owner to add you in Manage Access, as a Full Admin or as a Section Admin for Results Entry.
        </p>
        <Button variant="outline" onClick={() => navigate('/horse-show-manager')}>Back to Horse Show Manager</Button>
      </main>
    </div>
  );
};

export default NoResultsAccess;
