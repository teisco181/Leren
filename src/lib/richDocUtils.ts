// Rich Google-Docs-style HTML utilities with strict DOMParser sanitization

const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'DIV',
  'SPAN',
  'H1',
  'H2',
  'H3',
  'H4',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'STRIKE',
  'DEL',
  'CODE',
  'PRE',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'LI',
  'A',
  'IMG',
  'HR',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'FONT',
  'INPUT',
  'LABEL',
]);

const SAFE_ALIGN_VALUES = new Set(['left', 'center', 'right', 'justify']);

function isSafeUrl(raw: string, allowDataImage: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed, 'https://example.invalid');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function sanitizeStyleAttr(styleStr: string): string {
  const safeParts: string[] = [];
  const rules = styleStr.split(';');
  for (const rule of rules) {
    const colonIdx = rule.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = rule.slice(0, colonIdx).trim().toLowerCase();
    const val = rule.slice(colonIdx + 1).trim();
    if (!val || /url\s*\(|expression\s*\(|javascript:|import/i.test(val)) continue;

    if (
      prop === 'color' ||
      prop === 'background-color' ||
      prop === 'text-align' ||
      prop === 'font-family' ||
      prop === 'font-size' ||
      prop === 'font-weight' ||
      prop === 'font-style' ||
      prop === 'text-decoration' ||
      prop === 'margin-left'
    ) {
      if (val.length <= 80 && !/[<>]/.test(val)) {
        safeParts.push(`${prop}: ${val}`);
      }
    }
  }
  return safeParts.join('; ');
}

export function sanitizeDocumentHtml(rawHtml: string): string {
  if (!rawHtml || !rawHtml.trim()) return '<p><br></p>';
  if (typeof DOMParser === 'undefined') {
    return rawHtml;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '<p><br></p>';

  const walk = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      const tag = child.tagName.toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'SVG') {
        child.remove();
        continue;
      }

      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown tags safely, keeping inner text/allowed children
        walk(child);
        const frag = doc.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
        continue;
      }

      // Filter attributes
      const attrs = Array.from(child.attributes);
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        const val = attr.value;

        if (name.startsWith('on')) {
          child.removeAttribute(attr.name);
          continue;
        }

        if (tag === 'A' && name === 'href') {
          if (!isSafeUrl(val, false)) {
            child.removeAttribute('href');
          } else {
            child.setAttribute('rel', 'noopener noreferrer');
            child.setAttribute('target', '_blank');
          }
          continue;
        }

        if (tag === 'IMG' && name === 'src') {
          if (!isSafeUrl(val, true)) {
            child.remove();
          }
          continue;
        }

        if (tag === 'IMG' && (name === 'alt' || name === 'width' || name === 'height')) {
          continue;
        }

        if (tag === 'INPUT') {
          if (name === 'type' && val.toLowerCase() === 'checkbox') continue;
          if (name === 'checked') continue;
          child.removeAttribute(attr.name);
          continue;
        }

        if (name === 'style') {
          const cleanStyle = sanitizeStyleAttr(val);
          if (cleanStyle) child.setAttribute('style', cleanStyle);
          else child.removeAttribute('style');
          continue;
        }

        if (name === 'align' && SAFE_ALIGN_VALUES.has(val.toLowerCase())) {
          continue;
        }

        if (name === 'color' && tag === 'FONT' && /^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]+$/.test(val)) {
          continue;
        }

        if (name === 'size' && tag === 'FONT' && /^[1-7]$/.test(val)) {
          continue;
        }

        if (name === 'face' && tag === 'FONT' && /^[a-zA-Z0-9,\s\-']{1,60}$/.test(val)) {
          continue;
        }

        if (name === 'class' && /^(doc-checklist|doc-page-break|doc-quote|doc-code)$/.test(val.trim())) {
          continue;
        }

        if (name === 'data-doc-checked' && (val === 'true' || val === 'false')) {
          continue;
        }

        if ((tag === 'TD' || tag === 'TH') && (name === 'colspan' || name === 'rowspan')) {
          continue;
        }

        if (name === 'target' && tag === 'A') continue;
        if (name === 'rel' && tag === 'A') continue;

        child.removeAttribute(attr.name);
      }

      if (tag === 'INPUT' && child.getAttribute('type') !== 'checkbox') {
        child.remove();
        continue;
      }

      walk(child);
    }
  };

  walk(root);
  const cleaned = root.innerHTML.trim();
  return cleaned || '<p><br></p>';
}

