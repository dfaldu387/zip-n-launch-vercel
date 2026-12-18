// Show time zone (Robert 12-16): one time zone per show, saved at project_data.showTimeZone as an
// IANA name like "America/Los_Angeles". Emails, staff pages and the calendar show times in it, so a
// request made at 3:42 PM at the show reads 3:42 PM for everyone — not the viewer's own clock.

// The zones a US show most often needs, shown first in the picker.
export const COMMON_TIME_ZONES = [
    { id: 'America/Los_Angeles', label: 'Pacific Time (California, Washington)' },
    { id: 'America/Denver', label: 'Mountain Time (Colorado, Utah)' },
    { id: 'America/Phoenix', label: 'Arizona (no daylight saving)' },
    { id: 'America/Chicago', label: 'Central Time (Texas, Oklahoma)' },
    { id: 'America/New_York', label: 'Eastern Time (Florida, Kentucky)' },
    { id: 'America/Anchorage', label: 'Alaska' },
    { id: 'Pacific/Honolulu', label: 'Hawaii' },
];

export const isValidTimeZone = (tz) => {
    if (typeof tz !== 'string' || !tz.trim()) return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
};

export const browserTimeZone = () => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

// The saved show zone when it is valid, otherwise the browser's own (so nothing changes for a show
// that has not set one yet).
export const resolveShowTimeZone = (projectData) => {
    const saved = projectData?.showTimeZone;
    return isValidTimeZone(saved) ? saved : browserTimeZone();
};

// Every zone the browser knows, for the "More time zones" list.
export const allTimeZones = () => {
    try { return Intl.supportedValuesOf('timeZone'); } catch { return []; }
};

// "Mar 5, 3:42 PM PST" — the zone name is shown so the time is never ambiguous.
export const formatInZone = (iso, timeZone, { withZone = true } = {}) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
    return d.toLocaleString('en-US', {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        ...(withZone ? { timeZoneName: 'short' } : {}), timeZone: tz,
    });
};

// Plain name for a zone: "Pacific Time" for the common ones, otherwise the city ("Los Angeles").
export const zoneFriendlyName = (timeZone) => {
    const common = COMMON_TIME_ZONES.find(z => z.id === timeZone);
    if (common) return common.label.split(' (')[0];
    if (!isValidTimeZone(timeZone)) return '';
    return String(timeZone).split('/').pop().replace(/_/g, ' ');
};

// Short name like "PST" for a zone at a moment.
export const zoneAbbreviation = (timeZone, at = new Date()) => {
    const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
    const when = at instanceof Date && !Number.isNaN(at.getTime()) ? at : new Date();
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
        .formatToParts(when).find(p => p.type === 'timeZoneName');
    return part?.value || tz;
};
