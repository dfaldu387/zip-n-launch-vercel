import { useEffect, useMemo, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Textarea } from '@/components/ui/textarea';
import { Download, RotateCcw, Hash, Type, PanelTop, PanelBottom, Clock, AlertTriangle, Image, Columns, FileText, BookOpen, Upload, X, Plus } from 'lucide-react';
import BackgroundManager from '@/components/BackgroundManager';
import { useToast } from '@/components/ui/use-toast';
import { Checkbox } from '@/components/ui/checkbox';
import { getAllClassItems, getUnplacedClasses, initializeShowBill, renumberShowBill, getLocationHoursLines } from '@/lib/showBillUtils';
import { syncShowBill, getBoxTag, getBoxTitle, getClassName, getClassTag, lineParts, LINE_PARTS, findClass, editLine, editClassLine, setCustomNumber, countCustomNumbers, clearCustomNumbers } from '@/lib/scheduleLines';
import EditableText from '@/components/show-builder/show-bill/EditableText';
import { generateShowBillPdf } from '@/lib/showBillPdfGenerator';

const DEFAULT_LAYOUT = {
  showNumbers: true,
  numberingMode: 'global',
  startClassNumber: 1,
  showAssociations: true,
  showDayHeaders: true,
  showArenaHeaders: true,
  newPagePerDay: false,
  daySeparatorStyle: 'boxed',
  arenaSeparatorStyle: 'line',
  lineSpacing: 'normal',
  fontSize: 'medium',
  pageOrientation: 'portrait',
  columns: 1,
  showHeader: true,
  showVenue: true,
  showJudges: true,
  showFooter: true,
  customFooterText: '',
  hoursLocationIds: [],
  background: { id: 'none', type: 'none', value: '' },
  coverPage: {
    enabled: false,
    logoUrl: '',
    logoData: '',
    title: '',
    subtitle: '',
    customText: '',
    showDates: true,
    showVenue: true,
    bgColor: '#ffffff',
    textColor: '#000000',
    bgImageData: '',
    fontFamily: 'helvetica',
    sponsorLogos: [],
  },
};

// --- File-to-base64 helper ---
const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

