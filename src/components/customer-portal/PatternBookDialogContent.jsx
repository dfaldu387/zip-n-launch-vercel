// The full "Pattern Books & Score Sheets" dialog for a project in the Customer
// Portal: patterns / score sheets / accessory documents / complete books tabs,
// the folder filing system, filters, preview and export.
//
// Extracted verbatim from CustomerPortalPage.jsx — it depends only on props and
// the imports below, never on anything else in that page.
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { format } from 'date-fns';
import {
    Archive, Check, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, Download,
    Edit, Eye, FileText, Folder, GripVertical, LayoutGrid, Loader2, Lock,
    MoreVertical, PlusCircle, Printer, Share2, Trash2, Trophy, Users, X,
} from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { supabase } from '@/lib/supabaseClient';
import { preferBestScoresheet, dedupeByDiscipline, isPdfSource, buildScoresheetDownloadName, buildOrdinalPrefix, findAccessoryDocUrl, mergePdfBlobs, imageBlobToPdfBlob, buildMergedPdfName, ACCESSORY_DOC_TYPE } from '@/lib/scoresheetLookup';
import { toLibraryPatternId, selectionPatternRef, patternSelectionStatus, isAwaitingPattern, AWAITING_PATTERN_LABELS } from '@/lib/patternEntryStatus';
import { cn, parseLocalDate } from '@/lib/utils';
import Navigation from '@/components/Navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from '@/components/ui/dialog';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import ResultsTab from '@/components/customer-portal/ResultsTab';
import PatternBookDownloadDialog from '@/components/PatternBookDownloadDialog';
import { applyTextOverlay, getOverlayDataFromContext } from '@/lib/scoresheetTextOverlay';
import { stampPdfWithTag } from '@/lib/scoresheetPdfStamp';
import { findClassItemId } from '@/lib/resultsUtils';
import { fetchImageAsBase64, cropPatternImageSmart } from '@/lib/pdfHelpers';
import { getPatternSelectionForAssoc, isAssocKeyedEntry, forEachPatternSelection, getForcedAssocForDivision, detectShowAssociations } from '@/lib/patternSelectionHelpers';
import { resolveDivisionDate, resolveDivisionDates, collectScheduledDates } from '@/lib/divisionDates';

// useSortable is a hook, so it cannot be called inside the parent's .map(). This shell
// calls it once per row and hands the drag props back through a render prop, which keeps
// the card markup where it already lives instead of extracting the whole row.
const SortableRow = ({ id, children }) => {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
        zIndex: isDragging ? 50 : undefined,
    };
    return children({ setNodeRef, style, handleProps: { ...attributes, ...listeners } });
};

