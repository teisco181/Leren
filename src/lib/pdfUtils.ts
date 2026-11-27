import * as pdfjsLib from 'pdfjs-dist';
// Configure PDF.js worker using Vite ?url asset import so it bundles cleanly offline/hermetically
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { sanitizeDocumentHtml } from './richDocUtils';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedPdfResult {
  text: string;
  html: string;
  pageCount: number;
  dataUrl: string;
}

interface PositionedToken {
  str: string;
  x: number;
  y: number;
  fontSize: number;
  width: number;
}

interface ReconstructedLine {
  y: number;
  text: string;
  fontSize: number;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function reconstructLinesFromTokens(tokens: PositionedToken[]): ReconstructedLine[] {
  if (tokens.length === 0) return [];

  // Sort top-to-bottom (higher Y first in PDF coordinates), then left-to-right
  const sorted = [...tokens].sort((a, b) => {
    if (Math.abs(b.y - a.y) > 3.2) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedToken[][] = [];
  for (const tok of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - tok.y) > Math.max(3.5, tok.fontSize * 0.42)) {
      rows.push([tok]);
    } else {
      lastRow.push(tok);
    }
  }

  const lines: ReconstructedLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    let lineText = '';
    let prevEndX = -1;
    let weightedFontSum = 0;
    let charWeight = 0;

    for (const item of row) {
      const s = item.str;
      if (!s) continue;
      if (prevEndX >= 0 && lineText.length > 0) {
        const gap = item.x - prevEndX;
        const needsSpace =
          gap > Math.max(1.5, item.fontSize * 0.16) &&
          !lineText.endsWith(' ') &&
          !s.startsWith(' ');
        if (needsSpace) {
          lineText += ' ';
        }
      }
      lineText += s;
      prevEndX = item.x + Math.max(item.width, s.length * item.fontSize * 0.45);
      const len = s.trim().length;
      if (len > 0) {
        weightedFontSum += item.fontSize * len;
        charWeight += len;
      }
    }

    const cleaned = lineText.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      lines.push({
        y: row[0].y,
        text: cleaned,
        fontSize: charWeight > 0 ? weightedFontSum / charWeight : 11,
      });
    }
  }

  return lines;
}

export async function extractPdfContent(file: File): Promise<ExtractedPdfResult> {
  const arrayBuffer = await file.arrayBuffer();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Kon PDF-bestand niet lezen.'));
    reader.readAsDataURL(file);
  });

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  const pageLines: ReconstructedLine[][] = [];
  const allFontSizes: number[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const tokens: PositionedToken[] = [];

    for (const rawItem of textContent.items) {
      if (!('str' in rawItem) || !rawItem.str) continue;
      const tr = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 11, 0, 0];
      const fontSize = Math.max(
        6,
        Math.min(72, Math.hypot(tr[2] || 0, tr[3] || 0) || rawItem.height || 11)
      );
      tokens.push({
        str: rawItem.str,
        x: Number(tr[4] || 0),
        y: Number(tr[5] || 0),
        fontSize,
        width: Number(rawItem.width || 0),
      });
    }

    const lines = reconstructLinesFromTokens(tokens);
    pageLines.push(lines);
    lines.forEach((l) => {
      if (l.text.length >= 4) allFontSizes.push(l.fontSize);
    });
  }

  // Median font size represents body text
  const sortedFonts = [...allFontSizes].sort((a, b) => a - b);
  const medianFont =
    sortedFonts.length > 0 ? sortedFonts[Math.floor(sortedFonts.length / 2)] : 11;

  const plainPages: string[] = [];
  const htmlBlocks: string[] = [];

  for (let pIdx = 0; pIdx < pageLines.length; pIdx++) {
    const lines = pageLines[pIdx];
    if (lines.length === 0) continue;

    plainPages.push(`--- Pagina ${pIdx + 1} ---\n${lines.map((l) => l.text).join('\n')}`);
    if (pIdx > 0) {
      htmlBlocks.push(`<hr class="doc-page-break" />`);
    }
    if (pdf.numPages > 1) {
      htmlBlocks.push(`<p style="color: #64748b; font-size: 0.8em;">Pagina ${pIdx + 1}</p>`);
    }

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const text = line.text;

      // Heading detection based on font size relative to body text
      const isShortHeadingCandidate = text.length <= 120 && !/[.,;]$/.test(text);
      if (line.fontSize >= medianFont * 1.42 && isShortHeadingCandidate) {
        htmlBlocks.push(`<h1>${escapeHtml(text)}</h1>`);
        i++;
        continue;
      }
      if (line.fontSize >= medianFont * 1.18 && isShortHeadingCandidate) {
        htmlBlocks.push(`<h2>${escapeHtml(text)}</h2>`);
        i++;
        continue;
      }

      // Bullet list detection
      if (/^[•●▪‣\-*–]\s+/.test(text)) {
        const items: string[] = [];
        while (i < lines.length && /^[•●▪‣\-*–]\s+/.test(lines[i].text)) {
          items.push(`<li>${escapeHtml(lines[i].text.replace(/^[•●▪‣\-*–]\s+/, ''))}</li>`);
          i++;
        }
        htmlBlocks.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Numbered list detection
      if (/^\d+[.)]\s+/.test(text)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].text)) {
          items.push(`<li>${escapeHtml(lines[i].text.replace(/^\d+[.)]\s+/, ''))}</li>`);
          i++;
        }
        htmlBlocks.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      // Group consecutive body lines into a clean paragraph until a larger vertical gap or heading/list
      const paraParts: string[] = [text];
      let prevLine = line;
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        const verticalGap = prevLine.y - nextLine.y;
        const avgFont = Math.max(8, (prevLine.fontSize + nextLine.fontSize) / 2);
        const isGapParagraphBreak = verticalGap > avgFont * 1.75;
        const isSpecialNext =
          /^[•●▪‣\-*–]\s+/.test(nextLine.text) ||
          /^\d+[.)]\s+/.test(nextLine.text) ||
          (nextLine.fontSize >= medianFont * 1.18 &&
            nextLine.text.length <= 120 &&
            !/[.,;]$/.test(nextLine.text));

        if (isGapParagraphBreak || isSpecialNext) {
          break;
        }
        paraParts.push(nextLine.text);
        prevLine = nextLine;
        i++;
      }

      // Rejoin hyphenated line breaks cleanly
      const joined = paraParts.reduce((acc, part) => {
        if (!acc) return part;
        if (acc.endsWith('-') && !acc.endsWith(' -')) {
          return acc.slice(0, -1) + part;
        }
        return `${acc} ${part}`;
      }, '');

      htmlBlocks.push(`<p>${escapeHtml(joined)}</p>`);
    }
  }

  const fullText = plainPages.join('\n\n').slice(0, 250000);
  const fullHtml = htmlBlocks.length > 0 ? sanitizeDocumentHtml(htmlBlocks.join('')).slice(0, 280000) : '';

  return {
    text:
      fullText ||
      '(Geen selecteerbare tekst gevonden in deze PDF; mogelijk is het een gescande afbeelding.)',
    html: fullHtml,
    pageCount: pdf.numPages,
    dataUrl,
  };
}
