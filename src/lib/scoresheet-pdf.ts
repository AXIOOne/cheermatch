import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage } from 'pdf-lib';
import type { ScoresheetData } from './build-scoresheet';
import { pdfSafeData } from '../../supabase/functions/_shared/pdf-text';

// Letter portrait
const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;

// Column widths (sum = CONTENT_W = 540)
const COLS = {
  criteria: 260,
  max: 70,
  diff: 70,
  exec: 70,
  score: 70,
};

const GRAY = rgb(0.85, 0.85, 0.85);
const BORDER = rgb(0, 0, 0);
const TEXT = rgb(0, 0, 0);
const MUTED = rgb(0.35, 0.35, 0.35);


type RichRun = { text: string; b: boolean; i: boolean; u: boolean };
type RichWord = RichRun & { space: boolean };

/** Parse **bold**, *italic*, __underline__ markers into word runs per paragraph. */
function parseRich(text: string): RichWord[][] {
  return text.split(/\r?\n/).map((para) => {
    const words: RichWord[] = [];
    let b = false, i = false, u = false, buf = '', pendingSpace = false;
    const flush = () => {
      if (buf) { words.push({ text: buf, b, i, u, space: pendingSpace }); pendingSpace = false; buf = ''; }
    };
    for (let k = 0; k < para.length; k++) {
      const two = para.slice(k, k + 2);
      if (two === '**') { flush(); b = !b; k++; continue; }
      if (two === '__') { flush(); u = !u; k++; continue; }
      if (para[k] === '*') { flush(); i = !i; continue; }
      if (para[k] === ' ') { flush(); pendingSpace = true; continue; }
      buf += para[k];
    }
    flush();
    return words;
  });
}

function drawRichText(
  page: PDFPage, text: string, x: number, yTop: number, maxW: number, size: number,
  fonts: { font: PDFFont; bold: PDFFont; italic: PDFFont }, color: ReturnType<typeof rgb>,
  measureOnly = false,
): number {
  const lineH = size + 3;
  const pick = (w: RichRun) => (w.b ? fonts.bold : w.i ? fonts.italic : fonts.font);
  let y = yTop;
  let lines = 0;
  for (const para of parseRich(text)) {
    const bullet = para[0]?.text === '•' ? para[0] : undefined;
    const indent = bullet ? pick(bullet).widthOfTextAtSize('• ', size) : 0;
    let cx = 0;
    let atLineStart = true;
    lines++;
    for (const w of para) {
      const f = pick(w);
      const spaceW = w.space && !atLineStart ? f.widthOfTextAtSize(' ', size) : 0;
      const ww = f.widthOfTextAtSize(w.text, size);
      if (!atLineStart && cx + spaceW + ww > maxW) { lines++; y -= lineH; cx = indent; atLineStart = true; }
      const sx = atLineStart ? 0 : spaceW;
      if (!measureOnly) {
        page.drawText(w.text, { x: x + cx + sx, y, size, font: f, color });
        if (w.u) page.drawLine({ start: { x: x + cx + sx, y: y - 1.5 }, end: { x: x + cx + sx + ww, y: y - 1.5 }, thickness: 0.5, color });
      }
      cx += sx + ww;
      atLineStart = false;
    }
    y -= lineH;
  }
  return lines;
}

function formatDateTime(iso?: string | null, timeZone?: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    const date = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone } : {}),
      month: '2-digit', day: '2-digit', year: 'numeric',
    }).format(d);
    const time = new Intl.DateTimeFormat('en-US', {
      ...(timeZone ? { timeZone, timeZoneName: 'short' as const } : {}),
      hour: 'numeric', minute: '2-digit', hour12: true,
    }).format(d).toLowerCase();
    return `${date} ${time}`.replace(/[\u00a0\u202f]/g, ' ');
  } catch {
    return iso;
  }
}

function formatGenerated(timeZone?: string | null, d = new Date()): string {
  return formatDateTime(d.toISOString(), timeZone || 'UTC').replace(/\b[a-z]{2,5}$/, (label) => label.toUpperCase());
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= maxWidth) {
        cur = test;
      } else {
        if (cur) lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines.length ? lines : [''];
}

function drawRule(page: PDFPage, x: number, y: number, w: number, thickness = 1.25) {
  page.drawLine({
    start: { x, y }, end: { x: x + w, y },
    thickness, color: BORDER,
  });
}