// --- Cover Page Controls Sub-component ---
const CoverPageControls = ({ settings, update }) => {
  const logoInputRef = useRef(null);
  const bgImageInputRef = useRef(null);
  const sponsorInputRef = useRef(null);
  const cp = settings.coverPage || {};

  const updateCover = (fields) => update('coverPage', { ...cp, ...fields });

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    updateCover({ logoData: dataUrl, logoUrl: '' });
  };

  const handleBgImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    updateCover({ bgImageData: dataUrl });
  };

  const handleSponsorUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    const current = cp.sponsorLogos || [];
    updateCover({ sponsorLogos: [...current, { id: Date.now().toString(), data: dataUrl, name: file.name }] });
  };

  const removeSponsor = (id) => {
    updateCover({ sponsorLogos: (cp.sponsorLogos || []).filter((s) => s.id !== id) });
  };

  const logoSrc = cp.logoData || cp.logoUrl || '';

  return (
    <>
      {/* Main Logo */}
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Show / Organization Logo</Label>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="text-xs" onClick={() => logoInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload Logo
          </Button>
          <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
          {logoSrc && (
            <Button variant="ghost" size="sm" className="text-xs text-destructive" onClick={() => updateCover({ logoData: '', logoUrl: '' })}>
              <X className="h-3.5 w-3.5 mr-1" /> Remove
            </Button>
          )}
        </div>
        {logoSrc && (
          <img src={logoSrc} alt="Logo preview" className="max-h-[60px] object-contain rounded border p-1 bg-white" />
        )}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-muted-foreground">or paste URL:</span>
          <Input
            value={cp.logoUrl || ''}
            onChange={(e) => updateCover({ logoUrl: e.target.value, logoData: '' })}
            placeholder="https://..."
            className="h-6 text-[11px] flex-1"
          />
        </div>
      </div>

      {/* Font Family */}
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Cover Font</Label>
        <Select value={cp.fontFamily || 'helvetica'} onValueChange={(v) => updateCover({ fontFamily: v })}>
          <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="helvetica">Helvetica (Clean)</SelectItem>
            <SelectItem value="times">Times (Serif / Classic)</SelectItem>
            <SelectItem value="courier">Courier (Monospace)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Cover Title */}
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Cover Title</Label>
        <Input
          value={cp.title || ''}
          onChange={(e) => updateCover({ title: e.target.value })}
          placeholder="Defaults to show name"
          className="h-8 text-sm"
        />
      </div>

      {/* Subtitle */}
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Subtitle</Label>
        <Input
          value={cp.subtitle || ''}
          onChange={(e) => updateCover({ subtitle: e.target.value })}
          placeholder="e.g., Official Show Schedule"
          className="h-8 text-sm"
        />
      </div>

      {/* Toggles */}
      <div className="flex items-center justify-between">
        <Label htmlFor="coverShowDates" className="text-sm">Show dates</Label>
        <Switch id="coverShowDates" checked={cp.showDates ?? true} onCheckedChange={(v) => updateCover({ showDates: v })} />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="coverShowVenue" className="text-sm">Show venue</Label>
        <Switch id="coverShowVenue" checked={cp.showVenue ?? true} onCheckedChange={(v) => updateCover({ showVenue: v })} />
      </div>

      {/* Advertisement / Custom Text */}
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">Advertisement / Custom Text</Label>
        <Textarea
          value={cp.customText || ''}
          onChange={(e) => updateCover({ customText: e.target.value })}
          placeholder="Sponsors, welcome message, etc."
          className="text-sm min-h-[80px]"
        />
      </div>

      {/* Sponsor Logos */}
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Sponsor Logos</Label>
        <div className="flex flex-wrap gap-2">
          {(cp.sponsorLogos || []).map((s) => (
            <div key={s.id} className="relative group">
              <img src={s.data} alt={s.name} className="h-10 w-auto object-contain rounded border p-0.5 bg-white" />
              <button
                onClick={() => removeSponsor(s.id)}
                className="absolute -top-1.5 -right-1.5 bg-destructive text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" className="text-xs" onClick={() => sponsorInputRef.current?.click()}>
          <Plus className="h-3.5 w-3.5 mr-1.5" /> Add Sponsor Logo
        </Button>
        <input ref={sponsorInputRef} type="file" accept="image/*" className="hidden" onChange={handleSponsorUpload} />
        <p className="text-[10px] text-muted-foreground">Displayed in a row below the custom text</p>
      </div>

      {/* Colors */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Background Color</Label>
          <div className="flex items-center gap-2">
            <input type="color" value={cp.bgColor || '#ffffff'} onChange={(e) => updateCover({ bgColor: e.target.value })} className="w-8 h-8 rounded border cursor-pointer" />
            <span className="text-xs text-muted-foreground">{cp.bgColor || '#ffffff'}</span>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Text Color</Label>
          <div className="flex items-center gap-2">
            <input type="color" value={cp.textColor || '#000000'} onChange={(e) => updateCover({ textColor: e.target.value })} className="w-8 h-8 rounded border cursor-pointer" />
            <span className="text-xs text-muted-foreground">{cp.textColor || '#000000'}</span>
          </div>
        </div>
      </div>

      {/* Background Image */}
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Cover Background Image</Label>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="text-xs" onClick={() => bgImageInputRef.current?.click()}>
            <Image className="h-3.5 w-3.5 mr-1.5" /> Upload Background
          </Button>
          <input ref={bgImageInputRef} type="file" accept="image/*" className="hidden" onChange={handleBgImageUpload} />
          {cp.bgImageData && (
            <Button variant="ghost" size="sm" className="text-xs text-destructive" onClick={() => updateCover({ bgImageData: '' })}>
              <X className="h-3.5 w-3.5 mr-1" /> Remove
            </Button>
          )}
        </div>
        {cp.bgImageData && (
          <img src={cp.bgImageData} alt="Background preview" className="max-h-[50px] w-full object-cover rounded border opacity-40" />
        )}
        <p className="text-[10px] text-muted-foreground">Shown behind the cover text at low opacity</p>
      </div>
    </>
  );
};

// --- Layout Controls Panel ---
const LayoutControls = ({ settings, onChange, onExportPdf, onReset, exportDisabled = false, locations = [], customNumberCount = 0, onClearNumbers }) => {
  const update = (key, value) => onChange({ ...settings, [key]: value });
  const hoursIds = settings.hoursLocationIds || [];
  const toggleHoursLocation = (id, checked) => {
    update('hoursLocationIds', checked ? [...new Set([...hoursIds, id])] : hoursIds.filter(x => x !== id));
  };

  return (
    <div className="h-full flex flex-col">
      <h3 className="text-lg font-semibold mb-1">Layout Controls</h3>
      <p className="text-xs text-muted-foreground mb-3">
        Customize how your schedule looks. Changes update the preview instantly.
      </p>

      <ScrollArea className="flex-grow">
        <Accordion type="multiple" defaultValue={['appearance', 'lineParts', 'numbering', 'display', 'headers', 'hours', 'footer']} className="space-y-2">
          {/* Appearance */}
          <AccordionItem value="appearance" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><FileText className="h-4 w-4" /> Page Setup</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Page Orientation</Label>
                <Select value={settings.pageOrientation || 'portrait'} onValueChange={(v) => update('pageOrientation', v)}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="portrait">Portrait</SelectItem>
                    <SelectItem value="landscape">Landscape</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Columns</Label>
                <Select value={String(settings.columns || 1)} onValueChange={(v) => update('columns', parseInt(v))}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 Column</SelectItem>
                    <SelectItem value="2">2 Columns</SelectItem>
                    <SelectItem value="3">3 Columns</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* Display */}
          <AccordionItem value="display" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><Type className="h-4 w-4" /> Font & Spacing</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Font Size</Label>
                <Select value={settings.fontSize} onValueChange={(v) => update('fontSize', v)}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="small">Small</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="large">Large</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Line Spacing</Label>
                <Select value={settings.lineSpacing} onValueChange={(v) => update('lineSpacing', v)}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="compact">Compact</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="relaxed">Relaxed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* Parts of each class line */}
          <AccordionItem value="lineParts" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><Columns className="h-4 w-4" /> Parts of Each Class Line</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-2 pb-3">
              {LINE_PARTS.map((part) => (
                <div key={part.key} className="flex items-center justify-between gap-2">
                  <Label htmlFor={part.setting} className="text-sm">
                    {part.label} <span className="text-xs font-normal text-muted-foreground">{part.example}</span>
                  </Label>
                  <Switch
                    id={part.setting}
                    checked={lineParts(settings)[part.key]}
                    // Association used to switch the sub-category too, so pin that one before changing
                    onCheckedChange={(v) => onChange({ ...settings, showSubCategory: lineParts(settings).subType, [part.setting]: v })}
                  />
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Lines you typed yourself stay as you typed them.</p>
            </AccordionContent>
          </AccordionItem>

          {/* Numbering */}
          <AccordionItem value="numbering" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><Hash className="h-4 w-4" /> Numbering</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="showNumbers" className="text-sm">Show class numbers</Label>
                <Switch id="showNumbers" checked={settings.showNumbers} onCheckedChange={(v) => update('showNumbers', v)} />
              </div>
              {settings.showNumbers && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Numbering mode</Label>
                    <Select value={settings.numberingMode} onValueChange={(v) => update('numberingMode', v)}>
                      <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="global">Global (sequential)</SelectItem>
                        <SelectItem value="per-day">Per Day</SelectItem>
                        <SelectItem value="per-arena">Per Arena</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Start class number</Label>
                    <Input
                      type="number"
                      min="1"
                      value={settings.startClassNumber || 1}
                      onChange={(e) => update('startClassNumber', Math.max(1, parseInt(e.target.value) || 1))}
                      className="h-8 text-sm"
                      placeholder="1"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Custom numbers: click any number in the preview and type your own. The classes after it carry on from your number.
                  </p>
                  {customNumberCount > 0 && (
                    <Button variant="outline" size="sm" className="w-full text-xs" onClick={onClearNumbers}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Clear my numbers ({customNumberCount})
                    </Button>
                  )}
                </>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* Headers & Sections */}
          <AccordionItem value="headers" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><PanelTop className="h-4 w-4" /> Headers & Sections</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="showHeader" className="text-sm">Show header</Label>
                <Switch id="showHeader" checked={settings.showHeader} onCheckedChange={(v) => update('showHeader', v)} />
              </div>
              {settings.showHeader && (
                <>
                  <div className="flex items-center justify-between pl-4">
                    <Label htmlFor="showVenue" className="text-sm text-muted-foreground">Show venue</Label>
                    <Switch id="showVenue" checked={settings.showVenue} onCheckedChange={(v) => update('showVenue', v)} />
                  </div>
                  <div className="flex items-center justify-between pl-4">
                    <Label htmlFor="showJudges" className="text-sm text-muted-foreground">Show judges</Label>
                    <Switch id="showJudges" checked={settings.showJudges} onCheckedChange={(v) => update('showJudges', v)} />
                  </div>
                </>
              )}
              <hr className="border-border" />
              <div className="flex items-center justify-between">
                <Label htmlFor="newPagePerDay" className="text-sm">Start each day on a new page</Label>
                <Switch id="newPagePerDay" checked={!!settings.newPagePerDay} onCheckedChange={(v) => update('newPagePerDay', v)} />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="showDayHeaders" className="text-sm">Show day headers</Label>
                <Switch id="showDayHeaders" checked={settings.showDayHeaders} onCheckedChange={(v) => update('showDayHeaders', v)} />
              </div>
              {settings.showDayHeaders && (
                <div className="space-y-1 pl-4">
                  <Label className="text-xs text-muted-foreground">Day separator style</Label>
                  <Select value={settings.daySeparatorStyle} onValueChange={(v) => update('daySeparatorStyle', v)}>
                    <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="boxed">Boxed</SelectItem>
                      <SelectItem value="line">Line</SelectItem>
                      <SelectItem value="none">None</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center justify-between">
                <Label htmlFor="showArenaHeaders" className="text-sm">Show arena headers</Label>
                <Switch id="showArenaHeaders" checked={settings.showArenaHeaders} onCheckedChange={(v) => update('showArenaHeaders', v)} />
              </div>
              {settings.showArenaHeaders && (
                <div className="space-y-1 pl-4">
                  <Label className="text-xs text-muted-foreground">Arena separator style</Label>
                  <Select value={settings.arenaSeparatorStyle} onValueChange={(v) => update('arenaSeparatorStyle', v)}>
                    <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="line">Line</SelectItem>
                      <SelectItem value="bold-line">Bold Line</SelectItem>
                      <SelectItem value="none">None</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* Office & support hours (locations from Arenas & Dates) */}
          <AccordionItem value="hours" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><Clock className="h-4 w-4" /> Office &amp; Support Hours</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-2 pb-3">
              {locations.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No show locations yet. Add them in Arenas &amp; Dates (Show Office, Vet Area, Stalling Office...).
                </p>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">Tick a location to print its hours under each day.</p>
                  {locations.map(loc => (
                    <div key={loc.id} className="flex items-center gap-2">
                      <Checkbox
                        id={`hours-${loc.id}`}
                        checked={hoursIds.includes(loc.id)}
                        onCheckedChange={(c) => toggleHoursLocation(loc.id, c === true)}
                      />
                      <Label htmlFor={`hours-${loc.id}`} className="text-sm font-normal cursor-pointer">{loc.name}</Label>
                    </div>
                  ))}
                </>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* Footer */}
          <AccordionItem value="footer" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><PanelBottom className="h-4 w-4" /> Footer</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="showFooter" className="text-sm">Show page footer</Label>
                <Switch id="showFooter" checked={settings.showFooter} onCheckedChange={(v) => update('showFooter', v)} />
              </div>
              {settings.showFooter && (
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Custom footer text</Label>
                  <Input
                    value={settings.customFooterText}
                    onChange={(e) => update('customFooterText', e.target.value)}
                    placeholder="e.g., All times are approximate"
                    className="h-8 text-sm"
                  />
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* Cover Page */}
          <AccordionItem value="coverPage" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><BookOpen className="h-4 w-4" /> Cover Page</span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 pb-3">
              <div className="flex items-center justify-between">
                <Label htmlFor="coverEnabled" className="text-sm">Include cover page</Label>
                <Switch id="coverEnabled" checked={settings.coverPage?.enabled || false} onCheckedChange={(v) => update('coverPage', { ...settings.coverPage, enabled: v })} />
              </div>
              {settings.coverPage?.enabled && (
                <CoverPageControls settings={settings} update={update} />
              )}
            </AccordionContent>
          </AccordionItem>

          {/* Background */}
          <AccordionItem value="background" className="border rounded-lg px-3">
            <AccordionTrigger className="py-2 text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2"><Image className="h-4 w-4" /> Background</span>
            </AccordionTrigger>
            <AccordionContent className="pb-3">
              <BackgroundManager
                value={settings.background}
                onChange={(bg) => update('background', bg)}
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </ScrollArea>

      <div className="mt-4 space-y-2 pt-3 border-t">
        <Button onClick={onExportPdf} size="lg" className="w-full text-sm font-semibold" disabled={exportDisabled}>
          <Download className="mr-2 h-5 w-5" /> Export Print-Ready PDF
        </Button>
        {exportDisabled && (
          <p className="text-xs text-muted-foreground text-center">
            Approve & Lock your show in Save & Manage to enable export.
          </p>
        )}
        <Button variant="outline" onClick={onReset} className="w-full">
          <RotateCcw className="mr-2 h-4 w-4" /> Reset to Defaults
        </Button>
      </div>
    </div>
  );
};

// --- Font/Spacing CSS map ---
const FONT_SIZE_MAP = { small: 'text-xs', medium: 'text-sm', large: 'text-base' };
const FONT_SIZE_HEADER_MAP = { small: 'text-base', medium: 'text-lg', large: 'text-xl' };
const FONT_SIZE_DAY_MAP = { small: 'text-sm', medium: 'text-base', large: 'text-lg' };
const SPACING_MAP = { compact: 'space-y-0.5', normal: 'space-y-1.5', relaxed: 'space-y-3' };
const ITEM_PADDING_MAP = { compact: 'py-0.5', normal: 'py-1', relaxed: 'py-2' };

// --- Live Preview ---
const ShowBillPreview = ({ showBill, settings, allClassItems, associationsData, locations = [], onEditLine, onEditClassLine, onEditNumber }) => {
  if (!showBill) return <p className="text-muted-foreground text-center py-10">No schedule data yet.</p>;

  const header = showBill.header || {};
  const fontSize = FONT_SIZE_MAP[settings.fontSize] || FONT_SIZE_MAP.medium;
  const headerFontSize = FONT_SIZE_HEADER_MAP[settings.fontSize] || FONT_SIZE_HEADER_MAP.medium;
  const dayFontSize = FONT_SIZE_DAY_MAP[settings.fontSize] || FONT_SIZE_DAY_MAP.medium;
  const itemPadding = ITEM_PADDING_MAP[settings.lineSpacing] || ITEM_PADDING_MAP.normal;

  const numberedBill = useMemo(() => {
    const sb = JSON.parse(JSON.stringify(showBill));
    sb.settings = { ...sb.settings, numberingMode: settings.numberingMode, startClassNumber: settings.startClassNumber || 1 };
    return renumberShowBill(sb);
  }, [showBill, settings.numberingMode, settings.startClassNumber]);

  // Hide empty arenas and fully-empty days so the preview matches the exported
  // PDF (no blank day/arena headers on otherwise-empty days).
  const arenaHasContent = (day, arena) =>
    !(numberedBill.closedArenas || {})[`${day.id}::${arena.id}`] && (arena.items || []).length > 0;
  const visibleDays = (numberedBill.days || []).filter(day => (day.arenas || []).some(a => arenaHasContent(day, a)));

  const columnCount = settings.columns || 1;
  const isLandscape = settings.pageOrientation === 'landscape';

  const bgStyle = useMemo(() => {
    const bg = settings.background;
    if (!bg || bg.type === 'none') return {};
    if (bg.type === 'solid') return { backgroundColor: bg.value };
    if (bg.type === 'gradient') return { background: bg.value };
    // Images handled separately with overlay
    return {};
  }, [settings.background]);

  const bgImageUrl = settings.background?.type === 'image' ? settings.background.value : null;

  const lineProps = (item) => ({ value: item.title || '', onSave: (text) => onEditLine(item.id, text) });
  const numberCell = (item) => settings.showNumbers && item.number && (
    <EditableText
      value={String(item.number)}
      onSave={(text) => onEditNumber(item.id, text)}
      title="Click to type your own number"
      className={`${fontSize} font-bold text-gray-800 min-w-8 text-right shrink-0`}
    >
      {item.number}.
    </EditableText>
  );

  const showHeaderBlock = settings.showHeader && (
        <div className="text-center mb-4">
          <h2 className={`font-bold ${headerFontSize === 'text-lg' ? 'text-xl' : headerFontSize === 'text-xl' ? 'text-2xl' : 'text-lg'}`}>
            {header.showName || 'Show Bill'}
          </h2>
          {settings.showVenue && header.venue && (
            <p className={`${fontSize} text-gray-600 mt-0.5`}>{header.venue}</p>
          )}
          {header.dates && (
            <p className={`${fontSize} text-gray-600`}>{header.dates}</p>
          )}
          {settings.showJudges && header.judges?.length > 0 && (
            <p className={`${fontSize} text-gray-500 mt-0.5`}>Judges: {header.judges.join(', ')}</p>
          )}
          {header.customText && (
            <p className={`${fontSize} text-gray-400 italic mt-0.5`}>{header.customText}</p>
          )}
          <hr className="mt-3 border-gray-800 border-t-2" />
        </div>
  );

  return (
    <div
      className={`relative text-black rounded-lg mx-auto px-10 py-8 min-h-[600px] print:shadow-none ${isLandscape ? 'max-w-[900px]' : 'max-w-[680px]'}`}
      style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.08), 0 4px 16px rgba(0,0,0,0.06)', backgroundColor: '#ffffff', ...bgStyle }}
    >
      {bgImageUrl && (
        <div
          className="absolute inset-0 rounded-lg bg-cover bg-center pointer-events-none"
          style={{ backgroundImage: `url(${bgImageUrl})`, opacity: 0.15 }}
        />
      )}
      <div className="relative">
      {/* Cover Page Preview */}
      {settings.coverPage?.enabled && (() => {
        const cp = settings.coverPage;
        const coverLogoSrc = cp.logoData || cp.logoUrl || '';
        const fontMap = { helvetica: 'font-sans', times: 'font-serif', courier: 'font-mono' };
        const fontClass = fontMap[cp.fontFamily] || 'font-sans';
        return (
          <div
            className={`relative rounded-lg mb-6 p-8 text-center flex flex-col items-center justify-center min-h-[500px] overflow-hidden ${fontClass}`}
            style={{
              backgroundColor: cp.bgColor || '#ffffff',
              color: cp.textColor || '#000000',
            }}
          >
            {/* Background image overlay */}
            {cp.bgImageData && (
              <div
                className="absolute inset-0 bg-cover bg-center pointer-events-none"
                style={{ backgroundImage: `url(${cp.bgImageData})`, opacity: 0.15 }}
              />
            )}
            <div className="relative z-10 flex flex-col items-center">
              {coverLogoSrc && (
                <img
                  src={coverLogoSrc}
                  alt="Cover logo"
                  className="max-w-[200px] max-h-[120px] object-contain mb-6"
                  onError={(e) => { e.target.style.display = 'none'; }}
                />
              )}
              <h1 className="text-2xl font-bold mb-2">
                {cp.title || header.showName || 'Show Bill'}
              </h1>
              {cp.subtitle && (
                <p className="text-lg mb-2">{cp.subtitle}</p>
              )}
              {cp.showDates !== false && header.dates && (
                <p className="text-base mb-1">{header.dates}</p>
              )}
              {cp.showVenue !== false && header.venue && (
                <p className="text-sm mb-4">{header.venue}</p>
              )}
              {cp.customText && (
                <p className="text-sm mt-4 whitespace-pre-line max-w-md">{cp.customText}</p>
              )}
              {/* Sponsor Logos Row */}
              {cp.sponsorLogos?.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-4 mt-6 pt-4 border-t border-current/10">
                  <span className="text-[10px] uppercase tracking-wider opacity-50 w-full mb-1">Sponsors</span>
                  {cp.sponsorLogos.map((s) => (
                    <img key={s.id} src={s.data} alt={s.name} className="h-10 w-auto object-contain" />
                  ))}
                </div>
              )}
              <div className="mt-6 text-xs opacity-50 italic">— Cover Page —</div>
            </div>
          </div>
        );
      })()}

      {showHeaderBlock}

      {/* Days - with column support */}
      <div style={columnCount > 1 && !settings.newPagePerDay ? { columnCount, columnGap: '2rem' } : undefined}>
        {visibleDays.map((day, dayIndex) => (
          <div key={day.id} className={dayIndex > 0 ? 'mt-4' : ''} style={columnCount > 1 && !settings.newPagePerDay ? { breakInside: 'avoid' } : undefined}>
            {settings.newPagePerDay && dayIndex > 0 && (
              <>
                <div className="flex items-center gap-2 my-6 text-[10px] uppercase tracking-wider text-gray-400">
                  <span className="flex-1 border-t-2 border-dashed border-gray-300" />
                  New page
                  <span className="flex-1 border-t-2 border-dashed border-gray-300" />
                </div>
                {showHeaderBlock}
              </>
            )}
            <div style={columnCount > 1 && settings.newPagePerDay ? { columnCount, columnGap: '2rem' } : undefined}>
            {settings.showDayHeaders && (
              <>
                {settings.daySeparatorStyle === 'boxed' && (
                  <div className="bg-gray-100 border border-gray-300 rounded text-center py-1.5 mb-3 mt-2">
                    <p className={`font-bold ${dayFontSize}`}>{day.label || day.date}</p>
                  </div>
                )}
                {settings.daySeparatorStyle === 'line' && (
                  <div className="mb-3 mt-2">
                    <hr className="border-gray-400 mb-1" />
                    <p className={`font-bold ${dayFontSize} text-center`}>{day.label || day.date}</p>
                    <hr className="border-gray-400 mt-1" />
                  </div>
                )}
                {settings.daySeparatorStyle === 'none' && (
                  <p className={`font-bold ${dayFontSize} text-center mb-2 mt-2`}>{day.label || day.date}</p>
                )}
              </>
            )}

            {getLocationHoursLines(locations, settings.hoursLocationIds, day.date).map(line => (
              <p key={line} className={`${fontSize} italic text-gray-600 text-center`}>{line}</p>
            ))}

            {day.arenas?.map((arena, arenaIndex) => {
              if (!arenaHasContent(day, arena)) return null;
              return (
                <div key={arena.id} className={arenaIndex > 0 ? 'mt-3' : ''}>
                  {settings.showArenaHeaders && (() => {
                    const arenaLabel = `${arena.name}${arena.startTime ? ` \u2013 ${arena.startTime}` : ''}`;
                    return (
                      <>
                        {settings.arenaSeparatorStyle === 'bold-line' && (
                          <div className="mb-1.5 mt-1">
                            <hr className="border-gray-800 border-t-2" />
                            <p className={`font-bold ${fontSize} text-center mt-0.5`}>{arenaLabel}</p>
                            <hr className="border-gray-800 border-t-2 mt-0.5" />
                          </div>
                        )}
                        {settings.arenaSeparatorStyle === 'line' && (
                          <div className="mb-1.5 mt-1">
                            <p className={`font-bold ${fontSize} text-center`}>{arenaLabel}</p>
                            <hr className="border-gray-400 mt-0.5" />
                          </div>
                        )}
                        {settings.arenaSeparatorStyle === 'none' && (
                          <p className={`font-bold ${fontSize} text-center mb-1 mt-1`}>{arenaLabel}</p>
                        )}
                      </>
                    );
                  })()}

                  <div className={SPACING_MAP[settings.lineSpacing] || SPACING_MAP.normal}>
                    {arena.items?.map(item => {
                      if (item.type === 'sectionHeader') {
                        return (
                          <div key={item.id} className={`text-center ${itemPadding}`}>
                            <EditableText {...lineProps(item)} className={`font-bold ${fontSize} underline`} />
                          </div>
                        );
                      }
                      if (item.type === 'break') {
                        return (
                          <div key={item.id} className={`text-center ${itemPadding}`}>
                            <EditableText {...lineProps(item)} className={`${fontSize} font-semibold italic text-gray-600`}>
                              {item.duration ? `${item.title} — ${item.duration}` : item.title}
                            </EditableText>
                          </div>
                        );
                      }
                      if (item.type === 'drag') {
                        return (
                          <div key={item.id} className={`text-center ${itemPadding}`}>
                            <EditableText {...lineProps(item)} className={`${fontSize} font-semibold italic text-gray-600`} />
                          </div>
                        );
                      }
                      if (item.type === 'custom') {
                        return (
                          <div key={item.id} className={itemPadding}>
                            <EditableText {...lineProps(item)} className={`${fontSize} text-gray-700`}>
                              {item.content ? `${item.title}: ${item.content}` : item.title}
                            </EditableText>
                          </div>
                        );
                      }
                      if (item.type === 'classBox') {
                        const classDetails = (item.classes || []).map(cid => findClass(allClassItems, cid)).filter(Boolean);
                        const parts = lineParts(settings);
                        const tag = getBoxTag(item, allClassItems, associationsData, parts);

                        if (classDetails.length <= 1) {
                          const titleText = getBoxTitle(item, allClassItems, parts) || 'Untitled';
                          const line = tag ? `${titleText} - ${tag}` : titleText;
                          return (
                            <div key={item.id} className={`flex items-center gap-2 ${itemPadding}`}>
                              {numberCell(item)}
                              <EditableText value={line} onSave={(text) => onEditLine(item.id, text)} className={fontSize} />
                            </div>
                          );
                        }

                        return (
                          <div key={item.id} className={itemPadding}>
                            <div className="flex items-baseline gap-2">
                              {numberCell(item)}
                              <EditableText
                                value={item.title || 'Grouped Classes'}
                                onSave={(text) => onEditLine(item.id, text)}
                                className={`${fontSize} font-bold`}
                              />
                            </div>
                            <div className="pl-10 space-y-0.5">
                              {classDetails.map(cls => {
                                const classTag = getClassTag(cls, associationsData, parts);
                                const name = getClassName(cls, parts);
                                const line = item.classLabels?.[cls.id] || (classTag ? `${name} - ${classTag}` : name);
                                return (
                                  <div key={cls.id}>
                                    <EditableText
                                      value={line}
                                      onSave={(text) => onEditClassLine(item.id, cls.id, text)}
                                      className={`${fontSize} text-gray-700`}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    })}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer */}
      {settings.showFooter && (
        <div className="mt-6 pt-2 border-t border-gray-300 text-center">
          <p className="text-xs text-gray-400">{header.showName || 'Show Bill'}</p>
          {settings.customFooterText && (
            <p className="text-xs text-gray-500 mt-0.5">{settings.customFooterText}</p>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

// --- Main Step Component ---
export const Step7_ScheduleLayout = ({ formData, setFormData, associationsData }) => {
  const { toast } = useToast();

  // Initialize showBill if needed
  useEffect(() => {
    if (!formData.showBill) {
      const initial = initializeShowBill(formData);
      setFormData(prev => ({ ...prev, showBill: initial }));
    }
  }, [!formData.showBill]); // eslint-disable-line react-hooks/exhaustive-deps

  // Go 2, go names, arena order, numbering choice and sub-type tags -> update the stored show bill
  useEffect(() => {
    setFormData(prev => {
      const next = syncShowBill(prev, associationsData);
      return next === prev.showBill ? prev : { ...prev, showBill: next };
    });
  }, [formData.showBill, formData.disciplines, formData.arenas, formData.goNaming, formData.layoutSettings, associationsData, setFormData]);

  const changeShowBill = useCallback((change) => {
    setFormData(prev => ({ ...prev, showBill: change(prev.showBill, prev) }));
  }, [setFormData]);

  // Initialize layoutSettings from showBill.settings or defaults
  useEffect(() => {
    if (!formData.layoutSettings && formData.showBill) {
      const fromBill = formData.showBill.settings || {};
      setFormData(prev => ({
        ...prev,
        layoutSettings: {
          ...DEFAULT_LAYOUT,
          showNumbers: fromBill.showNumbers ?? DEFAULT_LAYOUT.showNumbers,
          showAssociations: fromBill.showAssociations ?? DEFAULT_LAYOUT.showAssociations,
          numberingMode: fromBill.numberingMode ?? DEFAULT_LAYOUT.numberingMode,
          startClassNumber: fromBill.startClassNumber ?? DEFAULT_LAYOUT.startClassNumber,
        },
      }));
    }
  }, [formData.layoutSettings, formData.showBill, setFormData]);

  const layoutSettings = formData.layoutSettings || DEFAULT_LAYOUT;

  const allClassItems = useMemo(() => getAllClassItems(formData), [formData]);
  const unplacedClasses = useMemo(() => getUnplacedClasses(formData), [formData]);

  const handleChange = useCallback((newSettings) => {
    setFormData(prev => ({ ...prev, layoutSettings: newSettings }));
  }, [setFormData]);

  const handleReset = useCallback(() => {
    setFormData(prev => ({ ...prev, layoutSettings: { ...DEFAULT_LAYOUT } }));
  }, [setFormData]);

  const handleExportPdf = useCallback(async () => {
    try {
      await generateShowBillPdf(formData.showBill, allClassItems, associationsData, layoutSettings, formData.locations || []);
      toast({ title: 'PDF Generated', description: 'Your show bill PDF has been downloaded.' });
    } catch (err) {
      toast({ title: 'PDF Error', description: err.message, variant: 'destructive' });
    }
  }, [formData.showBill, formData.locations, allClassItems, associationsData, layoutSettings, toast]);

  if (!formData.disciplines || formData.disciplines.length === 0) {
    return (
      <motion.div key="step7-layout" initial={{ opacity: 0, x: 50 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -50 }}>
        <CardHeader>
          <CardTitle>Step 7: Schedule Layout</CardTitle>
          <CardDescription>
            Configure how your schedule will look when printed or exported to PDF.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-10 border-2 border-dashed rounded-lg">
            <p className="text-muted-foreground">No classes to preview yet.</p>
            <p className="text-sm text-muted-foreground mt-1">Go back to earlier steps to build your class list and schedule.</p>
          </div>
        </CardContent>
      </motion.div>
    );
  }

  return (
    <motion.div key="step7-layout" initial={{ opacity: 0, x: 50 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -50 }}>
      <CardHeader>
        <CardTitle>Step 7: Schedule Layout</CardTitle>
        <CardDescription>
          Configure font size, spacing, columns, page orientation, and other formatting options for your schedule.
          <span className="block mt-1 text-xs text-muted-foreground/70">Click any line or class number in the preview to change what it says. Clear a line to get the automatic text back.</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {unplacedClasses.length > 0 && (
          <div className="flex items-center gap-2 p-3 mb-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {unplacedClasses.length} class{unplacedClasses.length > 1 ? 'es' : ''} not yet placed in the schedule. Place them in Step 6 (Organize Schedule).
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Panel: Controls */}
          <div className="lg:col-span-4">
            <LayoutControls
              settings={layoutSettings}
              onChange={handleChange}
              onExportPdf={handleExportPdf}
              onReset={handleReset}
              exportDisabled={formData.showStatus !== 'locked' && formData.showStatus !== 'published'}
              locations={formData.locations || []}
              customNumberCount={countCustomNumbers(formData.showBill)}
              onClearNumbers={() => changeShowBill(clearCustomNumbers)}
            />
          </div>

          {/* Right Panel: Preview */}
          <div className="lg:col-span-8">
            <div className="bg-gray-50 dark:bg-muted/10 rounded-lg p-6 min-h-[600px] flex justify-center" style={{ background: 'repeating-conic-gradient(rgb(243 244 246) 0% 25%, rgb(249 250 251) 0% 50%) 50% / 20px 20px' }}>
              <ScrollArea className="h-[700px] w-full">
                <ShowBillPreview
                  showBill={formData.showBill}
                  settings={layoutSettings}
                  allClassItems={allClassItems}
                  associationsData={associationsData}
                  locations={formData.locations || []}
                  onEditLine={(itemId, text) => changeShowBill((bill, data) => editLine(bill, itemId, text, getAllClassItems(data)))}
                  onEditClassLine={(itemId, classId, text) => changeShowBill(bill => editClassLine(bill, itemId, classId, text))}
                  onEditNumber={(itemId, text) => changeShowBill(bill => setCustomNumber(bill, itemId, text))}
                />
              </ScrollArea>
            </div>
          </div>
        </div>
      </CardContent>
    </motion.div>
  );
};