export function isHtmlDocument(content: string): boolean {
  if (!content) return false;
  return /<(p|h[1-4]|div|ul|ol|li|table|blockquote|strong|em|u|br|hr)\b[^>]*>/i.test(content);
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMarkdownToHtml(line: string): string {
  let out = escapeHtmlText(line);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

export function markdownOrTextToHtml(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '<p><br></p>';

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Page break markers from PDF / DOCX / PPTX extraction
    const pageMatch = line.match(/^---\s*(Pagina\s+\d+|Dia\s+\d+|Sectie\s+\d+)\s*---$/i);
    if (pageMatch) {
      blocks.push(`<hr class="doc-page-break" />`);
      blocks.push(`<h3>${escapeHtmlText(pageMatch[1])}</h3>`);
      i++;
      continue;
    }

    if (line === '---' || line === '***') {
      blocks.push('<hr />');
      i++;
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push(`<h3>${inlineMarkdownToHtml(line.slice(4))}</h3>`);
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(`<h2>${inlineMarkdownToHtml(line.slice(3))}</h2>`);
      i++;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push(`<h1>${inlineMarkdownToHtml(line.slice(2))}</h1>`);
      i++;
      continue;
    }

    if (line.startsWith('> ')) {
      blocks.push(`<blockquote>${inlineMarkdownToHtml(line.slice(2))}</blockquote>`);
      i++;
      continue;
    }

    // Unordered list
    if (/^[-*•–]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•–]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineMarkdownToHtml(lines[i].trim().replace(/^[-*•–]\s+/, ''))}</li>`);
        i++;
      }
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineMarkdownToHtml(lines[i].trim().replace(/^\d+[.)]\s+/, ''))}</li>`);
        i++;
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (join consecutive non-special lines)
    const paraLines: string[] = [inlineMarkdownToHtml(line)];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3}\s|>\s|[-*•–]\s|\d+[.)]\s|---)/.test(lines[i].trim())
    ) {
      paraLines.push(inlineMarkdownToHtml(lines[i].trim()));
      i++;
    }
    blocks.push(`<p>${paraLines.join('<br />')}</p>`);
  }

  return sanitizeDocumentHtml(blocks.join(''));
}

export function ensureDocumentHtml(content: string): string {
  if (!content || !content.trim()) return '<p><br></p>';
  if (isHtmlDocument(content)) {
    return sanitizeDocumentHtml(content);
  }
  return markdownOrTextToHtml(content);
}

export function htmlToPlainText(content: string): string {
  if (!content) return '';
  if (!isHtmlDocument(content)) {
    return content.replace(/\u00A0/g, ' ').replace(/\r\n/g, '\n').trim();
  }
  if (typeof DOMParser === 'undefined') {
    return content
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<\/(td|th)>\s*<(td|th)\b[^>]*>/gi, '\t')
      .replace(/<[^>]+>/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/[ \f\v]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${content}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'LI', 'BLOCKQUOTE', 'PRE', 'TR', 'HR']);
  const chunks: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      chunks.push(node.textContent || '');
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE') return;
    if (tag === 'BR') {
      chunks.push('\n');
      return;
    }
    if (tag === 'HR') {
      chunks.push('\n---\n');
      return;
    }
    const isBlock = blockTags.has(tag);
    if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
      chunks.push('\n');
    }
    if (tag === 'LI') {
      chunks.push('• ');
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
    if ((tag === 'TD' || tag === 'TH') && el.nextElementSibling) {
      chunks.push('\t');
    }
    if (isBlock) {
      chunks.push('\n');
    }
  };

  walk(root);
  return chunks
    .join('')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface DocumentOutlineItem {
  index: number;
  level: number;
  text: string;
}

