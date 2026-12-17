// Shared footer for every print-ready page we open in a new window (Robert 2026-12-17):
// "Powered by EquiPatterns.com" centred at the bottom of EVERY printed page, plus
// "Page 1 of 3" where the browser supports it (Chrome / Edge draw it in the page
// margin; Safari ignores margin boxes, so there only the brand line shows).
//
// Use: put PRINT_BRAND_CSS at the END of the page's <style>, and wrap the body with
// wrapPrintBody(...). Keep any <script> outside the wrapper.

export const PRINT_BRAND_TEXT = 'Powered by EquiPatterns.com';

export const PRINT_BRAND_CSS = `
    @page{margin-bottom:18mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:bold 12px Arial,sans-serif;color:#2563eb}}
    .eq-foot,.eq-foot-space{display:none}
    table.eq-wrap{width:100%;border-collapse:collapse;border:0}
    table.eq-wrap>tbody>tr>td,table.eq-wrap>tfoot>tr>td{padding:0;border:0}
    @media print{
        .eq-foot{display:block;position:fixed;left:0;right:0;bottom:0;text-align:center;font:14px Arial,sans-serif;color:#555;padding-top:5px;border-top:1px solid #bfdbfe;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .eq-foot strong{color:#2563eb;font-size:15px;font-weight:700}
        .eq-foot-space{display:block;height:11mm}
    }
`;

// The footer table cell repeats on every printed page and keeps content clear of the
// fixed brand line.
export const wrapPrintBody = (innerHtml) => `
    <table class="eq-wrap"><tbody><tr><td>${innerHtml}</td></tr></tbody>
    <tfoot><tr><td><div class="eq-foot-space"></div></td></tr></tfoot></table>
    <div class="eq-foot">Powered by <strong>EquiPatterns.com</strong></div>`;

// "773, 772, 771, ..." -> ["773, 772, ... (10 of them)", "..."]: a long stall list wraps
// at ~10 per line instead of running off the page (Robert 2026-12-17).
export const chunkList = (text, per = 10) => {
    const items = String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const lines = [];
    for (let i = 0; i < items.length; i += per) lines.push(items.slice(i, i + per).join(', '));
    return lines;
};
