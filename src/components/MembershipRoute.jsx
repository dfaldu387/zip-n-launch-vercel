import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/supabaseClient';
import { Loader2 } from 'lucide-react';
import { getShowAccess } from '@/lib/showAccess';
import { sectionKeyForPath, sectionAllowed } from '@/lib/showSections';
import SectionNoAccess from '@/components/show/SectionNoAccess';

const MembershipRoute = ({ children, requiredPermission }) => {
    const { user, loading, isSubscribed, isAdmin, hasPermission, openAuthModal, isAuthModalOpen } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const modalWasOpened = useRef(false);
    // Most horse-show-manager routes that take a specific show use :showId in
    // the path. Contract Management is the one exception — it carries the
    // show as a ?showId= query param instead (its path param is the
    // contract's own id) — so fall back to that when the path param is absent.
    const { showId: showIdParam } = useParams();
    const [searchParams] = useSearchParams();
    const showId = showIdParam || searchParams.get('showId');

    // A person granted Full/Section Admin on a show (Manage Access) shouldn't
    // need a paid membership just to do that job — only to own their own
    // shows. Checked against the `admins` column on that one project row,
    // which RLS already opens to its owner OR anyone listed as an admin.
    const [showAccessChecked, setShowAccessChecked] = useState(!showId);
    const [hasShowAccess, setHasShowAccess] = useState(false);
    // What this person is to the show: a Section Admin may open only the sections they were given.
    const [showRole, setShowRole] = useState({ role: 'none', sections: [] });

    useEffect(() => {
        if (!loading && !user) {
            openAuthModal('signin');
            modalWasOpened.current = true;
        }
    }, [loading, user, openAuthModal]);

    useEffect(() => {
        if (modalWasOpened.current && !isAuthModalOpen && !user && !loading) {
            modalWasOpened.current = false;
            navigate('/', { replace: true });
        }
    }, [isAuthModalOpen, user, loading, navigate]);

    useEffect(() => {
        // Subscribers are checked too: being a member must not open every section of someone else's show.
        if (!showId || !user || isAdmin) {
            setShowAccessChecked(true);
            return;
        }
        let cancelled = false;
        setShowAccessChecked(false);
        supabase
            .from('projects')
            .select('user_id, admins')
            .eq('id', showId)
            .maybeSingle()
            .then(({ data }) => {
                if (cancelled) return;
                const access = getShowAccess(data, user);
                setShowRole({ role: access.role, sections: access.sections });
                setHasShowAccess(access.role !== 'none');
                setShowAccessChecked(true);
            });
        return () => { cancelled = true; };
        // Depend on the user's ID, not the user object: Supabase hands back a NEW user
        // object on every token refresh / tab refocus. With the object here, each one
        // re-ran this check, flipped showAccessChecked to false and replaced the whole
        // page with a spinner — closing every open barn and losing unsaved work.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showId, user?.id, isAdmin]);

    if (loading) {
        return (
            <div className="flex h-screen w-full items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    if (!user) {
        return (
            <div className="flex h-screen w-full items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    if (!isAdmin && !showAccessChecked) {
        return (
            <div className="flex h-screen w-full items-center justify-center bg-background">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    // Site admins and show-level admins (owner or Manage Access grant) bypass
    // the paid-membership check.
    if (!isAdmin && !isSubscribed && !hasShowAccess) {
        return <Navigate to="/membership" state={{ from: location }} replace />;
    }

    // A Section Admin opens only their sections, also when they type the address.
    if (!isAdmin && showId && showRole.role === 'section_admin'
        && !sectionAllowed(sectionKeyForPath(location.pathname), showRole.sections)) {
        return <SectionNoAccess showId={showId} />;
    }

    if (requiredPermission && !hasPermission(requiredPermission)) {
        return <Navigate to="/not-authorized" state={{ from: location }} replace />;
    }

    return children;
};

export default MembershipRoute;