export function extractDocumentOutline(html: string): DocumentOutlineItem[] {
  if (!html || typeof DOMParser === 'undefined') return [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const headings = Array.from(doc.querySelectorAll('h1, h2, h3'));
  return headings
    .map((h, index) => ({
      index,
      level: Number(h.tagName.slice(1)) || 1,
      text: (h.textContent || '').trim(),
    }))
    .filter((item) => item.text.length > 0);
}

export function getDocumentStats(content: string): {
  words: number;
  chars: number;
  readMinutes: number;
} {
  const plain = htmlToPlainText(content);
  const chars = plain.length;
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  const readMinutes = Math.max(1, Math.ceil(words / 200));
  return { words, chars, readMinutes };
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(raw: string): string {
  return (raw || 'document')
    .replace(/[^a-zA-Z0-9_\- ]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'document';
}

export function exportDocumentAsWord(title: string, subject: string, rawHtml: string) {
  const cleanHtml = ensureDocumentHtml(rawHtml);
  const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escapeHtmlText(title)}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #111827; margin: 2.5cm; }
  h1 { font-size: 20pt; margin-bottom: 8pt; }
  h2 { font-size: 15pt; margin-top: 14pt; margin-bottom: 6pt; }
  h3 { font-size: 12pt; margin-top: 10pt; margin-bottom: 4pt; color: #4338ca; }
  table { border-collapse: collapse; width: 100%; margin: 10pt 0; }
  td, th { border: 1px solid #cbd5e1; padding: 6pt 8pt; }
  blockquote { border-left: 3pt solid #6366f1; padding-left: 10pt; color: #475569; margin: 8pt 0; }
</style>
</head>
<body>
  <p style="color:#64748b;font-size:9pt;margin-bottom:4pt;">${escapeHtmlText(subject || 'StudyFlow Document')}</p>
  <h1>${escapeHtmlText(title || 'Document')}</h1>
  ${cleanHtml}
</body>
</html>`;
  const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword' });
  triggerFileDownload(blob, `${safeFilename(title)}.doc`);
}

export function exportDocumentAsHtml(title: string, subject: string, rawHtml: string) {
  const cleanHtml = ensureDocumentHtml(rawHtml);
  const docHtml = `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8" />
<title>${escapeHtmlText(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 780px; margin: 40px auto; padding: 0 24px; line-height: 1.65; color: #0f172a; }
  h1 { font-size: 2rem; margin-bottom: 0.5rem; }
  h2 { font-size: 1.4rem; margin-top: 1.5rem; }
  h3 { font-size: 1.1rem; margin-top: 1.2rem; color: #4338ca; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  td, th { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  blockquote { border-left: 3px solid #6366f1; padding-left: 12px; color: #475569; }
</style>
</head>
<body>
  <p style="color:#64748b;font-size:0.85rem;">${escapeHtmlText(subject || 'StudyFlow')}</p>
  <h1>${escapeHtmlText(title || 'Document')}</h1>
  ${cleanHtml}
</body>
</html>`;
  const blob = new Blob([docHtml], { type: 'text/html;charset=utf-8' });
  triggerFileDownload(blob, `${safeFilename(title)}.html`);
}

export function exportDocumentAsTxt(title: string, rawHtml: string) {
  const plain = htmlToPlainText(rawHtml);
  const blob = new Blob([`${title}\n${'='.repeat(Math.max(4, title.length))}\n\n${plain}`], {
    type: 'text/plain;charset=utf-8',
  });
  triggerFileDownload(blob, `${safeFilename(title)}.txt`);
}
