// ---------- PDF export (jsPDF is loaded only when an export is requested) ----------
window.JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
window.loadJsPdf = function() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  if (window._jspdfP) return window._jspdfP;
  window._jspdfP = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = window.JSPDF_URL;
    s.async = true;
    s.onload = () => (window.jspdf && window.jspdf.jsPDF) ? resolve(window.jspdf.jsPDF) : reject(new Error('Module PDF introuvable'));
    s.onerror = () => { window._jspdfP = null; reject(new Error('Chargement du module PDF impossible')); };
    document.head.appendChild(s);
  });
  return window._jspdfP;
};
// Standard PDF fonts only know Latin-1: replace the few characters outside it
window.pdfSafe = v => String(v == null ? '' : v)
  .replace(/[   ]/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/→/g, '->').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/[^\x09\x0A\x0D\x20-\x7E¡-ÿ]/g, '?');
window.fmtNum = (n, d) => {
  const x = Number(n) || 0, dec = d == null ? 2 : d;
  const parts = Math.abs(x).toFixed(dec).split('.');
  return (x < 0 ? '-' : '') + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (parts[1] ? ',' + parts[1] : '');
};
window.fmtPct = r => window.fmtNum(r, 3).replace(/,?0+$/, '') + ' %';
window.fmtAmt = n => Number.isInteger(Number(n)) ? window.fmtNum(n, 0) : window.fmtNum(n, 2);
window.pdfMad = n => window.fmtNum(n, 2) + ' MAD';
window.fileSafe = s => String(s || 'document').replace(/[^\w\-]+/g, '_').slice(0, 60);

// Small layout helper on top of jsPDF: header on every page, key/value blocks, wrapped tables, page numbers
window.pdfBuilder = async function(title, subtitle) {
  const JsPDF = await window.loadJsPdf();
  const doc = new JsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 14, CW = W - 2 * M, S = window.pdfSafe;
  const b = { doc, y: 0 };
  const ink = () => doc.setTextColor(16, 36, 58);
  b.header = () => {
    doc.setFillColor(16, 36, 58); doc.rect(0, 0, W, 22, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('LiliaTrust Pro', M, 10);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(S(title), M, 16.5);
    doc.text(S(subtitle || ''), W - M, 16.5, { align: 'right' });
    ink(); b.y = 31;
  };
  b.need = h => { if (b.y + h > 281) { doc.addPage(); b.header(); } };
  b.space = h => { b.y += h; };
  b.h2 = t => {
    b.need(14);
    doc.setFillColor(14, 110, 117); doc.rect(M, b.y - 4.8, CW, 7, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.text(S(t), M + 2, b.y);
    ink(); b.y += 8;
  };
  b.text = (t, o) => {
    o = o || {};
    doc.setFont('helvetica', o.bold ? 'bold' : (o.italic ? 'italic' : 'normal')); doc.setFontSize(o.size || 9.5);
    if (o.color) doc.setTextColor(o.color[0], o.color[1], o.color[2]);
    const lines = doc.splitTextToSize(S(t), CW - (o.indent || 0));
    lines.forEach(l => { b.need(5); doc.text(l, M + (o.indent || 0), b.y); b.y += 4.8; });
    ink();
  };
  // pairs: [[label, value], ...] laid out on `cols` columns
  b.kv = (pairs, cols) => {
    cols = cols || 2;
    const cw = CW / cols;
    for (let i = 0; i < pairs.length; i += cols) {
      const row = pairs.slice(i, i + cols).map(p => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
        return { l: S(p[0]), v: doc.splitTextToSize(S(p[1] == null || p[1] === '' ? '-' : p[1]), cw - 4) };
      });
      const h = 4 + Math.max(...row.map(r => r.v.length)) * 4.6 + 2;
      b.need(h);
      row.forEach((r, k) => {
        const x = M + k * cw;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(93, 107, 120); doc.text(r.l, x, b.y);
        ink(); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
        r.v.forEach((line, n) => doc.text(line, x, b.y + 4.4 + n * 4.6));
      });
      b.y += h;
    }
  };
  // widths in mm (sum = 182), aligns: 'l' | 'r'
  b.table = (head, rows, widths, aligns) => {
    aligns = aligns || head.map(() => 'l');
    const cellX = (i, w) => M + widths.slice(0, i).reduce((a, x) => a + x, 0) + (aligns[i] === 'r' ? w - 1.5 : 1.5);
    const drawHead = () => {
      b.need(9);
      doc.setFillColor(226, 232, 236); doc.rect(M, b.y - 4.5, CW, 6.5, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
      head.forEach((h, i) => doc.text(S(h), cellX(i, widths[i]), b.y, { align: aligns[i] === 'r' ? 'right' : 'left' }));
      b.y += 6;
    };
    drawHead();
    rows.forEach(r => {
      doc.setFont('helvetica', r.bold ? 'bold' : 'normal'); doc.setFontSize(8.5);
      const cells = (r.cells || r).map((c, i) => doc.splitTextToSize(S(c), widths[i] - 3));
      const h = Math.max(...cells.map(c => c.length)) * 4.2 + 2.2;
      if (b.y + h > 281) { doc.addPage(); b.header(); drawHead(); }
      doc.setFont('helvetica', r.bold ? 'bold' : 'normal'); doc.setFontSize(8.5);
      cells.forEach((lines, i) => lines.forEach((l, n) =>
        doc.text(l, cellX(i, widths[i]), b.y + n * 4.2, { align: aligns[i] === 'r' ? 'right' : 'left' })));
      doc.setDrawColor(221, 227, 230); doc.line(M, b.y + h - 3.2, M + CW, b.y + h - 3.2);
      b.y += h;
    });
    b.y += 2;
  };
  b.finish = filename => {
    const n = doc.getNumberOfPages();
    const who = window.currentUser ? window.currentUser.name + ' (' + window.currentUser.role + ')' : '';
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(93, 107, 120);
      doc.text(S('Document généré le ' + new Date().toLocaleString('fr-FR') + (who ? ' par ' + who : '') + ' - LiliaTrust'), M, 290);
      doc.text('Page ' + i + ' / ' + n, W - M, 290, { align: 'right' });
    }
    doc.save(filename);
  };
  b.header();
  return b;
};
// If the PDF module cannot be loaded (offline, blocked CDN) the browser print dialog offers "Enregistrer en PDF"
window.pdfFailed = function(err) {
  console.warn('PDF export failed:', err);
  window.toast('Module PDF indisponible : utilisez la fenêtre d’impression (« Enregistrer en PDF »).', 6000);
  setTimeout(() => window.print(), 300);
};