function drawCellBorder(page: PDFPage, x: number, y: number, w: number, h: number, thickness = 0.75) {
  page.drawRectangle({ x, y, width: w, height: h, borderColor: BORDER, borderWidth: thickness });
}

function drawTextCentered(page: PDFPage, text: string, x: number, y: number, w: number, h: number,
  font: PDFFont, size: number, color = TEXT) {
  const tw = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: x + (w - tw) / 2,
    y: y + (h - size) / 2 + size * 0.22,
    size, font, color,
  });
}

function drawTextLeft(page: PDFPage, lines: string[], x: number, y: number, h: number,
  font: PDFFont, size: number, padX = 5) {
  const lineH = size + 1.5;
  const totalH = lines.length * lineH;
  let cy = y + (h - totalH) / 2 + totalH - size;
  for (const line of lines) {
    page.drawText(line, { x: x + padX, y: cy, size, font, color: TEXT });
    cy -= lineH;
  }
}

function drawTextCenteredMultiline(page: PDFPage, lines: string[], x: number, y: number,
  w: number, h: number, font: PDFFont, size: number) {
  const lineH = size + 1.5;
  const totalH = lines.length * lineH;
  let cy = y + (h - totalH) / 2 + totalH - size;
  for (const line of lines) {
    const tw = font.widthOfTextAtSize(line, size);
    page.drawText(line, { x: x + (w - tw) / 2, y: cy, size, font, color: TEXT });
    cy -= lineH;
  }
}


function drawTextRight(page: PDFPage, text: string, xRight: number, y: number,
  font: PDFFont, size: number, color = TEXT) {
  const tw = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: xRight - tw, y, size, font, color });
}

const fmt = (n: number, dp = 2) => n.toFixed(dp);

