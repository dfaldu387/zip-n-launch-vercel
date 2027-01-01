import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ordinal } from '@/lib/scoreMath';
import { RESULT_TYPES, JUDGE_USE, CALCULATIONS, DEFAULT_POINTS, includedJudges, defaultOrder } from '@/lib/overallResults';

const selectClass = 'h-9 w-full rounded-lg border bg-background px-2 text-sm text-foreground';

const Section = ({ title, children }) => (
  <div className="space-y-2 border-t pt-4 first:border-t-0 first:pt-0">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </div>
);

const Choices = ({ name, value, options, onChange }) => (
  <RadioGroup value={value} onValueChange={onChange} className="flex flex-wrap gap-6">
    {Object.entries(options).map(([key, label]) => (
      <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
        <RadioGroupItem value={key} id={`${name}-${key}`} />
        {label}
      </label>
    ))}
  </RadioGroup>
);

// The five questions, in the order Robert asked for them.
const OverallSettingsCard = ({ settings, judgeNames, onChange, footer }) => {
  const { type, judgeUse, calc, points } = settings;
  const chosen = includedJudges(judgeNames.length, settings);
  const usesPoints = calc === 'pointsSum' || calc === 'pointsAvg';
  const setCalc = (next) => onChange({ calc: next, order: defaultOrder(next) });
  const setType = (next) => {
    const first = Object.keys(CALCULATIONS[next])[0];
    onChange({ type: next, calc: first, order: defaultOrder(first) });
  };
  const setPoint = (i, value) => onChange({ points: points.map((p, j) => (j === i ? value : p)) });
  const toggleJudge = (i, on) => onChange({ chosen: chosen.flatMap((c, j) => ((j === i ? on : c) ? [j] : [])) });
  const tieSelect = (field, label) => (
    <label className="block space-y-1 text-xs text-muted-foreground">
      {label}
      <select
        className={selectClass}
        value={settings[field] ?? ''}
        onChange={(e) => onChange({ [field]: e.target.value === '' ? null : e.target.value === 'marked' ? 'marked' : Number(e.target.value) })}
      >
        <option value="">None</option>
        <option value="marked">The class&apos;s Tiebreaker judge</option>
        {judgeNames.map((n, i) => <option key={n + i} value={i}>{n}</option>)}
      </select>
    </label>
  );

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <Section title="1. Results type">
          <Choices name="type" value={type} options={RESULT_TYPES} onChange={setType} />
        </Section>

        <Section title="2. Judges">
          <select className={selectClass} aria-label="Judges" value={judgeUse} onChange={(e) => onChange({ judgeUse: e.target.value })}>
            {Object.entries(JUDGE_USE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {judgeUse === 'custom' && judgeNames.map((n, i) => (
            <label key={n + i} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={chosen[i]} onCheckedChange={(on) => toggleJudge(i, on === true)} />
              {n}
            </label>
          ))}
        </Section>

        <Section title="3. Calculation">
          <select className={selectClass} aria-label="Calculation" value={calc} onChange={(e) => setCalc(e.target.value)}>
            {Object.entries(CALCULATIONS[type]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {usesPoints && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Points for each place</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ points: DEFAULT_POINTS, unplaced: 0 })}>Reset</Button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {points.map((p, i) => (
                  <label key={i} className="space-y-1 text-xs text-muted-foreground">
                    {ordinal(i + 1)}
                    <Input type="number" step="any" className="h-9 px-2" value={p} onChange={(e) => setPoint(i, e.target.value)} />
                  </label>
                ))}
                <label className="space-y-1 text-xs text-muted-foreground">
                  Unplaced
                  <Input type="number" step="any" className="h-9 px-2" value={settings.unplaced} onChange={(e) => onChange({ unplaced: e.target.value })} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onChange({ points: [...points, 0] })}>Add place</Button>
                <Button type="button" variant="outline" size="sm" disabled={points.length < 2} onClick={() => onChange({ points: points.slice(0, -1) })}>Remove place</Button>
              </div>
            </div>
          )}
        </Section>

        <Section title="4. Who wins">
          <Choices name="order" value={settings.order} options={{ high: 'Highest wins', low: 'Lowest wins' }} onChange={(order) => onChange({ order })} />
        </Section>

        <Section title="5. Tie-breaking judge">
          {tieSelect('tieJudge', 'First')}
          {tieSelect('tieJudge2', 'Second (if the first cannot decide)')}
          <p className="text-xs text-muted-foreground">Uses that judge&apos;s own placing, even when their result is not counted.</p>
        </Section>

        <div className="border-t pt-4">{footer}</div>
      </CardContent>
    </Card>
  );
};

export default OverallSettingsCard;