const PatternBookDialogContent = ({ project, profile, user, associationsData, onClose, onRefresh, onOpenResults, initialTab = 'patternBook' }) => {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [activeSubTab, setActiveSubTab] = useState('patterns');
    const [patterns, setPatterns] = useState([]);
    const [scoresheets, setScoresheets] = useState([]);
    const [isLoadingPatterns, setIsLoadingPatterns] = useState(false);
    const [isLoadingScoresheets, setIsLoadingScoresheets] = useState(false);
    // Cheat sheets from the shared library, matched to this show's disciplines.
    const [libraryAccessoryDocs, setLibraryAccessoryDocs] = useState([]);
    const [selectedSidebarItem, setSelectedSidebarItem] = useState('allItems');
    const [filterDisciplines, setFilterDisciplines] = useState(new Set()); // multi-select discipline
    const [filterDivisions, setFilterDivisions] = useState(new Set()); // multi-select division (renamed from filterClasses)
    const [filterJudges, setFilterJudges] = useState(new Set()); // multi-select judge
    const [filterAssociations, setFilterAssociations] = useState(new Set()); // multi-select association/breed
    const [sortBy, setSortBy] = useState('newest');
    // Filter dropdown open states
    const [disciplineFilterOpen, setDisciplineFilterOpen] = useState(false);
    const [divisionFilterOpen, setDivisionFilterOpen] = useState(false);
    const [judgeFilterOpen, setJudgeFilterOpen] = useState(false);
    const [associationFilterOpen, setAssociationFilterOpen] = useState(false);
    const [disciplineSearch, setDisciplineSearch] = useState('');
    const [divisionSearch, setDivisionSearch] = useState('');
    const [judgeSearch, setJudgeSearch] = useState('');
    const [associationSearch, setAssociationSearch] = useState('');
    const [filterDates, setFilterDates] = useState(new Set());
    const [dateFilterOpen, setDateFilterOpen] = useState(false);
    const [filterGos, setFilterGos] = useState(new Set()); // 1 and/or 2 — only shown for two-go shows
    const [goFilterOpen, setGoFilterOpen] = useState(false);

    // Score sheet generation state (user-controlled, not auto-fetched)
    const [generatedScoresheets, setGeneratedScoresheets] = useState([]);
    const [isGeneratingScoresheets, setIsGeneratingScoresheets] = useState(false);
    const [selectedScoresheetIds, setSelectedScoresheetIds] = useState(new Set());
    const [selectedPatternIds, setSelectedPatternIds] = useState(new Set());
    const [scoresheetSortBy, setScoresheetSortBy] = useState('association');
    // Hand-placed order, as a list of uniqueKeys. Null until the first drag or Move to
    // top/bottom; from then on scoresheetSortBy is 'custom' and this wins over the sort.
    const [customScoresheetOrder, setCustomScoresheetOrder] = useState(null);
    // Same idea for the Patterns tab, which has no sort dropdown — null means "as listed".
    const [customPatternOrder, setCustomPatternOrder] = useState(null);
    // And for Accessory Documents. Drag only on this tab — there is no ⋮ menu to hang a
    // Move to top on, so a tablet gets the drag handle and nothing else.
    const [customAccessoryOrder, setCustomAccessoryOrder] = useState(null);
    const [bulkDownloadProgress, setBulkDownloadProgress] = useState(null);

    // Cheat sheets / accessory documents share the Score Sheets toolbar: select, download, one sort
    const [selectedAccessoryKeys, setSelectedAccessoryKeys] = useState(new Set());
    const [accessorySortBy, setAccessorySortBy] = useState('discipline');
    // false when idle, otherwise 'zip' or 'pdf' — the spinner says which one is running.
    const [isDownloadingAccessory, setIsDownloadingAccessory] = useState(false);

    const [previewItem, setPreviewItem] = useState(null); // For pattern/scoresheet preview modal
    const [previewType, setPreviewType] = useState(null); // 'pattern' or 'scoresheet'
    const [previewImage, setPreviewImage] = useState(null); // Image URL for preview
    const [previewIsPdf, setPreviewIsPdf] = useState(false); // a rendered blob URL carries no extension
    const [isLoadingPreview, setIsLoadingPreview] = useState(false);
    const [projectStatus, setProjectStatus] = useState(project.status || 'Draft'); // Local status state
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
    const [pendingStatus, setPendingStatus] = useState(null); // Unpublish confirmation
    const [viewDownloadDialogOpen, setViewDownloadDialogOpen] = useState(false);
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    // Local mirror of project.project_data so Layout C's builder can mutate it
    // through setFormData. Every update is persisted to Supabase immediately
    // (there's no "Save Draft" button in the Customer Portal dialog).
    const [localProjectData, setLocalProjectData] = useState(() => project.project_data || {});
    
    // Folder management state
    const [folders, setFolders] = useState(() => {
        // Load folders from project_data
        const savedFolders = project.project_data?.folders || [];
        return savedFolders.length > 0 ? savedFolders : [];
    });
    const [expandedFolders, setExpandedFolders] = useState(new Set());
    const [renameFolderDialogOpen, setRenameFolderDialogOpen] = useState(false);
    const [deleteFolderDialogOpen, setDeleteFolderDialogOpen] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [editingFolderId, setEditingFolderId] = useState(null);
    const [folderToDelete, setFolderToDelete] = useState(null);
    const [selectedFolderId, setSelectedFolderId] = useState(null); // For filtering by folder
    const [selectedParentFolderId, setSelectedParentFolderId] = useState(null); // For creating nested folders
    const [isCreatingFolder, setIsCreatingFolder] = useState(false);
    const [creatingFolderParentId, setCreatingFolderParentId] = useState(null);
    const [editingFolderName, setEditingFolderName] = useState(''); // For inline rename
    const [renamingFolderId, setRenamingFolderId] = useState(null); // For inline rename
    
    // Move to Folder dialog state
    const [moveToFolderDialogOpen, setMoveToFolderDialogOpen] = useState(false);
    const [itemToMove, setItemToMove] = useState(null); // { type: 'pattern' | 'scoresheet', data: pattern/scoresheet }
    
    const projectData = project.project_data || {};
    const { toast } = useToast();

    // Keep the local project_data mirror in sync when parent refreshes the project
    useEffect(() => {
        setLocalProjectData(project.project_data || {});
    }, [project.project_data]);

    // setFormData-compatible handler for Layout C builder. Auto-persists each
    // mutation to Supabase so the customer portal doesn't need a separate
    // "Save Draft" step.
    const handleDialogFormDataChange = useCallback(
        (updater) => {
            setLocalProjectData((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                // Fire-and-forget DB persist. Errors surface via toast.
                supabase
                    .from('projects')
                    .update({ project_data: next })
                    .eq('id', project.id)
                    .then(({ error }) => {
                        if (error) {
                            console.error('Error persisting project_data:', error);
                            toast({
                                title: 'Save failed',
                                description: error.message || 'Could not save changes.',
                                variant: 'destructive',
                            });
                        } else if (onRefresh) {
                            // Refresh the parent so subsequent opens see the latest data
                            onRefresh();
                        }
                    });
                return next;
            });
        },
        [project.id, toast, onRefresh]
    );

    // Project shape fed to the dialog — uses the local, possibly-ahead-of-DB mirror
    const dialogProject = useMemo(
        () => ({ ...project, project_data: localProjectData }),
        [project, localProjectData]
    );
    
    // Handle status change
    const handleStatusChange = async (newStatus) => {
        setIsUpdatingStatus(true);
        try {
            await supabase
                .from('projects')
                .update({ status: newStatus })
                .eq('id', project.id);
            
            setProjectStatus(newStatus);
            
            toast({
                title: "Status updated",
                description: `Pattern book status changed to ${newStatus === 'Lock & Approve Mode' ? 'Apprvd & Locked' : newStatus}`
            });
            
            // Refresh parent component if callback provided
            if (onRefresh) {
                onRefresh();
            }
        } catch (error) {
            console.error('Error updating status:', error);
            toast({
                title: "Error",
                description: "Failed to update status",
                variant: "destructive"
            });
        } finally {
            setIsUpdatingStatus(false);
        }
    };
    
    // Format status for display — map DB values to the dropdown's option values
    // so the trigger label shows the friendly name (e.g. "Published") and the
    // Select correctly highlights the matching SelectItem.
    const getDisplayStatus = () => {
        const status = (projectStatus || '').toString().trim();
        if (status === 'Locked' || status === 'Lock & Approve Mode') {
            return 'Lock & Approve Mode';
        }
        if (status === 'Final' || status === 'Publication') {
            return 'Publication';
        }
        if (status.toLowerCase() === 'in progress') {
            return 'In progress';
        }
        return 'Draft';
    };

    const displayStatus = getDisplayStatus();

    // Taking a book *off* Published removes it from the public Events page, so confirm first.
    const requestStatusChange = (newStatus) => {
        if (newStatus === displayStatus) return;
        if (displayStatus === 'Publication' && newStatus !== 'Publication') {
            setPendingStatus(newStatus);
            return;
        }
        handleStatusChange(newStatus);
    };

    // Handle preview button click
    const handleViewPattern = async (pattern) => {
        setPreviewItem(pattern);
        setPreviewType('pattern');
        setIsLoadingPreview(true);
        setPreviewImage(null);
        
        try {
            // Get pattern image (same as download logic)
            let imageUrl = pattern.image_url || (pattern.patternStatus === 'uploaded' ? pattern.pdf_url : null);
            
            if (!imageUrl && pattern.numericId) {
                const { data: imageData } = await supabase
                    .from('tbl_pattern_media')
                    .select('image_url')
                    .eq('pattern_id', pattern.numericId)
                    .maybeSingle();
                
                imageUrl = imageData?.image_url || null;
            }
            
            setPreviewImage(imageUrl);
        } catch (error) {
            console.error('Error loading pattern image:', error);
        } finally {
            setIsLoadingPreview(false);
        }
    };
    
    // What the tag prints. Preview, single download and bulk download all call this,
    // so the sheet on screen is the sheet that comes out of the printer.
    const buildOverlayData = useCallback((scoresheet) => {
        if (!scoresheet?.divisionName || !scoresheet?.judgeName) {
            return getOverlayDataFromContext(project, scoresheet);
        }

        const projectDataLocal = project?.project_data || {};
        let date = scoresheet.classDate || '';
        if (!date) {
            // Fall back to the per-division date set in the builder, then the show start.
            for (const disc of (projectDataLocal.disciplines || [])) {
                for (const group of (disc.patternGroups || [])) {
                    for (const div of (group.divisions || [])) {
                        const divName = div?.name || div?.divisionName || div?.division || div?.title || '';
                        const divDate = divName.trim() === scoresheet.divisionName
                            ? resolveDivisionDate(disc, div)
                            : null;
                        if (divDate) {
                            date = divDate;
                            break;
                        }
                    }
                    if (date) break;
                }
                if (date) break;
            }
            if (!date) date = projectDataLocal.startDate || '';
        }

        const pn = scoresheet.patternNumber
            ? String(scoresheet.patternNumber).padStart(4, '0')
            : null;

        // A two-go class prints one sheet per go, so the go has to be on the tag —
        // otherwise the two sheets are indistinguishable on paper.
        const divisionLabel = scoresheet.goNumber
            ? `${scoresheet.divisionName} (Go ${scoresheet.goNumber})`
            : scoresheet.divisionName;

        return {
            showName: project?.project_name || projectDataLocal.showName || '',
            disciplineName: scoresheet.disciplineName || '',
            className: pn ? `Pattern ${pn} – ${divisionLabel}` : divisionLabel,
            date,
            judgeName: scoresheet.judgeName,
        };
    }, [project]);

    const handleViewScoresheet = async (scoresheet) => {
        setPreviewItem(scoresheet);
        setPreviewType('scoresheet');
        setIsLoadingPreview(true);
        setPreviewImage(null);
        setPreviewIsPdf(false);
        
        try {
            // Get scoresheet image (same as download logic)
            let imageUrl = scoresheet.image_url || null;

            if (!imageUrl && scoresheet.id) {
                let numericId = null;
                if (typeof scoresheet.id === 'number') {
                    numericId = scoresheet.id;
                } else if (typeof scoresheet.id === 'string' && !isNaN(parseInt(scoresheet.id))) {
                    numericId = parseInt(scoresheet.id);
                }

                if (numericId) {
                    const { data: scoresheetData } = await supabase
                        .from('tbl_scoresheet')
                        .select('image_url')
                        .eq('id', numericId)
                        .maybeSingle();

                    imageUrl = scoresheetData?.image_url || null;
                }
            }

            if (!imageUrl) {
                setPreviewImage(null);
                return;
            }

            // Preview the finished sheet, not the bare template: same tag, same merged
            // cheat sheet page. The QR is drawn as a placeholder — a real code belongs
            // to a printed sheet, and minting one per preview would litter the table.
            const overlayData = buildOverlayData(scoresheet);
            const sourceIsPdf = isPdfSource(scoresheet.file_name)
                || isPdfSource(scoresheet.storage_path)
                || isPdfSource(imageUrl);

            const blob = sourceIsPdf
                ? await buildScoresheetPdfBlob(scoresheet, imageUrl, overlayData, null, true)
                : await applyTextOverlay(imageUrl, overlayData, null, true);

            setPreviewIsPdf(sourceIsPdf);
            setPreviewImage(URL.createObjectURL(blob));
        } catch (error) {
            console.error('Error loading scoresheet image:', error);
            setPreviewImage(null);
        } finally {
            setIsLoadingPreview(false);
        }
    };
    
    // Helper function to format association name (same as bookGenerator.js)
    const formatAssociationName = (assocId) => {
        return assocId?.toUpperCase() || 'HORSE ASSOCIATION';
    };
    
    // Helper function to remove first word from division names (same as bookGenerator.js)
    const removeFirstWord = (name) => {
        if (!name) return name;
        let cleaned = name;
        
        // Remove first word and any separator (dash, hyphen, etc.)
        cleaned = cleaned.replace(/^[^\s-]+\s*[-–—]\s*/, '').trim();
        
        // Remove "Pro" or "Non-Pro" at the start
        cleaned = cleaned.replace(/^(Pro|Non-Pro)\s*[-–—]?\s*/i, '').trim();
        
        // If no separator found and still original, try removing just the first word
        if (cleaned === name) {
            const parts = name.split(/\s+/);
            // Skip first word if it's not "Pro" or "Non-Pro"
            if (parts.length > 1 && !/^(Pro|Non-Pro)$/i.test(parts[0])) {
                cleaned = parts.slice(1).join(' ');
            } else if (parts.length > 1) {
                // If first word is "Pro" or "Non-Pro", remove it and separator if present
                cleaned = parts.slice(1).join(' ').replace(/^\s*[-–—]\s*/, '').trim();
            }
        }
        
        return cleaned || name;
    };
    
    // "2026-08-05" reads as a database value on a card. Show the day the way the
    // Dates filter shows it so the card and the dropdown match.
    const formatClassDate = (dateStr) => {
        if (!dateStr) return '';
        try {
            return format(parseLocalDate(dateStr), 'EEE, MMM d, yyyy');
        } catch {
            return dateStr;
        }
    };

    // Helper function to format division with Go label (same as bookGenerator.js)
    const formatDivisionWithGo = (division) => {
        const baseName = removeFirstWord(typeof division === 'string' ? division : (division.division || division.name || ''));
        // Only add Go label if this division has a goNumber (meaning it's part of a two-go class)
        if (division && typeof division === 'object' && (division.goNumber === 1 || division.goNumber === 2)) {
            return `${baseName} (Go ${division.goNumber})`;
        }
        return baseName;
    };

    // Divisions are always split into a Go 1 group and a Go 2 group, so repeating
    // "(Go 2)" after every name is noise. When the whole list is one go, say it
    // once at the end — same as the pattern book already does.
    const formatDivisionListWithGo = (divisions, separator = ' / ') => {
        const list = divisions || [];
        if (!list.length) return '';
        const gos = list.map(d => (typeof d === 'object' && d) ? d.goNumber : null);
        const allSameGo = gos.every(n => (n === 1 || n === 2) && n === gos[0]);
        if (allSameGo) {
            const names = list
                .map(d => removeFirstWord(typeof d === 'string' ? d : (d.division || d.name || '')))
                .join(separator);
            return `${names} — Go ${gos[0]}`;
        }
        return list.map(formatDivisionWithGo).join(separator);
    };
    
    // Helper function to find discipline and group for a pattern
    const findPatternDisciplineAndGroup = (patternId, expectedAssociationId = null) => {
        const disciplines = projectData.disciplines || [];
        const patternSelections = projectData.patternSelections || {};

        // Try to find by numeric ID
        const numericId = typeof patternId === 'number' ? patternId : parseInt(patternId);
        if (isNaN(numericId)) return null;
        const matches = [];
        
        for (let disciplineIndex = 0; disciplineIndex < disciplines.length; disciplineIndex++) {
            const discipline = disciplines[disciplineIndex];
            const groups = discipline.patternGroups || [];
            const disciplineName = discipline.name || 'Unknown Discipline';
            const associationId = discipline.association_id || 
                (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null);
            
            // Try multiple ways to find discipline selections (same as pattern loading logic)
            let disciplineSelections = patternSelections[discipline.id];
            if (!disciplineSelections) {
                disciplineSelections = patternSelections[disciplineIndex] 
                    || patternSelections[`${disciplineIndex}`]
                    || patternSelections[discipline.name];
            }
            
            // If not found, try to find by matching key format
            if (!disciplineSelections && disciplineName && associationId) {
                const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                const matchingKey = Object.keys(patternSelections).find(key => {
                    if (!isNaN(parseInt(key))) return false;
                    const keyNormalized = key.toLowerCase();
                    const disciplineNormalized = disciplineNameNormalized.toLowerCase();
                    return keyNormalized.includes(disciplineNormalized) && keyNormalized.includes(associationId.toLowerCase());
                });
                if (matchingKey) {
                    disciplineSelections = patternSelections[matchingKey];
                }
            }
            
            if (!disciplineSelections) continue;
            
            for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
                const group = groups[groupIndex];
                const groupId = group.id || `pattern-group-${groupIndex}`;
                
                // Try multiple ways to find pattern selection (same as pattern loading logic)
                let patternSelection = disciplineSelections[groupIndex]
                    || disciplineSelections[`${groupIndex}`]
                    || disciplineSelections[groupId]
                    || disciplineSelections[group.id]
                    || (Array.isArray(disciplineSelections) ? disciplineSelections[groupIndex] : null);

                // If not found, try to find by group ID pattern
                if (!patternSelection && groupId) {
                    const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                        return key === groupId || key === `group-${groupIndex}`;
                    });
                    if (matchingGroupKey) {
                        patternSelection = disciplineSelections[matchingGroupKey];
                    }
                }

                if (!patternSelection) continue;

                // Resolve assoc-keyed entry: try expected assoc first, else discipline abbrev,
                // else any assoc value (so every APHA/AQHA variant gets matched).
                const unwrapCandidates = [];
                if (isAssocKeyedEntry(patternSelection)) {
                    const tryAbbrevs = [];
                    if (expectedAssociationId) tryAbbrevs.push(String(expectedAssociationId).toUpperCase());
                    if (associationId) tryAbbrevs.push(String(associationId).toUpperCase());
                    for (const a of tryAbbrevs) {
                        if (patternSelection[a]) { unwrapCandidates.push(patternSelection[a]); }
                    }
                    if (unwrapCandidates.length === 0) {
                        Object.values(patternSelection).forEach(v => unwrapCandidates.push(v));
                    }
                } else {
                    unwrapCandidates.push(patternSelection);
                }

              for (const ps of unwrapCandidates) {
                patternSelection = ps;
                if (!patternSelection) continue;

                // Get pattern ID from selection — prefer numeric patternId over string forms
                let selectedNumericId = null;
                if (typeof patternSelection === 'object' && patternSelection !== null) {
                    const numCandidate = patternSelection.patternId ?? patternSelection.pattern_id ?? patternSelection.id;
                    if (typeof numCandidate === 'number') {
                        selectedNumericId = numCandidate;
                    } else if (typeof numCandidate === 'string' && /^\d+$/.test(numCandidate)) {
                        selectedNumericId = parseInt(numCandidate);
                    } else if (typeof numCandidate === 'string') {
                        const m = numCandidate.match(/\d+/);
                        if (m) selectedNumericId = parseInt(m[0]);
                    }
                } else if (typeof patternSelection === 'number') {
                    selectedNumericId = patternSelection;
                } else if (typeof patternSelection === 'string' && /^\d+$/.test(patternSelection)) {
                    selectedNumericId = parseInt(patternSelection);
                }

                if (selectedNumericId === numericId) {
                    matches.push({ discipline, group });
                }
              }
            }
        }

        if (matches.length === 0) return null;
        // Disambiguate by expected association when provided (breed-based mapping)
        if (expectedAssociationId && matches.length > 1) {
            const norm = String(expectedAssociationId).toLowerCase();
            const exact = matches.find(m => String(m.discipline.association_id || '').toLowerCase() === norm);
            if (exact) return exact;
        }
        return matches[0];
    };
    
    // Helper function to create PDF from image with full header (for Published/Approved/Locked states)
    const createPdfWithFullHeader = async (imageUrl, patternTitle, headerInfo, maneuvers = []) => {
        try {
            const base64 = await fetchImageAsBase64(imageUrl);
            if (!base64) return null;

            // Loaded on demand so the portal doesn't ship jsPDF on page open.
            const { jsPDF } = await import('jspdf');
            const doc = new jsPDF('p', 'pt', 'letter');
            const pageWidth = doc.internal.pageSize.getWidth();   // 612 pt
            const pageHeight = doc.internal.pageSize.getHeight();  // 792 pt
            const margin = 36;
            let yPos = margin;

            // Header: show name centered, association, discipline, divisions
            // (same clean layout the client approved for individual downloads)
            if (headerInfo) {
                // Show name (heading) - centered at top
                if (headerInfo.showName) {
                    doc.setTextColor(0, 0, 0);
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(16);
                    const showNameLines = doc.splitTextToSize(headerInfo.showName.toUpperCase(), pageWidth - margin * 2);
                    doc.text(showNameLines, pageWidth / 2, yPos, { align: 'center' });
                    yPos += (showNameLines.length * 18) + 4;
                }

                // Show dates - centered below show name
                if (headerInfo.showDates) {
                    doc.setFontSize(10);
                    doc.setFont('helvetica', 'normal');
                    doc.setTextColor(80, 80, 80);
                    doc.text(headerInfo.showDates, pageWidth / 2, yPos, { align: 'center' });
                    doc.setTextColor(0, 0, 0);
                    yPos += 16;
                }

                // Association name
                doc.setTextColor(0, 0, 0);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(11);
                doc.text(headerInfo.associationName.toUpperCase(), margin, yPos);
                yPos += 14;

                // Discipline name, pattern number, and competition date
                doc.setFontSize(10);
                doc.setFont('helvetica', 'normal');
                const dateStr = headerInfo.competitionDate ? format(parseLocalDate(headerInfo.competitionDate), 'MM-dd-yyyy') : '';
                const patternNumSegment = headerInfo.patternNumber ? ` - PATTERN ${headerInfo.patternNumber}` : '';
                const disciplineText = `${headerInfo.disciplineName.toUpperCase()}${patternNumSegment}${dateStr ? ` - ${dateStr}` : ''}`;
                const disciplineMaxWidth = pageWidth - margin * 2;
                const disciplineLines = doc.splitTextToSize(disciplineText, disciplineMaxWidth);
                doc.text(disciplineLines, margin, yPos);
                yPos += (disciplineLines.length * 13) + 2;

                // Division names
                if (headerInfo.divisions && headerInfo.divisions.length > 0) {
                    const divisions = formatDivisionListWithGo(headerInfo.divisions, ' / ');
                    doc.setFontSize(9);
                    doc.setFont('helvetica', 'normal');
                    const maxWidth = pageWidth - margin * 2;
                    const divisionLines = doc.splitTextToSize(divisions, maxWidth);
                    const linesToDisplay = divisionLines.slice(0, 2);
                    doc.text(linesToDisplay, margin, yPos);
                    yPos += (linesToDisplay.length * 11) + 8;
                } else {
                    yPos += 8;
                }
            } else {
                // Fallback: Add pattern title at the top (for non-Published states)
                let formattedTitle = (patternTitle || 'Pattern')
                    .replace(/\.pdf$/i, '')
                    .replace(/_/g, ' ')
                    .trim();

                formattedTitle = formattedTitle
                    .split(' ')
                    .map(word => {
                        if (word.length <= 4 && word === word.toUpperCase()) {
                            return word;
                        }
                        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
                    })
                    .join(' ');

                doc.setFontSize(14);
                doc.setFont('helvetica', 'bold');
                doc.text(formattedTitle, pageWidth / 2, margin, { align: 'center' });
                yPos = margin + 30;
            }

            // Smart-crop: remove baked-in header/footer text from pattern image
            // (the PDF already provides its own header info above)
            const croppedBase64 = headerInfo ? await cropPatternImageSmart(base64) : base64;

            // Pre-measure the pattern-language block so the image shrinks to leave
            // room for the numbered maneuvers on the SAME page (client request:
            // pattern diagram and language must live on one page, not two).
            const measureManeuversHeight = () => {
                if (!Array.isArray(maneuvers) || maneuvers.length === 0) return 0;
                const savedFontName = doc.getFont().fontName;
                const savedStyle = doc.getFont().fontStyle;
                const savedSize = doc.getFontSize();
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(10);
                // 16 gap below image + 12 title + 4 gap (id-label removed; tightened to match other PDF flows)
                let h = 16 + 12 + 4;
                const textWidth = pageWidth - margin * 2;
                const sorted = [...maneuvers].sort((a, b) => (a.step_no || 0) - (b.step_no || 0));
                for (const m of sorted) {
                    const stepLabel = m.step_no != null ? `${m.step_no}.` : '\u2022';
                    const line = `${stepLabel} ${m.instruction || ''}`.trim();
                    const wrapped = doc.splitTextToSize(line, textWidth);
                    h += wrapped.length * 11 + 1;
                }
                doc.setFont(savedFontName, savedStyle);
                doc.setFontSize(savedSize);
                return h + 4;
            };
            const maneuversHeight = measureManeuversHeight();

            // Image fills remaining space, reserve room for branding footer + maneuvers
            const bottomReserve = 28;
            const imgMaxWidth = pageWidth - margin * 2;
            const imgMaxHeight = pageHeight - yPos - bottomReserve - maneuversHeight;

            // Create image to get dimensions
            const img = new Image();
            img.src = croppedBase64;

            await new Promise((resolve) => {
                img.onload = resolve;
                img.onerror = resolve;
            });

            let imgWidth = img.width || 500;
            let imgHeight = img.height || 700;

            // Scale image to fit — fill available space while preserving aspect ratio
            const scale = Math.min(imgMaxWidth / imgWidth, imgMaxHeight / imgHeight);
            imgWidth *= scale;
            imgHeight *= scale;

            const x = (pageWidth - imgWidth) / 2;
            const y = yPos;

            const imageType = croppedBase64.includes('image/png') ? 'PNG' : 'JPEG';
            doc.addImage(croppedBase64, imageType, x, y, imgWidth, imgHeight);

            // Identification label below the diagram — e.g. "Western Riding – Pattern 0002"
            // (Previously we drew a separate "Discipline \u2013 Pattern N"
            // label here, but it overlapped with the Pattern Language title
            // which already includes the same text. Removed for clarity.)
            const idDiscipline = headerInfo?.disciplineName || (patternTitle || '').replace(/\.pdf$/i, '').trim();
            const idNumber = headerInfo?.patternNumber || null;

            // Pattern language / maneuvers — render INLINE directly below the
            // pattern diagram on the same page. Space was pre-reserved above
            // by shrinking the image. Only spills to a new page if individual
            // maneuvers overflow the bottom margin.
            if (Array.isArray(maneuvers) && maneuvers.length > 0) {
                let py = Math.min(y + imgHeight + 16, pageHeight - bottomReserve);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(11);
                doc.setTextColor(0, 0, 0);
                const langTitle = idNumber
                    ? `${idDiscipline} \u2013 Pattern ${idNumber} \u2013 Pattern Language`
                    : 'Pattern Language';
                doc.text(langTitle, pageWidth / 2, py, { align: 'center' });
                py += 12;

                doc.setFont('helvetica', 'normal');
                doc.setFontSize(10);
                const textWidth = pageWidth - margin * 2;
                const sorted = [...maneuvers].sort((a, b) => (a.step_no || 0) - (b.step_no || 0));
                for (const m of sorted) {
                    const stepLabel = m.step_no != null ? `${m.step_no}.` : '\u2022';
                    const line = `${stepLabel} ${m.instruction || ''}`.trim();
                    const wrapped = doc.splitTextToSize(line, textWidth);
                    if (py + wrapped.length * 11 > pageHeight - bottomReserve) {
                        doc.addPage();
                        py = margin;
                    }
                    doc.text(wrapped, margin, py);
                    py += wrapped.length * 11 + 1;
                }
            }

            // Branding — bottom-right on every page
            const totalPages = doc.internal.getNumberOfPages();
            for (let p = 1; p <= totalPages; p++) {
                doc.setPage(p);
                doc.setFontSize(7);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(150, 150, 150);
                doc.text('equipatterns.com', pageWidth - margin, pageHeight - 14, { align: 'right' });
            }

            return doc.output('blob');
        } catch (error) {
            console.error("Error creating PDF from image:", error);
            return null;
        }
    };
    
    // Helper function to create PDF from image with title (for Draft/other states)
    const createPdfFromImageWithTitle = async (imageUrl, title) => {
        return createPdfWithFullHeader(imageUrl, title, null);
    };
    
    // The page for a class whose pattern is not there yet.
    const buildAwaitingPatternPdf = async (pattern) => {
        const { jsPDF } = await import('jspdf');
        const doc = new jsPDF({ unit: 'pt', format: 'letter' });
        const width = doc.internal.pageSize.getWidth();
        const showName = project.project_name || projectData.showName || 'Pattern Book';
        let y = 72;
        const line = (text, size, style = 'normal') => {
            if (!text) return;
            doc.setFont('helvetica', style);
            doc.setFontSize(size);
            const wrapped = doc.splitTextToSize(String(text), width - 96);
            doc.text(wrapped, width / 2, y, { align: 'center' });
            y += wrapped.length * (size + 4) + 4;
        };
        line(showName, 18, 'bold');
        line([pattern.discipline, pattern.associationId && String(pattern.associationId).toUpperCase()].filter(Boolean).join(' - '), 14, 'bold');
        line(pattern.divisionNames, 11);
        line(pattern.classDate ? format(parseLocalDate(pattern.classDate), 'MM-dd-yyyy') : '', 11);
        line(pattern.judgeNames ? `Judge: ${pattern.judgeNames}` : '', 11);
        y = 360;
        doc.setTextColor(130, 130, 130);
        line(AWAITING_PATTERN_LABELS[pattern.patternStatus], 22, 'bold');
        const fileName = `${pattern.discipline || 'Pattern'}${pattern.groupName ? ` - ${pattern.groupName}` : ''} - ${AWAITING_PATTERN_LABELS[pattern.patternStatus]}`
            .replace(/[<>:"/\\|?*]/g, '-');
        return { blob: doc.output('blob'), fileName: `${fileName}.pdf` };
    };

    // Download pattern handler
    // Builds the finished pattern PDF — header, maneuvers, the lot — and hands it back
    // rather than saving it, so the row button and both bulk buttons emit identical files.
    // Failures throw with a message worth showing; the caller decides how loudly to say it,
    // because a bulk run must not fire one toast per pattern.
    const buildPatternPdf = async (pattern) => {
        try {
            // Check if project is in Published/Approved/Locked state
            const status = (projectStatus || project.status || '').toString().trim();
            const statusLower = status.toLowerCase();
            const isPublishedState = statusLower === 'published' || 
                                   statusLower === 'approved' || 
                                   statusLower === 'lock & approve mode' ||
                                   statusLower.includes('approved') ||
                                   statusLower.includes('locked');
            
            console.log('Pattern download - Status:', status, 'isPublishedState:', isPublishedState);
            
            // Nothing assigned yet: hand back a page that says so.
            if (isAwaitingPattern(pattern.patternStatus)) {
                return { ...(await buildAwaitingPatternPdf(pattern)), isPublishedState: false, headerInfo: null };
            }

            // An uploaded custom PDF is already the finished page.
            if (pattern.patternStatus === 'uploaded' && isPdfSource(pattern.uploadedFileName || pattern.pdf_url)) {
                const response = await fetch(pattern.pdf_url);
                if (!response.ok) throw new Error('Could not read the uploaded pattern file');
                const uploadedName = `${pattern.discipline || 'Pattern'} - ${pattern.uploadedFileName || 'Custom Pattern.pdf'}`;
                return { blob: await response.blob(), fileName: uploadedName.replace(/[<>:"/\\|?*]/g, '-'), isPublishedState: false, headerInfo: null };
            }

            // The pattern number only ever comes from a saved pattern reference, never
            // from a generated list id such as "pattern-3-0".
            const savedId = typeof pattern.id === 'number' || /^\d+$/.test(String(pattern.id)) ? pattern.id : null;
            const numericPatternId = pattern.numericId
                || toLibraryPatternId(savedId)
                || toLibraryPatternId(pattern.originalPatternId);
            
            // Get image URL - try multiple sources
            let imageUrl = pattern.pdf_url || pattern.download_url || pattern.image_url || null;
            let patternDataFromDb = null;
            
            // If we have numeric ID but no image URL, fetch from database
            if (!imageUrl && numericPatternId) {
                // First, verify pattern exists in tbl_patterns
                const { data: patternData, error: patternError } = await supabase
                    .from('tbl_patterns')
                    .select('id, pdf_file_name')
                    .eq('id', numericPatternId)
                    .maybeSingle();
                
                if (patternError) {
                    console.error('Error fetching pattern from tbl_patterns:', patternError);
                }
                
                if (!patternData) {
                    throw new Error(`Pattern with ID ${numericPatternId} not found in database`);
                }
                
                patternDataFromDb = patternData;
                
                // Fetch image from tbl_pattern_media
                const { data: imageData, error: imageError } = await supabase
                    .from('tbl_pattern_media')
                    .select('image_url')
                    .eq('pattern_id', numericPatternId)
                    .maybeSingle();
                
                if (imageError) {
                    console.error('Error fetching pattern image:', imageError);
                }
                
                imageUrl = imageData?.image_url || null;
            }
            
            if (!imageUrl) {
                throw new Error('Pattern image not found');
            }

            // Get pattern title
            let patternTitle = patternDataFromDb?.pdf_file_name || 
                             pattern.patternName || 
                             pattern.name || 
                             pattern.discipline || 
                             'Pattern';
            
            // Prepare header information - always include if we have project data
            let headerInfo = null;
            
            // Always include show name and dates from project
            const showName = project.project_name || projectData.showName || 'Pattern Book';
            const showDates = projectData.startDate && projectData.endDate 
                ? `${format(parseLocalDate(projectData.startDate), 'MM-dd-yyyy')} - ${format(parseLocalDate(projectData.endDate), 'MM-dd-yyyy')}`
                : (projectData.startDate ? format(parseLocalDate(projectData.startDate), 'MM-dd-yyyy') : '');
            
            // Extract 4-digit pattern number for header label (e.g. "Pattern 0002")
            const patternNumberLabel = (() => {
                const source = patternDataFromDb?.pdf_file_name || pattern.patternName || pattern.name || '';
                const m4 = source.match(/(\d{4})(?!.*\d)/);
                if (m4) return m4[1];
                const mAny = source.match(/(\d+)(?!.*\d)/);
                if (mAny) return mAny[1].padStart(4, '0');
                if (numericPatternId) return String(numericPatternId).padStart(4, '0');
                return null;
            })();

            // Get association ID - try from pattern, discipline, or project
            let assocId = pattern.associationId ||
                         Object.keys(projectData.associations || {})[0];
            
            if (numericPatternId) {
                // Prefer the exact row context (disciplineIndex + groupIndex) so we don't
                // cross-match when two associations (e.g. APHA + AQHA) selected the same pattern ID.
                let patternContext = null;
                const disciplinesArr = projectData.disciplines || [];
                if (
                    typeof pattern.disciplineIndex === 'number' &&
                    typeof pattern.groupIndex === 'number' &&
                    disciplinesArr[pattern.disciplineIndex]
                ) {
                    const exactDiscipline = disciplinesArr[pattern.disciplineIndex];
                    const exactGroup = (exactDiscipline.patternGroups || [])[pattern.groupIndex];
                    if (exactGroup) {
                        patternContext = { discipline: exactDiscipline, group: exactGroup };
                    }
                }
                if (!patternContext) {
                    patternContext = findPatternDisciplineAndGroup(numericPatternId, pattern.associationId);
                }
                console.log('Pattern context found:', patternContext, 'for pattern ID:', numericPatternId);
                
                if (patternContext) {
                    const { discipline, group } = patternContext;

                    // Use the pattern's resolved associationId (derived from groupName) as the
                    // source of truth. Only fall back to discipline.association_id if not available.
                    // This prevents "APHA GREEN NOVICE WR" patterns from getting an AQHA header
                    // in dual-affiliated shows.
                    if (!assocId) {
                        assocId = discipline.association_id ||
                                  (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null);
                    }
                    // Also check the group name for an association prefix (e.g., "APHA GREEN NOVICE WR")
                    const gName = (group.name || '').toUpperCase();
                    const knownAssocs = Object.keys(projectData.associations || {}).map(k => k.toUpperCase()).filter(Boolean);
                    const groupAssoc = knownAssocs.find(a => gName.startsWith(a + ' ') || gName === a);
                    if (groupAssoc) assocId = groupAssoc;
                    const associationName = formatAssociationName(assocId);
                    
                    // Get competition date - same logic as Pattern Book
                    let competitionDate = projectData.startDate;
                    
                    // Try to get date from divisionDates (set in Step 3, tab 2)
                    if (group.divisions && group.divisions.length > 0) {
                        const divisionDates = group.divisions
                            .map(div => resolveDivisionDate(discipline, div))
                            .filter(Boolean);

                        if (divisionDates.length > 0) {
                            competitionDate = divisionDates[0];
                        }
                    }
                    
                    // Fallback to groupDueDates if no divisionDates found
                    if (!competitionDate || competitionDate === projectData.startDate) {
                        const discIndex = (projectData.disciplines || []).indexOf(discipline);
                        const groupIndex = (discipline.patternGroups || []).indexOf(group);
                        competitionDate = projectData.groupDueDates?.[discIndex]?.[groupIndex] || projectData.startDate;
                    }
                    
                    // Get divisions from group, filtered to match the resolved association
                    const allGroupDivisions = group.divisions || [];
                    const divisions = assocId ? allGroupDivisions.filter(div => {
                        if (typeof div === 'string') return true; // Can't filter strings, keep all
                        const divAssoc = (div.assocId || div.association_id || div.association || '').toString().toUpperCase();
                        // Keep division if it has no association tag (shared) or matches current association
                        if (!divAssoc) return true;
                        return divAssoc === assocId.toUpperCase();
                    }) : allGroupDivisions;

                    headerInfo = {
                        showName: showName,
                        showDates: showDates,
                        associationName: associationName,
                        disciplineName: discipline.name || '',
                        competitionDate: competitionDate,
                        divisions: divisions,
                        patternNumber: patternNumberLabel,
                        classGrouping: group.name || `Group ${(discipline.patternGroups || []).indexOf(group) + 1}`
                    };
                    console.log('Header info created from pattern context:', headerInfo);
                } else {
                    // Pattern context not found, use pattern object properties
                    console.warn('Pattern context not found for pattern ID:', numericPatternId, 'Using pattern object properties');
                    
                    // Parse divisions from pattern.divisions (array) or pattern.divisionNames (string)
                    let divisions = [];
                    if (pattern.divisions && Array.isArray(pattern.divisions)) {
                        // Use divisions array directly
                        divisions = pattern.divisions;
                    } else if (pattern.divisionNames) {
                        // Parse division names string into array of objects
                        const divNames = pattern.divisionNames.split(',').map(d => d.trim()).filter(Boolean);
                        divisions = divNames.map(name => ({ division: name, name: name }));
                    }
                    
                    // Use pattern's associationId if available
                    const patternAssocId = pattern.associationId || assocId;
                    
                    headerInfo = {
                        showName: showName,
                        showDates: showDates,
                        associationName: formatAssociationName(patternAssocId),
                        disciplineName: pattern.disciplineName || pattern.discipline || '',
                        competitionDate: projectData.startDate,
                        divisions: divisions,
                        patternNumber: patternNumberLabel,
                        classGrouping: pattern.groupName || (pattern.groupIndex !== undefined ? `Group ${pattern.groupIndex + 1}` : '')
                    };
                    console.log('Header info (from pattern object):', headerInfo);
                }
            } else {
                // No numeric ID, use pattern object properties
                console.log('No numeric ID, using pattern object properties');
                
                // Parse divisions from pattern.divisions (array) or pattern.divisionNames (string)
                let divisions = [];
                if (pattern.divisions && Array.isArray(pattern.divisions)) {
                    // Use divisions array directly
                    divisions = pattern.divisions;
                } else if (pattern.divisionNames) {
                    // Parse division names string into array of objects
                    const divNames = pattern.divisionNames.split(',').map(d => d.trim()).filter(Boolean);
                    divisions = divNames.map(name => ({ division: name, name: name }));
                }
                
                // Use pattern's associationId if available
                const patternAssocId = pattern.associationId || assocId;
                
                headerInfo = {
                    showName: showName,
                    showDates: showDates,
                    associationName: formatAssociationName(patternAssocId),
                    disciplineName: pattern.disciplineName || pattern.discipline || '',
                    competitionDate: projectData.startDate,
                    divisions: divisions,
                    patternNumber: patternNumberLabel,
                    classGrouping: pattern.groupName || (pattern.groupIndex !== undefined ? `Group ${pattern.groupIndex + 1}` : '')
                };
                console.log('Header info (no numeric ID, from pattern object):', headerInfo);
            }
            
            // Fetch maneuvers (pattern language) from DB so the PDF can render them
            let maneuvers = [];
            if (numericPatternId) {
                const { data: maneuverRows, error: maneuverErr } = await supabase
                    .from('tbl_maneuvers')
                    .select('step_no, instruction')
                    .eq('pattern_id', numericPatternId)
                    .order('step_no');
                if (maneuverErr) {
                    console.warn('Failed to load maneuvers for pattern', numericPatternId, maneuverErr);
                } else {
                    maneuvers = maneuverRows || [];
                }
            }

            // Create PDF with full header if in Published state, otherwise with simple title
            const pdfBlob = await createPdfWithFullHeader(imageUrl, patternTitle, headerInfo, maneuvers);
            
            if (!pdfBlob) {
                throw new Error('Failed to create PDF');
            }
            
            // Format filename. Two goes of the same class share a title, so the go goes
            // in the name — otherwise the two files are indistinguishable after unzipping.
            let fileName = [patternTitle, pattern.goNumber ? `Go ${pattern.goNumber}` : null]
                .filter(Boolean)
                .join(' - ')
                .replace(/\.pdf$/i, '')
                .replace(/[<>:"/\\|?*]/g, '-')
                .replace(/\s+/g, '_')
                .trim();

            if (!fileName) fileName = 'Pattern';
            fileName = fileName + '.pdf';

            return { blob: pdfBlob, fileName, isPublishedState, headerInfo };
        } catch (error) {
            console.error('Error building pattern PDF:', error);
            throw error;
        }
    };

    const handleDownloadPattern = async (pattern) => {
        try {
            const { blob, fileName, isPublishedState, headerInfo } = await buildPatternPdf(pattern);

            const blobUrl = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000); // Safari needs time to read the file

            toast({
                title: "Download started",
                description: isPublishedState && headerInfo
                    ? "Pattern PDF with full header downloaded"
                    : "Pattern PDF with title downloaded"
            });
        } catch (error) {
            toast({
                title: "Download failed",
                description: error.message || "Failed to download pattern",
                variant: "destructive"
            });
        }
    };

    // A judge scores from the printed sheet, so the rules page has to be in front of the
    // grid. Robert uploads them as two separate PDFs, so join them at download time.
    // Any failure here falls back to the score sheet alone — never block the download.
    // The tag is stamped last so it lands on every page, cheat sheet included.
    const buildScoresheetPdfBlob = useCallback(async (scoresheet, imageUrl, overlayData = null, qrUrl = null, qrPlaceholder = false) => {
        const scoreSheetBlob = await (await fetch(imageUrl)).blob();
        const stamp = (blob) => (overlayData ? stampPdfWithTag(blob, overlayData, qrUrl, qrPlaceholder) : Promise.resolve(blob));

        try {
            const associationAbbrev = scoresheet.association_abbrev
                || associationsData.find(a => a.id === scoresheet.associationId)?.abbreviation
                || null;

            const cheatSheetUrl = await findAccessoryDocUrl(supabase, {
                associationAbbrev,
                discipline: scoresheet.disciplineName || scoresheet.discipline,
            });
            // If both rows point at the same upload there is nothing to add, and merging
            // would hand the judge the same page twice.
            if (!cheatSheetUrl || cheatSheetUrl === imageUrl) return await stamp(scoreSheetBlob);

            const cheatSheetBlob = await (await fetch(cheatSheetUrl)).blob();
            return await stamp(await mergePdfBlobs([cheatSheetBlob, scoreSheetBlob]));
        } catch (error) {
            console.warn('Could not attach the cheat sheet page:', error);
            return await stamp(scoreSheetBlob);
        }
    }, [associationsData]);

    // Download scoresheet handler - Same logic as Step6_Preview.jsx
    const handleDownloadScoresheet = async (scoresheet) => {
        try {
            
            // Step 1: Get scoresheet image_url (same as Step6_Preview fetches scoresheet images)
            let imageUrl = scoresheet.image_url || null;
            
            // Step 2: If no image_url, try to fetch from database (same as Step6_Preview)
            if (!imageUrl) {
                // Try by ID first
                if (scoresheet.id) {
                    let numericId = null;
                    if (typeof scoresheet.id === 'number') {
                        numericId = scoresheet.id;
                    } else if (typeof scoresheet.id === 'string') {
                        if (/^\d+$/.test(scoresheet.id)) {
                            numericId = parseInt(scoresheet.id);
                        } else {
                            // String IDs like "scoresheet-0-1-Western Riding": prefer the
                            // last 1-6 digit run (the real scoresheet ID), not the first.
                            const matches = scoresheet.id.match(/\d+/g);
                            if (matches && matches.length > 0) {
                                const real = [...matches].reverse().find(m => m.length <= 6) || matches[0];
                                numericId = parseInt(real);
                            }
                        }
                    }
                    
                    if (numericId) {
                        const { data: scoresheetData, error: scoresheetError } = await supabase
                            .from('tbl_scoresheet')
                            .select('id, image_url, file_name, storage_path')
                            .eq('id', numericId)
                            .maybeSingle();
                        
                        if (scoresheetError) {
                            console.error('Error fetching scoresheet by ID:', scoresheetError);
                        }
                        
                        if (scoresheetData && scoresheetData.image_url) {
                            imageUrl = scoresheetData.image_url;
                        }
                    }
                }
                
                // Fallback: Try to fetch by discipline and association (same as Step6_Preview)
                if (!imageUrl && scoresheet.disciplineName && associationsData.length > 0) {
                    // Get association from discipline
                    const discipline = projectData.disciplines?.[scoresheet.disciplineIndex];
                    const associationId = discipline?.association_id || 
                        (discipline?.selectedAssociations ? 
                         Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null);
                    const association = associationsData.find(a => a.id === associationId);
                    const associationAbbrev = association?.abbreviation;
                    
                    if (associationAbbrev && scoresheet.disciplineName) {
                        try {
                            const { data: scoresheetRows, error: scoresheetError } = await preferBestScoresheet(
                                supabase
                                    .from('tbl_scoresheet')
                                    .select('id, image_url, file_name, storage_path, discipline, association_abbrev, city_state')
                                    .eq('association_abbrev', associationAbbrev)
                                    .eq('discipline', scoresheet.disciplineName)
                            ).limit(1);

                            const scoresheetData = scoresheetRows?.[0];
                            if (!scoresheetError && scoresheetData && scoresheetData.image_url) {
                                imageUrl = scoresheetData.image_url;
                            }
                        } catch (err) {
                            console.error('Error fetching scoresheet by discipline:', err);
                        }
                    }
                }
            }
            
            // Step 3: Download the file as local file with AI text overlay
            if (imageUrl) {
                try {
                    toast({
                        title: "Processing scoresheet...",
                        description: "Detecting fields and applying text overlay"
                    });
                    
                    const overlayData = buildOverlayData(scoresheet);
                    console.log('Overlay data:', overlayData);

                    // Resolve which project holds the schedule + results for this
                    // score sheet. Pattern book projects don't have their own
                    // schedule — they must declare a linkedShowProjectId
                    // pointing at the show project that owns the classes.
                    // For show projects (no link), fall back to self.
                    let resultsProjectId = project?.id || null;
                    let resultsProjectData = project?.project_data || null;
                    const linkedShowId = project?.project_data?.linkedShowProjectId;
                    if (linkedShowId) {
                        try {
                            const { data: linked } = await supabase
                                .rpc('get_public_project', { p_id: linkedShowId });
                            if (linked) {
                                resultsProjectId = linked.id;
                                resultsProjectData = linked.projectData;
                            } else {
                                console.warn('linkedShowProjectId set but project not found:', linkedShowId);
                            }
                        } catch (e) {
                            console.warn('Failed to load linked show project, falling back:', e);
                        }
                    }

                    // Insert a QR record so the printed QR resolves back to this
                    // exact sheet via /s/:id. project_id + class_item_id let
                    // /s/:id/results look up classResults[class_item_id] from
                    // the linked project's project_data.
                    let qrUrl = null;
                    try {
                        const classItemId = findClassItemId(
                            resultsProjectData,
                            scoresheet.disciplineName,
                            scoresheet.divisionName,
                        );
                        const { data: qrInsert, error: qrError } = await supabase
                            .from('score_sheet_qr_codes')
                            .insert({
                                association: scoresheet.association_abbrev || scoresheet.associationId || null,
                                class_name: scoresheet.disciplineName || null,
                                // Keep the discipline in the QR record even though the tag prints it on its own line.
                                pattern_name: [overlayData.disciplineName, overlayData.className].filter(Boolean).join(' – ') || null,
                                division: scoresheet.divisionName || null,
                                judge_name: scoresheet.judgeName || null,
                                show_name: overlayData.showName || null,
                                show_date: overlayData.date || null,
                                image_url: imageUrl,
                                project_id: resultsProjectId,
                                class_item_id: classItemId,
                            })
                            .select('id')
                            .single();
                        if (qrError) {
                            console.warn('QR record insert failed; continuing without QR:', qrError);
                        } else {
                            qrUrl = `${window.location.origin}/s/${qrInsert.id}`;
                        }
                    } catch (qrEx) {
                        console.warn('QR record insert threw; continuing without QR:', qrEx);
                    }

                    // PDF score sheets can't be drawn on a canvas, so skip the AI field
                    // detection that would only fall back to the original file anyway.
                    const sourceIsPdf = isPdfSource(scoresheet.file_name)
                        || isPdfSource(scoresheet.storage_path)
                        || isPdfSource(imageUrl);
                    const blob = sourceIsPdf
                        ? await buildScoresheetPdfBlob(scoresheet, imageUrl, overlayData, qrUrl)
                        : await applyTextOverlay(imageUrl, overlayData, qrUrl);
                    const blobUrl = window.URL.createObjectURL(blob);

                    const fileName = buildScoresheetDownloadName(scoresheet, imageUrl);


                    const link = document.createElement('a');
                    link.href = blobUrl;
                    link.download = fileName;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    
                    // Clean up blob URL
                    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10000);
                    
                    toast({
                        title: "Download complete",
                        description: "Scoresheet with project details downloaded"
                    });
                } catch (fetchError) {
                    console.error('Error downloading scoresheet file:', fetchError);
                    toast({
                        title: "Download failed",
                        description: "Failed to download scoresheet file",
                        variant: "destructive"
                    });
                }
            } else {
                toast({
                    title: "Download not available",
                    description: "Scoresheet file not found in database",
                    variant: "destructive"
                });
            }
        } catch (error) {
            console.error('Error downloading scoresheet:', error);
            toast({
                title: "Download failed",
                description: error.message || "Failed to download scoresheet",
                variant: "destructive"
            });
        }
    };

    // Bulk download selected scoresheets as a single ZIP with deduplicated AI calls
    // Reordering always starts from the rows as they are on screen right now, so a drag or
    // a Move to top continues the order the user is looking at instead of re-deriving one.
    // Both downloads read displayedScoresheets, so they follow this with no extra wiring.
    const applyScoresheetOrder = (keys) => {
        setCustomScoresheetOrder(keys);
        setScoresheetSortBy('custom');
    };

    // A finger drag on a tablet is fiddly; these two cover the case Robert actually
    // described — "take that one and put it at the top" — without any dragging.
    const moveScoresheet = (uniqueKey, where) => {
        const keys = displayedScoresheets.map(s => s.uniqueKey);
        if (!keys.includes(uniqueKey)) return;
        const rest = keys.filter(k => k !== uniqueKey);
        applyScoresheetOrder(where === 'top' ? [uniqueKey, ...rest] : [...rest, uniqueKey]);
    };

    const handleScoresheetDragEnd = ({ active, over }) => {
        if (!over || active.id === over.id) return;
        const keys = displayedScoresheets.map(s => s.uniqueKey);
        const from = keys.indexOf(active.id);
        const to = keys.indexOf(over.id);
        if (from === -1 || to === -1) return;
        applyScoresheetOrder(arrayMove(keys, from, to));
    };

    // A short drag threshold rather than a long-press delay: the handle is its own target,
    // so there is nothing to disambiguate, and a delay just feels broken on a tablet.
    const dragSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

    const movePattern = (key, where) => {
        const keys = orderedPatternEntries.map(e => e.key);
        if (!keys.includes(key)) return;
        const rest = keys.filter(k => k !== key);
        setCustomPatternOrder(where === 'top' ? [key, ...rest] : [...rest, key]);
    };

    const handlePatternDragEnd = ({ active, over }) => {
        if (!over || active.id === over.id) return;
        const keys = orderedPatternEntries.map(e => e.key);
        const from = keys.indexOf(active.id);
        const to = keys.indexOf(over.id);
        if (from === -1 || to === -1) return;
        setCustomPatternOrder(arrayMove(keys, from, to));
    };

    // Same two buttons as Score Sheets. Patterns are simpler: buildPatternPdf already
    // returns a PDF, so there is no image-to-page step and no cheat sheet to staple on.
    // The filters that narrowed the pile belong in the file name — someone holding the
    // printout has to know it is Saturday's Go 2 patterns and not the whole show.
    // Sets with more than one value are dropped by buildMergedPdfName.
    const goLabelSet = useMemo(
        () => new Set(Array.from(filterGos).map(g => `Go ${g}`)),
        [filterGos],
    );

    const handleBulkDownloadPatterns = async (mode = 'zip') => {
        const selected = orderedPatternEntries.filter(e => selectedPatternIds.has(e.key));
        if (selected.length === 0) return;

        const asOnePdf = mode === 'pdf';
        const total = selected.length;
        setBulkDownloadProgress({ phase: 'rendering', current: 0, total, message: `Rendering patterns: 0 of ${total}...` });

        try {
            const built = [];
            const usedFileNames = new Set();
            const BATCH_SIZE = 4;

            for (let i = 0; i < selected.length; i += BATCH_SIZE) {
                const batch = selected.slice(i, i + BATCH_SIZE);
                const results = await Promise.allSettled(batch.map(async (entry, batchIndex) => {
                    const ordinal = i + batchIndex + 1;
                    const { blob, fileName } = await buildPatternPdf(entry.p);
                    return { ordinal, baseName: `${buildOrdinalPrefix(ordinal, total)}${fileName}`, blob };
                }));

                for (const result of results) {
                    if (result.status === 'fulfilled') built.push(result.value);
                    else console.error('Failed to render pattern:', result.reason);
                }

                setBulkDownloadProgress({
                    phase: 'rendering',
                    current: Math.min(i + BATCH_SIZE, total),
                    total,
                    message: `Rendering patterns: ${Math.min(i + BATCH_SIZE, total)} of ${total}...`,
                });
            }

            built.sort((a, b) => a.ordinal - b.ordinal);
            if (built.length === 0) {
                toast({ title: 'Download failed', description: 'None of the selected patterns could be rendered', variant: 'destructive' });
                return;
            }

            setBulkDownloadProgress({
                phase: 'rendering',
                current: total,
                total,
                message: asOnePdf ? 'Combining into one PDF...' : 'Generating ZIP file...',
            });

            const patternNameFilters = [filterAssociations, filterDisciplines, filterDivisions, filterDates, goLabelSet];

            let content;
            let downloadName;
            if (asOnePdf) {
                content = await mergePdfBlobs(built.map(b => b.blob));
                downloadName = buildMergedPdfName(
                    patternNameFilters,
                    project?.project_name,
                    'Patterns',
                );
            } else {
                const { default: JSZip } = await import('jszip');
                const zip = new JSZip();
                for (const item of built) {
                    // Two patterns can share a title; the ordinal prefix normally separates
                    // them, but keep the guard so a collision can never drop a file.
                    let finalName = item.baseName;
                    let counter = 1;
                    while (usedFileNames.has(finalName)) {
                        const extIdx = item.baseName.lastIndexOf('.');
                        finalName = extIdx > 0
                            ? `${item.baseName.slice(0, extIdx)}_${counter}${item.baseName.slice(extIdx)}`
                            : `${item.baseName}_${counter}`;
                        counter++;
                    }
                    usedFileNames.add(finalName);
                    zip.file(finalName, item.blob);
                }
                content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
                // Same name as the one-PDF version so the two downloads sit together
                // in the Downloads folder and say which day/go they came from.
                downloadName = buildMergedPdfName(patternNameFilters, project?.project_name, 'Patterns')
                    .replace(/\.pdf$/i, '.zip');
            }

            const url = URL.createObjectURL(content);
            const link = document.createElement('a');
            link.href = url;
            link.download = downloadName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 10000);

            const failedCount = total - built.length;
            toast({
                title: 'Download complete',
                description: failedCount > 0
                    ? `Downloaded ${built.length} patterns (${failedCount} failed)`
                    : asOnePdf
                        ? `${built.length} patterns combined into ${downloadName}`
                        : `Downloaded ${built.length} patterns as ZIP`,
            });
        } catch (error) {
            console.error('Bulk pattern download error:', error);
            toast({ title: 'Download failed', description: error.message || 'Failed to download patterns', variant: 'destructive' });
        } finally {
            setBulkDownloadProgress(null);
            setSelectedPatternIds(new Set());
        }
    };

    // mode 'zip'  -> one numbered file per class, packed into a ZIP (unchanged behaviour)
    // mode 'pdf'  -> every class merged into a single PDF, pages in the on-screen order,
    //                so the whole set prints in one job instead of 14 open/print/close rounds.
    // Everything up to packaging is identical, so the two share this function.
    const handleBulkDownloadScoresheets = async (mode = 'zip') => {
        const selected = displayedScoresheets.filter(s => selectedScoresheetIds.has(s.uniqueKey));
        if (selected.length === 0) return;

        setBulkDownloadProgress({ phase: 'detecting', current: 0, total: 0, message: 'Resolving scoresheet images...' });

        try {
            // Resolve the linked show project once for the whole batch — every
            // QR row inserted below uses the same resolution.
            let resultsProjectId = project?.id || null;
            let resultsProjectData = project?.project_data || null;
            const linkedShowId = project?.project_data?.linkedShowProjectId;
            if (linkedShowId) {
                try {
                    const { data: linked } = await supabase
                        .rpc('get_public_project', { p_id: linkedShowId });
                    if (linked) {
                        resultsProjectId = linked.id;
                        resultsProjectData = linked.projectData;
                    } else {
                        console.warn('linkedShowProjectId set but project not found:', linkedShowId);
                    }
                } catch (e) {
                    console.warn('Failed to load linked show project, falling back:', e);
                }
            }

            // Phase 0: Resolve image URLs for all selected scoresheets
            const resolvedScoresheets = [];
            for (const scoresheet of selected) {
                let imageUrl = scoresheet.image_url || null;

                if (!imageUrl && scoresheet.id) {
                    let numericId = null;
                    if (typeof scoresheet.id === 'number') {
                        numericId = scoresheet.id;
                    } else if (typeof scoresheet.id === 'string') {
                        if (scoresheet.id.startsWith('scoresheet-')) {
                            const match = scoresheet.id.match(/\d+/);
                            if (match) numericId = parseInt(match[0]);
                        } else if (!isNaN(parseInt(scoresheet.id))) {
                            numericId = parseInt(scoresheet.id);
                        }
                    }
                    if (numericId) {
                        const { data: ssData } = await supabase
                            .from('tbl_scoresheet')
                            .select('id, image_url')
                            .eq('id', numericId)
                            .maybeSingle();
                        if (ssData?.image_url) imageUrl = ssData.image_url;
                    }
                }

                if (!imageUrl && scoresheet.disciplineName && associationsData.length > 0) {
                    const discipline = projectData.disciplines?.[scoresheet.disciplineIndex];
                    const associationId = discipline?.association_id ||
                        (discipline?.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(k => discipline.selectedAssociations[k]) : null);
                    const association = associationsData.find(a => a.id === associationId);
                    if (association?.abbreviation && scoresheet.disciplineName) {
                        const { data: ssData } = await preferBestScoresheet(
                            supabase
                                .from('tbl_scoresheet')
                                .select('id, image_url, city_state')
                                .eq('association_abbrev', association.abbreviation)
                                .eq('discipline', scoresheet.disciplineName)
                        )
                            .limit(1)
                            .maybeSingle();
                        if (ssData?.image_url) imageUrl = ssData.image_url;
                    }
                }

                resolvedScoresheets.push({ scoresheet, imageUrl });
            }

            const downloadable = resolvedScoresheets.filter(r => r.imageUrl);
            if (downloadable.length === 0) {
                toast({ title: 'No scoresheets available', description: 'Could not find image files for selected scoresheets', variant: 'destructive' });
                setBulkDownloadProgress(null);
                return;
            }

            // Render overlays in parallel batches, then package.
            // There used to be an AI field-detection pass here, one call per unique
            // template, before a single file was written. Nothing consumed the result —
            // the tag is placed by fixed proportion, not by detection — so it was pure
            // waiting time on every bulk download.
            const asOnePdf = mode === 'pdf';
            const BATCH_SIZE = 4;
            let renderedCount = 0;
            const totalToRender = downloadable.length;
            const usedFileNames = new Set();
            // Keyed by ordinal so the merged PDF cannot drift out of screen order even if a
            // batch settles out of sequence.
            const rendered = [];

            setBulkDownloadProgress({
                phase: 'rendering',
                current: 0,
                total: totalToRender,
                message: `Rendering scoresheets: 0 of ${totalToRender}...`
            });

            for (let i = 0; i < downloadable.length; i += BATCH_SIZE) {
                const batch = downloadable.slice(i, i + BATCH_SIZE);

                const batchResults = await Promise.allSettled(
                    batch.map(async ({ scoresheet, imageUrl }, batchIndex) => {
                        // Position in the sorted list — becomes the file name prefix so the
                        // unzipped folder reads in the same order as the screen.
                        const ordinal = i + batchIndex + 1;
                        const overlayData = buildOverlayData(scoresheet);

                        // Insert a QR record per scoresheet — one printed sheet,
                        // one scannable id. If insert fails, skip the QR but
                        // still produce the sheet (degraded functionality > broken).
                        let qrUrl = null;
                        try {
                            const classItemId = findClassItemId(
                                resultsProjectData,
                                scoresheet.disciplineName,
                                scoresheet.divisionName,
                            );
                            const { data: qrInsert, error: qrError } = await supabase
                                .from('score_sheet_qr_codes')
                                .insert({
                                    association: scoresheet.association_abbrev || scoresheet.associationId || null,
                                    class_name: scoresheet.disciplineName || null,
                                    // Keep the discipline in the QR record even though the tag prints it on its own line.
                                    pattern_name: [overlayData.disciplineName, overlayData.className].filter(Boolean).join(' – ') || null,
                                    division: scoresheet.divisionName || null,
                                    judge_name: scoresheet.judgeName || null,
                                    show_name: overlayData.showName || null,
                                    show_date: overlayData.date || null,
                                    image_url: imageUrl,
                                    project_id: resultsProjectId,
                                    class_item_id: classItemId,
                                })
                                .select('id')
                                .single();
                            if (qrError) {
                                console.warn('Bulk QR insert failed; continuing without QR:', qrError);
                            } else {
                                qrUrl = `${window.location.origin}/s/${qrInsert.id}`;
                            }
                        } catch (qrEx) {
                            console.warn('Bulk QR insert threw; continuing without QR:', qrEx);
                        }

                        // PDFs get their cheat sheet page joined on; images get the overlay.
                        const sourceIsPdf = isPdfSource(scoresheet.file_name)
                            || isPdfSource(scoresheet.storage_path)
                            || isPdfSource(imageUrl);
                        let blob = sourceIsPdf
                            ? await buildScoresheetPdfBlob(scoresheet, imageUrl, overlayData, qrUrl)
                            : await applyTextOverlay(imageUrl, overlayData, qrUrl);

                        // Image templates come back as PNG, which pdf-lib cannot merge —
                        // give them a page of their own before the packet is assembled.
                        if (asOnePdf && !sourceIsPdf) blob = await imageBlobToPdfBlob(blob);

                        const fileName = buildScoresheetDownloadName(scoresheet, imageUrl, ordinal, downloadable.length);

                        // Ensure unique filename within ZIP
                        let finalName = fileName;
                        let counter = 1;
                        while (usedFileNames.has(finalName)) {
                            const extIdx = fileName.lastIndexOf('.');
                            finalName = extIdx > 0
                                ? `${fileName.slice(0, extIdx)}_${counter}${fileName.slice(extIdx)}`
                                : `${fileName}_${counter}`;
                            counter++;
                        }
                        usedFileNames.add(finalName);

                        return { ordinal, fileName: finalName, blob };
                    })
                );

                for (const result of batchResults) {
                    if (result.status === 'fulfilled') {
                        rendered.push(result.value);
                    } else {
                        console.error('Failed to render scoresheet:', result.reason);
                    }
                    renderedCount++;
                }

                setBulkDownloadProgress({
                    phase: 'rendering',
                    current: renderedCount,
                    total: totalToRender,
                    message: `Rendering scoresheets: ${renderedCount} of ${totalToRender}...`
                });
            }

            // Phase 3: Package — one merged PDF, or one file per class in a ZIP.
            rendered.sort((a, b) => a.ordinal - b.ordinal);
            if (rendered.length === 0) {
                toast({ title: 'Download failed', description: 'None of the selected scoresheets could be rendered', variant: 'destructive' });
                return;
            }

            setBulkDownloadProgress({
                phase: 'rendering',
                current: totalToRender,
                total: totalToRender,
                message: asOnePdf ? 'Combining into one PDF...' : 'Generating ZIP file...'
            });

            const scoresheetNameFilters = [filterJudges, filterDisciplines, filterDivisions, filterAssociations, filterDates, goLabelSet];

            let content;
            let downloadName;
            if (asOnePdf) {
                content = await mergePdfBlobs(rendered.map(r => r.blob));
                downloadName = buildMergedPdfName(
                    scoresheetNameFilters,
                    project?.project_name,
                );
            } else {
                const { default: JSZip } = await import('jszip');
                const zip = new JSZip();
                rendered.forEach(r => zip.file(r.fileName, r.blob));
                content = await zip.generateAsync({
                    type: 'blob',
                    compression: 'DEFLATE',
                    compressionOptions: { level: 6 }
                });
                downloadName = buildMergedPdfName(scoresheetNameFilters, project?.project_name)
                    .replace(/\.pdf$/i, '.zip');
            }

            const url = URL.createObjectURL(content);
            const link = document.createElement('a');
            link.href = url;
            link.download = downloadName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 10000);

            const addedCount = rendered.length;
            const failedCount = totalToRender - addedCount;
            toast({
                title: 'Download complete',
                description: failedCount > 0
                    ? `Downloaded ${addedCount} scoresheets (${failedCount} failed)`
                    : asOnePdf
                        ? `${addedCount} scoresheets combined into ${downloadName}`
                        : `Downloaded ${addedCount} scoresheets as ZIP`
            });
        } catch (error) {
            console.error('Bulk download error:', error);
            toast({
                title: 'Download failed',
                description: error.message || 'Failed to download scoresheets',
                variant: 'destructive'
            });
        } finally {
            setBulkDownloadProgress(null);
            setSelectedScoresheetIds(new Set());
        }
    };

    // Bulk download the selected cheat sheets / accessory documents as one ZIP,
    // numbered so they unzip in the order shown on screen.
    // mode 'zip' -> one numbered file per document (unchanged behaviour)
    // mode 'pdf' -> every document merged into one packet that prints in a single job.
    const handleBulkDownloadAccessory = async (docs, mode = 'zip') => {
        if (!docs || docs.length === 0) return;
        const asOnePdf = mode === 'pdf';
        setIsDownloadingAccessory(asOnePdf ? 'pdf' : 'zip');
        try {
            const usedNames = new Set();
            const collected = [];

            for (let i = 0; i < docs.length; i++) {
                const doc = docs[i];
                const url = doc.fileUrl || doc.url;
                try {
                    let blob = await (await fetch(url)).blob();

                    if (asOnePdf) {
                        // Cheat sheets are normally PDFs, but older uploads are scans. Anything
                        // that is neither PDF nor image is dropped rather than corrupting the
                        // merge — the toast reports the shortfall so it is not silent.
                        const isPdf = blob.type === 'application/pdf'
                            || isPdfSource(doc.fileName)
                            || isPdfSource(url);
                        if (!isPdf) {
                            if (!blob.type.startsWith('image/')) {
                                console.warn('Skipping document that cannot become a PDF page:', url, blob.type);
                                continue;
                            }
                            blob = await imageBlobToPdfBlob(blob);
                        }
                        collected.push({ blob });
                        continue;
                    }

                    const base = (doc.customName || doc.fileName || `Document ${i + 1}`)
                        .replace(/[<>:"/\\|?*]/g, '-').trim();
                    const extension = (doc.fileName || url).split('.').pop().split(/[?#]/)[0] || 'pdf';
                    let name = `${buildOrdinalPrefix(i + 1, docs.length)}${base}`;
                    if (!name.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) name = `${name}.${extension}`;
                    let finalName = name;
                    let counter = 1;
                    while (usedNames.has(finalName)) {
                        finalName = name.replace(/(\.[^.]+)$/, `_${counter}$1`);
                        counter++;
                    }
                    usedNames.add(finalName);
                    collected.push({ name: finalName, blob });
                } catch (e) {
                    console.error('Could not prepare accessory document:', url, e);
                }
            }

            if (collected.length === 0) {
                toast({ title: 'Download failed', description: 'None of the selected documents could be downloaded.', variant: 'destructive' });
                return;
            }

            let content;
            let downloadName;
            if (asOnePdf) {
                content = await mergePdfBlobs(collected.map(c => c.blob));
                downloadName = buildMergedPdfName([filterDisciplines], project?.project_name, 'Cheat Sheets');
            } else {
                const { default: JSZip } = await import('jszip');
                const zip = new JSZip();
                collected.forEach(c => zip.file(c.name, c.blob));
                content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
                const projectName = (project?.project_name || 'Documents').replace(/[^a-z0-9]/gi, '_');
                downloadName = `${projectName}_Cheat_Sheets.zip`;
            }

            const link = document.createElement('a');
            link.href = URL.createObjectURL(content);
            link.download = downloadName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            { const u = link.href; setTimeout(() => URL.revokeObjectURL(u), 10000); }

            toast({
                title: 'Download complete',
                description: collected.length < docs.length
                    ? `Downloaded ${collected.length} of ${docs.length} document(s)`
                    : asOnePdf
                        ? `${collected.length} document(s) combined into ${downloadName}`
                        : `Downloaded ${collected.length} document(s) as ZIP`,
            });
        } catch (error) {
            console.error('Accessory bulk download error:', error);
            toast({ title: 'Download failed', description: error.message || 'Failed to download documents', variant: 'destructive' });
        } finally {
            setIsDownloadingAccessory(false);
            setSelectedAccessoryKeys(new Set());
        }
    };

    // Bulk move selected scoresheets to folder (batched to avoid stale-state overwrites)
    const handleBulkMoveToFolder = async (folderId) => {
        const selected = displayedScoresheets.filter(s => selectedScoresheetIds.has(s.uniqueKey));
        if (selected.length === 0 || !folderId) return;
        await bulkMoveItemsToFolder(
            selected.map(s => ({ id: s.uniqueKey, type: 'scoresheet', data: s })),
            folderId
        );
        setSelectedScoresheetIds(new Set());
    };

    const handleBulkMovePatternsToFolder = async (folderId) => {
        const selected = filteredPatterns.filter((p, i) => {
            const key = p.uniqueKey || p.id || p.numericId || `pattern-${i}`;
            return selectedPatternIds.has(key);
        });
        if (selected.length === 0 || !folderId) return;
        await bulkMoveItemsToFolder(
            selected.map((p, i) => ({
                id: p.id || p.numericId || p.uniqueKey || `pattern-${i}`,
                type: 'pattern',
                data: p,
            })),
            folderId
        );
        setSelectedPatternIds(new Set());
    };

    // Single-pass move that updates every target folder once, then persists.
    // Item is removed from any other folder it belongs to (move, not copy).
    const bulkMoveItemsToFolder = async (items, folderId) => {
        const targetFolder = folders.find(f => f.id === folderId);
        if (!targetFolder) return;

        const updatedFolders = folders.map(folder => {
            if (folder.id === folderId) {
                const existingKeys = new Set((folder.items || []).map(it => `${it.type}:${it.id}`));
                const additions = items
                    .filter(it => !existingKeys.has(`${it.type}:${it.id}`))
                    .map(it => ({
                        id: it.id,
                        type: it.type,
                        data: it.data,
                        storedAt: new Date().toISOString(),
                    }));
                return { ...folder, items: [...(folder.items || []), ...additions] };
            }
            // Remove items from any other folder so move semantics are honored
            const moveKeys = new Set(items.map(it => `${it.type}:${it.id}`));
            const filtered = (folder.items || []).filter(it => !moveKeys.has(`${it.type}:${it.id}`));
            return filtered.length === (folder.items || []).length ? folder : { ...folder, items: filtered };
        });

        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        toast({
            title: 'Moved to folder',
            description: `Moved ${items.length} item${items.length === 1 ? '' : 's'} to "${targetFolder.name}"`,
        });
    };

    // Helper: get all association IDs for a discipline
    const getDisciplineAssocIdsLocal = (d) => {
        const ids = new Set();
        const projectAssocIds = Object.keys(projectData.associations || {})
            .filter(k => projectData.associations[k])
            .map(k => String(k).toUpperCase());
        const isValidKey = (k) => { const s = String(k || '').trim(); return s && !/^\d+$/.test(s); };
        if (isValidKey(d.association_id)) ids.add(String(d.association_id).toUpperCase());
        if (d.selectedAssociations && typeof d.selectedAssociations === 'object') {
            Object.keys(d.selectedAssociations).forEach(k => { if (d.selectedAssociations[k] && isValidKey(k)) ids.add(String(k).toUpperCase()); });
        }
        if (d.associations && typeof d.associations === 'object' && !Array.isArray(d.associations)) {
            Object.keys(d.associations).forEach(k => { if (d.associations[k] && isValidKey(k)) ids.add(String(k).toUpperCase()); });
        }
        if (ids.size <= 1 && projectAssocIds.length > 1) {
            projectAssocIds.forEach(a => ids.add(a));
        }
        return [...ids];
    };

    // Discipline options filtered by selected associations
    const disciplineOptions = useMemo(() => {
        let disciplines = (projectData.disciplines || []);
        if (filterAssociations.size > 0) {
            disciplines = disciplines.filter(d => {
                const aids = getDisciplineAssocIdsLocal(d);
                return aids.some(a => filterAssociations.has(a));
            });
        }
        return [...new Set(disciplines.map(d => (d?.name || '').trim()))].filter(Boolean).sort();
    }, [projectData, filterAssociations]);

    // Get unique division names from patterns AND project data disciplines
    const allDivisionNamesFromPatterns = patterns.flatMap(p => {
        if (p.divisionNames) {
            return p.divisionNames.replace(/^\(|\)$/g, '').split(',').map(d => d.trim()).filter(Boolean);
        }
        if (p.divisions && Array.isArray(p.divisions)) {
            return p.divisions.map(d => d.name || d.divisionName || d.division || '').filter(Boolean);
        }
        return [];
    });
    // Extract a displayable division name from a division object or string
    // Simplify division names by removing the division-group prefix.
    // Division names are stored as "{Group} - {Level}" (e.g., "Amateur - Amateur (19 & Over)",
    // "Amateur - Novice Amateur", "Youth - Youth 18 & Under").
    // The group prefix is redundant in display — the level conveys the full meaning.
    // Result: "Amateur (19 & Over)", "Novice Amateur", "Youth 18 & Under".
    const simplifyDivisionName = (name) => {
        if (!name) return '';
        const idx = name.indexOf(' - ');
        if (idx === -1) return name;
        const level = name.slice(idx + 3).trim();
        // Use the level part if it's not empty
        if (level) return level;
        return name;
    };

    const extractDivisionName = (div) => {
        if (typeof div === 'string') return simplifyDivisionName(div);
        // Try standard name fields first
        const name = div?.name || div?.divisionName || div?.division || div?.title || '';
        if (name.trim()) return simplifyDivisionName(name.trim());
        // Fallback: extract from ID (custom divisions may have id like "custom-All Breed Open Horse")
        if (typeof div?.id === 'string') {
            const cleaned = div.id.replace(/^custom-/i, '').trim();
            if (cleaned) return simplifyDivisionName(cleaned);
        }
        return '';
    };

    // Derive all available divisions from project data with association tagging
    const allDivisionNamesFromProjectData = useMemo(() => {
        const divs = new Set();
        (projectData.disciplines || []).forEach(discipline => {
            (discipline.patternGroups || []).forEach(group => {
                (group.divisions || []).forEach(div => {
                    const name = extractDivisionName(div);
                    if (name) divs.add(name);
                });
            });
        });
        return [...divs];
    }, [projectData]);

    // Normalize a division name to prevent duplicates like "Open Green Horse" vs "Green Horse"
    const normalizeDivisionName = (name) => {
        if (!name) return '';
        let cleaned = name.trim();
        // Remove leading "Open " prefix when a more specific name follows (e.g., "Open Green Horse" → "Green Horse")
        // But keep standalone "Open" or compound names like "Open All Ages"
        if (/^Open\s+/i.test(cleaned) && !/^Open\s+(All\s+)/i.test(cleaned) && cleaned.split(/\s+/).length > 2) {
            const withoutOpen = cleaned.replace(/^Open\s+/i, '').trim();
            // Only strip if the remainder is a known division name
            if (allDivisionNamesFromProjectData.some(d => d.toLowerCase() === withoutOpen.toLowerCase())) {
                cleaned = withoutOpen;
            }
        }
        return cleaned;
    };

    // Build divisions grouped by association for the dropdown
    const { uniqueDivisions, divisionsByAssociation } = useMemo(() => {
        const assocDivMap = {}; // { ASSOC: Set<divName> }
        const allDivs = new Set();

        (projectData.disciplines || []).forEach(discipline => {
            const assocIds = getDisciplineAssocIdsLocal(discipline);
            (discipline.patternGroups || []).forEach(group => {
                (group.divisions || []).forEach(div => {
                    const rawName = extractDivisionName(div);
                    const divAssoc = typeof div === 'object' && div
                        ? (div.assocId || div.association_id || div.association || '')
                        : '';
                    const name = normalizeDivisionName(rawName);
                    if (!name) return;

                    // Tag this division with its association(s)
                    const divAssocNorm = divAssoc ? String(divAssoc).toUpperCase() : '';
                    const targetAssocs = divAssocNorm ? [divAssocNorm] : assocIds;
                    targetAssocs.forEach(a => {
                        if (!assocDivMap[a]) assocDivMap[a] = new Set();
                        assocDivMap[a].add(name);
                    });
                    allDivs.add(name);
                });
            });
        });

        // Also add pattern-sourced divisions
        allDivisionNamesFromPatterns.forEach(d => {
            const normalized = normalizeDivisionName(d);
            if (normalized) allDivs.add(normalized);
        });

        // Filter by selected associations
        let filteredDivs;
        if (filterAssociations.size > 0) {
            filteredDivs = new Set();
            filterAssociations.forEach(assocId => {
                const divs = assocDivMap[assocId];
                if (divs) divs.forEach(d => filteredDivs.add(d));
            });
        } else {
            filteredDivs = allDivs;
        }

        // Deduplicate: if both "Open Green Horse" and "Green Horse" exist, keep only "Green Horse"
        const finalDivs = [...filteredDivs].sort();
        const deduped = [];
        const lowerSet = new Set(finalDivs.map(d => d.toLowerCase()));
        for (const div of finalDivs) {
            const withOpen = `Open ${div}`;
            // Skip if this is the "Open X" variant and the shorter "X" also exists
            if (/^Open\s+/i.test(div)) {
                const shorter = div.replace(/^Open\s+/i, '').trim();
                if (lowerSet.has(shorter.toLowerCase())) continue;
            }
            deduped.push(div);
        }

        return {
            uniqueDivisions: deduped,
            divisionsByAssociation: assocDivMap,
        };
    }, [projectData, filterAssociations, allDivisionNamesFromPatterns, allDivisionNamesFromProjectData]);

    // Get unique dates from divisionDates and show date range
    // A show only has a Go filter when some class actually runs twice. Without this
    // the dropdown would show up on every single-go show and confuse people.
    const hasTwoGoClasses = useMemo(() => (projectData.disciplines || []).some(disc =>
        Object.values(disc?.divisionGos || {}).some(go => go?.go2Date)
        || (disc?.patternGroups || []).some(g => (g.divisions || []).some(d => d?.goNumber === 2))
    ), [projectData]);

    const uniqueDates = useMemo(() => {
        // Only days that actually have classes scheduled (Go 1 and Go 2). Padding
        // this with every day between start and end listed days holding nothing,
        // so picking one returned an empty list.
        const scheduled = collectScheduledDates(projectData);
        if (scheduled.length > 0) return scheduled;

        // Nothing scheduled yet — fall back to the show range so the filter is
        // still usable while the schedule is being built.
        const dates = new Set();
        if (projectData.startDate) {
            dates.add(projectData.startDate);
            if (projectData.endDate && projectData.endDate !== projectData.startDate) {
                const start = parseLocalDate(projectData.startDate);
                const end = parseLocalDate(projectData.endDate);
                const current = new Date(start);
                while (current <= end) {
                    dates.add(format(current, 'yyyy-MM-dd'));
                    current.setDate(current.getDate() + 1);
                }
            }
        }
        return [...dates].sort();
    }, [projectData]);

    // Get unique judges from patterns and project data
    // (associationJudges, showDetails.judges, officials, groupJudges, patternSelections)
    const allJudgesFromPatterns = patterns.flatMap(p => p.judges || []);
    const allJudgesFromProjectData = useMemo(() => {
        const judges = new Set();
        // From associationJudges
        Object.values(projectData.associationJudges || {}).forEach(assocData => {
            (assocData?.judges || []).forEach(j => {
                if (j?.name) judges.add(j.name.trim());
            });
        });
        // From showDetails.judges (Step 4 "Number of Judges" UI — canonical storage)
        Object.values(projectData.showDetails?.judges || {}).forEach(list => {
            (list || []).forEach(j => { if (j?.name) judges.add(j.name.trim()); });
        });
        // From officials
        (projectData.officials || []).forEach(o => {
            if (o?.role === 'judge' && o?.name) judges.add(o.name.trim());
        });
        // From groupJudges
        Object.values(projectData.groupJudges || {}).forEach(disciplineGroups => {
            if (typeof disciplineGroups === 'object' && !Array.isArray(disciplineGroups)) {
                Object.values(disciplineGroups).forEach(val => {
                    if (typeof val === 'string' && val.trim()) judges.add(val.trim());
                    if (Array.isArray(val)) val.forEach(j => { if (typeof j === 'string' && j.trim()) judges.add(j.trim()); });
                });
            } else if (Array.isArray(disciplineGroups)) {
                disciplineGroups.forEach(j => { if (typeof j === 'string' && j.trim()) judges.add(j.trim()); });
            }
        });
        // From patternSelections (judges assigned at discipline/group level in Step 5)
        Object.values(projectData.patternSelections || {}).forEach(disciplineSels => {
            if (disciplineSels && typeof disciplineSels === 'object') {
                forEachPatternSelection(disciplineSels, (_g, _a, sel) => {
                    if (sel?.type === 'judgeAssigned' && sel?.judgeName?.trim()) {
                        judges.add(sel.judgeName.trim());
                    }
                });
            }
        });
        return [...judges];
    }, [projectData]);
    const uniqueJudges = [...new Set([...allJudgesFromPatterns, ...allJudgesFromProjectData])].filter(Boolean).sort();

    // Get unique associations from project disciplines and build association→judges mapping
    const { uniqueAssociations, judgesByAssociation } = useMemo(() => {
        const assocs = new Set();
        const judgeMap = {}; // { assocId: Set<judgeName> }

        // Collect associations from disciplines
        (projectData.disciplines || []).forEach(d => {
            const aid = d.association_id ||
                (d.selectedAssociations ? Object.keys(d.selectedAssociations).find(k => d.selectedAssociations[k]) : null) ||
                (d.associations ? Object.keys(d.associations).find(k => d.associations[k]) : null);
            if (aid) assocs.add(aid.toUpperCase());
        });
        // Also from project-level associations
        Object.keys(projectData.associations || {}).forEach(k => {
            if (projectData.associations[k]) assocs.add(k.toUpperCase());
        });

        // Build judge→association mapping from associationJudges
        Object.entries(projectData.associationJudges || {}).forEach(([assocId, assocData]) => {
            const key = assocId.toUpperCase();
            if (!judgeMap[key]) judgeMap[key] = new Set();
            (assocData?.judges || []).forEach(j => {
                if (j?.name) judgeMap[key].add(j.name.trim());
            });
        });
        // From showDetails.judges (keyed by association)
        Object.entries(projectData.showDetails?.judges || {}).forEach(([assocId, list]) => {
            const key = assocId.toUpperCase();
            if (!judgeMap[key]) judgeMap[key] = new Set();
            (list || []).forEach(j => { if (j?.name) judgeMap[key].add(j.name.trim()); });
        });

        return {
            uniqueAssociations: [...assocs].sort(),
            judgesByAssociation: judgeMap,
        };
    }, [projectData]);

    // When association filter changes, compute which judges are available
    const filteredJudgeOptions = useMemo(() => {
        if (filterAssociations.size === 0) return uniqueJudges;
        const allowed = new Set();
        filterAssociations.forEach(assocId => {
            const judges = judgesByAssociation[assocId.toUpperCase()];
            if (judges) judges.forEach(j => allowed.add(j));
        });
        // If no judges mapped for selected associations, show all (graceful fallback)
        return allowed.size > 0 ? uniqueJudges.filter(j => allowed.has(j)) : uniqueJudges;
    }, [filterAssociations, judgesByAssociation, uniqueJudges]);

    // Get folder items as patterns/scoresheets when folder is selected
    const folderItemsAsPatterns = useMemo(() => {
        if (selectedSidebarItem === 'folder' && selectedFolderId) {
            const folder = folders.find(f => f.id === selectedFolderId);
            if (folder && folder.items) {
                return folder.items
                    .filter(item => item.type === 'pattern')
                    .map(item => {
                        // Use stored data if available, otherwise try to find in patterns array
                        if (item.data) {
                            return item.data;
                        }
                        // Try to find pattern in main array by ID
                        const foundPattern = patterns.find(p => {
                            const pId = p.id || p.numericId || p.patternId;
                            return (item.id === pId || item.id === String(pId));
                        });
                        return foundPattern;
                    })
                    .filter(Boolean); // Remove any undefined items
            }
        }
        return [];
    }, [selectedSidebarItem, selectedFolderId, folders, patterns]);
    
    const folderItemsAsScoresheets = useMemo(() => {
        if (selectedSidebarItem === 'folder' && selectedFolderId) {
            const folder = folders.find(f => f.id === selectedFolderId);
            if (folder && folder.items) {
                return folder.items
                    .filter(item => item.type === 'scoresheet')
                    .map(item => {
                        // Use stored data if available, otherwise try to find in generated scoresheets
                        if (item.data) {
                            return item.data;
                        }
                        // Try to find scoresheet in generated array by ID or uniqueKey
                        const foundScoresheet = generatedScoresheets.find(s => {
                            const sId = s.id || s.numericId || s.uniqueKey;
                            return (item.id === sId || item.id === String(sId));
                        });
                        return foundScoresheet;
                    })
                    .filter(Boolean); // Remove any undefined items
            }
        }
        return [];
    }, [selectedSidebarItem, selectedFolderId, folders, generatedScoresheets]);

    // Filter patterns based on selected filters
    const filteredPatterns = (selectedSidebarItem === 'folder' && selectedFolderId ? folderItemsAsPatterns : patterns).filter(pattern => {
        // Filter by folder if one is selected - already handled by folderItemsAsPatterns
        if (selectedSidebarItem === 'folder' && selectedFolderId) {
            // Items are already filtered, just apply other filters
        } else if (selectedSidebarItem === 'allItems') {
            // Show all items when "All Items" is selected
        } else if (selectedSidebarItem === 'recentlyViewed') {
            // TODO: Implement recently viewed filter
        } else if (selectedSidebarItem === 'assignedToMe') {
            // TODO: Implement assigned to me filter
        }

        // Association filter - strict: match against the pattern's resolved associationId
        // For dual-affiliated shows, each pattern group has a specific association derived from its groupName
        if (filterAssociations.size > 0) {
            const patternAssocId = String(pattern.associationId || '').toUpperCase();
            const patternGroupName = String(pattern.groupName || '').toUpperCase();

            // First try: exact match on the resolved associationId
            let matched = filterAssociations.has(patternAssocId);

            // Second try: check if groupName starts with a selected association abbreviation
            if (!matched && patternGroupName) {
                matched = Array.from(filterAssociations).some(sel => {
                    const s = sel.toUpperCase();
                    return patternGroupName.startsWith(s + ' ') || patternGroupName === s;
                });
            }

            // Fallback only when the pattern has neither a resolved associationId nor a groupName.
            // Skipping this when associationId is set prevents APHA-only patterns from leaking
            // through an AQHA filter just because their discipline is offered under both
            // associations at the project level (see getDisciplineAssocIdsLocal).
            if (!matched && !patternGroupName && !patternAssocId) {
                const allAssocIds = (pattern.associationIds || []).map(a => String(a).toUpperCase());
                matched = allAssocIds.some(a => filterAssociations.has(a));
            }

            if (!matched) return false;
        }
        // Multi-select discipline filter
        if (filterDisciplines.size > 0) {
            const patternDiscipline = (pattern.discipline || '').trim();
            if (!filterDisciplines.has(patternDiscipline)) return false;
        }
        // Multi-select division filter (match against actual division names)
        if (filterDivisions.size > 0) {
            // Extract individual division names from the pattern
            let patternDivNames = [];
            if (pattern.divisionNames) {
                patternDivNames = pattern.divisionNames.replace(/^\(|\)$/g, '').split(',').map(d => d.trim()).filter(Boolean);
            } else if (pattern.divisions && Array.isArray(pattern.divisions)) {
                patternDivNames = pattern.divisions.map(d => d.name || d.divisionName || d.division || '').filter(Boolean);
            }
            const hasMatchingDivision = patternDivNames.some(divName =>
                Array.from(filterDivisions).some(selected =>
                    divName.toLowerCase() === selected.toLowerCase()
                )
            );
            if (!hasMatchingDivision) return false;
        }
        // Date filter
        if (filterDates.size > 0) {
            const patternDates = pattern.classDates?.length
                ? pattern.classDates
                : (pattern.classDate ? [pattern.classDate] : []);
            if (!patternDates.some(d => filterDates.has(d))) return false;
        }
        if (filterGos.size > 0) {
            // A class with no go number runs once, so it belongs to Go 1.
            if (!filterGos.has(pattern.goNumber || 1)) return false;
        }
        return true;
    }).sort((a, b) => {
        if (sortBy === 'newest') {
            return (b.numericId || b.id || 0) - (a.numericId || a.id || 0);
        } else if (sortBy === 'oldest') {
            return (a.numericId || a.id || 0) - (b.numericId || b.id || 0);
        } else if (sortBy === 'name') {
            return (a.name || '').localeCompare(b.name || '');
        }
        return 0;
    });

    // Pair every pattern with the key its checkbox already uses. The index fallback is the
    // position in filteredPatterns, so the key stays put no matter where the row is dragged.
    const patternEntries = filteredPatterns.map((p, i) => ({
        p,
        i,
        key: p.uniqueKey || p.id || p.numericId || `pattern-${i}`,
    }));

    // Hand-placed order wins. Anything that was not on screen when the order was set lands
    // after the placed rows rather than jumping to the front of the print pile.
    const orderedPatternEntries = (() => {
        if (!customPatternOrder) return patternEntries;
        const position = new Map(customPatternOrder.map((key, idx) => [key, idx]));
        const placed = (e) => position.has(e.key) ? position.get(e.key) : Number.MAX_SAFE_INTEGER;
        return [...patternEntries].sort((a, b) => placed(a) - placed(b) || a.i - b.i);
    })();

    // Display scoresheets: use generated list (already filtered at generation time), with sorting.
    // Defensively filter by all active filters so stale rows from a previous generation
    // don't leak through while a regeneration is in flight.
    const displayedScoresheets = useMemo(() => {
        const base = selectedSidebarItem === 'folder' && selectedFolderId
            ? folderItemsAsScoresheets
            : generatedScoresheets;

        const list = base.filter(s => {
            // Association filter
            if (filterAssociations.size > 0) {
                const abbrev = String(s.association_abbrev || s.associationId || '').toUpperCase();
                if (!filterAssociations.has(abbrev)) return false;
            }
            // Discipline filter
            if (filterDisciplines.size > 0) {
                if (!filterDisciplines.has((s.disciplineName || '').trim())) return false;
            }
            // Division filter
            if (filterDivisions.size > 0) {
                if (!Array.from(filterDivisions).some(sel => sel.toLowerCase() === (s.divisionName || '').toLowerCase())) return false;
            }
            // Judge filter
            if (filterJudges.size > 0) {
                if (!filterJudges.has((s.judgeName || '').trim())) return false;
            }
            return true;
        });

        const compare = (x, y) => String(x || '').localeCompare(String(y || ''), undefined, { numeric: true });

        // A hand-placed order beats every sort key. Rows that were not on screen when the
        // order was set — a widened filter, a regenerated sheet — land after the placed
        // ones rather than silently jumping to the front of the print pile.
        if (scoresheetSortBy === 'custom' && customScoresheetOrder) {
            const position = new Map(customScoresheetOrder.map((key, i) => [key, i]));
            const placed = (s) => position.has(s.uniqueKey) ? position.get(s.uniqueKey) : Number.MAX_SAFE_INTEGER;
            return [...list].sort((a, b) =>
                placed(a) - placed(b)
                || compare(a.disciplineName, b.disciplineName)
                || compare(a.divisionName, b.divisionName)
                || compare(a.judgeName, b.judgeName)
            );
        }

        // One sort key, as Robert asked — no layered sorting. Everything after the chosen
        // key is only a tiebreak, so rows that share a key still read tidily and the
        // download order matches the screen exactly.
        const sortKey = (s) => {
            if (scoresheetSortBy === 'association') return s.associationId || s.association_abbrev || '';
            if (scoresheetSortBy === 'division') return s.divisionName || '';
            if (scoresheetSortBy === 'judge') return s.judgeName || '';
            if (scoresheetSortBy === 'discipline') return s.disciplineName || '';
            if (scoresheetSortBy === 'date') return s.classDate || '';
            if (scoresheetSortBy === 'name') return s.displayName || '';
            return '';
        };
        return [...list].sort((a, b) =>
            compare(sortKey(a), sortKey(b))
            || compare(a.disciplineName, b.disciplineName)
            || compare(a.divisionName, b.divisionName)
            || (a.goNumber || 0) - (b.goNumber || 0)
            || compare(a.judgeName, b.judgeName)
        );
    }, [generatedScoresheets, folderItemsAsScoresheets, selectedSidebarItem, selectedFolderId, scoresheetSortBy, customScoresheetOrder, filterAssociations, filterDisciplines, filterDivisions, filterJudges]);
    
    // Fetch data when dialog opens or tabs change
    useEffect(() => {
        if (activeTab === 'patternBook' && activeSubTab === 'patterns') {
            fetchPatterns();
        } else if (activeTab === 'patternBook' && activeSubTab === 'scoreSheets' && generatedScoresheets.length === 0 && !isGeneratingScoresheets) {
            // Auto-generate all score sheets on first tab visit
            generateScoresheets();
        }
    }, [activeTab, activeSubTab]);

    // Pull the cheat sheets that match this show's disciplines when the Accessory Documents tab opens.
    useEffect(() => {
        if (activeSubTab !== 'accessory') return undefined;
        let cancelled = false;

        const loadAccessoryDocs = async () => {
            const showDisciplines = project?.project_data?.disciplines || [];
            const wanted = new Map(); // association abbreviation -> discipline names

            for (const discipline of showDisciplines) {
                if (!discipline?.name) continue;
                const associationId = discipline.association_id ||
                    (discipline.selectedAssociations
                        ? Object.keys(discipline.selectedAssociations).find(k => discipline.selectedAssociations[k])
                        : null);
                const abbrev = associationsData.find(a => a.id === associationId)?.abbreviation;
                if (!abbrev) continue;
                if (!wanted.has(abbrev)) wanted.set(abbrev, new Set());
                wanted.get(abbrev).add(discipline.name);
            }

            if (wanted.size === 0) {
                if (!cancelled) setLibraryAccessoryDocs([]);
                return;
            }

            const docs = [];
            for (const [abbrev, names] of wanted) {
                const { data } = await preferBestScoresheet(
                    supabase
                        .from('tbl_scoresheet')
                        .select('id, image_url, file_name, discipline, association_abbrev, city_state')
                        .eq('association_abbrev', abbrev)
                        .in('discipline', Array.from(names)),
                    ACCESSORY_DOC_TYPE
                );
                for (const row of dedupeByDiscipline((data || []).filter(r => r.image_url))) {
                    docs.push({
                        filePath: `library-${row.id}`,
                        fileUrl: row.image_url,
                        fileName: row.file_name,
                        customName: `${row.discipline} - Cheat Sheet`,
                        discipline: row.discipline,
                        association: row.association_abbrev,
                        tags: [row.association_abbrev, row.discipline].filter(Boolean),
                    });
                }
            }

            if (!cancelled) setLibraryAccessoryDocs(docs);
        };

        loadAccessoryDocs().catch(err => console.error('Error loading accessory documents:', err));
        return () => { cancelled = true; };
    }, [activeSubTab, project, associationsData]);

    // Auto-regenerate score sheets when filters change
    useEffect(() => {
        if (activeTab === 'patternBook' && activeSubTab === 'scoreSheets') {
            generateScoresheets();
        }
    }, [filterDisciplines, filterDivisions, filterJudges, filterDates, filterGos, filterAssociations]);

    const fetchPatterns = async () => {
        setIsLoadingPatterns(true);
        try {
            const disciplines = projectData.disciplines || [];
            const patternSelections = projectData.patternSelections || {};
            const patternsList = [];
            const processedPatterns = new Set();
            
            
            // Collect numeric pattern IDs for database lookup
            const numericPatternIds = new Set();
            
            // First pass: collect numeric pattern IDs from all possible patternSelections structures
            // Iterate through all patternSelections keys to find patterns
            Object.keys(patternSelections).forEach(disciplineKey => {
                const disciplineSelections = patternSelections[disciplineKey];
                if (!disciplineSelections || typeof disciplineSelections !== 'object') return;

                // Iterate through all groups (and assoc-scoped entries) in this discipline selection
                forEachPatternSelection(disciplineSelections, (_groupKey, _abbrev, patternSelection) => {
                    if (!patternSelection) return;

                    const patternId = typeof patternSelection === 'object'
                        ? (patternSelection.patternId ?? patternSelection.pattern_id ?? patternSelection.id)
                        : patternSelection;

                    // Extract numeric ID — same rules as the build-pass below
                    if (typeof patternId === 'number') {
                        numericPatternIds.add(patternId);
                    } else if (typeof patternId === 'string') {
                        if (/^\d+$/.test(patternId)) {
                            numericPatternIds.add(parseInt(patternId));
                        } else {
                            const m = patternId.match(/\d+/g);
                            if (m) {
                                const real = m.find(x => x.length <= 6) || m[0];
                                numericPatternIds.add(parseInt(real));
                            }
                        }
                    }
                });
            });

            // Also try the old structure (by index/id/name) for backward compatibility
            for (let disciplineIndex = 0; disciplineIndex < disciplines.length; disciplineIndex++) {
                const discipline = disciplines[disciplineIndex];
                const disciplineName = discipline.name || 'Unknown Discipline';
                const associationId = discipline.association_id || 
                    (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null);
                
                let disciplineSelections = patternSelections[disciplineIndex] 
                    || patternSelections[`${disciplineIndex}`]
                    || patternSelections[discipline.id] 
                    || patternSelections[discipline.name];
                
                // Try to find by matching key format
                if (!disciplineSelections && disciplineName && associationId) {
                    const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                    const matchingKey = Object.keys(patternSelections).find(key => {
                        return key.includes(disciplineNameNormalized) && key.includes(associationId);
                    });
                    if (matchingKey) {
                        disciplineSelections = patternSelections[matchingKey];
                    }
                }
                
                if (!disciplineSelections) continue;
                
                const groups = discipline.patternGroups || [];
                for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
                    const group = groups[groupIndex];
                    const groupId = group.id || `pattern-group-${groupIndex}`;
                    
                    const discAbbrev = associationId ? String(associationId).toUpperCase() : null;
                    let patternSelection = getPatternSelectionForAssoc(disciplineSelections, groupIndex, discAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, `${groupIndex}`, discAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, groupId, discAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, group.id, discAbbrev);

                    // Try to find by group ID pattern
                    if (!patternSelection && groupId) {
                        const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                            return key === groupId || key === `group-${groupIndex}`;
                        });
                        if (matchingGroupKey) {
                            patternSelection = getPatternSelectionForAssoc(disciplineSelections, matchingGroupKey, discAbbrev);
                        }
                    }

                    if (!patternSelection) continue;

                    const libraryId = toLibraryPatternId(selectionPatternRef(patternSelection));
                    if (libraryId !== null) numericPatternIds.add(libraryId);
                }
            }
            
            // Fetch pattern details from database for numeric IDs (including file URLs and images)
            let patternDetailsMap = {};
            if (numericPatternIds.size > 0) {
                // First try to get from tbl_pattern_media for images and PDF URLs
                const { data: patternMediaData } = await supabase
                    .from('tbl_pattern_media')
                    .select('pattern_id, image_url, file_url')
                    .in('pattern_id', Array.from(numericPatternIds));

                if (patternMediaData) {
                    patternMediaData.forEach(pm => {
                        patternDetailsMap[pm.pattern_id] = {
                            image_url: pm.image_url,
                            pdf_url: pm.file_url || pm.image_url,
                            download_url: pm.file_url || pm.image_url
                        };
                    });
                }
                
                // Then get pattern details from tbl_patterns
                const { data: patternData, error: patDetailError } = await supabase
                    .from('tbl_patterns')
                    .select('id, pdf_file_name, pattern_version, discipline, association_name')
                    .in('id', Array.from(numericPatternIds));
                
                if (!patDetailError && patternData) {
                    patternData.forEach(p => {
                        if (patternDetailsMap[p.id]) {
                            patternDetailsMap[p.id] = {
                                ...patternDetailsMap[p.id],
                                ...p,
                                image_url: patternDetailsMap[p.id].image_url,
                                pdf_url: patternDetailsMap[p.id].pdf_url,
                                download_url: patternDetailsMap[p.id].download_url
                            };
                        } else {
                            patternDetailsMap[p.id] = { ...p };
                        }
                    });
                }
                
                // Also fetch from tbl_pattern_media if we still don't have image_url or pdf_url
                const missingData = Array.from(numericPatternIds).filter(id => 
                    !patternDetailsMap[id] || (!patternDetailsMap[id].image_url && !patternDetailsMap[id].pdf_url)
                );
                if (missingData.length > 0) {
                    const { data: additionalMedia } = await supabase
                        .from('tbl_pattern_media')
                        .select('pattern_id, file_url, image_url')
                        .in('pattern_id', missingData);
                    
                    if (additionalMedia) {
                        additionalMedia.forEach(pm => {
                            if (!patternDetailsMap[pm.pattern_id]) {
                                patternDetailsMap[pm.pattern_id] = {};
                            }
                            if (!patternDetailsMap[pm.pattern_id].image_url && pm.image_url) {
                                patternDetailsMap[pm.pattern_id].image_url = pm.image_url;
                            }
                            if (!patternDetailsMap[pm.pattern_id].pdf_url) {
                                patternDetailsMap[pm.pattern_id].pdf_url = pm.file_url || pm.image_url;
                            }
                            if (!patternDetailsMap[pm.pattern_id].download_url) {
                                patternDetailsMap[pm.pattern_id].download_url = pm.file_url || pm.image_url;
                            }
                        });
                    }
                }
            }
            
            // Build patterns list with all details from project_data
            for (let disciplineIndex = 0; disciplineIndex < disciplines.length; disciplineIndex++) {
                const discipline = disciplines[disciplineIndex];
                
                // Get discipline name
                const disciplineName = discipline.name || 'Unknown Discipline';
                
                // Get association for this discipline
                const associationId = discipline.association_id || 
                    (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null) ||
                    (discipline.associations ? Object.keys(discipline.associations).find(key => discipline.associations[key]) : null);
                
                // Try multiple ways to find discipline selections
                // First try by direct discipline.id (most reliable for unique discipline keys like "VRH-RHC-Ranch-Reining-AQHA-1767684438175")
                let disciplineSelections = patternSelections[discipline.id];
                
                // Then try by index or string index
                if (!disciplineSelections) {
                    disciplineSelections = patternSelections[disciplineIndex] 
                        || patternSelections[`${disciplineIndex}`]
                        || patternSelections[discipline.name];
                }
                
                // If not found, try to find by matching key format: "Discipline-Name-Association-Timestamp"
                if (!disciplineSelections && disciplineName && associationId) {
                    const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                    const associationAbbrev = associationId;
                    
                    // Find matching key in patternSelections - check all possible matching strategies
                    const matchingKey = Object.keys(patternSelections).find(key => {
                        // Skip numeric keys (indices)
                        if (!isNaN(parseInt(key))) return false;
                        // Match format: "Discipline-Name-Association-..." or "Discipline-Name-AssociationAbbrev-..."
                        const keyNormalized = key.toLowerCase();
                        const disciplineNormalized = disciplineNameNormalized.toLowerCase();
                        return keyNormalized.includes(disciplineNormalized) && keyNormalized.includes(associationAbbrev.toLowerCase());
                    });
                    
                    if (matchingKey) {
                        disciplineSelections = patternSelections[matchingKey];
                    }
                }
                
                if (!disciplineSelections) {
                   
                    continue;
                }
                
                const groups = discipline.patternGroups || [];
                const groupJudges = projectData.groupJudges?.[disciplineIndex] || projectData.groupJudges?.[`${disciplineIndex}`] || {};
                

                
                for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
                    const group = groups[groupIndex];
                    // Hide group name when there's only 1 group (no manual grouping)
                    const groupName = groups.length > 1 ? (group.name || `Group ${groupIndex + 1}`) : '';
                    const groupId = group.id || `pattern-group-${groupIndex}`;

                    const buildDiscAbbrev = associationId ? String(associationId).toUpperCase() : null;
                    // Try multiple ways to find pattern selection (assoc-aware)
                    let patternSelection = getPatternSelectionForAssoc(disciplineSelections, groupIndex, buildDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, `${groupIndex}`, buildDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, groupId, buildDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, group.id, buildDiscAbbrev)
                        || (Array.isArray(disciplineSelections) ? disciplineSelections[groupIndex] : null);

                    // If not found, try to find by group ID pattern (e.g., "pattern-group-1767684453160")
                    if (!patternSelection && groupId) {
                        const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                            return key === groupId || key === `group-${groupIndex}`;
                        });

                        if (matchingGroupKey) {
                            patternSelection = getPatternSelectionForAssoc(disciplineSelections, matchingGroupKey, buildDiscAbbrev);
                        }
                    }

                    // Single-group fallback: use first available selection
                    if (!patternSelection && groups.length === 1) {
                        const firstKey = Object.keys(disciplineSelections)[0];
                        if (firstKey) patternSelection = getPatternSelectionForAssoc(disciplineSelections, firstKey, buildDiscAbbrev);
                    }

                    if (!patternSelection) {
                        if (!discipline.pattern) continue;
                        patternSelection = {};
                    }
                    const patternStatus = patternSelectionStatus(patternSelection);


                    // Get pattern ID - prefer the explicit numeric patternId / pattern_id field.
                    // String IDs like "pattern-2-1767684438175" embed timestamps that the old
                    // regex would mis-parse, causing pattern #2 to be replaced by pattern #1, etc.
                    let patternId = typeof patternSelection === 'object'
                        ? (patternSelection.patternId ?? patternSelection.pattern_id ?? patternSelection.id)
                        : patternSelection;

                    // Get version from patternSelection if available
                    const patternVersion = typeof patternSelection === 'object'
                        ? (patternSelection.version || patternSelection.patternVersion || patternSelection.pattern_version || 'ALL')
                        : 'ALL';

                    const numericPatternId = patternStatus === 'uploaded' ? null : toLibraryPatternId(patternId);

                    // Original patterns ("op:<uuid>") keep their picture on the patterns row,
                    // and an uploaded custom file is its own picture.
                    let ownImageUrl = null;
                    let ownFileUrl = null;
                    if (patternStatus === 'uploaded') {
                        ownFileUrl = patternSelection.uploadedFileUrl;
                        if (!isPdfSource(patternSelection.uploadedFileName || ownFileUrl)) ownImageUrl = ownFileUrl;
                    } else if (String(patternId || '').startsWith('op:')) {
                        const { data: opRow } = await supabase.from('patterns').select('preview_image_url').eq('id', String(patternId).slice(3)).maybeSingle();
                        ownImageUrl = opRow?.preview_image_url || null;
                        ownFileUrl = ownImageUrl;
                    }
                    
                    
                    // Get pattern detail from database if we have numeric ID
                    const patternDetail = numericPatternId ? patternDetailsMap[numericPatternId] : null;
                    
                    if (patternDetail) {
                    } else if (numericPatternId) {
                    }
                    
                    // Extract divisions for this group (include assocId — the canonical
                    // field written by the Pattern Book Builder on each group division).
                    const divisions = Array.isArray(group.divisions) ? group.divisions : [];
                    const extractedDivisions = divisions.map(div => {
                        const name = extractDivisionName(div);
                        const association = (typeof div === 'object' && div)
                            ? (div.assocId || div.association || div.assocName || div.association_id || '')
                            : '';
                        return { name, association };
                    }).filter(div => div.name && div.name.trim() !== '');
                    
                    // Get pattern name - prioritize patternSelection.patternName, then database, then fallback
                    let patternDisplayName = '';
                    
                    if (isAwaitingPattern(patternStatus)) {
                        patternDisplayName = AWAITING_PATTERN_LABELS[patternStatus];
                    }
                    // First, check if patternSelection has patternName (from project_data)
                    else if (typeof patternSelection === 'object' && patternSelection.patternName) {
                        patternDisplayName = patternSelection.patternName;
                        // Clean up the name (remove .pdf extension if present)
                        if (patternDisplayName.endsWith('.pdf')) {
                            patternDisplayName = patternDisplayName.replace('.pdf', '');
                        }
                        patternDisplayName = patternDisplayName.replace(/_/g, ' ').trim();
                    }
                    // Second, check database patternDetail
                    else if (patternDetail && patternDetail.pdf_file_name) {
                        patternDisplayName = patternDetail.pdf_file_name.replace('.pdf', '').replace(/_/g, ' ').trim();
                    }
                    // Third, try to use patternId if it's meaningful
                    else if (patternId) {
                        if (typeof patternId === 'string' && patternId.length > 0 && !patternId.match(/^pattern-?\d+/i)) {
                            // Use patternId as name if it's a meaningful string identifier
                            patternDisplayName = patternId;
                        } else if (typeof patternId === 'number' || (typeof patternId === 'string' && !isNaN(parseInt(patternId)))) {
                            // If it's just a number, use it with "Pattern" prefix
                            const numId = typeof patternId === 'number' ? patternId : parseInt(patternId);
                            patternDisplayName = `Pattern ${numId}`;
                        } else {
                            patternDisplayName = `Pattern ${numericPatternId || patternsList.length + 1}`;
                        }
                    }
                    // Last resort: use numeric ID or index
                    else {
                        patternDisplayName = `Pattern ${numericPatternId || patternsList.length + 1}`;
                    }
                    
                    // Use patternDisplayName as the main name (discipline is shown separately in UI)
                    // Only add discipline suffix if patternDisplayName is generic like "Pattern 1", "Pattern 2"
                    const isGenericName = patternDisplayName.match(/^Pattern\s+\d+$/i);
                    const patternName = isGenericName 
                        ? `${patternDisplayName} - ${disciplineName}` 
                        : patternDisplayName;
                    
                    // Get judges for this group
                    const judgesForGroup = groupJudges[groupIndex] || groupJudges[`${groupIndex}`] || [];
                    const judgeNames = Array.isArray(judgesForGroup) 
                        ? judgesForGroup 
                        : (judgesForGroup ? [judgesForGroup] : []);
                    
                    // Compute classDate from the group's divisions (Go-aware — a Go 2
                    // division's date lives on divisionGos, not divisionDates)
                    let classDate = null;
                    const groupDivisions = group.divisions || [];
                    for (const div of groupDivisions) {
                        const divDate = resolveDivisionDate(discipline, div);
                        if (divDate) {
                            classDate = divDate;
                            break;
                        }
                    }
                    if (!classDate) {
                        classDate = projectData.groupDueDates?.[disciplineIndex]?.[groupIndex] || projectData.startDate || null;
                    }

                    // One class can hold divisions running on different days, so the date
                    // filter has to match any of them — not just the first division's day.
                    const classDates = [...new Set(
                        groupDivisions.flatMap(div => resolveDivisionDates(discipline, div))
                    )];
                    if (classDates.length === 0 && classDate) classDates.push(classDate);

                    // A group is a "Go 1" or "Go 2" group only when every division in it
                    // carries the same go number. Mixed or untagged groups have no go.
                    const groupGoNumbers = [...new Set(
                        groupDivisions.map(div => (typeof div === 'object' ? div?.goNumber : null)).filter(Boolean)
                    )];
                    const goNumber = groupGoNumbers.length === 1 ? groupGoNumbers[0] : null;

                    // Create unique key based on content, not just indices, to prevent duplicates
                    const uniqueKey = `${disciplineName}-${groupName}-${numericPatternId || patternId || `no-pattern-${disciplineIndex}-${groupIndex}`}-${patternVersion || 'default'}`;

                    // Resolve the pattern-card's association up-front so the badge and the
                    // divisionNames filter always agree. Priority order:
                    //   1. Group-name prefix (explicit user tagging, e.g. "APHA WR Novice")
                    //   2. Actual divisions inside the group — their assocId plus name-based
                    //      forced rules (e.g. "Green Horse" / "Novice Amateur" are APHA-only;
                    //      "Level 1" / "Open All Aged" / bare "Amateur" are AQHA-only)
                    //   3. Discipline-level association fallback
                    const resolvedPatternAssoc = (() => {
                        const allAssocIds = getDisciplineAssocIdsLocal(discipline);
                        if (groupName && allAssocIds.length > 0) {
                            const gn = groupName.toUpperCase();
                            const matchedAssoc = allAssocIds.find(a => gn.startsWith(a + ' ') || gn === a);
                            if (matchedAssoc) return matchedAssoc;
                        }
                        const divAssocs = new Set();
                        divisions.forEach(div => {
                            if (typeof div === 'object' && div) {
                                const aid = div.assocId || div.association_id || div.association || div.assocName;
                                if (aid) divAssocs.add(String(aid).toUpperCase());
                            }
                            const forced = getForcedAssocForDivision(extractDivisionName(div));
                            if (forced) divAssocs.add(forced);
                        });
                        if (divAssocs.size === 1) return [...divAssocs][0];
                        if (divAssocs.size > 1) {
                            const discUpper = allAssocIds.map(a => String(a).toUpperCase());
                            const match = [...divAssocs].find(a => discUpper.includes(a));
                            if (match) return match;
                            return [...divAssocs][0];
                        }
                        return buildDiscAbbrev || patternDetail?.association_id || discipline.association_id;
                    })();

                    // Always add pattern if we have a selection (even if not in database)
                    if (!processedPatterns.has(uniqueKey)) {
                        patternsList.push({
                            uniqueKey,
                            id: numericPatternId || patternId || `pattern-${disciplineIndex}-${groupIndex}`,
                            numericId: numericPatternId, // Store numeric ID separately for downloads
                            originalPatternId: patternId, // Store original pattern ID
                            patternStatus,
                            uploadedFileName: patternSelection?.uploadedFileName || null,
                            name: patternName, // Full name for display
                            discipline: disciplineName,
                            disciplineIndex: disciplineIndex,
                            patternName: patternDisplayName, // Clean pattern name (without discipline suffix)
                            patternVersion: patternVersion || patternDetail?.pattern_version || 'ALL',
                            version: patternVersion, // Store version from patternSelection
                            associationId: resolvedPatternAssoc,
                            association_name: patternDetail?.association_name || null,
                            associationIds: getDisciplineAssocIdsLocal(discipline),
                            groupName: groupName,
                            groupId: group.id,
                            groupIndex: groupIndex,
                            classDate, // Per-class competition date
                            classDates, // Every day this class runs (Go 1 / Go 2, mixed-day groups)
                            goNumber, // 1 or 2 when this class is one go of a two-go class
                            divisions: extractedDivisions,
                            divisionNames: (() => {
                                // Use the same resolved assoc as the badge so divisions
                                // shown on the card match the assoc that's displayed.
                                const patAssocUpper = String(resolvedPatternAssoc || '').toUpperCase();
                                return [...new Set(extractedDivisions.map(d => {
                                    const name = d.name || '';
                                    // Skip divisions that belong to a different association
                                    const forced = getForcedAssocForDivision(name);
                                    if (forced && patAssocUpper && forced !== patAssocUpper) return null;
                                    const parts = name.split(' - ');
                                    return parts.length > 1 ? parts.slice(1).join(' - ') : name;
                                }).filter(Boolean))].join(', ');
                            })(),
                            judges: judgeNames,
                            judgeNames: judgeNames.join(', '),
                            image_url: ownImageUrl || patternDetail?.image_url || null, // Pattern image for display
                            pdf_url: ownFileUrl || patternDetail?.pdf_url || patternDetail?.download_url || patternDetail?.url || patternDetail?.image_url || null // URL for download
                        });
                        processedPatterns.add(uniqueKey);
                      
                    }
                }
            }
            
            setPatterns(patternsList);
        } catch (error) {
            console.error('Error fetching patterns:', error);
        } finally {
            setIsLoadingPatterns(false);
        }
    };
    
    const fetchScoresheets = async () => {
        setIsLoadingScoresheets(true);
        try {
            const disciplines = projectData.disciplines || [];
            const patternSelections = projectData.patternSelections || {};
            const scoresheetsList = [];
            const processedScoresheets = new Set();
            

            
            // Fetch associations data
            const { data: associationsData } = await supabase
                .from('associations')
                .select('id, abbreviation, name');
            
            const associationsMap = {};
            (associationsData || []).forEach(a => {
                associationsMap[a.id] = a;
                associationsMap[a.abbreviation] = a;
            });
            
            // Step 1: Collect all pattern IDs from patternSelections (same as Step6_Preview)
            const selectedPatternIds = [];
            const patternIdToDisciplineMap = {};
            
            for (let disciplineIndex = 0; disciplineIndex < disciplines.length; disciplineIndex++) {
                const discipline = disciplines[disciplineIndex];
                const disciplineName = discipline.name || 'Unknown Discipline';
                
                // Get association for this discipline
                const associationId = discipline.association_id || 
                    (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null) ||
                    (discipline.associations ? Object.keys(discipline.associations).find(key => discipline.associations[key]) : null);
                
                // Try multiple ways to find discipline selections
                // First try by direct discipline.id (most reliable for unique discipline keys)
                let disciplineSelections = patternSelections[discipline.id];
                
                // Then try by index or string index
                if (!disciplineSelections) {
                    disciplineSelections = patternSelections[disciplineIndex] 
                        || patternSelections[`${disciplineIndex}`]
                        || patternSelections[discipline.name];
                }
                
                // If not found, try to find by matching key format: "Discipline-Name-Association-Timestamp"
                if (!disciplineSelections && disciplineName && associationId) {
                    const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                    const matchingKey = Object.keys(patternSelections).find(key => {
                        // Skip numeric keys
                        if (!isNaN(parseInt(key))) return false;
                        const keyNormalized = key.toLowerCase();
                        const disciplineNormalized = disciplineNameNormalized.toLowerCase();
                        return keyNormalized.includes(disciplineNormalized) && keyNormalized.includes(associationId.toLowerCase());
                    });
                    if (matchingKey) {
                        disciplineSelections = patternSelections[matchingKey];
                    }
                }
                
                if (!disciplineSelections) continue;
                
                const groups = discipline.patternGroups || [];
                const ssDiscAbbrev = associationId ? String(associationId).toUpperCase() : null;
                for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
                    const group = groups[groupIndex];
                    const groupId = group.id || `pattern-group-${groupIndex}`;

                    // Try multiple ways to find pattern selection (assoc-aware)
                    let patternSelection = getPatternSelectionForAssoc(disciplineSelections, groupIndex, ssDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, `${groupIndex}`, ssDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, groupId, ssDiscAbbrev)
                        || getPatternSelectionForAssoc(disciplineSelections, group.id, ssDiscAbbrev);

                    // If not found, try to find by group ID pattern
                    if (!patternSelection && groupId) {
                        const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                            return key === groupId || key === `group-${groupIndex}`;
                        });
                        if (matchingGroupKey) {
                            patternSelection = getPatternSelectionForAssoc(disciplineSelections, matchingGroupKey, ssDiscAbbrev);
                        }
                    }

                    if (!patternSelection) continue;

                    const patternId = typeof patternSelection === 'object'
                        ? (patternSelection.patternId ?? patternSelection.pattern_id ?? patternSelection.id)
                        : patternSelection;

                    // Extract numeric pattern ID — prefer numeric, avoid timestamp digits
                    let numericPatternId = null;
                    if (typeof patternId === 'number') {
                        numericPatternId = patternId;
                    } else if (typeof patternId === 'string') {
                        if (/^\d+$/.test(patternId)) {
                            numericPatternId = parseInt(patternId);
                        } else {
                            const matches = patternId.match(/\d+/g);
                            if (matches && matches.length > 0) {
                                const real = matches.find(m => m.length <= 6) || matches[0];
                                numericPatternId = parseInt(real);
                            }
                        }
                    }

                    if (numericPatternId) {
                        selectedPatternIds.push(numericPatternId);
                        // Key by pattern + discipline+group so APHA/AQHA don't collide
                        const mapKey = `${numericPatternId}__${disciplineIndex}__${groupIndex}`;
                        patternIdToDisciplineMap[mapKey] = {
                            disciplineIndex,
                            disciplineName,
                            groupIndex,
                            groupName: groups[groupIndex]?.name || `Group ${groupIndex + 1}`,
                            association_id: associationId,
                            discipline: discipline
                        };
                    }
                }
            }
            
            const uniquePatternIds = [...new Set(selectedPatternIds)].filter(id => !isNaN(id) && isFinite(id));
            
            // Step 2: Fetch scoresheets by pattern_id, indexed by (pattern_id, association)
            // so an APHA + AQHA pair sharing the same pattern_id don't overwrite each other.
            const scoresheetMap = {}; // key: `${pattern_id}__${association_abbrev}` (lowercase)
            const scoresheetByPattern = {}; // fallback: pattern_id -> first scoresheet seen

            const ssKey = (pid, abbrev) => `${pid}__${String(abbrev || '').toLowerCase()}`;

            if (uniquePatternIds.length > 0) {
                try {
                    const { data: scoresheetData, error: scoresheetError } = await supabase
                        .from('tbl_scoresheet')
                        .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                        .in('pattern_id', uniquePatternIds);

                    if (scoresheetError) {
                        console.error('Error fetching scoresheets by pattern_id:', scoresheetError);
                    }

                    if (scoresheetData && scoresheetData.length > 0) {
                        scoresheetData.forEach(s => {
                            if (s.pattern_id) {
                                scoresheetMap[ssKey(s.pattern_id, s.association_abbrev)] = s;
                                if (!scoresheetByPattern[s.pattern_id]) {
                                    scoresheetByPattern[s.pattern_id] = s;
                                }
                            }
                        });
                    }

                    // Fallback: For every (pattern, discipline, association) tuple that has no
                    // matching scoresheet yet, query by association_abbrev + discipline.
                    for (const mapKey of Object.keys(patternIdToDisciplineMap)) {
                        const disciplineInfo = patternIdToDisciplineMap[mapKey];
                        const patternId = parseInt(mapKey.split('__')[0]);
                        const association = associationsMap[disciplineInfo.association_id];
                        const associationAbbrev = association?.abbreviation || disciplineInfo.association_id;
                        if (!associationAbbrev) continue;
                        const key = ssKey(patternId, associationAbbrev);
                        if (scoresheetMap[key]) continue;

                        try {
                            const { data: fallbackData } = await preferBestScoresheet(
                                supabase
                                    .from('tbl_scoresheet')
                                    .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                                    .eq('association_abbrev', associationAbbrev)
                                    .eq('discipline', disciplineInfo.disciplineName)
                            )
                                .limit(1)
                                .maybeSingle();
                            if (fallbackData) {
                                scoresheetMap[key] = fallbackData;
                                if (!scoresheetByPattern[patternId]) {
                                    scoresheetByPattern[patternId] = fallbackData;
                                }
                            }
                        } catch (fallbackErr) {
                            console.error(`Error fetching fallback scoresheet for pattern ${patternId} / ${associationAbbrev}:`, fallbackErr);
                        }
                    }
                } catch (err) {
                    console.error("Error fetching scoresheet details by pattern_id:", err);
                }
            }
            
            // Step 3: Build scoresheets list with all discipline data
            for (let disciplineIndex = 0; disciplineIndex < disciplines.length; disciplineIndex++) {
                const discipline = disciplines[disciplineIndex];
                const disciplineName = discipline.name || 'Unknown Discipline';
                const hasScoresheet = discipline.scoresheet || discipline.pattern_type === 'scoresheet_only' || (!discipline.pattern && discipline.scoresheet);
                
                // Only process disciplines that have scoresheets
                if (!hasScoresheet) continue;
                
                const groups = discipline.patternGroups || [];
                const groupJudges = projectData.groupJudges?.[disciplineIndex] || projectData.groupJudges?.[`${disciplineIndex}`] || {};
                
                // Get association for this discipline
                const associationId = discipline.association_id || 
                    (discipline.selectedAssociations ? Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null) ||
                    (discipline.associations ? Object.keys(discipline.associations).find(key => discipline.associations[key]) : null);
                
                // Try multiple ways to find discipline selections (same as patterns)
                // First try by direct discipline.id (most reliable for unique discipline keys)
                let disciplineSelections = patternSelections[discipline.id];
                
                // Then try by index or string index
                if (!disciplineSelections) {
                    disciplineSelections = patternSelections[disciplineIndex] 
                        || patternSelections[`${disciplineIndex}`]
                        || patternSelections[discipline.name];
                }
                
                // If not found, try to find by matching key format
                if (!disciplineSelections && disciplineName && associationId) {
                    const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                    const matchingKey = Object.keys(patternSelections).find(key => {
                        // Skip numeric keys
                        if (!isNaN(parseInt(key))) return false;
                        const keyNormalized = key.toLowerCase();
                        const disciplineNormalized = disciplineNameNormalized.toLowerCase();
                        return keyNormalized.includes(disciplineNormalized) && keyNormalized.includes(associationId.toLowerCase());
                    });
                    if (matchingKey) {
                        disciplineSelections = patternSelections[matchingKey];
                    }
                }
                
                for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
                    const group = groups[groupIndex];
                    const groupName = groups.length > 1 ? (group.name || `Group ${groupIndex + 1}`) : '';
                    const groupId = group.id || `pattern-group-${groupIndex}`;

                    // Get judges for this group — tries per-group, discipline-level,
                    // and association-level judges in priority order.
                    const judgesForGroup = groupJudges[groupIndex]
                        || groupJudges[`${groupIndex}`]
                        || groupJudges[group.id]
                        || [];
                    let judgeNames = Array.isArray(judgesForGroup)
                        ? judgesForGroup.filter(Boolean)
                        : (judgesForGroup ? [judgesForGroup] : []);

                    if (judgeNames.length === 0) {
                        const discLevel = projectData.judgeSelections?.[disciplineIndex]
                            || projectData.judgeSelections?.[`${disciplineIndex}`]
                            || projectData.judgeSelections?.[discipline.id];
                        if (discLevel) {
                            judgeNames = Array.isArray(discLevel) ? discLevel.filter(Boolean) : [discLevel];
                        }
                    }
                    if (judgeNames.length === 0 && associationId) {
                        const showDetailsJudges = projectData.showDetails?.judges?.[associationId] || [];
                        const sdNames = showDetailsJudges.map(j => j?.name).filter(Boolean);
                        if (sdNames.length > 0) judgeNames = sdNames;
                    }
                    if (judgeNames.length === 0 && associationId) {
                        const assocJudges = projectData.associationJudges?.[associationId]?.judges || [];
                        const assocNames = assocJudges.map(j => j?.name).filter(Boolean);
                        if (assocNames.length > 0) judgeNames = assocNames;
                    }
                    if (judgeNames.length === 0) {
                        const allShowJudges = Object.values(projectData.showDetails?.judges || {})
                            .flat()
                            .map(j => j?.name)
                            .filter(Boolean);
                        if (allShowJudges.length > 0) judgeNames = allShowJudges;
                    }

                    const buildSSAbbrev = associationId ? String(associationId).toUpperCase() : null;
                    // Get pattern selection to find pattern ID - try multiple matching strategies
                    let patternSelection = disciplineSelections
                        ? (getPatternSelectionForAssoc(disciplineSelections, groupIndex, buildSSAbbrev)
                            || getPatternSelectionForAssoc(disciplineSelections, `${groupIndex}`, buildSSAbbrev)
                            || getPatternSelectionForAssoc(disciplineSelections, groupId, buildSSAbbrev)
                            || getPatternSelectionForAssoc(disciplineSelections, group.id, buildSSAbbrev))
                        : null;

                    // If not found, try to find by group ID pattern
                    if (!patternSelection && disciplineSelections && groupId) {
                        const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                            return key === groupId || key === `group-${groupIndex}`;
                        });
                        if (matchingGroupKey) {
                            patternSelection = getPatternSelectionForAssoc(disciplineSelections, matchingGroupKey, buildSSAbbrev);
                        }
                    }

                    // Single-group fallback
                    if (!patternSelection && groups.length === 1 && disciplineSelections) {
                        const firstKey = Object.keys(disciplineSelections)[0];
                        if (firstKey) patternSelection = getPatternSelectionForAssoc(disciplineSelections, firstKey, buildSSAbbrev);
                    }

                    let scoresheetData = null;
                    let numericPatternId = null;

                    // Try to get pattern ID from selection — same numeric-preferred logic as patterns
                    if (patternSelection) {
                        const patternId = typeof patternSelection === 'object'
                            ? (patternSelection.patternId ?? patternSelection.pattern_id ?? patternSelection.id)
                            : patternSelection;

                        if (typeof patternId === 'number') {
                            numericPatternId = patternId;
                        } else if (typeof patternId === 'string') {
                            if (/^\d+$/.test(patternId)) {
                                numericPatternId = parseInt(patternId);
                            } else {
                                const matches = patternId.match(/\d+/g);
                                if (matches && matches.length > 0) {
                                    const real = matches.find(m => m.length <= 6) || matches[0];
                                    numericPatternId = parseInt(real);
                                }
                            }
                        }
                    }

                    // Get scoresheet using breed-aware key. Prefer the pattern's own stored
                    // association (patternSelection.association_abbrev) over the discipline's
                    // association — the pattern row is the source of truth.
                    if (numericPatternId) {
                        const patternOwnAbbrev = (typeof patternSelection === 'object' && patternSelection)
                            ? (patternSelection.association_abbrev
                                || patternSelection.associationAbbrev
                                || patternSelection.association_name
                                || patternSelection.associationName)
                            : null;
                        const expectedAssoc = patternOwnAbbrev
                            || associationsMap[associationId]?.abbreviation
                            || associationId;
                        const key = `${numericPatternId}__${String(expectedAssoc || '').toLowerCase()}`;
                        if (scoresheetMap[key]) {
                            scoresheetData = scoresheetMap[key];
                        }
                        // NOTE: removed the `scoresheetByPattern[numericPatternId]` fallback —
                        // it was silently returning another association's scoresheet when the
                        // exact (pattern + assoc) key missed. Leave unresolved instead.
                    }
                    
                    // Fallback: Try to fetch by association and discipline
                    if (!scoresheetData) {
                        const associationId = discipline.association_id ||
                            (discipline.selectedAssociations ?
                             Object.keys(discipline.selectedAssociations).find(key => discipline.selectedAssociations[key]) : null);
                        const association = associationsMap[associationId] || associationsMap[associationId?.abbreviation];

                        if (association?.abbreviation && disciplineName) {
                            try {
                                // Exact-match association_abbrev AND discipline so APHA results
                                // never bleed into AQHA rows (and vice versa).
                                const { data: scoresheetRows } = await preferBestScoresheet(
                                    supabase
                                        .from('tbl_scoresheet')
                                        .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                                        .eq('association_abbrev', association.abbreviation)
                                        .eq('discipline', disciplineName)
                                ).limit(1);

                                if (scoresheetRows?.[0]) {
                                    scoresheetData = scoresheetRows[0];
                                }
                            } catch (err) {
                                console.error(`Error fetching scoresheet for ${disciplineName}:`, err);
                            }
                        }
                    }

                    // Last resort: the snapshot saved into project_data when the book was built.
                    // It is checked last on purpose — a score sheet re-uploaded by an admin must
                    // win over a copy frozen into the project months ago.
                    if (!scoresheetData && patternSelection && typeof patternSelection === 'object' && patternSelection.scoresheetData) {
                        scoresheetData = patternSelection.scoresheetData;
                    }

                    // Extract divisions for scoresheet
                    const divisions = Array.isArray(group.divisions) ? group.divisions : [];
                    const extractedDivisions = divisions.map(div => {
                        if (typeof div === 'string') {
                            return { name: div };
                        } else if (div && typeof div === 'object') {
                            return {
                                name: div.name || div.divisionName || div.division || div.title || ''
                            };
                        } else {
                            return { name: String(div || '') };
                        }
                    }).filter(div => div.name && div.name.trim() !== '');
                    
                    // Get scoresheet name
                    const scoresheetName = scoresheetData?.file_name 
                        || scoresheetData?.discipline 
                        || `${disciplineName} Scoresheet`;
                    
                    // Create unique key based on content to prevent duplicates
                    const uniqueKey = `${disciplineName}-${groupName}-${scoresheetData?.id || 'no-scoresheet'}`;
                    
                    // Per-selection override: Step 3 judgeAssigned patterns carry their own judgeName
                    const selectionJudge = (typeof patternSelection === 'object' && patternSelection?.judgeName)
                        ? patternSelection.judgeName
                        : null;
                    const finalJudgeNames = selectionJudge ? [selectionJudge] : judgeNames;

                    if (!processedScoresheets.has(uniqueKey)) {
                        // Check if divisions have a forced association (e.g., Amateur → AQHA)
                        let resolvedAssocId = associationId;
                        for (const d of extractedDivisions) {
                            const forced = getForcedAssocForDivision(d.name);
                            if (forced) { resolvedAssocId = forced; break; }
                        }
                        const expectedAbbrev = associationsMap[resolvedAssocId]?.abbreviation || resolvedAssocId || null;
                        // Compute the actual pattern number this row represents (4-digit padded),
                        // pulled from patternSelection (so APHA Pattern 0002 stays 0002, etc.)
                        const selectionPatternNumber = (typeof patternSelection === 'object' && patternSelection?.patternNumber)
                            ? String(patternSelection.patternNumber)
                            : null;
                        const patternNumberLabel = selectionPatternNumber
                            ? selectionPatternNumber.padStart(4, '0')
                            : (numericPatternId ? String(numericPatternId).padStart(4, '0') : null);
                        scoresheetsList.push({
                            ...(scoresheetData || {}),
                            uniqueKey,
                            id: scoresheetData?.id || `scoresheet-${disciplineIndex}-${groupIndex}`,
                            disciplineName: disciplineName,
                            disciplineIndex: disciplineIndex,
                            groupName: groupName,
                            groupIndex: groupIndex,
                            associationId: resolvedAssocId,
                            associationAbbrev: expectedAbbrev,
                            patternNumber: patternNumberLabel,
                            patternId: numericPatternId,
                            displayName: scoresheetName,
                            divisions: extractedDivisions,
                            divisionNames: (() => {
                                const assocUpper = String(resolvedAssocId || '').toUpperCase();
                                return [...new Set(extractedDivisions.map(d => {
                                    const name = d.name || '';
                                    // Skip divisions forced to a different association
                                    const forced = getForcedAssocForDivision(name);
                                    if (forced && assocUpper && forced !== assocUpper) return null;
                                    const parts = name.split(' - ');
                                    return parts.length > 1 ? parts.slice(1).join(' - ') : name;
                                }).filter(Boolean))].join(', ');
                            })(),
                            judges: finalJudgeNames,
                            judgeNames: finalJudgeNames.join(', '),
                            judgeName: finalJudgeNames.join(', '),
                            image_url: scoresheetData?.image_url || null
                        });
                        processedScoresheets.add(uniqueKey);
                    }
                }
            }
            
            setScoresheets(scoresheetsList);
        } catch (error) {
            console.error('Error fetching scoresheets:', error);
        } finally {
            setIsLoadingScoresheets(false);
        }
    };

    // Generate scoresheets: Division x Judge cross-product (user-controlled)
    // Every filter tick starts a fresh run, and each run makes several awaited queries.
    // Without this guard a slower earlier run can land last and overwrite the newer
    // result — which is how ticking a second judge could make that judge's classes
    // vanish from the list until the filters were cleared (Robert's "Mo Holmes is not
    // on the list"). Only the newest run is allowed to publish.
    const scoresheetRunIdRef = useRef(0);
    const generateScoresheets = async () => {
        const runId = ++scoresheetRunIdRef.current;
        setIsGeneratingScoresheets(true);
        setSelectedScoresheetIds(new Set());
        try {
            const disciplines = projectData.disciplines || [];
            const patternSelections = projectData.patternSelections || {};
            const result = [];
            const validationErrors = [];

            // Fetch associations data
            const { data: assocData } = await supabase
                .from('associations')
                .select('id, abbreviation, name');
            const associationsMap = {};
            (assocData || []).forEach(a => {
                associationsMap[a.id] = a;
                associationsMap[a.abbreviation] = a;
            });

            // Collect ALL associations a discipline belongs to (disciplines can be multi-association).
            // NOTE: When a user adds a class, the builder may only record ONE association on the
            // discipline (association_id / selectedAssociations), even though the show is affiliated
            // with multiple (e.g. both APHA + AQHA). In that case the class is implicitly valid for
            // every show-level association — so we treat the project-level associations as the
            // authoritative fallback whenever the discipline has no explicit multi-assoc list.
            const projectAssocIds = Object.keys(projectData.associations || {})
                .filter(k => projectData.associations[k])
                .map(k => String(k).toUpperCase());

            const isValidAssocKey = (k) => {
                const s = String(k || '').trim();
                // Reject empty, pure-numeric indices, and obvious non-abbreviation junk
                if (!s) return false;
                if (/^\d+$/.test(s)) return false;
                return true;
            };
            const getDisciplineAssocIds = (d) => {
                const ids = new Set();
                if (isValidAssocKey(d.association_id)) ids.add(String(d.association_id).toUpperCase());
                if (d.selectedAssociations && typeof d.selectedAssociations === 'object') {
                    Object.keys(d.selectedAssociations).forEach(k => {
                        if (d.selectedAssociations[k] && isValidAssocKey(k)) ids.add(String(k).toUpperCase());
                    });
                }
                if (d.associations && typeof d.associations === 'object' && !Array.isArray(d.associations)) {
                    Object.keys(d.associations).forEach(k => {
                        if (d.associations[k] && isValidAssocKey(k)) ids.add(String(k).toUpperCase());
                    });
                }
                // If the discipline only has 0-1 explicit associations but the show is affiliated
                // with multiple, expand to all show-level associations so dual-affiliation shows
                // (APHA + AQHA) generate score sheets for every association the show supports.
                if (ids.size <= 1 && projectAssocIds.length > 1) {
                    projectAssocIds.forEach(a => ids.add(a));
                }
                return [...ids];
            };

            // Determine selected disciplines (empty = all), then filter by association
            let selectedDisciplines = filterDisciplines.size > 0
                ? disciplines.filter(d => filterDisciplines.has((d.name || '').trim()))
                : disciplines;

            // Apply association filter: include disciplines that belong to ANY selected association
            if (filterAssociations.size > 0) {
                selectedDisciplines = selectedDisciplines.filter(d => {
                    const aids = getDisciplineAssocIds(d);
                    if (aids.length === 0) return false;
                    return aids.some(a => filterAssociations.has(a));
                });
            }

            // Determine selected divisions (empty = all available)
            const selectedDivisionsList = filterDivisions.size > 0
                ? [...filterDivisions]
                : allDivisionNamesFromProjectData;

            // Determine selected judges — scoped to selected associations when applicable
            let selectedJudgesList;
            if (filterJudges.size > 0) {
                selectedJudgesList = [...filterJudges];
            } else if (filterAssociations.size > 0) {
                // No explicit judge filter, but association is selected:
                // only use judges assigned to those associations
                const assocJudges = new Set();
                filterAssociations.forEach(assocId => {
                    const judges = judgesByAssociation[assocId.toUpperCase()];
                    if (judges) judges.forEach(j => assocJudges.add(j));
                });
                selectedJudgesList = assocJudges.size > 0 ? [...assocJudges] : allJudgesFromProjectData;
            } else {
                selectedJudgesList = allJudgesFromProjectData;
            }

            // For each discipline, look up the base scoresheet image and cross-product
            for (const discipline of selectedDisciplines) {
                // Check if discipline explicitly has scoresheet flag, OR if it has pattern selections
                // (pattern disciplines may have linked scoresheets in tbl_scoresheet via pattern_id)
                const hasExplicitScoresheet = discipline.scoresheet || discipline.pattern_type === 'scoresheet_only' || (!discipline.pattern && discipline.scoresheet);
                const hasPatternSelections = !!(patternSelections[discipline.id] || patternSelections[disciplines.indexOf(discipline)]);
                if (!hasExplicitScoresheet && !hasPatternSelections) continue;

                const disciplineName = (discipline.name || 'Unknown Discipline').trim();
                const disciplineAssocIds = getDisciplineAssocIds(discipline);

                // Each class (discipline) may belong to multiple associations (e.g. APHA + AQHA).
                // Generate score sheets independently per association so judges/score-sheets are
                // scoped correctly (APHA judges → APHA sheets, AQHA judges → AQHA sheets).
                let activeAssocIds = filterAssociations.size > 0
                    ? disciplineAssocIds.filter(a => filterAssociations.has(a))
                    : disciplineAssocIds;
                if (activeAssocIds.length === 0) activeAssocIds = [null];

                const groups = discipline.patternGroups || [];

                // Forced-association rule is evaluated per-division below, not per-discipline,
                // so a Level 1 group doesn't contaminate sibling groups (Amateur, Select, etc.).
                const iterationAssocIds = activeAssocIds;

                // Iterate per association so each association gets its own score sheets & judges
                for (const associationId of iterationAssocIds) {
                    const assocNormForDiv = associationId ? String(associationId).toUpperCase() : null;

                    // Collect divisions scoped to THIS association. A division in the pattern
                    // group may carry its own assocId / association_id; if it matches the
                    // current iteration's association (or has no assoc tag — treat as shared),
                    // include it. Without this, APHA-only divisions would bleed into AQHA rows.
                    // Keyed by division name AND go number: a two-go class runs twice and
                    // the judge scores each go separately, so it needs its own sheet per go.
                    const divisionEntries = new Map();
                    for (const group of groups) {
                        (group.divisions || []).forEach(div => {
                            const divName = extractDivisionName(div);
                            const divAssoc = typeof div === 'object' && div
                                ? (div.assocId || div.association_id || div.association || '')
                                : '';
                            const divAssocNorm = divAssoc ? String(divAssoc).toUpperCase() : '';
                            if (assocNormForDiv && divAssocNorm && divAssocNorm !== assocNormForDiv) return;
                            if (!divName.trim()) return;

                            const name = divName.trim();
                            const goNumber = (typeof div === 'object' && (div.goNumber === 1 || div.goNumber === 2))
                                ? div.goNumber
                                : null;
                            const key = `${name}|${goNumber || 0}`;
                            if (!divisionEntries.has(key)) divisionEntries.set(key, { name, goNumber, dates: [] });
                            const entry = divisionEntries.get(key);
                            // A division can run on more than one day — the filter matches any.
                            resolveDivisionDates(discipline, div).forEach(d => {
                                if (!entry.dates.includes(d)) entry.dates.push(d);
                            });
                        });
                    }

                    // A class split into Go 1 / Go 2 groups can ALSO still appear untagged in
                    // another group. Without this the same class would generate a Go 1 sheet,
                    // a Go 2 sheet and a third go-less sheet — three sheets for two runs.
                    const goTaggedNames = new Set(
                        [...divisionEntries.values()].filter(e => e.goNumber).map(e => e.name)
                    );
                    for (const [key, entry] of [...divisionEntries]) {
                        if (!entry.goNumber && goTaggedNames.has(entry.name)) divisionEntries.delete(key);
                    }

                    let matchingDivisions = [...divisionEntries.values()].filter(entry =>
                        selectedDivisionsList.some(sel => sel.toLowerCase() === entry.name.toLowerCase())
                    );
                    if (filterDates.size > 0) {
                        matchingDivisions = matchingDivisions.filter(entry => {
                            if (entry.dates.length) return entry.dates.some(dt => filterDates.has(dt));
                            // No date of its own — the row displays the show start date,
                            // so it has to filter on that same date or the card and the
                            // filter disagree.
                            return !!projectData.startDate && filterDates.has(projectData.startDate);
                        });
                    }
                    if (filterGos.size > 0) {
                        // A class with no go number runs once, so it belongs to Go 1.
                        matchingDivisions = matchingDivisions.filter(entry => filterGos.has(entry.goNumber || 1));
                    }
                    if (matchingDivisions.length === 0) continue;

                    let baseScoresheetData = null;

                    // Try to find pattern selection keyed by discipline (fallback uses association name in key)
                    let disciplineSelections = patternSelections[discipline.id];
                    if (!disciplineSelections) {
                        const dIdx = disciplines.indexOf(discipline);
                        disciplineSelections = patternSelections[dIdx]
                            || patternSelections[`${dIdx}`]
                            || patternSelections[discipline.name];
                    }
                    if (!disciplineSelections && disciplineName && associationId) {
                        const disciplineNameNormalized = disciplineName.replace(/\s+/g, '-');
                        const matchingKey = Object.keys(patternSelections).find(key => {
                            if (!isNaN(parseInt(key))) return false;
                            return key.toLowerCase().includes(disciplineNameNormalized.toLowerCase()) &&
                                   key.toLowerCase().includes((associationId || '').toLowerCase());
                        });
                        if (matchingKey) disciplineSelections = patternSelections[matchingKey];
                    }

                    let firstPatternId = null;
                    let firstPatternSelection = null;
                    for (const group of groups) {
                        const groupId = group.id || `pattern-group-${groups.indexOf(group)}`;
                        const gIdx = groups.indexOf(group);
                        let patternSelection = disciplineSelections
                            ? (getPatternSelectionForAssoc(disciplineSelections, gIdx, assocNormForDiv)
                                || getPatternSelectionForAssoc(disciplineSelections, `${gIdx}`, assocNormForDiv)
                                || getPatternSelectionForAssoc(disciplineSelections, groupId, assocNormForDiv)
                                || getPatternSelectionForAssoc(disciplineSelections, group.id, assocNormForDiv))
                            : null;
                        if (!patternSelection && disciplineSelections && groupId) {
                            const matchingGroupKey = Object.keys(disciplineSelections).find(key => {
                                return key === groupId || key === `group-${gIdx}`;
                            });
                            if (matchingGroupKey) patternSelection = getPatternSelectionForAssoc(disciplineSelections, matchingGroupKey, assocNormForDiv);
                        }
                        if (patternSelection) {
                            const patternId = typeof patternSelection === 'object'
                                ? (patternSelection.patternId || patternSelection.id || patternSelection.pattern_id)
                                : patternSelection;
                            if (patternId) {
                                let numericId = null;
                                if (typeof patternId === 'string' && patternId.includes('-')) {
                                    const match = patternId.match(/\d+/);
                                    if (match) numericId = parseInt(match[0]);
                                } else if (!isNaN(parseInt(patternId))) {
                                    numericId = parseInt(patternId);
                                }
                                if (numericId) {
                                    firstPatternId = numericId;
                                    firstPatternSelection = patternSelection;
                                    break;
                                }
                            }
                        }
                    }

                    const association = associationId ? associationsMap[associationId] : null;
                    // Source-of-truth for scoresheet lookup: the pattern's own stored
                    // association, falling back to the iteration's association. Never
                    // overwritten later by the discipline/class association.
                    const patternOwnAbbrev = (() => {
                        if (!firstPatternSelection || typeof firstPatternSelection !== 'object') return null;
                        const raw = firstPatternSelection.association_abbrev
                            || firstPatternSelection.associationAbbrev
                            || firstPatternSelection.association_name
                            || firstPatternSelection.associationName;
                        return raw ? String(raw).trim().toUpperCase() : null;
                    })();
                    const abbrev = patternOwnAbbrev
                        || association?.abbreviation
                        || (associationId || '').toString();

                    // Fetch base scoresheet STRICTLY by association abbrev. The previous
                    // pattern_id-only fallback was the "AQHA class → APHA sheet" bug —
                    // removed. If no exact match, leave it unresolved and warn.
                    if (firstPatternId && abbrev) {
                        try {
                            const { data: ssRows } = await preferBestScoresheet(
                                supabase
                                    .from('tbl_scoresheet')
                                    .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                                    .eq('pattern_id', firstPatternId)
                                    .eq('association_abbrev', abbrev)
                            ).limit(1);
                            if (ssRows?.[0]) baseScoresheetData = ssRows[0];
                        } catch (err) {
                            console.error('Error fetching scoresheet by pattern_id+abbrev:', err);
                        }
                    }
                    if (!baseScoresheetData && abbrev && disciplineName) {
                        try {
                            // Exact discipline first — a loose `%name%` match lets an older,
                            // city-less row for a different class win.
                            const { data: ssRows } = await preferBestScoresheet(
                                supabase
                                    .from('tbl_scoresheet')
                                    .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                                    .eq('association_abbrev', abbrev)
                                    .eq('discipline', disciplineName)
                            ).limit(1);
                            if (ssRows?.[0]) baseScoresheetData = ssRows[0];
                        } catch (err) {
                            console.error(`Error fetching scoresheet for ${disciplineName}:`, err);
                        }
                    }
                    if (!baseScoresheetData && abbrev && disciplineName) {
                        try {
                            const { data: ssRows } = await preferBestScoresheet(
                                supabase
                                    .from('tbl_scoresheet')
                                    .select('id, pattern_id, image_url, storage_path, discipline, file_name, association_abbrev, city_state')
                                    .eq('association_abbrev', abbrev)
                                    .ilike('discipline', `%${disciplineName}%`)
                            ).limit(1);
                            if (ssRows?.[0]) baseScoresheetData = ssRows[0];
                        } catch (err) {
                            console.error(`Error fetching scoresheet for ${disciplineName}:`, err);
                        }
                    }

                    // Pre-PDF validation: pattern.association must equal scoresheet.association.
                    // On mismatch skip this association's rows and record the error.
                    if (baseScoresheetData && patternOwnAbbrev) {
                        const ssAbbrev = String(baseScoresheetData.association_abbrev || '').toUpperCase();
                        if (ssAbbrev && ssAbbrev !== patternOwnAbbrev) {
                            console.warn(`Association mismatch: pattern ${firstPatternId} is ${patternOwnAbbrev} but scoresheet is ${ssAbbrev} — skipping ${disciplineName}`);
                            validationErrors.push({
                                disciplineName,
                                patternId: firstPatternId,
                                patternAssoc: patternOwnAbbrev,
                                scoresheetAssoc: ssAbbrev,
                            });
                            continue;
                        }
                    }
                    if (!baseScoresheetData && firstPatternId) {
                        console.warn(`No scoresheet found for pattern ${firstPatternId} in association ${abbrev} — leaving row unresolved`);
                    }

                    // Judges scoped to THIS association (APHA judges → APHA sheets, etc.)
                    let disciplineJudges = selectedJudgesList;
                    if (associationId) {
                        const assocJudgeSet = judgesByAssociation[associationId.toUpperCase()];
                        if (assocJudgeSet && assocJudgeSet.size > 0) {
                            disciplineJudges = filterJudges.size > 0
                                ? selectedJudgesList.filter(j => assocJudgeSet.has(j))
                                : [...assocJudgeSet];
                        } else if (filterAssociations.size > 0) {
                            // Association is explicitly selected but no judges mapped → no sheets for this assoc
                            disciplineJudges = [];
                        }
                    }
                    const judgesList = disciplineJudges.length > 0 ? disciplineJudges : [''];

                    for (const divisionEntry of matchingDivisions) {
                        const divisionName = divisionEntry.name;
                        const forcedForDivision = getForcedAssocForDivision(divisionName);
                        if (forcedForDivision && assocNormForDiv && forcedForDivision !== assocNormForDiv) {
                            continue;
                        }
                        if (forcedForDivision && filterAssociations.size > 0 && !filterAssociations.has(forcedForDivision)) {
                            continue;
                        }
                        // When a date is filtered, show the day that matched rather than
                        // the division's first day, so the card agrees with the filter.
                        const divDatesForName = divisionEntry.dates;
                        const displayDate = (filterDates.size > 0
                            ? divDatesForName.find(d => filterDates.has(d))
                            : null) || divDatesForName[0] || projectData.startDate || null;
                        const goSuffix = divisionEntry.goNumber ? `-go${divisionEntry.goNumber}` : '';

                        for (const judgeName of judgesList) {
                            const assocKey = (associationId || '').toString().toUpperCase();
                            const uniqueKey = `${assocKey}-${disciplineName}-${divisionName}${goSuffix}-${judgeName}`;
                            result.push({
                                ...(baseScoresheetData || {}),
                                uniqueKey,
                                id: baseScoresheetData?.id ? `${baseScoresheetData.id}-${assocKey}-${divisionName}${goSuffix}-${judgeName}` : `gen-${uniqueKey}`,
                                numericId: baseScoresheetData?.id || null,
                                disciplineName,
                                disciplineIndex: disciplines.indexOf(discipline),
                                associationId: assocKey,
                                association_abbrev: baseScoresheetData?.association_abbrev || abbrev || assocKey,
                                divisionName,
                                goNumber: divisionEntry.goNumber,
                                judgeName,
                                classDate: displayDate,
                                displayName: `${disciplineName} Scoresheet`,
                                image_url: baseScoresheetData?.image_url || null,
                                generatedAt: new Date().toISOString(),
                            });
                        }
                    }
                }
            }

            // A newer filter change already started its own run — drop this stale result.
            if (runId !== scoresheetRunIdRef.current) return;

            setGeneratedScoresheets(result);

            // The old wording listed only divisions x judges, so the number never added up
            // once classes and goes multiplied it. Show every factor that made the total.
            const goCount = new Set(result.map(r => r.goNumber).filter(Boolean)).size;
            toast({
                title: `Generated ${result.length} Score Sheet(s)`,
                description: result.length > 0
                    ? 'Across ' + [
                        `${new Set(result.map(r => r.disciplineName)).size} class(es)`,
                        `${new Set(result.map(r => r.divisionName)).size} division(s)`,
                        `${new Set(result.map(r => r.judgeName)).size} judge(s)`,
                        goCount > 1 ? `${goCount} goes` : null,
                    ].filter(Boolean).join(', ')
                    : 'No matching combinations found. Check your filter selections.'
            });

            if (validationErrors.length > 0) {
                toast({
                    title: `${validationErrors.length} row(s) skipped: association mismatch`,
                    description: validationErrors.slice(0, 3).map(v => `${v.disciplineName}: pattern ${v.patternAssoc} vs sheet ${v.scoresheetAssoc}`).join('; '),
                    variant: 'destructive',
                });
            }
        } catch (error) {
            console.error('Error generating scoresheets:', error);
            if (runId === scoresheetRunIdRef.current) {
                toast({
                    title: "Generation failed",
                    description: error.message || "Failed to generate scoresheets",
                    variant: "destructive"
                });
            }
        } finally {
            // Keep the spinner up while a newer run is still working.
            if (runId === scoresheetRunIdRef.current) setIsGeneratingScoresheets(false);
        }
    };

    // Get people data
    const getPeopleData = () => {
        // adminOwner / secondAdmin can be a string or an object like
        // { adminName, ownerName, adminEmail, ... }. Normalize to string.
        const ownerRaw = projectData.adminOwner;
        const ownerFromObject = ownerRaw && typeof ownerRaw === 'object'
            ? (ownerRaw.ownerName || ownerRaw.adminName || '')
            : '';
        const owner = (typeof ownerRaw === 'string' ? ownerRaw : ownerFromObject)
            || profile?.full_name || user?.email || 'Not set';

        // Get admin - check secondAdmin or officials with admin role
        const secondAdminRaw = projectData.secondAdmin;
        const adminFromObject = secondAdminRaw && typeof secondAdminRaw === 'object'
            ? (secondAdminRaw.adminName || secondAdminRaw.name || '')
            : '';
        let admin = (typeof secondAdminRaw === 'string' ? secondAdminRaw : adminFromObject) || 'Not set';
        if (admin === 'Not set') {
            const adminOfficial = projectData.officials?.find(o => o.role === 'admin');
            admin = adminOfficial?.name || 'Not set';
        }
        
        // Collect judges from every source the PBB may have stored them in.
        const judgesList = [];
        const addJudge = (value) => {
            if (!value) return;
            const name = typeof value === 'string' ? value : (value.name || value.email);
            if (!name) return;
            const key = String(name).trim().toLowerCase();
            if (!key) return;
            if (!judgesList.some(j => j.toLowerCase() === key)) judgesList.push(String(name).trim());
        };

        // 1. associationJudges { [assocId]: { judges: [...] } } or { [assocId]: [...] }
        Object.values(projectData.associationJudges || {}).forEach(assocData => {
            const judges = assocData?.judges || (Array.isArray(assocData) ? assocData : []);
            if (Array.isArray(judges)) judges.forEach(addJudge);
        });

        // 2. officials with role === 'judge'
        const officials = projectData.officials || [];
        officials.filter(o => o.role === 'judge').forEach(addJudge);

        // 3. showDetails.judges — Number-of-Judges UI (Step 4)
        const showDetailsJudges = projectData.showDetails?.judges || {};
        Object.values(showDetailsJudges).forEach(entry => {
            if (Array.isArray(entry)) entry.forEach(addJudge);
            else addJudge(entry);
        });

        // 4. groupJudges[discIndex][groupIndex]
        Object.values(projectData.groupJudges || {}).forEach(group => {
            if (typeof group === 'object' && group) Object.values(group).forEach(addJudge);
            else addJudge(group);
        });

        // 5. patternSelections[disc][group].judgeName (per-group overrides)
        Object.values(projectData.patternSelections || {}).forEach(disc => {
            if (!disc || typeof disc !== 'object') return;
            forEachPatternSelection(disc, (_g, _a, sel) => {
                if (sel && sel.judgeName) addJudge(sel.judgeName);
            });
        });

        const judgesCount = judgesList.length;

        // Count staff (excluding judges and admins)
        const staffCount = officials.filter(o => o.role !== 'judge' && o.role !== 'admin').length;
        
        // Return admin as is (no fallback to judges count)
        return { owner, admin, judgesCount, staffCount, judgesList };
    };
    
    const { owner, admin, judgesCount, staffCount, judgesList } = getPeopleData();
    
    // Get selected associations
    const selectedAssociations = Object.keys(projectData.associations || {}).filter(key => projectData.associations[key]);
    const affiliations = associationsData.filter(a => 
        selectedAssociations.includes(a.id) || selectedAssociations.includes(a.abbreviation)
    );
    
    // Folder management functions
    const generateFolderId = () => `folder-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const saveFoldersToProject = async (updatedFolders) => {
        try {
            const updatedProjectData = {
                ...projectData,
                folders: updatedFolders,
            };

            const { error } = await supabase
                .from('projects')
                .update({ project_data: updatedProjectData })
                .eq('id', project.id);

            if (error) {
                console.error('Error saving folders:', error);
                toast({
                    title: "Error",
                    description: error.message || "Failed to save folders",
                    variant: "destructive",
                });
                return { ok: false, error };
            }

            return { ok: true };
        } catch (error) {
            console.error('Error saving folders:', error);
            toast({
                title: "Error",
                description: error?.message || "Failed to save folders",
                variant: "destructive",
            });
            return { ok: false, error };
        }
    };

    const handleResultsSave = async (updatedProjectData) => {
        try {
            const { error } = await supabase
                .from('projects')
                .update({ project_data: updatedProjectData })
                .eq('id', project.id);
            if (error) throw error;
            if (onRefresh) onRefresh();
        } catch (error) {
            toast({
                title: "Error",
                description: error?.message || "Failed to save results data",
                variant: "destructive",
            });
        }
    };

    const handleCreateFolder = async (folderName, parentId = null) => {
        if (!folderName || !folderName.trim()) {
            setIsCreatingFolder(false);
            setCreatingFolderParentId(null);
            return;
        }
        
        const newFolder = {
            id: generateFolderId(),
            name: folderName.trim(),
            parentId: parentId || null,
            items: [], // Store pattern/scoresheet IDs here
            createdAt: new Date().toISOString()
        };
        
        const updatedFolders = [...folders, newFolder];
        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        
        // Auto-expand parent folder if nested
        if (parentId) {
            setExpandedFolders(prev => new Set([...prev, parentId]));
        }
        
        setIsCreatingFolder(false);
        setCreatingFolderParentId(null);
        
        toast({
            title: "Folder Created",
            description: `"${newFolder.name}" has been created`
        });
    };
    
    const startCreatingFolder = (parentId = null) => {
        setIsCreatingFolder(true);
        setCreatingFolderParentId(parentId);
        setNewFolderName('');
        // Auto-expand parent folder if creating a subfolder
        if (parentId) {
            setExpandedFolders(prev => new Set([...prev, parentId]));
        }
    };
    
    const cancelCreatingFolder = () => {
        setIsCreatingFolder(false);
        setCreatingFolderParentId(null);
        setNewFolderName('');
    };
    
    const handleInlineRename = async (folderId, newName) => {
        if (!newName || !newName.trim()) {
            setRenamingFolderId(null);
            setEditingFolderName('');
            return;
        }
        
        const updatedFolders = folders.map(folder =>
            folder.id === folderId
                ? { ...folder, name: newName.trim() }
                : folder
        );
        
        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        
        setRenamingFolderId(null);
        setEditingFolderName('');
        
        toast({
            title: "Folder Renamed",
            description: `Folder has been renamed to "${newName.trim()}"`
        });
    };
    
    const startRenamingFolder = (folderId, currentName) => {
        setRenamingFolderId(folderId);
        setEditingFolderName(currentName);
    };
    
    // Handle opening Move to Folder dialog
    const handleOpenMoveToFolder = (itemType, itemData) => {
        setItemToMove({ type: itemType, data: itemData });
        setMoveToFolderDialogOpen(true);
    };
    
    // Handle moving item to folder from dialog
    const handleMoveToFolderConfirm = async (folderId) => {
        if (!itemToMove || !folderId) return;
        
        const itemId = itemToMove.data.id || itemToMove.data.numericId || `${itemToMove.type}-${Date.now()}`;
        await handleAddToFolder(itemId, itemToMove.type, folderId, itemToMove.data);
        
        setMoveToFolderDialogOpen(false);
        setItemToMove(null);
    };
    
    const handleRenameFolder = async () => {
        if (!newFolderName.trim() || !editingFolderId) {
            toast({
                title: "Invalid Name",
                description: "Folder name cannot be empty",
                variant: "destructive"
            });
            return;
        }
        
        const updatedFolders = folders.map(folder =>
            folder.id === editingFolderId
                ? { ...folder, name: newFolderName.trim() }
                : folder
        );
        
        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        
        setNewFolderName('');
        setEditingFolderId(null);
        setRenameFolderDialogOpen(false);
        //test
        
        toast({
            title: "Folder Renamed",
            description: `Folder has been renamed to "${newFolderName.trim()}"`
        });
    };
    
    const handleDeleteFolder = async (folderId = null) => {
        // Some UI elements (droppable IDs) prefix folder IDs with "folder-".
        // Normalize so we always delete by the real folder.id stored in state.
        const resolveFolderId = (maybeId) => {
            if (!maybeId) return null;

            const raw = String(maybeId);
            if (folders.some((f) => String(f.id) === raw)) return raw;

            // Strip repeated "folder-" prefixes until we find a match.
            let probe = raw;
            while (probe.startsWith('folder-')) {
                probe = probe.replace(/^folder-/, '');
                if (folders.some((f) => String(f.id) === probe)) return probe;
            }

            return raw;
        };

        const rawTargetId = folderId || folderToDelete;
        const targetFolderId = resolveFolderId(rawTargetId);

        if (!targetFolderId) return;

        const getAllNestedFolderIds = (parentId, allFolders) => {
            const ids = [String(parentId)];
            const childFolders = allFolders.filter((f) => String(f.parentId) === String(parentId));
            childFolders.forEach((child) => {
                ids.push(...getAllNestedFolderIds(child.id, allFolders));
            });
            return ids;
        };

        const folderIdsToDelete = new Set(getAllNestedFolderIds(targetFolderId, folders).map(String));

      

        // If the current view is inside the folder tree being deleted, navigate out.
        if (selectedFolderId && folderIdsToDelete.has(String(selectedFolderId))) {
            const targetFolder = folders.find((f) => String(f.id) === String(targetFolderId));
            const nextFolderId = targetFolder?.parentId;

            if (nextFolderId && !folderIdsToDelete.has(String(nextFolderId)) && folders.some((f) => String(f.id) === String(nextFolderId))) {
                setSelectedFolderId(nextFolderId);
            } else {
                setSelectedSidebarItem('allItems');
                setSelectedFolderId(null);
            }
        }

        const prevFolders = folders;
        const updatedFolders = folders.filter((folder) => !folderIdsToDelete.has(String(folder.id)));

        // Optimistic UI update
        setFolders(updatedFolders);

        // Clean up expanded state so deleted folders don't linger in UI state.
        setExpandedFolders((prev) => {
            const next = new Set([...prev].filter((id) => !folderIdsToDelete.has(String(id))));
            return next;
        });

        const saveResult = await saveFoldersToProject(updatedFolders);
        if (!saveResult?.ok) {
            // Revert if persistence failed
            console.warn('[Folders] delete failed, reverting UI');
            setFolders(prevFolders);
            return;
        }

        setFolderToDelete(null);
        setDeleteFolderDialogOpen(false);

        toast({
            title: "Folder Deleted",
            description: `Folder and ${folderIdsToDelete.size > 1 ? 'its subfolders have' : 'its contents have'} been removed`,
        });
    };
    
    const handleAddToFolder = async (itemId, itemType = 'pattern', folderId = null, itemData = null) => {
        const targetFolderId = folderId || selectedFolderId;
        
        if (!targetFolderId) {
            toast({
                title: "No Folder Selected",
                description: "Please select a folder first",
                variant: "destructive"
            });
            return;
        }
        
        // Find the item data if not provided
        let foundItemData = itemData;
        if (!foundItemData) {
            if (itemType === 'pattern') {
                foundItemData = patterns.find(p => {
                    const pId = p.id || p.numericId || p.patternId;
                    return (itemId === pId || itemId === String(pId));
                });
            } else if (itemType === 'scoresheet') {
                foundItemData = generatedScoresheets.find(s => {
                    const sId = s.id || s.numericId || s.uniqueKey;
                    return (itemId === sId || itemId === String(sId));
                });
            }
        }
        
        const updatedFolders = folders.map(folder => {
            if (folder.id === targetFolderId) {
                // Check if item already exists
                const itemExists = folder.items.some(item => item.id === itemId && item.type === itemType);
                if (!itemExists) {
                    return {
                        ...folder,
                        items: [...folder.items, { 
                            id: itemId, 
                            type: itemType,
                            data: foundItemData, // Store full data
                            storedAt: new Date().toISOString() // Store timestamp
                        }]
                    };
                } else {
                    toast({
                        title: "Already in Folder",
                        description: "This item is already in the selected folder",
                        variant: "default"
                    });
                }
            }
            return folder;
        });
        
        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        
        if (updatedFolders.some(f => f.id === targetFolderId && f.items.some(item => item.id === itemId && item.type === itemType))) {
            toast({
                title: "Item Added",
                description: "Item has been added to folder"
            });
        }
    };
    
    const toggleFolderExpansion = (folderId) => {
        setExpandedFolders(prev => {
            const newSet = new Set(prev);
            if (newSet.has(folderId)) {
                newSet.delete(folderId);
            } else {
                newSet.add(folderId);
            }
            return newSet;
        });
    };
    
    const getFolderItemCount = (folderId) => {
        const folder = folders.find(f => f.id === folderId);
        return folder?.items?.length || 0;
    };
    
    const handleRemoveItemFromFolder = async (itemId, itemType, folderId) => {
        const updatedFolders = folders.map(folder => {
            if (folder.id === folderId) {
                return {
                    ...folder,
                    items: folder.items.filter(item => 
                        !(item.id === itemId && item.type === itemType)
                    )
                };
            }
            return folder;
        });
        
        setFolders(updatedFolders);
        await saveFoldersToProject(updatedFolders);
        
        toast({
            title: "Item Removed",
            description: "Item has been removed from folder"
        });
    };
    
    const handleDownloadFolderContents = async (folder) => {
        try {
            if (!folder || !folder.id) {
                toast({
                    title: "Error",
                    description: "Folder not found",
                    variant: "destructive"
                });
                return;
            }
            
            // Get the latest folder data from state to ensure we have all items
            const latestFolder = folders.find(f => f.id === folder.id);
            if (!latestFolder) {
                toast({
                    title: "Error",
                    description: "Folder not found in state",
                    variant: "destructive"
                });
                return;
            }
            
            // Count total items including subfolders
            const countItems = (f) => {
                // Get latest folder data
                const folderData = folders.find(folder => folder.id === f.id) || f;
                let count = folderData.items?.length || 0;
                const subfolders = folders.filter(sub => sub.parentId === folderData.id);
                subfolders.forEach(sub => {
                    count += countItems(sub);
                });
                return count;
            };
            
            const totalItems = countItems(latestFolder);
            
            if (totalItems === 0) {
                toast({
                    title: "Folder Empty",
                    description: "This folder has no items to download",
                    variant: "default"
                });
                return;
            }
            
            toast({
                title: "Preparing Download",
                description: `Downloading ${totalItems} item(s) from "${latestFolder.name}"...`
            });
            
            const { default: JSZip } = await import('jszip');
            const zip = new JSZip();
            const folderName = latestFolder.name.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'folder';
            
            // Track downloaded items
            let downloadedCount = 0;
            let failedCount = 0;
            const failedItems = [];
            
            // Recursive function to add folder and its contents to ZIP
            const addFolderToZip = async (currentFolder, zipFolder) => {
                // Get the latest folder data from state
                const folderData = folders.find(f => f.id === currentFolder.id) || currentFolder;
                
                // Add items in current folder
                if (folderData.items && folderData.items.length > 0) {
                    for (let i = 0; i < folderData.items.length; i++) {
                        const item = folderData.items[i];
                        
                        try {
                            let fileUrl = null;
                            let fileName = null;
                            
                            if (item.type === 'pattern') {
                                // Use stored data if available
                                let patternData = item.data;
                                
                                // If no stored data, try to find in patterns array
                                if (!patternData) {
                                    patternData = patterns.find(p => {
                                        const pId = p.id || p.numericId || p.patternId;
                                        const itemId = item.id;
                                        return (
                                            (pId === itemId) || 
                                            (String(pId) === String(itemId)) ||
                                            (p.patternName === item.data?.patternName) ||
                                            (p.name === item.data?.name)
                                        );
                                    });
                                }
                                
                                if (patternData) {
                                    // Try multiple URL sources
                                    fileUrl = patternData.pdf_url || 
                                             patternData.download_url || 
                                             patternData.image_url ||
                                             patternData.url;
                                    fileName = patternData.patternName || 
                                              patternData.name || 
                                              patternData.pdf_file_name ||
                                              `pattern_${item.id}.pdf`;
                                    
                                    
                                    // If still no URL, try to fetch from database using pattern ID
                                    // Check multiple ID sources: numericId, originalPatternId, id
                                    const possibleIds = [
                                        patternData.numericId,
                                        patternData.originalPatternId,
                                        patternData.id,
                                        patternData.patternId
                                    ].filter(Boolean);
                                    
                                    
                                    if (!fileUrl && possibleIds.length > 0) {
                                        for (const potentialId of possibleIds) {
                                            try {
                                                let numericId = null;
                                                if (typeof potentialId === 'number') {
                                                    numericId = potentialId;
                                                } else if (typeof potentialId === 'string') {
                                                    // Handle formats like "pattern-1-ALL" or just "123"
                                                    if (potentialId.includes('-')) {
                                                        const match = potentialId.match(/\d+/);
                                                        if (match) {
                                                            numericId = parseInt(match[0]);
                                                        }
                                                    } else if (!isNaN(parseInt(potentialId))) {
                                                        numericId = parseInt(potentialId);
                                                    }
                                                }
                                                
                                                if (numericId && !isNaN(numericId)) {
                                                    const { data: patternDetail, error: patternError } = await supabase
                                                        .from('tbl_pattern_media')
                                                        .select('image_url, file_url, storage_path')
                                                        .eq('pattern_id', numericId)
                                                        .maybeSingle();
                                                    
                                                    
                                                    if (!patternError && patternDetail) {
                                                        fileUrl = patternDetail.image_url || patternDetail.file_url;
                                                        if (fileUrl) break; // Found URL, stop trying other IDs
                                                    }
                                                }
                                            } catch (dbError) {
                                                console.error('Error fetching pattern from database:', dbError);
                                            }
                                        }
                                    }
                                } else {
                                    console.warn('Pattern data not found for item:', item);
                                }
                            } else if (item.type === 'scoresheet') {
                                // Use stored data if available
                                const scoresheetData = item.data || generatedScoresheets.find(s => {
                                    const sId = s.id || s.numericId || s.uniqueKey;
                                    return (item.id === sId || item.id === String(sId));
                                });
                                
                                if (scoresheetData) {
                                    fileUrl = scoresheetData.image_url || scoresheetData.download_url;
                                    fileName = scoresheetData.displayName || scoresheetData.file_name || scoresheetData.disciplineName || `scoresheet_${item.id}.pdf`;
                                }
                            }
                            
                            if (fileUrl) {
                                try {
                                    const response = await fetch(fileUrl);
                                    if (response.ok) {
                                        const blob = await response.blob();
                                        // Sanitize filename
                                        const sanitizedFileName = fileName.replace(/[^a-z0-9._-]/gi, '_');
                                        zipFolder.file(sanitizedFileName, blob);
                                        downloadedCount++;
                                    } else {
                                        failedCount++;
                                        failedItems.push({ name: fileName, type: item.type, reason: `HTTP ${response.status}` });
                                        console.error(`Failed to fetch file: ${response.status} ${response.statusText}`);
                                    }
                                } catch (fetchError) {
                                    failedCount++;
                                    failedItems.push({ name: fileName || item.id, type: item.type, reason: fetchError.message });
                                    console.error(`Error fetching file for item ${item.id}:`, fetchError);
                                }
                            } else {
                                failedCount++;
                                failedItems.push({ name: item.id, type: item.type, reason: 'No file URL available' });
                                console.warn(`No fileUrl found for item ${item.id} (type: ${item.type})`);
                            }
                        } catch (itemError) {
                            console.error(`Error processing item ${item.id}:`, itemError);
                        }
                    }
                }
                
                // Add subfolders recursively
                const subfolders = folders.filter(f => f.parentId === folderData.id);
                for (const subfolder of subfolders) {
                    const subfolderName = subfolder.name.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'subfolder';
                    const subfolderZip = zipFolder.folder(subfolderName);
                    await addFolderToZip(subfolder, subfolderZip);
                }
            };
            
            // Start adding from root folder
            const rootZipFolder = zip.folder(folderName);
            await addFolderToZip(latestFolder, rootZipFolder);
            
            // Generate ZIP file
            const content = await zip.generateAsync({ 
                type: 'blob',
                compression: 'DEFLATE',
                compressionOptions: { level: 6 }
            });
            
            // Trigger download
            const url = URL.createObjectURL(content);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${folderName}.zip`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            
            const successMessage = failedCount > 0 
                ? `Downloaded ${downloadedCount} item(s), ${failedCount} failed`
                : `Downloaded ${downloadedCount} item(s) successfully`;
            
            toast({
                title: downloadedCount > 0 ? "Download Complete" : "Download Failed",
                description: successMessage,
                variant: failedCount > 0 ? "default" : "default"
            });
            
            if (failedCount > 0) {
                console.warn('Failed items:', failedItems);
            }
        } catch (error) {
            console.error('Error downloading folder:', error);
            toast({
                title: "Download Failed",
                description: error.message || "Failed to download folder",
                variant: "destructive"
            });
        }
    };
    
    return (
        <div className="flex flex-col h-full bg-background overflow-hidden">
            {/* Header */}
            <div className="p-6 border-b">
                <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <FileText className="h-6 w-6 text-primary" />
                        <h2 className="text-2xl font-bold">{project.project_name || 'Untitled Project'}</h2>
                    </div>
                    <div className="flex items-center gap-4 mr-10">
                        <Select
                            value={displayStatus}
                            onValueChange={requestStatusChange}
                            disabled={isUpdatingStatus}
                        >
                            <SelectTrigger className="w-36 h-9 text-sm">
                                <SelectValue>
                                    {displayStatus === 'Lock & Approve Mode' ? 'Apprvd & Locked' : displayStatus === 'Publication' ? 'Published' : displayStatus}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {/* All three are switchable both ways — an organizer can roll a
                                    Published book back to Draft to edit, then re-publish. */}
                                <SelectItem value="Draft">
                                    Draft
                                </SelectItem>
                                <SelectItem value="Lock & Approve Mode">
                                    Apprvd & Locked
                                </SelectItem>
                                <SelectItem value="Publication">
                                    Published
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <ConfirmationDialog
                            isOpen={!!pendingStatus}
                            onClose={() => setPendingStatus(null)}
                            onConfirm={() => { const s = pendingStatus; setPendingStatus(null); handleStatusChange(s); }}
                            title="Unpublish this pattern book?"
                            description="It will be removed from the public Events page and visitors won't be able to view it. You can publish it again anytime."
                            confirmText="Yes, unpublish"
                            cancelText="Cancel"
                        />
                    </div>
                </div>
                
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mb-4">
                    <span>
                        Show dates: {
                            projectData.startDate 
                                ? projectData.endDate && projectData.startDate !== projectData.endDate
                                    ? `${format(new Date(projectData.startDate), "MMM d")} - ${format(new Date(projectData.endDate), "MMM d, yyyy")}`
                                    : format(new Date(projectData.startDate), "MMM d, yyyy")
                                : 'Not set'
                        }
                    </span>
                    <span>Location: {projectData.venueName || projectData.venueAddress || 'Not set'}</span>
                    <span>Last saved: {format(new Date(project.updated_at), "MMM d, yyyy")}</span>
                </div>

                {/* Main Tabs */}
                <div className="flex gap-2">
                    <button
                        onClick={() => setActiveTab('patternBook')}
                        className={`px-4 py-2 rounded-full text-sm font-medium ${
                            activeTab === 'patternBook' 
                                ? 'bg-primary text-white'
                                : 'bg-transparent text-muted-foreground hover:bg-primary/10'
                        }`}
                    >
                        Pattern Books & Score Sheets
                    </button>
                    <button
                        onClick={() => setActiveTab('results')}
                        className={`px-4 py-2 rounded-full text-sm font-medium ${
                            activeTab === 'results' 
                                ? 'bg-primary text-white' 
                                : 'bg-transparent text-muted-foreground hover:bg-primary/10'
                        }`}
                    >
                        Results
                    </button>
                    
                    {/* Association Logos */}
                    <div className="flex items-center gap-2 ml-auto">
                        {affiliations.map(assoc => {
                            const logoUrl = assoc.logo_url || (assoc.logo && typeof assoc.logo === 'string' && assoc.logo.startsWith('http') ? assoc.logo : null);
                            return logoUrl ? (
                                <img key={assoc.id} src={logoUrl} alt={assoc.name} className="h-8 w-auto max-w-[100px] object-contain" />
                            ) : null;
                        })}
                    </div>
                </div>
            </div>
            
            {/* Main Content */}
                <div className="flex flex-1 overflow-hidden">
                    {/* Left Sidebar. Both sidebars are a fixed 256px, so on a phone they
                        left the score sheet list about 250px wide with nothing readable in
                        it. Drop this one below the tablet breakpoint — an iPad still gets
                        the filing system, a phone gets the full width for the list. */}
                    <div className="hidden md:flex w-64 shrink-0 border-r bg-muted/30 p-4 flex-col">
                    <div className="mb-6">
                        <h3 className="text-sm font-semibold mb-2">My Filing System</h3>
                        <div className="space-y-1">
                            <button
                                onClick={() => {
                                    setSelectedSidebarItem('allItems');
                                    setSelectedFolderId(null);
                                }}
                                className={`w-full flex items-center gap-2 px-3 py-2 rounded text-sm ${
                                    selectedSidebarItem === 'allItems' ? 'bg-primary text-white' : 'hover:bg-muted'
                                }`}
                            >
                                <LayoutGrid className="h-4 w-4" />
                                All Items
                            </button>
                            <button
                                onClick={() => setSelectedSidebarItem('recentlyViewed')}
                                className={`w-full flex items-center gap-2 px-3 py-2 rounded text-sm ${
                                    selectedSidebarItem === 'recentlyViewed' ? 'bg-primary text-white' : 'hover:bg-muted'
                                }`}
                            >
                                Recently Viewed
                            </button>
                            <button
                                onClick={() => setSelectedSidebarItem('assignedToMe')}
                                className={`w-full flex items-center gap-2 px-3 py-2 rounded text-sm ${
                                    selectedSidebarItem === 'assignedToMe' ? 'bg-primary text-white' : 'hover:bg-muted'
                                }`}
                            >
                                Assigned to My Judge
                            </button>
                        </div>
                    </div>
                    
                    <div className="mb-6">
                        <h3 
                            className="text-sm font-semibold mb-2 cursor-pointer hover:text-primary"
                            onClick={() => {
                                setSelectedSidebarItem('folder');
                                setSelectedFolderId(null);
                            }}
                        >
                            My Folders
                        </h3>
                        <div className="touch-scroll space-y-1 max-h-[300px] overflow-y-auto">
                            {/* Inline folder creation at root level */}
                            {isCreatingFolder && !creatingFolderParentId && (
                                <div className="flex items-center gap-2 px-3 py-2">
                                    <Folder className="h-4 w-4 text-muted-foreground" />
                                    <Input
                                        value={newFolderName}
                                        onChange={(e) => setNewFolderName(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleCreateFolder(newFolderName, null);
                                            } else if (e.key === 'Escape') {
                                                cancelCreatingFolder();
                                            }
                                        }}
                                        onBlur={() => {
                                            if (newFolderName.trim()) {
                                                handleCreateFolder(newFolderName, null);
                                            } else {
                                                cancelCreatingFolder();
                                            }
                                        }}
                                        placeholder="New folder"
                                        className="h-7 text-sm"
                                        autoFocus
                                    />
                                </div>
                            )}
                            
                            {folders.length === 0 && !isCreatingFolder ? (
                                <p className="text-xs text-muted-foreground px-3 py-2">No folders yet. Create one to get started.</p>
                            ) : (
                                // Recursive folder rendering function
                                (() => {
                                    const renderFolder = (folder, depth = 0) => {
                                        const isExpanded = expandedFolders.has(folder.id);
                                        const itemCount = getFolderItemCount(folder.id);
                                        const subfolders = folders.filter(f => f.parentId === folder.id);
                                        const hasSubfolders = subfolders.length > 0;
                                        const marginLeft = depth * 16; // 16px per level
                                        
                                        return (
                                            <div key={folder.id}>
                                                {renamingFolderId === folder.id ? (
                                                    <div className="flex items-center gap-2 px-3 py-2" style={{ marginLeft }}>
                                                        <Folder className="h-4 w-4 text-muted-foreground" />
                                                        <Input
                                                            value={editingFolderName}
                                                            onChange={(e) => setEditingFolderName(e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    handleInlineRename(folder.id, editingFolderName);
                                                                } else if (e.key === 'Escape') {
                                                                    setRenamingFolderId(null);
                                                                    setEditingFolderName('');
                                                                }
                                                            }}
                                                            onBlur={() => {
                                                                if (editingFolderName.trim()) {
                                                                    handleInlineRename(folder.id, editingFolderName);
                                                                } else {
                                                                    setRenamingFolderId(null);
                                                                    setEditingFolderName('');
                                                                }
                                                            }}
                                                            className="h-7 text-sm"
                                                            autoFocus
                                                        />
                                                    </div>
                                                ) : (() => {
                                                    const FolderItem = () => {
                                                        
                                                        return (
                                                            <div 
                                                                className={cn(
                                                                    "flex items-center gap-2 px-3 py-2 rounded cursor-pointer transition-colors relative",
                                                                    selectedFolderId === folder.id ? "bg-primary text-white" : "hover:bg-muted"
                                                                )}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setSelectedSidebarItem('folder');
                                                                    setSelectedFolderId(folder.id);
                                                                }}
                                                                style={{ marginLeft }}
                                                            >
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        toggleFolderExpansion(folder.id);
                                                                    }}
                                                                    className="p-0.5 hover:bg-muted rounded"
                                                                >
                                                                    {isExpanded ? (
                                                                        <ChevronDown className="h-3 w-3" />
                                                                    ) : (
                                                                        <ChevronRight className="h-3 w-3" />
                                                                    )}
                                                                </button>
                                                                <Folder className="h-4 w-4" />
                                                                <span className="text-sm flex-1 truncate">{folder.name}</span>
                                                                {itemCount > 0 && (
                                                                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                                                        {itemCount}
                                                                    </Badge>
                                                                )}
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger onClick={(e) => e.stopPropagation()}>
                                                                        <MoreVertical className="h-4 w-4" />
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent className="bg-popover z-50">
                                                                        <DropdownMenuItem
                                                                            onClick={() => {
                                                                                startCreatingFolder(folder.id);
                                                                                setExpandedFolders(prev => new Set([...prev, folder.id]));
                                                                            }}
                                                                        >
                                                                            <PlusCircle className="h-4 w-4 mr-2" />
                                                                            Create Subfolder
                                                                        </DropdownMenuItem>
                                                                        <DropdownMenuItem
                                                                            onClick={() => {
                                                                                startRenamingFolder(folder.id, folder.name);
                                                                            }}
                                                                        >
                                                                            <Edit className="h-4 w-4 mr-2" />
                                                                            Rename
                                                                        </DropdownMenuItem>
                                                                        <DropdownMenuItem
                                                                            onClick={() => {
                                                                                handleDownloadFolderContents(folder);
                                                                            }}
                                                                        >
                                                                            <Download className="h-4 w-4 mr-2" />
                                                                            Download Folder
                                                                        </DropdownMenuItem>
                                                                        <DropdownMenuItem
                                                                            onSelect={(e) => {
                                                                                e.stopPropagation();
                                                                                setFolderToDelete(folder.id);
                                                                                requestAnimationFrame(() => setDeleteFolderDialogOpen(true));
                                                                            }}
                                                                            className="text-destructive"
                                                                        >
                                                                            <Archive className="h-4 w-4 mr-2" />
                                                                            Delete
                                                                        </DropdownMenuItem>
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            </div>
                                                        );
                                                    };
                                                    
                                                    return <FolderItem key={folder.id} />;
                                                })()}
                                                
                                                {/* Show subfolder creation input and subfolders when expanded */}
                                                {(isExpanded || (isCreatingFolder && creatingFolderParentId === folder.id)) && (
                                                    <div className="space-y-1">
                                                        {/* Inline folder creation for subfolder */}
                                                        {isCreatingFolder && creatingFolderParentId === folder.id && (
                                                            <div className="flex items-center gap-2 px-3 py-2" style={{ marginLeft: marginLeft + 16 }}>
                                                                <Folder className="h-4 w-4 text-muted-foreground" />
                                                                <Input
                                                                    value={newFolderName}
                                                                    onChange={(e) => setNewFolderName(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') {
                                                                            handleCreateFolder(newFolderName, folder.id);
                                                                        } else if (e.key === 'Escape') {
                                                                            cancelCreatingFolder();
                                                                        }
                                                                    }}
                                                                    onBlur={() => {
                                                                        if (newFolderName.trim()) {
                                                                            handleCreateFolder(newFolderName, folder.id);
                                                                        } else {
                                                                            cancelCreatingFolder();
                                                                        }
                                                                    }}
                                                                    placeholder="New folder"
                                                                    className="h-7 text-sm"
                                                                    autoFocus
                                                                />
                                                            </div>
                                                        )}
                                                        {/* Recursively render subfolders */}
                                                        {isExpanded && subfolders.map(subfolder => renderFolder(subfolder, depth + 1))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    };
                                    
                                    // Render only root folders, subfolders are handled recursively
                                    return folders
                                        .filter(folder => !folder.parentId)
                                        .map(folder => renderFolder(folder, 0));
                                })()
                            )}
                        </div>
                        <Button 
                            variant="outline" 
                            size="sm" 
                            className="w-full mt-2"
                            onClick={() => {
                                startCreatingFolder(null);
                            }}
                        >
                            <PlusCircle className="h-4 w-4 mr-2" />
                            New Folder
                        </Button>
                    </div>
                    
                    <Button 
                        className="w-full mt-auto"
                        onClick={() => setViewDownloadDialogOpen(true)}
                    >
                        <Download className="h-4 w-4 mr-2" />
                        View/Download Pattern Books & Score Sheets
                    </Button>
                </div>
                
                {/* Main Content Area */}
                <div className="flex-1 flex overflow-hidden">
                    <div className="flex-1 min-w-0 p-4 md:p-6 flex flex-col overflow-hidden">
                        {activeTab === 'patternBook' && (
                            <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                                {/* Sub-tabs - Hide when viewing folder.
                                    Four tabs do not fit on a phone, so let them wrap onto a
                                    second row instead of squashing each label to two lines. */}
                                {selectedSidebarItem !== 'folder' && (
                                    <div className="flex flex-wrap gap-4 mb-6 border-b">
                                        <button 
                                            onClick={() => setActiveSubTab('patterns')}
                                            className={`px-4 py-2 border-b-2 font-medium ${
                                                activeSubTab === 'patterns' 
                                                    ? 'border-primary text-primary' 
                                                    : 'border-transparent text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            Patterns
                                        </button>
                                        <button 
                                            onClick={() => setActiveSubTab('scoreSheets')}
                                            className={`px-4 py-2 border-b-2 font-medium ${
                                                activeSubTab === 'scoreSheets' 
                                                    ? 'border-primary text-primary' 
                                                    : 'border-transparent text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            Score Sheets
                                        </button>
                                        <button 
                                            onClick={() => setActiveSubTab('accessory')}
                                            className={`px-4 py-2 border-b-2 font-medium ${
                                                activeSubTab === 'accessory' 
                                                    ? 'border-primary text-primary' 
                                                    : 'border-transparent text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            Accessory Documents
                                        </button>
                                        <button 
                                            onClick={() => setActiveSubTab('complete')}
                                            className={`px-4 py-2 border-b-2 font-medium ${
                                                activeSubTab === 'complete' 
                                                    ? 'border-primary text-primary' 
                                                    : 'border-transparent text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            Complete Pattern Books
                                        </button>
                                    </div>
                                )}
                                
                                {/* Filters and Actions - Hide when viewing folder */}
                                {selectedSidebarItem !== 'folder' && (
                                    <div className="flex items-center gap-2 mb-4 flex-wrap">
                                        {/* 1. Association Filter (FIRST) - Show for Patterns and Score Sheets tabs */}
                                        {(activeSubTab === 'patterns' || activeSubTab === 'scoreSheets') && uniqueAssociations.length > 0 && (
                                            <Popover open={associationFilterOpen} onOpenChange={(open) => { setAssociationFilterOpen(open); if (!open) setAssociationSearch(''); }}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-36 justify-between">
                                                        <span className="truncate">
                                                            {filterAssociations.size === 0
                                                                ? 'Associations'
                                                                : filterAssociations.size === 1
                                                                    ? Array.from(filterAssociations)[0]
                                                                    : `${filterAssociations.size} Selected`}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-56 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Association</span>
                                                        {filterAssociations.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => { setFilterAssociations(new Set()); setFilterDisciplines(new Set()); setFilterDivisions(new Set()); setFilterJudges(new Set()); }}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    {uniqueAssociations.length > 5 && (
                                                        <div className="p-2 border-b">
                                                            <input
                                                                type="text"
                                                                placeholder="Search associations..."
                                                                value={associationSearch}
                                                                onChange={(e) => setAssociationSearch(e.target.value)}
                                                                className="w-full px-2 py-1 text-sm border rounded outline-none focus:ring-1 focus:ring-primary"
                                                            />
                                                        </div>
                                                    )}
                                                    <div
                                                        className="touch-scroll max-h-[240px] overflow-y-auto overscroll-contain"
                                                        onWheel={(e) => e.stopPropagation()}
                                                        onTouchMove={(e) => e.stopPropagation()}
                                                    >
                                                        <div className="p-2 space-y-1">
                                                            {uniqueAssociations
                                                                .filter(a => a.toLowerCase().includes(associationSearch.toLowerCase()))
                                                                .map(assoc => (
                                                                <div
                                                                    key={assoc}
                                                                    className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                    onClick={() => {
                                                                        setFilterAssociations(prev => {
                                                                            const newSet = new Set(prev);
                                                                            if (newSet.has(assoc)) {
                                                                                newSet.delete(assoc);
                                                                            } else {
                                                                                newSet.add(assoc);
                                                                            }
                                                                            return newSet;
                                                                        });
                                                                        // Clear downstream filters when association changes
                                                                        setFilterDisciplines(new Set());
                                                                        setFilterDivisions(new Set());
                                                                        setFilterJudges(new Set());
                                                                    }}
                                                                >
                                                                    <Checkbox checked={filterAssociations.has(assoc)} />
                                                                    <span className="text-sm">{assoc}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                        {/* 2. Discipline Filter - Patterns, Score Sheets and Cheat Sheets */}
                                        {(activeSubTab === 'patterns' || activeSubTab === 'scoreSheets' || activeSubTab === 'accessory') && (
                                            <Popover open={disciplineFilterOpen} onOpenChange={(open) => { setDisciplineFilterOpen(open); if (!open) setDisciplineSearch(''); }}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-36 justify-between">
                                                        <span className="truncate">
                                                            {filterDisciplines.size === 0
                                                                ? 'Disciplines'
                                                                : filterDisciplines.size === 1
                                                                    ? Array.from(filterDisciplines)[0]
                                                                    : `${filterDisciplines.size} Selected`}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-56 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Disciplines</span>
                                                        {filterDisciplines.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setFilterDisciplines(new Set())}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div className="p-2 border-b">
                                                        <input
                                                            type="text"
                                                            placeholder="Search disciplines..."
                                                            value={disciplineSearch}
                                                            onChange={(e) => setDisciplineSearch(e.target.value)}
                                                            className="w-full px-2 py-1 text-sm border rounded outline-none focus:ring-1 focus:ring-primary"
                                                        />
                                                    </div>
                                                    <div
                                                        className="touch-scroll max-h-[240px] overflow-y-auto overscroll-contain"
                                                        onWheel={(e) => e.stopPropagation()}
                                                        onTouchMove={(e) => e.stopPropagation()}
                                                    >
                                                        <div className="p-2 space-y-1">
                                                            {disciplineOptions
                                                                .filter(discipline => discipline.toLowerCase().includes(disciplineSearch.toLowerCase()))
                                                                .map(discipline => (
                                                                <div
                                                                    key={discipline}
                                                                    className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                    onClick={() => {
                                                                        setFilterDisciplines(prev => {
                                                                            const newSet = new Set(prev);
                                                                            if (newSet.has(discipline)) {
                                                                                newSet.delete(discipline);
                                                                            } else {
                                                                                newSet.add(discipline);
                                                                            }
                                                                            return newSet;
                                                                        });
                                                                    }}
                                                                >
                                                                    <Checkbox checked={filterDisciplines.has(discipline)} />
                                                                    <span className="text-sm">{discipline}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                        {/* 3. Division Filter - Show for Patterns and Score Sheets tabs, grouped by association */}
                                        {(activeSubTab === 'patterns' || activeSubTab === 'scoreSheets') && (
                                            <Popover open={divisionFilterOpen} onOpenChange={(open) => { setDivisionFilterOpen(open); if (!open) setDivisionSearch(''); }}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-36 justify-between">
                                                        <span className="truncate">
                                                            {filterDivisions.size === 0
                                                                ? 'Divisions'
                                                                : filterDivisions.size === 1
                                                                    ? Array.from(filterDivisions)[0]
                                                                    : `${filterDivisions.size} Selected`}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-64 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Divisions</span>
                                                        {filterDivisions.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setFilterDivisions(new Set())}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div className="p-2 border-b">
                                                        <input
                                                            type="text"
                                                            placeholder="Search divisions..."
                                                            value={divisionSearch}
                                                            onChange={(e) => setDivisionSearch(e.target.value)}
                                                            className="w-full px-2 py-1 text-sm border rounded outline-none focus:ring-1 focus:ring-primary"
                                                        />
                                                    </div>
                                                    <div
                                                        className="touch-scroll max-h-[300px] overflow-y-auto overscroll-contain"
                                                        onWheel={(e) => e.stopPropagation()}
                                                        onTouchMove={(e) => e.stopPropagation()}
                                                    >
                                                        {/* Group divisions by association when multiple associations exist */}
                                                        {uniqueAssociations.length > 1 ? (
                                                            <div className="p-2 space-y-2">
                                                                {/* Select All */}
                                                                <div
                                                                    className="flex items-center space-x-2 p-1 rounded hover:bg-muted cursor-pointer border-b pb-2"
                                                                    onClick={() => {
                                                                        if (filterDivisions.size === uniqueDivisions.length) {
                                                                            setFilterDivisions(new Set());
                                                                        } else {
                                                                            setFilterDivisions(new Set(uniqueDivisions));
                                                                        }
                                                                    }}
                                                                >
                                                                    <Checkbox checked={filterDivisions.size === uniqueDivisions.length && uniqueDivisions.length > 0} />
                                                                    <span className="text-sm font-medium">Select All</span>
                                                                </div>
                                                                {uniqueAssociations.map(assocId => {
                                                                    const assocDivs = (divisionsByAssociation[assocId] ? [...divisionsByAssociation[assocId]] : [])
                                                                        .filter(d => uniqueDivisions.includes(d))
                                                                        .filter(d => d.toLowerCase().includes(divisionSearch.toLowerCase()))
                                                                        .sort();
                                                                    if (assocDivs.length === 0) return null;
                                                                    return (
                                                                        <div key={assocId}>
                                                                            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-2 py-1 bg-muted/50 rounded">
                                                                                {assocId}
                                                                            </div>
                                                                            <div className="space-y-0.5 mt-1">
                                                                                {assocDivs.map(divisionName => (
                                                                                    <div
                                                                                        key={`${assocId}-${divisionName}`}
                                                                                        className="flex items-center space-x-2 p-1.5 pl-4 rounded hover:bg-muted cursor-pointer"
                                                                                        onClick={() => {
                                                                                            setFilterDivisions(prev => {
                                                                                                const newSet = new Set(prev);
                                                                                                if (newSet.has(divisionName)) newSet.delete(divisionName);
                                                                                                else newSet.add(divisionName);
                                                                                                return newSet;
                                                                                            });
                                                                                        }}
                                                                                    >
                                                                                        <Checkbox checked={filterDivisions.has(divisionName)} />
                                                                                        <span className="text-sm">{divisionName}</span>
                                                                                    </div>
                                                                                ))}
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        ) : (
                                                            <div className="p-2 space-y-1">
                                                                {uniqueDivisions
                                                                    .filter(divisionName => divisionName.toLowerCase().includes(divisionSearch.toLowerCase()))
                                                                    .map(divisionName => (
                                                                    <div
                                                                        key={divisionName}
                                                                        className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                        onClick={() => {
                                                                            setFilterDivisions(prev => {
                                                                                const newSet = new Set(prev);
                                                                                if (newSet.has(divisionName)) newSet.delete(divisionName);
                                                                                else newSet.add(divisionName);
                                                                                return newSet;
                                                                            });
                                                                        }}
                                                                    >
                                                                        <Checkbox checked={filterDivisions.has(divisionName)} />
                                                                        <span className="text-sm">{divisionName}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                        {/* 4. Judge Filter - Show for Score Sheets tab */}
                                        {activeSubTab === 'scoreSheets' && (
                                            <Popover open={judgeFilterOpen} onOpenChange={(open) => { setJudgeFilterOpen(open); if (!open) setJudgeSearch(''); }}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-36 justify-between">
                                                        <span className="truncate">
                                                            {filterJudges.size === 0
                                                                ? 'Judges'
                                                                : filterJudges.size === 1
                                                                    ? Array.from(filterJudges)[0]
                                                                    : `${filterJudges.size} Selected`}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-56 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Judges</span>
                                                        {filterJudges.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setFilterJudges(new Set())}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div className="p-2 border-b">
                                                        <input
                                                            type="text"
                                                            placeholder="Search judges..."
                                                            value={judgeSearch}
                                                            onChange={(e) => setJudgeSearch(e.target.value)}
                                                            className="w-full px-2 py-1 text-sm border rounded outline-none focus:ring-1 focus:ring-primary"
                                                        />
                                                    </div>
                                                    <div
                                                        className="touch-scroll max-h-[240px] overflow-y-auto overscroll-contain"
                                                        onWheel={(e) => e.stopPropagation()}
                                                        onTouchMove={(e) => e.stopPropagation()}
                                                    >
                                                        <div className="p-2 space-y-1">
                                                            {filteredJudgeOptions
                                                                .filter(judge => judge.toLowerCase().includes(judgeSearch.toLowerCase()))
                                                                .map(judge => (
                                                                <div
                                                                    key={judge}
                                                                    className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                    onClick={() => {
                                                                        setFilterJudges(prev => {
                                                                            const newSet = new Set(prev);
                                                                            if (newSet.has(judge)) {
                                                                                newSet.delete(judge);
                                                                            } else {
                                                                                newSet.add(judge);
                                                                            }
                                                                            return newSet;
                                                                        });
                                                                    }}
                                                                >
                                                                    <Checkbox checked={filterJudges.has(judge)} />
                                                                    <span className="text-sm">{judge}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                        {/* 5. Date Filter - Patterns and Score Sheets both need it */}
                                        {(activeSubTab === 'scoreSheets' || activeSubTab === 'patterns') && uniqueDates.length > 0 && (
                                            <Popover open={dateFilterOpen} onOpenChange={setDateFilterOpen}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-36 justify-between">
                                                        <span className="truncate">
                                                            {filterDates.size === 0
                                                                ? 'Dates'
                                                                : filterDates.size === 1
                                                                    ? format(parseLocalDate(Array.from(filterDates)[0]), 'EEE, MMM d')
                                                                    : `${filterDates.size} Dates`}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-56 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Dates</span>
                                                        {filterDates.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setFilterDates(new Set())}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div
                                                        className="touch-scroll max-h-[240px] overflow-y-auto overscroll-contain"
                                                        onWheel={(e) => e.stopPropagation()}
                                                        onTouchMove={(e) => e.stopPropagation()}
                                                    >
                                                        <div className="p-2 space-y-1">
                                                            {uniqueDates.map(dateVal => (
                                                                <div
                                                                    key={dateVal}
                                                                    className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                    onClick={() => {
                                                                        setFilterDates(prev => {
                                                                            const newSet = new Set(prev);
                                                                            if (newSet.has(dateVal)) {
                                                                                newSet.delete(dateVal);
                                                                            } else {
                                                                                newSet.add(dateVal);
                                                                            }
                                                                            return newSet;
                                                                        });
                                                                    }}
                                                                >
                                                                    <Checkbox checked={filterDates.has(dateVal)} />
                                                                    <span className="text-sm">{format(parseLocalDate(dateVal), 'EEE, MMM d, yyyy')}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                        {/* 6. Go Filter - only for shows that actually run a class twice */}
                                        {(activeSubTab === 'scoreSheets' || activeSubTab === 'patterns') && hasTwoGoClasses && (
                                            <Popover open={goFilterOpen} onOpenChange={setGoFilterOpen}>
                                                <PopoverTrigger asChild>
                                                    <Button variant="outline" className="w-[calc(50%_-_0.25rem)] sm:w-28 justify-between">
                                                        <span className="truncate">
                                                            {filterGos.size === 0
                                                                ? 'Go'
                                                                : filterGos.size === 1
                                                                    ? `Go ${Array.from(filterGos)[0]}`
                                                                    : 'Go 1 & 2'}
                                                        </span>
                                                        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-40 p-0 bg-popover text-popover-foreground border border-border z-50" align="start">
                                                    <div className="p-2 border-b flex items-center justify-between">
                                                        <span className="text-sm font-medium">Go</span>
                                                        {filterGos.size > 0 && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-xs"
                                                                onClick={() => setFilterGos(new Set())}
                                                            >
                                                                Clear
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div className="p-2 space-y-1">
                                                        {[1, 2].map(go => (
                                                            <div
                                                                key={go}
                                                                className="flex items-center space-x-2 p-2 rounded hover:bg-muted cursor-pointer"
                                                                onClick={() => {
                                                                    setFilterGos(prev => {
                                                                        const newSet = new Set(prev);
                                                                        if (newSet.has(go)) newSet.delete(go);
                                                                        else newSet.add(go);
                                                                        return newSet;
                                                                    });
                                                                }}
                                                            >
                                                                <Checkbox checked={filterGos.has(go)} />
                                                                <span className="text-sm">Go {go}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                        )}

                                    </div>
                                )}

                                {/* My Folders View - Show all root folders */}
                                {selectedSidebarItem === 'folder' && !selectedFolderId && (() => {
                                    // Get all root-level folders (folders without parentId)
                                    const rootFolders = folders.filter(f => !f.parentId);
                                    
                                    return (
                                        <div className="flex flex-col flex-1 min-h-0 overflow-hidden border rounded-lg bg-background">
                                            {/* Breadcrumb Navigation */}
                                            <div className="px-4 py-2 border-b bg-muted/30 flex items-center gap-2 text-sm">
                                                <span className="font-medium">My Folders</span>
                                            </div>
                                            
                                            {/* Toolbar */}
                                            <div className="px-4 py-2 border-b flex items-center gap-2">
                                                <Button variant="ghost" size="sm" className="h-8 text-xs">
                                                    <Edit className="h-3 w-3 mr-1" />
                                                    Rename
                                                </Button>
                                                <Button variant="ghost" size="sm" className="h-8 text-xs">
                                                    <Archive className="h-3 w-3 mr-1" />
                                                    Delete
                                                </Button>
                                                <div className="ml-auto flex items-center gap-2">
                                                    <Select value="name" onValueChange={() => {}}>
                                                        <SelectTrigger className="h-8 w-24 text-xs">
                                                            <SelectValue>Sort</SelectValue>
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="name">Name</SelectItem>
                                                            <SelectItem value="date">Date</SelectItem>
                                                            <SelectItem value="type">Type</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                    <Select value="list" onValueChange={() => {}}>
                                                        <SelectTrigger className="h-8 w-20 text-xs">
                                                            <SelectValue>View</SelectValue>
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="list">List</SelectItem>
                                                            <SelectItem value="grid">Grid</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                            
                                            {/* Table View */}
                                            <div className="flex-1 overflow-auto">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead className="w-[300px]">Name</TableHead>
                                                            <TableHead>Date modified</TableHead>
                                                            <TableHead>Type</TableHead>
                                                            <TableHead className="w-[100px] text-right">Actions</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {rootFolders.length === 0 ? (
                                                            <TableRow>
                                                                <TableCell colSpan={4} className="text-center py-12 text-muted-foreground">
                                                                    No folders yet. Create a new folder to get started.
                                                                </TableCell>
                                                            </TableRow>
                                                        ) : (
                                                            rootFolders.map((folder) => {
                                                                const folderDate = folder.createdAt 
                                                                    ? format(new Date(folder.createdAt), 'MM-dd-yyyy HH:mm')
                                                                    : 'N/A';
                                                                const itemCount = folder.items?.length || 0;
                                                                
                                                                return (
                                                                    <TableRow 
                                                                        key={folder.id}
                                                                        className="hover:bg-muted/50"
                                                                    >
                                                                        <TableCell 
                                                                            className="font-medium cursor-pointer"
                                                                            onClick={() => {
                                                                                setSelectedFolderId(folder.id);
                                                                            }}
                                                                        >
                                                                            <div className="flex items-center gap-2">
                                                                                <Folder className="h-4 w-4 text-yellow-500" />
                                                                                <span>{folder.name}</span>
                                                                                {itemCount > 0 && (
                                                                                    <Badge variant="secondary" className="ml-2 text-xs">
                                                                                        {itemCount}
                                                                                    </Badge>
                                                                                )}
                                                                            </div>
                                                                        </TableCell>
                                                                        <TableCell 
                                                                            className="cursor-pointer"
                                                                            onClick={() => {
                                                                                setSelectedFolderId(folder.id);
                                                                            }}
                                                                        >
                                                                            {folderDate}
                                                                        </TableCell>
                                                                        <TableCell 
                                                                            className="cursor-pointer"
                                                                            onClick={() => {
                                                                                setSelectedFolderId(folder.id);
                                                                            }}
                                                                        >
                                                                            File folder
                                                                        </TableCell>
                                                                        <TableCell className="text-right">
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    handleDeleteFolder(folder.id);
                                                                                }}
                                                                                title="Delete folder"
                                                                            >
                                                                                <Trash2 className="h-4 w-4" />
                                                                            </Button>
                                                                        </TableCell>
                                                                    </TableRow>
                                                                );
                                                            })
                                                        )}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>
                                    );
                                })()}
                                
                                {/* Folder View - Windows Explorer Style Table */}
                                {selectedSidebarItem === 'folder' && selectedFolderId && (() => {
                                    const selectedFolder = folders.find(f => f.id === selectedFolderId);
                                    if (!selectedFolder) return null;
                                    
                                    // Get subfolders of the current folder
                                    const subfolders = folders.filter(f => f.parentId === selectedFolderId);
                                    
                                    // Get folder items (patterns and scoresheets)
                                    const folderItems = selectedFolder.items || [];
                                    const allFolderItems = folderItems.map(item => {
                                        if (item.data) {
                                            return {
                                                ...item.data,
                                                itemType: item.type,
                                                storedAt: item.storedAt || item.createdAt || selectedFolder.createdAt
                                            };
                                        }
                                        // Try to find in main arrays
                                        if (item.type === 'pattern') {
                                            const found = patterns.find(p => {
                                                const pId = p.id || p.numericId || p.patternId;
                                                return (item.id === pId || item.id === String(pId));
                                            });
                                            return found ? { ...found, itemType: 'pattern', storedAt: item.storedAt || selectedFolder.createdAt } : null;
                                        } else if (item.type === 'scoresheet') {
                                            const found = generatedScoresheets.find(s => {
                                                const sId = s.id || s.numericId || s.uniqueKey;
                                                return (item.id === sId || item.id === String(sId));
                                            });
                                            return found ? { ...found, itemType: 'scoresheet', storedAt: item.storedAt || selectedFolder.createdAt } : null;
                                        }
                                        return null;
                                    }).filter(Boolean);
                                    
                                    // Build breadcrumb path
                                    const buildBreadcrumbPath = (folderId) => {
                                        const path = [];
                                        let currentFolder = folders.find(f => f.id === folderId);
                                        while (currentFolder) {
                                            path.unshift(currentFolder);
                                            if (currentFolder.parentId) {
                                                currentFolder = folders.find(f => f.id === currentFolder.parentId);
                                            } else {
                                                break;
                                            }
                                        }
                                        return path;
                                    };
                                    
                                    const breadcrumbPath = buildBreadcrumbPath(selectedFolderId);
                                    
                                    return (
                                        <div className="flex flex-col flex-1 min-h-0 overflow-hidden border rounded-lg bg-background">
                                            {/* Breadcrumb Navigation */}
                                            <div className="px-4 py-2 border-b bg-muted/30 flex items-center gap-2 text-sm">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => {
                                                        setSelectedFolderId(null);
                                                    }}
                                                    className="h-7 text-xs"
                                                >
                                                    My Folders
                                                </Button>
                                                {breadcrumbPath.map((folder, idx) => (
                                                    <React.Fragment key={folder.id}>
                                                        <ChevronRight className="h-3 w-3 text-muted-foreground" />
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => {
                                                                setSelectedFolderId(folder.id);
                                                            }}
                                                            className="h-7 text-xs"
                                                        >
                                                            {folder.name}
                                                        </Button>
                                                    </React.Fragment>
                                                ))}
                                            </div>
                                            
                                            {/* Toolbar */}
                                            <div className="px-4 py-2 border-b flex items-center gap-2">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 text-xs"
                                                    onClick={() => {
                                                        startRenamingFolder(selectedFolder.id, selectedFolder.name);
                                                    }}
                                                >
                                                    <Edit className="h-3 w-3 mr-1" />
                                                    Rename
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 text-xs"
                                                    onClick={() => {
                                                        setFolderToDelete(selectedFolder.id);
                                                        setDeleteFolderDialogOpen(true);
                                                    }}
                                                >
                                                    <Archive className="h-3 w-3 mr-1" />
                                                    Delete
                                                </Button>
                                                <div className="ml-auto flex items-center gap-2">
                                                    <Select value="name" onValueChange={() => {}}>
                                                        <SelectTrigger className="h-8 w-24 text-xs">
                                                            <SelectValue>Sort</SelectValue>
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="name">Name</SelectItem>
                                                            <SelectItem value="date">Date</SelectItem>
                                                            <SelectItem value="type">Type</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                    <Select value="list" onValueChange={() => {}}>
                                                        <SelectTrigger className="h-8 w-20 text-xs">
                                                            <SelectValue>View</SelectValue>
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="list">List</SelectItem>
                                                            <SelectItem value="grid">Grid</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                            
                                            {/* Table View */}
                                            <div className="flex-1 overflow-auto">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead className="w-[300px]">Name</TableHead>
                                                            <TableHead>Date modified</TableHead>
                                                            <TableHead>Type</TableHead>
                                                            <TableHead className="w-[100px] text-right">Actions</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {subfolders.length === 0 && allFolderItems.length === 0 ? (
                                                            <TableRow>
                                                                <TableCell colSpan={4} className="text-center py-12 text-muted-foreground">
                                                                    This folder is empty
                                                                </TableCell>
                                                            </TableRow>
                                                        ) : (
                                                            <>
                                                                {/* Subfolders first */}
                                                                {subfolders.map((subfolder) => {
                                                                    const subfolderDate = subfolder.createdAt 
                                                                        ? format(new Date(subfolder.createdAt), 'MM-dd-yyyy HH:mm')
                                                                        : 'N/A';
                                                                    const itemCount = subfolder.items?.length || 0;
                                                                    
                                                                    return (
                                                                        <TableRow 
                                                                            key={subfolder.id}
                                                                            className="hover:bg-muted/50"
                                                                        >
                                                                            <TableCell 
                                                                                className="font-medium cursor-pointer"
                                                                                onClick={() => {
                                                                                    setSelectedFolderId(subfolder.id);
                                                                                }}
                                                                            >
                                                                                <div className="flex items-center gap-2">
                                                                                    <Folder className="h-4 w-4 text-yellow-500" />
                                                                                    <span>{subfolder.name}</span>
                                                                                    {itemCount > 0 && (
                                                                                        <Badge variant="secondary" className="ml-2 text-xs">
                                                                                            {itemCount}
                                                                                        </Badge>
                                                                                    )}
                                                                                </div>
                                                                            </TableCell>
                                                                            <TableCell 
                                                                                className="cursor-pointer"
                                                                                onClick={() => {
                                                                                    setSelectedFolderId(subfolder.id);
                                                                                }}
                                                                            >
                                                                                {subfolderDate}
                                                                            </TableCell>
                                                                            <TableCell 
                                                                                className="cursor-pointer"
                                                                                onClick={() => {
                                                                                    setSelectedFolderId(subfolder.id);
                                                                                }}
                                                                            >
                                                                                File folder
                                                                            </TableCell>
                                                                            <TableCell className="text-right">
                                                                                <Button
                                                                                    variant="ghost"
                                                                                    size="icon"
                                                                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleDeleteFolder(subfolder.id);
                                                                                    }}
                                                                                    title="Delete folder"
                                                                                >
                                                                                    <Trash2 className="h-4 w-4" />
                                                                                </Button>
                                                                            </TableCell>
                                                                        </TableRow>
                                                                    );
                                                                })}
                                                                
                                                                {/* Folder items (patterns and scoresheets) */}
                                                                {allFolderItems.map((item, idx) => {
                                                                    const itemName = item.itemType === 'pattern' 
                                                                        ? (item.patternName || item.name || 'Pattern')
                                                                        : (item.displayName || item.file_name || item.disciplineName || 'Scoresheet');
                                                                    
                                                                    const itemDate = item.storedAt 
                                                                        ? format(new Date(item.storedAt), 'MM-dd-yyyy HH:mm')
                                                                        : (item.createdAt ? format(new Date(item.createdAt), 'MM-dd-yyyy HH:mm') : 'N/A');
                                                                    
                                                                    const itemType = item.itemType === 'pattern' ? 'Pattern File' : 'Scoresheet File';
                                                                    
                                                                    // Get the item ID from the folder items
                                                                    const folderItem = folderItems.find(fi => {
                                                                        if (fi.data) {
                                                                            const fiId = fi.data.id || fi.data.numericId || fi.data.patternId;
                                                                            const itemId = item.id || item.numericId || item.patternId;
                                                                            return (fiId === itemId || fiId === String(itemId));
                                                                        }
                                                                        const fiId = fi.id;
                                                                        const itemId = item.id || item.numericId || item.patternId;
                                                                        return (fiId === itemId || fiId === String(itemId));
                                                                    });
                                                                    const itemId = folderItem?.id || item.id || item.numericId || item.patternId;
                                                                    
                                                                    return (
                                                                        <TableRow 
                                                                            key={`item-${idx}`}
                                                                            className="hover:bg-muted/50"
                                                                        >
                                                                            <TableCell 
                                                                                className="font-medium cursor-pointer"
                                                                                onClick={() => {
                                                                                    if (item.itemType === 'pattern') {
                                                                                        handleViewPattern(item);
                                                                                    } else {
                                                                                        handleViewScoresheet(item);
                                                                                    }
                                                                                }}
                                                                            >
                                                                                <div className="flex items-center gap-2">
                                                                                    {item.itemType === 'pattern' ? (
                                                                                        <FileText className="h-4 w-4 text-primary" />
                                                                                    ) : (
                                                                                        <FileText className="h-4 w-4 text-orange-500" />
                                                                                    )}
                                                                                    <span>{itemName}</span>
                                                                                </div>
                                                                            </TableCell>
                                                                            <TableCell 
                                                                                className="cursor-pointer"
                                                                                onClick={() => {
                                                                                    if (item.itemType === 'pattern') {
                                                                                        handleViewPattern(item);
                                                                                    } else {
                                                                                        handleViewScoresheet(item);
                                                                                    }
                                                                                }}
                                                                            >
                                                                                {itemDate}
                                                                            </TableCell>
                                                                            <TableCell 
                                                                                className="cursor-pointer"
                                                                                onClick={() => {
                                                                                    if (item.itemType === 'pattern') {
                                                                                        handleViewPattern(item);
                                                                                    } else {
                                                                                        handleViewScoresheet(item);
                                                                                    }
                                                                                }}
                                                                            >
                                                                                {itemType}
                                                                            </TableCell>
                                                                            <TableCell className="text-right">
                                                                                <Button
                                                                                    variant="ghost"
                                                                                    size="icon"
                                                                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        handleRemoveItemFromFolder(itemId, item.itemType, selectedFolderId);
                                                                                    }}
                                                                                    title="Remove from folder"
                                                                                >
                                                                                    <Trash2 className="h-4 w-4" />
                                                                                </Button>
                                                                            </TableCell>
                                                                        </TableRow>
                                                                    );
                                                                })}
                                                            </>
                                                        )}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>
                                    );
                                })()}
                                
                                {/* Content based on active sub-tab */}
                                {selectedSidebarItem !== 'folder' && activeSubTab === 'patterns' && (
                                    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                                            {/* Patterns List */}
                                            {isLoadingPatterns ? (
                                                <div className="flex items-center justify-center py-12">
                                                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                                </div>
                                            ) : (
                                                <div className="touch-scroll space-y-2 overflow-y-auto pr-2 flex-1 min-h-0">
                                                    {/* Bulk selection toolbar */}
                                                    <div className="flex items-center justify-between bg-muted/30 p-2 rounded-md mb-2">
                                                        <div className="flex items-center gap-2">
                                                            <Checkbox
                                                                id="select-all-patterns"
                                                                checked={selectedPatternIds.size === filteredPatterns.length && filteredPatterns.length > 0}
                                                                onCheckedChange={(checked) => {
                                                                    if (checked) {
                                                                        setSelectedPatternIds(new Set(filteredPatterns.map((p, i) => p.uniqueKey || p.id || p.numericId || `pattern-${i}`)));
                                                                    } else {
                                                                        setSelectedPatternIds(new Set());
                                                                    }
                                                                }}
                                                            />
                                                            <Label htmlFor="select-all-patterns" className="text-xs font-normal cursor-pointer">
                                                                {selectedPatternIds.size > 0 ? `${selectedPatternIds.size} selected` : 'Select All'}
                                                            </Label>
                                                            {selectedPatternIds.size > 0 && (
                                                                <div className="flex items-center gap-2 ml-2">
                                                                    {bulkDownloadProgress ? (
                                                                        <div className="flex items-center gap-2 min-w-[280px]">
                                                                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                                                                            <div className="flex-1">
                                                                                <div className="text-xs text-muted-foreground mb-1">
                                                                                    {bulkDownloadProgress.message}
                                                                                </div>
                                                                                <Progress
                                                                                    value={bulkDownloadProgress.total > 0
                                                                                        ? (bulkDownloadProgress.current / bulkDownloadProgress.total) * 100
                                                                                        : 0
                                                                                    }
                                                                                    className="h-2"
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                    ) : (
                                                                        <>
                                                                            {/* Separate files to sort by hand, or one packet that prints in a single job. */}
                                                                            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleBulkDownloadPatterns('zip')}>
                                                                                <Download className="h-3.5 w-3.5 mr-1.5" />
                                                                                Download ({selectedPatternIds.size})
                                                                            </Button>
                                                                            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleBulkDownloadPatterns('pdf')}>
                                                                                <FileText className="h-3.5 w-3.5 mr-1.5" />
                                                                                Download as 1 PDF
                                                                            </Button>
                                                                        </>
                                                                    )}
                                                                    {folders.length > 0 && !bulkDownloadProgress && (
                                                                        <DropdownMenu>
                                                                            <DropdownMenuTrigger asChild>
                                                                                <Button variant="outline" size="sm" className="h-7 text-xs">
                                                                                    <Folder className="h-3.5 w-3.5 mr-1.5" />
                                                                                    Move to Folder
                                                                                </Button>
                                                                            </DropdownMenuTrigger>
                                                                            <DropdownMenuContent>
                                                                                {folders.map(folder => (
                                                                                    <DropdownMenuItem key={folder.id} onClick={() => handleBulkMovePatternsToFolder(folder.id)}>
                                                                                        <Folder className="h-4 w-4 mr-2" />
                                                                                        {folder.name}
                                                                                    </DropdownMenuItem>
                                                                                ))}
                                                                            </DropdownMenuContent>
                                                                        </DropdownMenu>
                                                                    )}
                                                                    {!bulkDownloadProgress && (
                                                                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSelectedPatternIds(new Set())}>
                                                                            Clear
                                                                        </Button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {customPatternOrder && (
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-7 text-xs"
                                                                onClick={() => setCustomPatternOrder(null)}
                                                            >
                                                                Reset order
                                                            </Button>
                                                        )}
                                                    </div>
                                                    {(() => {
                                                        const showAssocAbbrevs = detectShowAssociations(projectData);
                                                        // Association grouping and a hand-placed order cannot both be true — the
                                                        // groups would keep pulling a dragged row back. Once an order exists the
                                                        // list goes flat, which is also what makes the drag indexes line up.
                                                        const multiBreed = showAssocAbbrevs.length > 1 && !customPatternOrder;
                                                        const getPatternAssocKey = (p) => {
                                                            const raw = p?.associationId || p?.association_abbrev || p?.associationAbbrev || p?.association_name || p?.associationName;
                                                            if (!raw) return 'OTHER';
                                                            const upper = String(raw).toUpperCase();
                                                            if (upper.includes('PAINT')) return 'APHA';
                                                            if (upper.includes('QUARTER')) return 'AQHA';
                                                            return upper;
                                                        };
                                                        // draggable is false in grouped mode: dnd-kit needs the rendered order
                                                        // to match the SortableContext list, and grouping breaks that.
                                                        const renderRow = (pattern, index, draggable = true) => {
                                                        const selKey = pattern.uniqueKey || pattern.id || pattern.numericId || `pattern-${index}`;
                                                        const row = ({ setNodeRef, style, handleProps } = {}) => (
                                                        <div
                                                            ref={setNodeRef}
                                                            style={style}
                                                            className="no-touch-callout flex items-center gap-4 p-3 border rounded hover:bg-muted/50 bg-background"
                                                        >
                                                        {/* touch-none on the handle only — a finger anywhere else still scrolls. */}
                                                        {draggable ? (
                                                            <button
                                                                type="button"
                                                                {...handleProps}
                                                                title="Drag to reorder"
                                                                aria-label="Drag to reorder"
                                                                className="touch-none cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground shrink-0"
                                                            >
                                                                <GripVertical className="h-4 w-4" />
                                                            </button>
                                                        ) : (
                                                            <span className="w-4 shrink-0" />
                                                        )}
                                                        <Checkbox
                                                            checked={selectedPatternIds.has(selKey)}
                                                            onCheckedChange={(checked) => {
                                                                setSelectedPatternIds(prev => {
                                                                    const next = new Set(prev);
                                                                    if (checked) next.add(selKey);
                                                                    else next.delete(selKey);
                                                                    return next;
                                                                });
                                                            }}
                                                        />
                                                        {/* Pattern Image or Icon - Similar to Step 3 */}
                                                        {pattern.image_url ? (
                                                            <div className="w-16 h-16 rounded-md overflow-hidden border bg-muted/20 shrink-0 flex items-center justify-center">
                                                                <img 
                                                                    src={pattern.image_url} 
                                                                    alt={pattern.patternName || pattern.name || 'Pattern'} 
                                                                    className="w-full h-full object-contain"
                                                                    loading="lazy"
                                                                    onError={(e) => {
                                                                        // Fallback to icon if image fails to load
                                                                        e.target.style.display = 'none';
                                                                        e.target.parentElement.innerHTML = '<div class="w-full h-full bg-primary/10 rounded flex items-center justify-center"><svg class="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg></div>';
                                                                    }}
                                                                />
                                                            </div>
                                                        ) : (
                                                            <div className="w-8 h-8 bg-primary/10 rounded flex items-center justify-center shrink-0">
                                                                <Users className="h-4 w-4 text-primary" />
                                                            </div>
                                                        )}
                                                        <div className="flex-1 min-w-0">
                                                            <div className="font-medium truncate">{pattern.discipline || pattern.disciplineName || 'Pattern'}</div>
                                                            <div className="text-sm text-muted-foreground space-y-0.5">
                                                                <div>
                                                                    <span className="font-medium">Discipline:</span> {pattern.discipline || pattern.disciplineName}
                                                                    {pattern.associationId && (
                                                                        <span className="ml-2 text-xs bg-muted px-1.5 py-0.5 rounded">{String(pattern.associationId).toUpperCase()}</span>
                                                                    )}
                                                                </div>
                                                                {pattern.divisionNames && (
                                                                    <div>
                                                                        <span className="font-medium">Division:</span> ({pattern.divisionNames})
                                                                    </div>
                                                                )}
                                                                <div>
                                                                    <span className="font-medium">Pattern No:</span> {
                                                                        (() => {
                                                                            // Extract the last 4 digits from patternName or name
                                                                            // e.g., "VRH&RHCRanchReining0002" -> "0002"
                                                                            // e.g., "VRH&RHCRanchReining0007" -> "0007"
                                            
                                                                            let patternNumStr = null;
                                                                            
                                                                            // Extract the last 4-digit run from patternName / name.
                                                                            // Names like "WesternRiding0002.Gr_N" end with a variant
                                                                            // suffix, so we can't anchor to end-of-string.
                                                                            const extractPatternNum = (s) => {
                                                                                if (!s) return null;
                                                                                const all = s.match(/\d{4}/g);
                                                                                if (all && all.length) return all[all.length - 1];
                                                                                const any = s.match(/\d+/g);
                                                                                if (any && any.length) return any[any.length - 1].padStart(4, '0');
                                                                                return null;
                                                                            };
                                                                            if (isAwaitingPattern(pattern.patternStatus)) return <span className="text-amber-700">{AWAITING_PATTERN_LABELS[pattern.patternStatus]}</span>;
                                                                            if (pattern.patternStatus === 'uploaded') return 'Custom upload';

                                                                            patternNumStr = extractPatternNum(pattern.patternName) || extractPatternNum(pattern.name);
                                                                            
                                                                            // If we found a pattern number string, return it
                                                                            if (patternNumStr) {
                                                                                return patternNumStr;
                                                                            }
                                                                            
                                                                            // Fallback: try numericId and format as 4 digits
                                                                            if (pattern.numericId) {
                                                                                return String(pattern.numericId).padStart(4, '0');
                                                                            }
                                                                            
                                                                            // Final fallback
                                                                            return '0000';
                                                                        })()
                                                                    }
                                                                </div>
                                                                {/* Which day (and which go) this class runs — what people
                                                                    need to pull the right patterns for a given day. */}
                                                                {(pattern.classDate || pattern.goNumber) && (
                                                                    <div>
                                                                        {pattern.classDate && (
                                                                            <>
                                                                                <span className="font-medium">Date:</span> {formatClassDate(pattern.classDate)}
                                                                            </>
                                                                        )}
                                                                        {pattern.goNumber && (
                                                                            <span className="ml-2 text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded font-medium">
                                                                                Go {pattern.goNumber}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-2 shrink-0">
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleDownloadPattern(pattern);
                                                                }}
                                                                title="Download Pattern"
                                                            >
                                                                <Download className="h-4 w-4" />
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleViewPattern(pattern);
                                                                }}
                                                                title="View Pattern Image"
                                                            >
                                                                <FileText className="h-4 w-4" />
                                                            </Button>
                                                            {folders.length > 0 && (
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger asChild>
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            title="Add to Folder"
                                                                        >
                                                                            <Folder className="h-4 w-4" />
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent>
                                                                        {folders.map(folder => (
                                                                            <DropdownMenuItem
                                                                                key={folder.id}
                                                                                onClick={() => {
                                                                                    const itemId = pattern.id || pattern.numericId || `pattern-${index}`;
                                                                                    handleAddToFolder(itemId, 'pattern', folder.id, pattern);
                                                                                }}
                                                                            >
                                                                                <Folder className="h-4 w-4 mr-2" />
                                                                                {folder.name}
                                                                            </DropdownMenuItem>
                                                                        ))}
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            )}
                                                            <DropdownMenu>
                                                                <DropdownMenuTrigger asChild>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        title="More options"
                                                                    >
                                                                        <MoreVertical className="h-4 w-4" />
                                                                    </Button>
                                                                </DropdownMenuTrigger>
                                                                <DropdownMenuContent align="end">
                                                                    {/* The reliable way to reorder on a tablet — no dragging involved. */}
                                                                    <DropdownMenuItem onClick={() => movePattern(selKey, 'top')}>
                                                                        <ChevronsUp className="h-4 w-4 mr-2" />
                                                                        Move to top
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuItem onClick={() => movePattern(selKey, 'bottom')}>
                                                                        <ChevronsDown className="h-4 w-4 mr-2" />
                                                                        Move to bottom
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuItem
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const patternUrl = pattern.image_url || pattern.pdf_url || pattern.download_url;
                                                                            if (patternUrl) {
                                                                                navigator.clipboard.writeText(patternUrl).then(() => {
                                                                                    toast({
                                                                                        title: "Link copied",
                                                                                        description: "Pattern link copied to clipboard"
                                                                                    });
                                                                                }).catch(() => {
                                                                                    toast({
                                                                                        title: "Share failed",
                                                                                        description: "Could not copy link to clipboard",
                                                                                        variant: "destructive"
                                                                                    });
                                                                                });
                                                                            } else {
                                                                                toast({
                                                                                    title: "Share not available",
                                                                                    description: "No shareable link available for this pattern",
                                                                                    variant: "destructive"
                                                                                });
                                                                            }
                                                                        }}
                                                                    >
                                                                        <Share2 className="h-4 w-4 mr-2" />
                                                                        Share
                                                                    </DropdownMenuItem>
                                                                </DropdownMenuContent>
                                                            </DropdownMenu>
                                                        </div>
                                                    </div>
                                                        );
                                                        if (!draggable) return <div key={pattern.uniqueKey || pattern.id || index}>{row()}</div>;
                                                        return (
                                                            <SortableRow key={selKey} id={selKey}>
                                                                {row}
                                                            </SortableRow>
                                                        );
                                                        };
                                                        if (!multiBreed) {
                                                            return (
                                                                <DndContext sensors={dragSensors} collisionDetection={closestCenter} onDragEnd={handlePatternDragEnd}>
                                                                    <SortableContext items={orderedPatternEntries.map(e => e.key)} strategy={verticalListSortingStrategy}>
                                                                        {orderedPatternEntries.map(({ p, i }) => renderRow(p, i))}
                                                                    </SortableContext>
                                                                </DndContext>
                                                            );
                                                        }
                                                        const groups = {};
                                                        orderedPatternEntries.forEach(({ p, i }) => {
                                                            const k = getPatternAssocKey(p);
                                                            if (!groups[k]) groups[k] = [];
                                                            groups[k].push({ p, i });
                                                        });
                                                        return Object.keys(groups).sort().map(assocKey => (
                                                            <div key={`assoc-${assocKey}`} className="space-y-2">
                                                                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-1 pt-2">{assocKey}</div>
                                                                {groups[assocKey].map(({ p, i }) => renderRow(p, i, false))}
                                                            </div>
                                                        ));
                                                    })()}
                                                    {filteredPatterns.length === 0 && !isLoadingPatterns && (
                                                        <div className="text-center py-12 text-muted-foreground">
                                                            {patterns.length === 0 ? 'No patterns found' : 'No patterns match the selected filters'}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                )}
                                
                                {selectedSidebarItem !== 'folder' && activeSubTab === 'scoreSheets' && (
                                    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                                        {/* Score Sheets List */}
                                        {isGeneratingScoresheets ? (
                                            <div className="flex items-center justify-center py-12">
                                                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                                <span className="ml-3 text-muted-foreground">Generating score sheets...</span>
                                            </div>
                                        ) : displayedScoresheets.length > 0 ? (
                                            <div className="touch-scroll space-y-2 overflow-y-auto pr-2 flex-1 min-h-0">
                                                {/* Bulk selection toolbar */}
                                                <div className="flex items-center justify-between bg-muted/30 p-2 rounded-md mb-2">
                                                    <div className="flex items-center gap-2">
                                                        <Checkbox
                                                            id="select-all-scoresheets"
                                                            checked={selectedScoresheetIds.size === displayedScoresheets.length && displayedScoresheets.length > 0}
                                                            onCheckedChange={(checked) => {
                                                                if (checked) {
                                                                    setSelectedScoresheetIds(new Set(displayedScoresheets.map(s => s.uniqueKey)));
                                                                } else {
                                                                    setSelectedScoresheetIds(new Set());
                                                                }
                                                            }}
                                                        />
                                                        <Label htmlFor="select-all-scoresheets" className="text-xs font-normal cursor-pointer">
                                                            {selectedScoresheetIds.size > 0 ? `${selectedScoresheetIds.size} selected` : 'Select All'}
                                                        </Label>
                                                        {selectedScoresheetIds.size > 0 && (
                                                            <div className="flex items-center gap-2 ml-2">
                                                                {bulkDownloadProgress ? (
                                                                    <div className="flex items-center gap-2 min-w-[280px]">
                                                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                                                                        <div className="flex-1">
                                                                            <div className="text-xs text-muted-foreground mb-1">
                                                                                {bulkDownloadProgress.message}
                                                                            </div>
                                                                            <Progress
                                                                                value={bulkDownloadProgress.total > 0
                                                                                    ? (bulkDownloadProgress.current / bulkDownloadProgress.total) * 100
                                                                                    : 0
                                                                                }
                                                                                className="h-2"
                                                                            />
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <>
                                                                        {/* Two ways out of the same selection: separate files to sort by
                                                                            hand, or one packet that prints in a single job. */}
                                                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleBulkDownloadScoresheets('zip')}>
                                                                            <Download className="h-3.5 w-3.5 mr-1.5" />
                                                                            Download ({selectedScoresheetIds.size})
                                                                        </Button>
                                                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleBulkDownloadScoresheets('pdf')}>
                                                                            <FileText className="h-3.5 w-3.5 mr-1.5" />
                                                                            Download as 1 PDF
                                                                        </Button>
                                                                    </>
                                                                )}
                                                                {folders.length > 0 && !bulkDownloadProgress && (
                                                                    <DropdownMenu>
                                                                        <DropdownMenuTrigger asChild>
                                                                            <Button variant="outline" size="sm" className="h-7 text-xs">
                                                                                <Folder className="h-3.5 w-3.5 mr-1.5" />
                                                                                Move to Folder
                                                                            </Button>
                                                                        </DropdownMenuTrigger>
                                                                        <DropdownMenuContent>
                                                                            {folders.map(folder => (
                                                                                <DropdownMenuItem key={folder.id} onClick={() => handleBulkMoveToFolder(folder.id)}>
                                                                                    <Folder className="h-4 w-4 mr-2" />
                                                                                    {folder.name}
                                                                                </DropdownMenuItem>
                                                                            ))}
                                                                        </DropdownMenuContent>
                                                                    </DropdownMenu>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    {/* Sort dropdown — the download follows this same order */}
                                                    <div className="flex items-center gap-1">
                                                    {scoresheetSortBy === 'custom' && (
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 text-xs"
                                                            onClick={() => { setCustomScoresheetOrder(null); setScoresheetSortBy('association'); }}
                                                        >
                                                            Reset order
                                                        </Button>
                                                    )}
                                                    <Select
                                                        value={scoresheetSortBy}
                                                        onValueChange={(value) => {
                                                            setScoresheetSortBy(value);
                                                            // Picking a real sort key throws the hand-placed order away —
                                                            // keeping it would make the dropdown look like it did nothing.
                                                            if (value !== 'custom') setCustomScoresheetOrder(null);
                                                        }}
                                                    >
                                                        <SelectTrigger className="h-7 w-44 text-xs">
                                                            <SelectValue placeholder="Sort by" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {/* Only selectable once an order exists — Radix needs the current
                                                                value to have an item or the trigger falls back to the placeholder. */}
                                                            {scoresheetSortBy === 'custom' && <SelectItem value="custom">Custom order</SelectItem>}
                                                            <SelectItem value="association">Sort by Association</SelectItem>
                                                            <SelectItem value="discipline">Sort by Discipline</SelectItem>
                                                            <SelectItem value="division">Sort by Division</SelectItem>
                                                            <SelectItem value="judge">Sort by Judge</SelectItem>
                                                            <SelectItem value="date">Sort by Date</SelectItem>
                                                            <SelectItem value="name">Sort by Name</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                    </div>
                                                </div>

                                                {/* Scoresheet cards — drag to reorder; the download follows this order */}
                                                <DndContext sensors={dragSensors} collisionDetection={closestCenter} onDragEnd={handleScoresheetDragEnd}>
                                                <SortableContext items={displayedScoresheets.map(s => s.uniqueKey)} strategy={verticalListSortingStrategy}>
                                                {displayedScoresheets.map((scoresheet, index) => (
                                                    <SortableRow key={scoresheet.uniqueKey || scoresheet.id || index} id={scoresheet.uniqueKey}>
                                                    {({ setNodeRef, style, handleProps }) => (
                                                    <div
                                                        ref={setNodeRef}
                                                        style={style}
                                                        className="no-touch-callout flex items-center gap-4 p-3 border rounded hover:bg-muted/50 bg-background"
                                                    >
                                                        {/* Drag handle. touch-none is what lets a finger drag it on iPad —
                                                            without it Safari treats the gesture as a scroll. Only the handle
                                                            opts out, so a finger anywhere else still scrolls the list. */}
                                                        <button
                                                            type="button"
                                                            {...handleProps}
                                                            title="Drag to reorder"
                                                            aria-label="Drag to reorder"
                                                            className="touch-none cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground shrink-0"
                                                        >
                                                            <GripVertical className="h-4 w-4" />
                                                        </button>
                                                        {/* Bulk selection checkbox */}
                                                        <Checkbox
                                                            checked={selectedScoresheetIds.has(scoresheet.uniqueKey)}
                                                            onCheckedChange={(checked) => {
                                                                setSelectedScoresheetIds(prev => {
                                                                    const next = new Set(prev);
                                                                    if (checked) next.add(scoresheet.uniqueKey);
                                                                    else next.delete(scoresheet.uniqueKey);
                                                                    return next;
                                                                });
                                                            }}
                                                        />
                                                        <div className="w-8 h-8 bg-primary/10 rounded flex items-center justify-center shrink-0">
                                                            <FileText className="h-4 w-4 text-primary" />
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="font-medium truncate">{scoresheet.displayName || scoresheet.disciplineName || 'Scoresheet'}</div>
                                                            <div className="text-sm text-muted-foreground space-y-0.5">
                                                                <div>
                                                                    <span className="font-medium">Discipline:</span> {scoresheet.disciplineName}
                                                                    {scoresheet.associationId && (
                                                                        <span className="ml-2 text-xs bg-muted px-1.5 py-0.5 rounded">{scoresheet.associationId}</span>
                                                                    )}
                                                                </div>
                                                                <div>
                                                                    <span className="font-medium">Division:</span> {scoresheet.divisionName}
                                                                </div>
                                                                {scoresheet.judgeName && (
                                                                    <div>
                                                                        <span className="font-medium">Judge:</span> {scoresheet.judgeName}
                                                                    </div>
                                                                )}
                                                                {scoresheet.classDate && (
                                                                    <div>
                                                                        <span className="font-medium">Date:</span> {formatClassDate(scoresheet.classDate)}
                                                                        {scoresheet.goNumber && (
                                                                            <span className="ml-2 text-xs bg-primary/10 text-primary px-1.5 py-0.5 rounded font-medium">
                                                                                Go {scoresheet.goNumber}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-2 shrink-0">
                                                            {onOpenResults && (
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    title="Upload or enter results"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        onOpenResults(scoresheet);
                                                                    }}
                                                                >
                                                                    <Trophy className="h-4 w-4 mr-1" /> Results
                                                                </Button>
                                                            )}
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                title="Download Scoresheet"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleDownloadScoresheet(scoresheet);
                                                                }}
                                                            >
                                                                <Download className="h-4 w-4" />
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                title="View Scoresheet Image"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleViewScoresheet(scoresheet);
                                                                }}
                                                            >
                                                                <FileText className="h-4 w-4" />
                                                            </Button>
                                                            {folders.length > 0 && (
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger asChild>
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            onClick={(e) => e.stopPropagation()}
                                                                            title="Add to Folder"
                                                                        >
                                                                            <Folder className="h-4 w-4" />
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent>
                                                                        {folders.map(folder => (
                                                                            <DropdownMenuItem
                                                                                key={folder.id}
                                                                                onClick={() => {
                                                                                    handleAddToFolder(scoresheet.uniqueKey, 'scoresheet', folder.id, scoresheet);
                                                                                }}
                                                                            >
                                                                                <Folder className="h-4 w-4 mr-2" />
                                                                                {folder.name}
                                                                            </DropdownMenuItem>
                                                                        ))}
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            )}
                                                            <DropdownMenu>
                                                                <DropdownMenuTrigger asChild>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        onClick={(e) => e.stopPropagation()}
                                                                        title="More options"
                                                                    >
                                                                        <MoreVertical className="h-4 w-4" />
                                                                    </Button>
                                                                </DropdownMenuTrigger>
                                                                <DropdownMenuContent align="end">
                                                                    {/* The reliable way to reorder on a tablet — no dragging involved. */}
                                                                    <DropdownMenuItem onClick={() => moveScoresheet(scoresheet.uniqueKey, 'top')}>
                                                                        <ChevronsUp className="h-4 w-4 mr-2" />
                                                                        Move to top
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuItem onClick={() => moveScoresheet(scoresheet.uniqueKey, 'bottom')}>
                                                                        <ChevronsDown className="h-4 w-4 mr-2" />
                                                                        Move to bottom
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuItem
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            const scoresheetUrl = scoresheet.image_url || scoresheet.storage_path;
                                                                            if (scoresheetUrl) {
                                                                                navigator.clipboard.writeText(scoresheetUrl).then(() => {
                                                                                    toast({
                                                                                        title: "Link copied",
                                                                                        description: "Scoresheet link copied to clipboard"
                                                                                    });
                                                                                }).catch(() => {
                                                                                    toast({
                                                                                        title: "Share failed",
                                                                                        description: "Could not copy link to clipboard",
                                                                                        variant: "destructive"
                                                                                    });
                                                                                });
                                                                            } else {
                                                                                toast({
                                                                                    title: "Share not available",
                                                                                    description: "No shareable link available for this scoresheet",
                                                                                    variant: "destructive"
                                                                                });
                                                                            }
                                                                        }}
                                                                    >
                                                                        <Share2 className="h-4 w-4 mr-2" />
                                                                        Share
                                                                    </DropdownMenuItem>
                                                                </DropdownMenuContent>
                                                            </DropdownMenu>
                                                        </div>
                                                    </div>
                                                    )}
                                                    </SortableRow>
                                                ))}
                                                </SortableContext>
                                                </DndContext>
                                            </div>
                                        ) : (
                                            /* Empty state */
                                            <div className="text-center py-12 text-muted-foreground">
                                                {isGeneratingScoresheets ? (
                                                    <>
                                                        <Loader2 className="h-12 w-12 mx-auto mb-4 opacity-30 animate-spin" />
                                                        <p className="text-lg font-medium mb-2">Loading Score Sheets...</p>
                                                    </>
                                                ) : (
                                                    <>
                                                        <FileText className="h-12 w-12 mx-auto mb-4 opacity-30" />
                                                        <p className="text-lg font-medium mb-2">No Score Sheets Available</p>
                                                        <p className="text-sm">Try adjusting your Discipline, Division, or Judge filters above.</p>
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                                
                                {activeSubTab === 'accessory' && (
                                    (() => {
                                        const allAccessoryDocs = [
                                            ...libraryAccessoryDocs,
                                            ...(projectData.showDocuments || []),
                                            ...(projectData.generalMarketing || []),
                                            ...(projectData.lessonPlans || []),
                                        ].filter(d => d && (d.fileUrl || d.url));

                                        // Same discipline filter as the Score Sheets tab. Documents with no
                                        // discipline (schedules, bills) drop out once a discipline is picked.
                                        const docDiscipline = (doc) => (doc.discipline
                                            || (doc.tags || []).find(t => disciplineOptions.includes(t))
                                            || '').trim();
                                        const keyOf = (doc) => doc.filePath || doc.fileUrl || doc.url;
                                        const sortedAccessoryDocs = (filterDisciplines.size > 0
                                            ? allAccessoryDocs.filter(d => filterDisciplines.has(docDiscipline(d)))
                                            : allAccessoryDocs
                                        ).sort((a, b) => {
                                            const key = (d) => accessorySortBy === 'discipline' ? docDiscipline(d) : (d.customName || d.fileName || '');
                                            const cmp = key(a).localeCompare(key(b), undefined, { numeric: true });
                                            return cmp !== 0 ? cmp : (a.customName || a.fileName || '').localeCompare(b.customName || b.fileName || '');
                                        });

                                        // A hand-placed order beats the sort dropdown. Documents added since the
                                        // order was set land after the placed ones, not at the front of the stack.
                                        const accessoryDocs = customAccessoryOrder
                                            ? (() => {
                                                const position = new Map(customAccessoryOrder.map((k, i) => [k, i]));
                                                const placed = (d) => position.has(keyOf(d)) ? position.get(keyOf(d)) : Number.MAX_SAFE_INTEGER;
                                                return [...sortedAccessoryDocs].sort((a, b) => placed(a) - placed(b));
                                            })()
                                            : sortedAccessoryDocs;

                                        if (accessoryDocs.length === 0) {
                                            return (
                                                <div className="text-center py-12 text-muted-foreground">
                                                    <FileText className="h-12 w-12 mx-auto mb-4 opacity-30" />
                                                    <p className="text-lg font-medium mb-2">No Cheat Sheets or Accessory Documents</p>
                                                    <p className="text-sm">
                                                        {filterDisciplines.size > 0
                                                            ? 'Try clearing the Discipline filter above.'
                                                            : 'Upload show schedules, bills, or related documents in the Pattern Book Builder (Step 6).'}
                                                    </p>
                                                </div>
                                            );
                                        }
                                        // Same identity the ordering above uses — one definition, so selection,
                                        // drag and reorder can never disagree about what a row is.
                                        const docKey = keyOf;
                                        const handleShare = async (doc) => {
                                            const url = doc.fileUrl || doc.url;
                                            const title = doc.customName || doc.fileName || 'Accessory Document';
                                            try {
                                                if (navigator.share) {
                                                    await navigator.share({ title, url });
                                                } else {
                                                    await navigator.clipboard.writeText(url);
                                                    toast({ title: 'Link copied', description: 'Document URL copied to clipboard.' });
                                                }
                                            } catch (e) {
                                                if (e?.name !== 'AbortError') {
                                                    toast({ variant: 'destructive', title: 'Share failed', description: e?.message || 'Unable to share document.' });
                                                }
                                            }
                                        };
                                        const handlePrint = (doc) => {
                                            const url = doc.fileUrl || doc.url;
                                            const w = window.open(url, '_blank');
                                            if (w) {
                                                w.addEventListener('load', () => { try { w.focus(); w.print(); } catch (_) {} });
                                            }
                                        };
                                        const selectedDocs = accessoryDocs.filter(d => selectedAccessoryKeys.has(docKey(d)));

                                        return (
                                            <TooltipProvider>
                                            {/* Same toolbar as Score Sheets: select all, bulk download, one sort */}
                                            <div className="flex shrink-0 items-center justify-between mb-3 pb-2 border-b">
                                                <div className="flex items-center gap-2">
                                                    <Checkbox
                                                        id="select-all-accessory"
                                                        checked={selectedDocs.length === accessoryDocs.length && accessoryDocs.length > 0}
                                                        onCheckedChange={(checked) => {
                                                            setSelectedAccessoryKeys(checked
                                                                ? new Set(accessoryDocs.map(docKey))
                                                                : new Set());
                                                        }}
                                                    />
                                                    <Label htmlFor="select-all-accessory" className="text-xs font-normal cursor-pointer">
                                                        {selectedDocs.length > 0 ? `${selectedDocs.length} selected` : 'Select All'}
                                                    </Label>
                                                    {selectedDocs.length > 0 && (
                                                        isDownloadingAccessory ? (
                                                            <div className="flex items-center gap-2 ml-2 text-xs text-muted-foreground">
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                                                                {isDownloadingAccessory === 'pdf' ? 'Combining into one PDF...' : 'Preparing ZIP...'}
                                                            </div>
                                                        ) : (
                                                            <div className="flex items-center gap-2 ml-2">
                                                                {/* Separate files to sort by hand, or one packet that prints in a single job. */}
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="h-7 text-xs"
                                                                    onClick={() => handleBulkDownloadAccessory(selectedDocs, 'zip')}
                                                                >
                                                                    <Download className="h-3.5 w-3.5 mr-1.5" />
                                                                    Download ({selectedDocs.length})
                                                                </Button>
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="h-7 text-xs"
                                                                    onClick={() => handleBulkDownloadAccessory(selectedDocs, 'pdf')}
                                                                >
                                                                    <FileText className="h-3.5 w-3.5 mr-1.5" />
                                                                    Download as 1 PDF
                                                                </Button>
                                                            </div>
                                                        )
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    {customAccessoryOrder && (
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 text-xs"
                                                            onClick={() => setCustomAccessoryOrder(null)}
                                                        >
                                                            Reset order
                                                        </Button>
                                                    )}
                                                    <Select
                                                        value={accessorySortBy}
                                                        onValueChange={(value) => {
                                                            setAccessorySortBy(value);
                                                            // Picking a sort key throws the hand-placed order away — keeping
                                                            // it would make the dropdown look like it did nothing.
                                                            setCustomAccessoryOrder(null);
                                                        }}
                                                    >
                                                        <SelectTrigger className="h-7 w-44 text-xs">
                                                            <SelectValue placeholder="Sort by" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="discipline">Sort by Discipline</SelectItem>
                                                            <SelectItem value="name">Sort by Name</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                            {/* This list had no scroll box of its own, so anything
                                                past the fold was clipped by the tab's overflow-hidden
                                                and unreachable on a tablet. */}
                                            <div className="touch-scroll space-y-2 overflow-y-auto pr-2 flex-1 min-h-0">
                                                <DndContext
                                                    sensors={dragSensors}
                                                    collisionDetection={closestCenter}
                                                    onDragEnd={({ active, over }) => {
                                                        if (!over || active.id === over.id) return;
                                                        const keys = accessoryDocs.map(keyOf);
                                                        const from = keys.indexOf(active.id);
                                                        const to = keys.indexOf(over.id);
                                                        if (from === -1 || to === -1) return;
                                                        setCustomAccessoryOrder(arrayMove(keys, from, to));
                                                    }}
                                                >
                                                <SortableContext items={accessoryDocs.map(keyOf)} strategy={verticalListSortingStrategy}>
                                                {accessoryDocs.map((doc, idx) => {
                                                    const url = doc.fileUrl || doc.url;
                                                    const name = doc.customName || doc.fileName || `Document ${idx + 1}`;
                                                    const key = docKey(doc);
                                                    return (
                                                        <SortableRow key={key + idx} id={key}>
                                                        {({ setNodeRef, style, handleProps }) => (
                                                        <div
                                                            ref={setNodeRef}
                                                            style={style}
                                                            className="no-touch-callout flex items-center justify-between p-3 border rounded-md bg-card"
                                                        >
                                                            <div className="flex items-center gap-3 overflow-hidden">
                                                                {/* touch-none on the handle only — a finger anywhere else still scrolls. */}
                                                                <button
                                                                    type="button"
                                                                    {...handleProps}
                                                                    title="Drag to reorder"
                                                                    aria-label="Drag to reorder"
                                                                    className="touch-none cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground shrink-0"
                                                                >
                                                                    <GripVertical className="h-4 w-4" />
                                                                </button>
                                                                <Checkbox
                                                                    checked={selectedAccessoryKeys.has(key)}
                                                                    onCheckedChange={(checked) => {
                                                                        setSelectedAccessoryKeys(prev => {
                                                                            const next = new Set(prev);
                                                                            if (checked) next.add(key);
                                                                            else next.delete(key);
                                                                            return next;
                                                                        });
                                                                    }}
                                                                />
                                                                <FileText className="h-6 w-6 text-muted-foreground flex-shrink-0" />
                                                                <div className="overflow-hidden">
                                                                    <p className="text-sm font-medium truncate">{name}</p>
                                                                    {doc.tags?.length > 0 && (
                                                                        <div className="flex flex-wrap gap-1 mt-1">
                                                                            {doc.tags.map(t => <Badge key={t} variant="outline" className="text-xs">#{t}</Badge>)}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-1 flex-shrink-0">
                                                                <Tooltip><TooltipTrigger asChild>
                                                                    <Button variant="ghost" size="icon" onClick={() => window.open(url, '_blank', 'noopener')}><Eye className="h-4 w-4" /></Button>
                                                                </TooltipTrigger><TooltipContent>View</TooltipContent></Tooltip>
                                                                <Tooltip><TooltipTrigger asChild>
                                                                    <a href={url} download={name}><Button variant="ghost" size="icon"><Download className="h-4 w-4" /></Button></a>
                                                                </TooltipTrigger><TooltipContent>Download</TooltipContent></Tooltip>
                                                                <Tooltip><TooltipTrigger asChild>
                                                                    <Button variant="ghost" size="icon" onClick={() => handleShare(doc)}><Share2 className="h-4 w-4" /></Button>
                                                                </TooltipTrigger><TooltipContent>Share</TooltipContent></Tooltip>
                                                                <Tooltip><TooltipTrigger asChild>
                                                                    <Button variant="ghost" size="icon" onClick={() => handlePrint(doc)}><Printer className="h-4 w-4" /></Button>
                                                                </TooltipTrigger><TooltipContent>Print</TooltipContent></Tooltip>
                                                            </div>
                                                        </div>
                                                        )}
                                                        </SortableRow>
                                                    );
                                                })}
                                                </SortableContext>
                                                </DndContext>
                                            </div>
                                            </TooltipProvider>
                                        );
                                    })()
                                )}
                                {activeSubTab === 'complete' && (
                                    <div className="text-center py-12 text-muted-foreground">
                                        Coming soon
                                    </div>
                                )}
                            </div>
                        )}
                        
                        {activeTab === 'results' && (
                            <ResultsTab
                                projectData={projectData}
                                projectId={project.id}
                                onSave={handleResultsSave}
                                toast={toast}
                                associationsData={associationsData}
                                affiliations={affiliations}
                            />
                        )}
                    </div>
                </div>
                    
                {/* Right Panel - Hide when viewing folder contents */}
                {selectedSidebarItem !== 'folder' && (
                    // Read-only info (owner, judges, staff), so it is the first thing to
                    // give up when the screen is narrow. An iPad keeps the full width for
                    // the list instead of splitting it three ways.
                    <div className="hidden xl:block w-64 shrink-0 border-l bg-muted/30 p-4">
                        <div className="space-y-4">
                            <div>
                                <h4 className="text-sm font-semibold mb-2">Affiliated with:</h4>
                                <div className="flex flex-wrap gap-2">
                                    {affiliations.length > 0 ? (
                                        affiliations.map(assoc => {
                                            const logoUrl = assoc.logo_url || (assoc.logo && typeof assoc.logo === 'string' && assoc.logo.startsWith('http') ? assoc.logo : null);
                                            return logoUrl ? (
                                                <img key={assoc.id} src={logoUrl} alt={assoc.name} className="h-6 w-auto max-w-[100px] object-contain" />
                                            ) : (
                                                <span key={assoc.id} className="text-xs px-2 py-1 bg-primary/20 rounded">
                                                    {assoc.abbreviation || assoc.name}
                                                </span>
                                            );
                                        })
                                    ) : (
                                        <span className="text-sm text-muted-foreground">No affiliations</span>
                                    )}
                                </div>
                            </div>
                            
                            <div className="space-y-3">
                                <div>
                                    <p className="text-sm"><span className="font-semibold">Owner:</span> {owner}</p>
                                </div>
                                {admin && admin !== 'Not set' && (
                                    <div>
                                        <p className="text-sm"><span className="font-semibold">Admin:</span> {admin}</p>
                                    </div>
                                )}
                                <div>
                                    <p className="text-sm mb-1"><span className="font-semibold">Judges:</span> {judgesCount} Assigned</p>
                                    {judgesList && judgesList.length > 0 && (
                                        <div className="ml-2 space-y-1">
                                            {judgesList.map((judge, idx) => (
                                                <p key={idx} className="text-xs text-muted-foreground">• {judge}</p>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <p className="text-sm"><span className="font-semibold">Staff:</span> {staffCount} Assigned</p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
                </div>
            
            {/* Pattern/Scoresheet Preview Modal */}
            <Dialog open={!!previewItem} onOpenChange={() => {
                // The score sheet preview is a rendered blob, so hand the memory back.
                if (previewImage?.startsWith('blob:')) URL.revokeObjectURL(previewImage);
                setPreviewItem(null);
                setPreviewType(null);
                setPreviewImage(null);
                setPreviewIsPdf(false);
            }}>
                <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {previewType === 'pattern' 
                                ? (previewItem?.patternName || previewItem?.name || 'Pattern Preview')
                                : (previewItem?.displayName || previewItem?.file_name || 'Scoresheet Preview')
                            }
                        </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                        {isLoadingPreview ? (
                            <div className="flex items-center justify-center py-12">
                                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                <span className="ml-2 text-sm text-muted-foreground">Loading image...</span>
                            </div>
                        ) : previewImage ? (
                            <div className="rounded-md overflow-hidden border bg-muted/20">
                                {previewIsPdf || isPdfSource(previewItem?.file_name) || isPdfSource(previewImage) ? (
                                    <iframe
                                        src={previewImage}
                                        title={previewType === 'pattern' ? 'Pattern Diagram' : 'Scoresheet'}
                                        className="w-full h-[70vh] bg-white"
                                    />
                                ) : (
                                    <img
                                        src={previewImage}
                                        alt={previewType === 'pattern' ? 'Pattern Diagram' : 'Scoresheet'}
                                        className="w-full h-auto max-h-[70vh] object-contain"
                                        loading="lazy"
                                    />
                                )}
                            </div>
                        ) : (
                            <div className="text-center py-12 text-muted-foreground">
                                <p>{(previewType === 'pattern' && AWAITING_PATTERN_LABELS[previewItem?.patternStatus]) || `No image available for this ${previewType === 'pattern' ? 'pattern' : 'scoresheet'}.`}</p>
                            </div>
                        )}
                        {previewItem && (
                            <div className="text-sm text-muted-foreground space-y-1 border-t pt-4">
                                {previewType === 'pattern' ? (
                                    <>
                                        <div><span className="font-medium">Discipline:</span> {previewItem.discipline}</div>
                                        {previewItem.groupName && <div><span className="font-medium">Group:</span> {previewItem.groupName}</div>}
                                        {previewItem.divisionNames && <div><span className="font-medium">Divisions:</span> {previewItem.divisionNames}</div>}
                                    </>
                                ) : (
                                    <>
                                        <div><span className="font-medium">Discipline:</span> {previewItem.disciplineName || previewItem.discipline}</div>
                                        {previewItem.groupName && <div><span className="font-medium">Group:</span> {previewItem.groupName}</div>}
                                        {previewItem.divisionNames && <div><span className="font-medium">Divisions:</span> {previewItem.divisionNames}</div>}
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
            
            {/* Move to Folder Dialog */}
            <Dialog open={moveToFolderDialogOpen} onOpenChange={setMoveToFolderDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Move to Folder</DialogTitle>
                        <DialogDescription>
                            Select a folder to move this {itemToMove?.type === 'pattern' ? 'pattern' : 'scoresheet'} to.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        {folders.length === 0 ? (
                            <p className="text-sm text-muted-foreground text-center py-4">
                                No folders available. Create a folder first to organize your items.
                            </p>
                        ) : (
                            <div className="space-y-2 max-h-[300px] overflow-y-auto">
                                {folders.map(folder => (
                                    <div
                                        key={folder.id}
                                        className="flex items-center gap-2 p-3 border rounded hover:bg-muted cursor-pointer"
                                        onClick={() => handleMoveToFolderConfirm(folder.id)}
                                    >
                                        <Folder className="h-4 w-4 text-yellow-500" />
                                        <span className="flex-1">{folder.name}</span>
                                        {folder.items && folder.items.length > 0 && (
                                            <Badge variant="secondary" className="text-xs">
                                                {folder.items.length}
                                            </Badge>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
            
            {/* View/Download Entire Pattern Book Dialog */}
            <PatternBookDownloadDialog
                open={viewDownloadDialogOpen}
                onOpenChange={setViewDownloadDialogOpen}
                project={dialogProject}
                setFormData={handleDialogFormDataChange}
            />
            
            {/* Rename Folder Dialog */}
            <Dialog open={renameFolderDialogOpen} onOpenChange={setRenameFolderDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Rename Folder</DialogTitle>
                        <DialogDescription>
                            Enter a new name for this folder.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                        <div className="space-y-2">
                            <Label htmlFor="rename-folder-name">Folder Name</Label>
                            <Input
                                id="rename-folder-name"
                                value={newFolderName}
                                onChange={(e) => setNewFolderName(e.target.value)}
                                placeholder="Enter folder name..."
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        handleRenameFolder();
                                    }
                                }}
                                autoFocus
                            />
                        </div>
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => {
                            setRenameFolderDialogOpen(false);
                            setNewFolderName('');
                            setEditingFolderId(null);
                        }}>
                            Cancel
                        </Button>
                        <Button onClick={handleRenameFolder} disabled={!newFolderName.trim()}>
                            Rename
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
            
            {/* Delete Folder Dialog */}
            <Dialog open={deleteFolderDialogOpen} onOpenChange={setDeleteFolderDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Delete Folder</DialogTitle>
                        <DialogDescription>
                            Are you sure you want to delete this folder? This will also remove all items stored in this folder. This action cannot be undone.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2 mt-4">
                        <Button variant="outline" onClick={() => {
                            setDeleteFolderDialogOpen(false);
                            setFolderToDelete(null);
                        }}>
                            Cancel
                        </Button>
                        <Button variant="destructive" onClick={() => handleDeleteFolder(folderToDelete)}>
                            Delete
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default PatternBookDialogContent;
