import React from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { GO_NAMINGS } from '@/lib/showBillUtils';

// What the schedule calls the two goes of a class. One choice for the whole show.
const GoNamingSelect = ({ formData, setFormData }) => (
    <div className="mb-4 flex flex-wrap items-center gap-2">
        <Label className="text-sm">Names for two-go classes</Label>
        <Select value={formData.goNaming || 'go'} onValueChange={(goNaming) => setFormData(prev => ({ ...prev, goNaming }))}>
            <SelectTrigger className="h-9 w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
                {Object.entries(GO_NAMINGS).map(([key, labels]) => (
                    <SelectItem key={key} value={key}>{labels.join(' / ')}</SelectItem>
                ))}
            </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">Used on the whole show's schedule.</span>
    </div>
);

export default GoNamingSelect;