export async function buildScoresheetPdf(data: ScoresheetData): Promise<Uint8Array> {
  // Judges' text can hold characters the PDF fonts cannot draw; clean it first.
  data = pdfSafeData(data);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const italic = await doc.embedFont(StandardFonts.TimesRomanItalic);

  // Tighter sizing
  const cellFontSize = 9;
  const headerFontSize = 10;
  const titleFontSize = 22;
  const metaFontSize = 10;
  const smallSize = 8;
  const generatedStamp = `Generated: ${formatGenerated(data.event_time_zone)}`;

  let page = doc.addPage([PAGE_W, PAGE_H]);

  const drawPageFooter = (p: PDFPage) => {
    const y = MARGIN - 14;
    drawRule(p, MARGIN, y + 10, CONTENT_W, 0.75);
    p.drawText('VIRTUAL', { x: MARGIN, y, size: smallSize, font: italic, color: MUTED });
    const mid = data.event_name || '';
    const mw = italic.widthOfTextAtSize(mid, smallSize);
    p.drawText(mid, { x: MARGIN + (CONTENT_W - mw) / 2, y, size: smallSize, font: italic, color: MUTED });
    drawTextRight(p, generatedStamp, PAGE_W - MARGIN, y, italic, smallSize, MUTED);
  };

  // Draws the shared scoresheet header (event title, gym/team/level, AccuScore End Time)
  // at the top of any page and returns the y-cursor below the header rule.
  const drawPageHeader = (p: PDFPage): number => {
    let cursorY = PAGE_H - MARGIN;
    const colW = CONTENT_W / 3;
    const xLeft = MARGIN;
    const xCenter = MARGIN + colW;
    const xRight = MARGIN + colW * 2;

    // Row 1: event name / phase
    const topY = cursorY - titleFontSize;

    // event_name centered (bold serif)
    {
      const t = data.event_name || '';
      const tw = bold.widthOfTextAtSize(t, titleFontSize);
      p.drawText(t, {
        x: xCenter + (colW - tw) / 2,
        y: topY, size: titleFontSize, font: bold, color: TEXT,
      });
    }
    // phase right
    {
      const t = data.event_phase || '';
      if (t) {
        const tw = bold.widthOfTextAtSize(t, titleFontSize - 4);
        p.drawText(t, {
          x: xRight + colW - tw,
          y: topY, size: titleFontSize - 4, font: bold, color: TEXT,
        });
      }
    }

    // Sub-rows: left stack (gym, team, level/division); center hall; right accuscore time
    const subStartY = topY - 18;
    const leftLines: Array<[string, PDFFont]> = [];
    if (data.gym_name) leftLines.push([data.gym_name, bold]);
    if (data.team_name) leftLines.push([data.team_name, font]);
    const ld = [data.level_name, data.division_name].filter(Boolean).join(' - ');
    if (ld) leftLines.push([ld, font]);

    let ly = subStartY;
    for (const [line, f] of leftLines) {
      const wrapped = wrapText(line, f, metaFontSize, colW - 6);
      for (const ln of wrapped) {
        p.drawText(ln, { x: xLeft, y: ly, size: metaFontSize, font: f, color: TEXT });
        ly -= metaFontSize + 3;
      }
    }

    if (data.hall_name) {
      const t = `Hall Name: ${data.hall_name}`;
      const tw = bold.widthOfTextAtSize(t, metaFontSize);
      p.drawText(t, {
        x: xCenter + (colW - tw) / 2, y: subStartY,
        size: metaFontSize, font: bold, color: TEXT,
      });
    }

    {
      const label = 'AccuScore End Time:';
      const value = formatDateTime(data.accuscore_end_at, data.event_time_zone);
      drawTextRight(p, label, PAGE_W - MARGIN, subStartY, bold, metaFontSize, TEXT);
      drawTextRight(p, value, PAGE_W - MARGIN, subStartY - (metaFontSize + 3), font, metaFontSize, TEXT);
    }

    const headerBottom = Math.min(ly, subStartY - (metaFontSize + 3) * 2) - 6;
    drawRule(p, MARGIN, headerBottom, CONTENT_W, 1.5);
    return headerBottom - 10;
  };

  let cursorY = drawPageHeader(page);


  // ---------- Table ----------
  type ComputedRow = { idx: number; lines: string[]; height: number };
  const HEADER_H = 22;
  const ROW_MIN_H = 22;



  const rows: ComputedRow[] = data.rows.map((r, idx) => {
    const lines = wrapText(r.name, font, cellFontSize, COLS.criteria - 10);
    const h = Math.max(ROW_MIN_H, lines.length * (cellFontSize + 1.5) + 4);
    return { idx, lines, height: h };
  });

  const drawTableHeader = (y: number): number => {
    const headers: Array<[string, number, number]> = [
      ['Judge Criteria', MARGIN, COLS.criteria],
      ['Max Value', MARGIN + COLS.criteria, COLS.max],
      [data.difficulty_label || 'Difficulty', MARGIN + COLS.criteria + COLS.max, COLS.diff],
      [data.execution_label || 'Execution', MARGIN + COLS.criteria + COLS.max + COLS.diff, COLS.exec],
      ['Score', MARGIN + COLS.criteria + COLS.max + COLS.diff + COLS.exec, COLS.score],
    ];
    for (const [label, x, w] of headers) {
      drawCellBorder(page, x, y - HEADER_H, w, HEADER_H);
      drawTextCentered(page, label, x, y - HEADER_H, w, HEADER_H, bold, headerFontSize);
    }
    return y - HEADER_H;
  };

  // Heavy rule above the table block (full page width)
  drawRule(page, MARGIN, cursorY + 4, CONTENT_W, 1.75);

  cursorY = drawTableHeader(cursorY);

  // Pre-scale row heights so the entire scores table + summary + totals
  // always fits on page 1 (no page break inside the table).
  const SUMMARY_AND_TOTALS_RESERVE = 18 * 2 + 24 + 18 + 20 + 16; // summary + totals breakout + footer cushion
  const availableForRows = cursorY - MARGIN - SUMMARY_AND_TOTALS_RESERVE - 24;
  const naturalRowsH = rows.reduce((a, r) => a + r.height, 0);
  const rowScale = naturalRowsH > availableForRows && naturalRowsH > 0
    ? availableForRows / naturalRowsH
    : 1;

  for (const row of rows) {
    const rowH = Math.max(10, row.height * rowScale);
    const r = data.rows[row.idx];
    const yBot = cursorY - rowH;

    let cx = MARGIN;
    drawCellBorder(page, cx, yBot, COLS.criteria, rowH);
    drawTextCenteredMultiline(page, row.lines, cx, yBot, COLS.criteria, rowH, font, cellFontSize);
    cx += COLS.criteria;


    drawCellBorder(page, cx, yBot, COLS.max, rowH);
    drawTextCentered(page, fmt(r.max_value, 1), cx, yBot, COLS.max, rowH, font, cellFontSize);
    cx += COLS.max;

    if (r.difficulty === null) {
      page.drawRectangle({ x: cx, y: yBot, width: COLS.diff, height: rowH, color: GRAY });
    } else {
      drawTextCentered(page, fmt(r.difficulty), cx, yBot, COLS.diff, rowH, font, cellFontSize);
    }
    drawCellBorder(page, cx, yBot, COLS.diff, rowH);
    cx += COLS.diff;

    if (r.execution === null) {
      page.drawRectangle({ x: cx, y: yBot, width: COLS.exec, height: rowH, color: GRAY });
    } else {
      drawTextCentered(page, fmt(r.execution), cx, yBot, COLS.exec, rowH, font, cellFontSize);
    }
    drawCellBorder(page, cx, yBot, COLS.exec, rowH);
    cx += COLS.exec;

    drawCellBorder(page, cx, yBot, COLS.score, rowH);
    if (r.score === null) {
      page.drawRectangle({ x: cx, y: yBot, width: COLS.score, height: rowH, color: GRAY });
      drawCellBorder(page, cx, yBot, COLS.score, rowH);
    } else {
      drawTextCentered(page, fmt(r.score), cx, yBot, COLS.score, rowH, bold, cellFontSize);
    }

    cursorY = yBot;
  }

  // ---------- Summary rows (inside the table grid) ----------
  const sumRowH = 18;
  const xMax = MARGIN + COLS.criteria;
  const xDiff = xMax + COLS.max;
  const xExec = xDiff + COLS.diff;
  const xScore = xExec + COLS.exec;

  // Row A
  let yTop = cursorY;
  let yBot = yTop - sumRowH;
  drawCellBorder(page, xMax, yBot, COLS.max, sumRowH, 1.25);
  drawTextCentered(page, fmt(data.total_max, 2), xMax, yBot, COLS.max, sumRowH, bold, headerFontSize);
  drawCellBorder(page, xExec, yBot, COLS.exec, sumRowH);
  drawTextRight(page, 'Raw Score:', xExec + COLS.exec - 5,
    yBot + (sumRowH - headerFontSize) / 2 + headerFontSize * 0.22,
    bold, headerFontSize);
  drawCellBorder(page, xScore, yBot, COLS.score, sumRowH);
  drawTextCentered(page, fmt(data.raw_score), xScore, yBot, COLS.score, sumRowH, bold, headerFontSize);
  cursorY = yBot;

  // Row B
  yTop = cursorY;
  yBot = yTop - sumRowH;
  drawCellBorder(page, xExec, yBot, COLS.exec, sumRowH);
  drawTextRight(page, '%:', xExec + COLS.exec - 5,
    yBot + (sumRowH - headerFontSize) / 2 + headerFontSize * 0.22,
    bold, headerFontSize);
  drawCellBorder(page, xScore, yBot, COLS.score, sumRowH);
  drawTextCentered(page, fmt(data.perfection, 4), xScore, yBot, COLS.score, sumRowH, bold, headerFontSize);
  cursorY = yBot - 12;
  // Heavy rule separating scores table from totals breakout (full page width)
  drawRule(page, MARGIN, cursorY, CONTENT_W, 1.75);
  cursorY -= 18;

  // ---------- Totals breakout table ----------
  const totLabelW = 80;
  const totCellW = (CONTENT_W - totLabelW) / 4;

  const totals: Array<[string, string]> = [
    ['Raw Score', fmt(data.raw_score)],
    ['Deductions', fmt(data.deductions || 0)],
    ['% Perfection', fmt(data.perfection, 4)],
    ['Event Score', fmt(data.perfection, 4)],
  ];
  const totHeaderH = 18;
  yBot = cursorY - totHeaderH;
  drawCellBorder(page, MARGIN, yBot, totLabelW, totHeaderH);
  for (let i = 0; i < totals.length; i++) {
    const x = MARGIN + totLabelW + totCellW * i;
    drawCellBorder(page, x, yBot, totCellW, totHeaderH);
    drawTextCentered(page, totals[i][0], x, yBot, totCellW, totHeaderH, bold, headerFontSize);
  }
  cursorY = yBot;
  const totRowH = 20;
  yBot = cursorY - totRowH;
  drawCellBorder(page, MARGIN, yBot, totLabelW, totRowH);
  drawTextCentered(page, data.event_phase || 'Finals', MARGIN, yBot, totLabelW, totRowH, font, headerFontSize);
  for (let i = 0; i < totals.length; i++) {
    const x = MARGIN + totLabelW + totCellW * i;
    drawCellBorder(page, x, yBot, totCellW, totRowH);
    drawTextCentered(page, totals[i][1], x, yBot, totCellW, totRowH, font, headerFontSize);
  }
  // Heavy rule below totals breakout (matches top rule)
  drawRule(page, MARGIN, yBot - 6, CONTENT_W, 1.75);



  // ---------- Judge comments (always start on page 2) ----------
  if (data.show_comments !== false && data.judge_comments.length > 0) {
    drawPageFooter(page);
    page = doc.addPage([PAGE_W, PAGE_H]);
    cursorY = drawPageHeader(page);

    const headingSize = 14;
    const labelSize = 11;
    const bodySize = 10;
    const boxPad = 8;
    const boxGap = 12;

    page.drawText('Judge Comments', {
      x: MARGIN, y: cursorY - headingSize,
      size: headingSize, font: bold, color: TEXT,
    });
    cursorY -= headingSize + 6;
    drawRule(page, MARGIN, cursorY, CONTENT_W, 0.75);
    cursorY -= 14;

    const ensureSpace = (needed: number) => {
      if (cursorY - needed < MARGIN + 24) {
        drawPageFooter(page);
        page = doc.addPage([PAGE_W, PAGE_H]);
        cursorY = drawPageHeader(page);
      }
    };


    for (const jc of data.judge_comments) {
      const hasComment = jc.comments.trim().length > 0;
      const bodyFont = hasComment ? font : italic;
      const bodyColor = hasComment ? TEXT : MUTED;
      const text = hasComment ? jc.comments : 'No comments provided.';
      const richFonts = hasComment ? { font, bold, italic } : { font: italic, bold: italic, italic };
      const lineCount = drawRichText(page, text, 0, 0, CONTENT_W - boxPad * 2, bodySize, richFonts, bodyColor, true);
      const textBlockH = lineCount * (bodySize + 3);
      const boxH = labelSize + 6 + textBlockH + boxPad * 2;

      ensureSpace(boxH + boxGap);

      const boxTop = cursorY;
      const boxBot = boxTop - boxH;

      // Judge label header
      page.drawText(`${jc.judge_label} Comments`, {
        x: MARGIN, y: boxTop - labelSize,
        size: labelSize, font: bold, color: TEXT,
      });

      // Bordered comment box (below the label)
      const innerTop = boxTop - labelSize - 6;
      const innerH = textBlockH + boxPad * 2;
      const innerBot = innerTop - innerH;
      page.drawRectangle({
        x: MARGIN, y: innerBot, width: CONTENT_W, height: innerH,
        borderColor: BORDER, borderWidth: 0.75,
      });

      drawRichText(page, text, MARGIN + boxPad, innerTop - boxPad - bodySize, CONTENT_W - boxPad * 2, bodySize, richFonts, bodyColor);

      cursorY = boxBot - boxGap;
    }
  }

  // ---------- Deduction Report (final page) ----------
  {
    drawPageFooter(page);
    page = doc.addPage([PAGE_W, PAGE_H]);
    cursorY = drawPageHeader(page);

    const headingSize = 14;
    const sectionGap = 14;

    page.drawText('Deduction Report', {
      x: MARGIN, y: cursorY - headingSize,
      size: headingSize, font: bold, color: TEXT,
    });
    cursorY -= headingSize + 6;
    drawRule(page, MARGIN, cursorY, CONTENT_W, 0.75);
    cursorY -= 12;

    // 5 columns: Deduction Name | Value | # Occurrences | # Warnings | Score
    const DR_COLS = { name: 220, value: 70, occ: 100, warn: 80, score: 70 };
    const xName = MARGIN;
    const xVal = xName + DR_COLS.name;
    const xOcc = xVal + DR_COLS.value;
    const xWarn = xOcc + DR_COLS.occ;
    const xScore = xWarn + DR_COLS.warn;
    const DR_HEADER_H = 20;
    const DR_ROW_MIN_H = 18;

    const ensureSpace = (needed: number) => {
      if (cursorY - needed < MARGIN + 24) {
        drawPageFooter(page);
        page = doc.addPage([PAGE_W, PAGE_H]);
        cursorY = drawPageHeader(page);
      }
    };

    const drawDrHeader = () => {
      const y = cursorY - DR_HEADER_H;
      const cells: Array<[string, number, number]> = [
        ['Deduction Name', xName, DR_COLS.name],
        ['Value', xVal, DR_COLS.value],
        ['# Occurrences', xOcc, DR_COLS.occ],
        ['# Warnings', xWarn, DR_COLS.warn],
        ['Score', xScore, DR_COLS.score],
      ];
      for (const [label, x, w] of cells) {
        drawCellBorder(page, x, y, w, DR_HEADER_H);
        drawTextCentered(page, label, x, y, w, DR_HEADER_H, bold, headerFontSize);
      }
      cursorY = y;
    };

    drawDrHeader();

    const report = data.deduction_report;
    for (const dr of report.rows) {
      const nameLines = wrapText(dr.name, font, cellFontSize, DR_COLS.name - 10);
      const rowH = Math.max(DR_ROW_MIN_H, nameLines.length * (cellFontSize + 1.5) + 6);
      ensureSpace(rowH + 60); // keep room for total + comments box on same page when possible
      const yBot = cursorY - rowH;
      drawCellBorder(page, xName, yBot, DR_COLS.name, rowH);
      drawTextLeft(page, nameLines, xName, yBot, rowH, font, cellFontSize);
      drawCellBorder(page, xVal, yBot, DR_COLS.value, rowH);
      drawTextCentered(page, fmt(dr.value, 2), xVal, yBot, DR_COLS.value, rowH, font, cellFontSize);
      drawCellBorder(page, xOcc, yBot, DR_COLS.occ, rowH);
      drawTextCentered(page, String(dr.occurrences), xOcc, yBot, DR_COLS.occ, rowH, font, cellFontSize);
      drawCellBorder(page, xWarn, yBot, DR_COLS.warn, rowH);
      drawTextCentered(page, String(dr.warnings), xWarn, yBot, DR_COLS.warn, rowH, font, cellFontSize);
      drawCellBorder(page, xScore, yBot, DR_COLS.score, rowH);
      drawTextCentered(page, fmt(dr.score, 2), xScore, yBot, DR_COLS.score, rowH, bold, cellFontSize);
      cursorY = yBot;
    }

    // Total row (only the Score cell is filled, matching the sample)
    ensureSpace(DR_ROW_MIN_H + 60);
    {
      const yBot = cursorY - DR_ROW_MIN_H;
      drawCellBorder(page, xScore, yBot, DR_COLS.score, DR_ROW_MIN_H, 1.25);
      drawTextCentered(page, fmt(report.total, 2), xScore, yBot, DR_COLS.score, DR_ROW_MIN_H, bold, headerFontSize);
      cursorY = yBot - sectionGap;
    }

    // Safety & Deduction Comments
    const labelSize = 11;
    const bodySize = 10;
    const boxPad = 8;
    const hasComment = data.safety_comments.trim().length > 0;
    const bodyFont = hasComment ? font : italic;
    const bodyColor = hasComment ? TEXT : MUTED;
    const text = hasComment ? data.safety_comments : 'No comments provided.';
    const richFonts = hasComment ? { font, bold, italic } : { font: italic, bold: italic, italic };
    const lineCount = drawRichText(page, text, 0, 0, CONTENT_W - boxPad * 2, bodySize, richFonts, bodyColor, true);
    // Ensure a minimum of 4 body lines of vertical space in the box.
    const minLines = Math.max(lineCount, 4);
    const textBlockH = minLines * (bodySize + 3);
    const innerH = textBlockH + boxPad * 2;
    const boxH = labelSize + 6 + innerH;

    ensureSpace(boxH);

    page.drawText('Safety & Deduction Comments', {
      x: MARGIN, y: cursorY - labelSize,
      size: labelSize, font: bold, color: TEXT,
    });
    const innerTop = cursorY - labelSize - 6;
    const innerBot = innerTop - innerH;
    page.drawRectangle({
      x: MARGIN, y: innerBot, width: CONTENT_W, height: innerH,
      borderColor: BORDER, borderWidth: 0.75,
    });
    drawRichText(page, text, MARGIN + boxPad, innerTop - boxPad - bodySize, CONTENT_W - boxPad * 2, bodySize, richFonts, bodyColor);
    cursorY = innerBot - 4;
  }

  drawPageFooter(page);
  return await doc.save();
}


export function downloadPdf(bytes: Uint8Array, filename: string) {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const blob = new Blob([ab], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}
