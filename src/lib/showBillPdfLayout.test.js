import { describe, it, expect, afterEach } from 'vitest';
import jsPDF from 'jspdf';
import { generateShowBillPdf } from './showBillPdfGenerator';

const realSave = jsPDF.API.save;
afterEach(() => { jsPDF.API.save = realSave; });

const make = async (layout) => {
    let doc;
    jsPDF.API.save = function save() { doc = this; return this; };
    const items = Array.from({ length: 80 }, (_, i) => ({ id: `b${i}`, type: 'classBox', title: `Class ${i}`, classes: [], number: i + 1 }));
    await generateShowBillPdf(
        { header: { showName: 'Show' }, days: [{ id: 'd', label: 'Sunday', date: '2027-02-14', arenas: [{ id: 'a', name: 'Arena', items }] }] },
        [], [], layout,
    );
    // x position of each class title, per page
    const xs = doc.internal.pages.slice(1).map((page) => {
        const text = page.join('\n');
        return [...new Set([...text.matchAll(/([\d.]+) [\d.]+ Td\s*\(Class \d+\) Tj/g)].map((m) => Math.round(Number(m[1]))))];
    });
    return { width: doc.internal.pageSize.getWidth(), xs };
};

describe('schedule PDF layout', () => {
    it('is portrait with one column by default', async () => {
        const { width, xs } = await make({});
        expect(width).toBe(612);
        expect(xs[0]).toEqual([68]);
        expect(xs.length).toBe(2);
    });

    it('turns the page for landscape', async () => {
        expect((await make({ pageOrientation: 'landscape' })).width).toBe(792);
    });

    it('fills two columns before starting a new page', async () => {
        const { xs } = await make({ columns: 2 });
        expect(xs[0]).toEqual([68, 347]);
        expect(xs.length).toBe(1);
    });
});
