import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Maximize2,
  Minimize2,
  Minus,
  Palette,
  Printer,
  Quote,
  Redo2,
  RemoveFormatting,
  Search,
  Strikethrough,
  Table as TableIcon,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { Folder } from '../types';
import {
  ensureDocumentHtml,
  exportDocumentAsHtml,
  exportDocumentAsTxt,
  exportDocumentAsWord,
  extractDocumentOutline,
  getDocumentStats,
  sanitizeDocumentHtml,
} from '../lib/richDocUtils';

interface RichDocumentEditorProps {
  docId: string;
  title: string;
  subject: string;
  content: string;
  folderId: string;
  folders: Folder[];
  driveUrl?: string;
  badgeLabel: string;
  saveStatus: 'idle' | 'saving' | 'saved';
  hasOriginalPdf?: boolean;
  onShowOriginalPdf?: () => void;
  onChangeTitle: (next: string) => void;
  onChangeSubject: (next: string) => void;
  onChangeContent: (nextHtml: string) => void;
  onChangeFolder: (nextFolderId: string) => void;
  onStartTest?: () => void;
  onClose: () => void;
}

const TEXT_COLORS = [
  { label: 'Standaard', value: 'inherit', swatch: '#0f172a' },
  { label: 'Donkergrijs', value: '#475569', swatch: '#475569' },
  { label: 'Indigo', value: '#4338ca', swatch: '#4338ca' },
  { label: 'Blauw', value: '#0284c7', swatch: '#0284c7' },
  { label: 'Groen', value: '#059669', swatch: '#059669' },
  { label: 'Oranje', value: '#d97706', swatch: '#d97706' },
  { label: 'Rood', value: '#dc2626', swatch: '#dc2626' },
  { label: 'Paars', value: '#7c3aed', swatch: '#7c3aed' },
];

const HIGHLIGHT_COLORS = [
  { label: 'Geen markering', value: 'transparent', swatch: '#ffffff' },
  { label: 'Geel', value: '#fef08a', swatch: '#fef08a' },
  { label: 'Groen', value: '#bbf7d0', swatch: '#bbf7d0' },
  { label: 'Blauw', value: '#bae6fd', swatch: '#bae6fd' },
  { label: 'Roze', value: '#fbcfe8', swatch: '#fbcfe8' },
  { label: 'Oranje', value: '#fed7aa', swatch: '#fed7aa' },
];

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const RichDocumentEditor: React.FC<RichDocumentEditorProps> = ({
  docId,
  title,
  subject,
  content,
  folderId,
  folders,
  driveUrl,
  badgeLabel,
  saveStatus,
  hasOriginalPdf = false,
  onShowOriginalPdf,
  onChangeTitle,
  onChangeSubject,
  onChangeContent,
  onChangeFolder,
  onStartTest,
  onClose,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lastLoadedDocIdRef = useRef<string | null>(null);
  const lastInternalHtmlRef = useRef<string>('');
  const savedRangeRef = useRef<Range | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showOutline, setShowOutline] = useState(false);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findNotice, setFindNotice] = useState<string | null>(null);

  const [openPopover, setOpenPopover] = useState<
    'none' | 'textColor' | 'highlight' | 'table' | 'link' | 'image' | 'export'
  >('none');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [fontFamily, setFontFamily] = useState<'sans' | 'serif' | 'mono'>('sans');
  const [blockFormat, setBlockFormat] = useState('P');

  const normalizedHtml = useMemo(() => ensureDocumentHtml(content), [content]);
  const outline = useMemo(() => extractDocumentOutline(normalizedHtml), [normalizedHtml]);
  const stats = useMemo(() => getDocumentStats(normalizedHtml), [normalizedHtml]);

  // Load sanitized HTML into contentEditable when switching documents or external updates
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const isNewDoc = lastLoadedDocIdRef.current !== docId;
    if (isNewDoc || normalizedHtml !== lastInternalHtmlRef.current) {
      el.innerHTML = normalizedHtml;
      lastLoadedDocIdRef.current = docId;
      lastInternalHtmlRef.current = normalizedHtml;
    }
  }, [docId, normalizedHtml]);

  // Escape closes fullscreen or popover
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openPopover !== 'none') {
          setOpenPopover('none');
        } else if (isFullscreen) {
          setIsFullscreen(false);
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (editorRef.current?.contains(document.activeElement) || isFullscreen) {
          e.preventDefault();
          setShowFindReplace(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen, openPopover]);

  const captureSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current && editorRef.current.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const syncFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    // Sync checkbox states into DOM attributes so innerHTML persists checked status
    el.querySelectorAll('input[type="checkbox"]').forEach((box) => {
      const input = box as HTMLInputElement;
      if (input.checked) input.setAttribute('checked', 'checked');
      else input.removeAttribute('checked');
    });
    const clean = sanitizeDocumentHtml(el.innerHTML);
    lastInternalHtmlRef.current = clean;
    onChangeContent(clean);
  }, [onChangeContent]);

  const execCommand = (command: string, value?: string) => {
    restoreSelection();
    document.execCommand(command, false, value);
    captureSelection();
    syncFromDom();
  };

  const applyBlockStyle = (tag: string) => {
    setBlockFormat(tag);
    restoreSelection();
    document.execCommand('formatBlock', false, tag === 'P' ? '<p>' : `<${tag.toLowerCase()}>`);
    captureSelection();
    syncFromDom();
  };

  const insertHtmlAtCursor = (snippetHtml: string) => {
    restoreSelection();
    document.execCommand('insertHTML', false, snippetHtml);
    captureSelection();
    syncFromDom();
  };

  const handleInsertTable = (rows: number, cols: number) => {
    const rCount = Math.max(1, Math.min(10, rows));
    const cCount = Math.max(1, Math.min(8, cols));
    let html = '<table><thead><tr>';
    for (let c = 0; c < cCount; c++) {
      html += `<th>Kolom ${c + 1}</th>`;
    }
    html += '</tr></thead><tbody>';
    for (let r = 1; r < rCount; r++) {
      html += '<tr>';
      for (let c = 0; c < cCount; c++) {
        html += '<td><br /></td>';
      }
      html += '</tr>';
    }
    html += '</tbody></table><p><br /></p>';
    insertHtmlAtCursor(html);
    setOpenPopover('none');
  };

  const handleInsertChecklist = () => {
    insertHtmlAtCursor(
      '<div class="doc-checklist"><label><input type="checkbox" /> <span>Taak of leerpunt</span></label></div><p><br /></p>'
    );
  };

  const handleInsertLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    const label = escapeHtmlAttr(linkText.trim() || trimmed);
    const safeHref = escapeHtmlAttr(trimmed);
    insertHtmlAtCursor(
      `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a> `
    );
    setLinkUrl('https://');
    setLinkText('');
    setOpenPopover('none');
  };

  const handleInsertImageUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = imageUrl.trim();
    if (!/^https?:\/\//i.test(trimmed)) return;
    insertHtmlAtCursor(
      `<p><img src="${escapeHtmlAttr(trimmed)}" alt="Afbeelding" /></p><p><br /></p>`
    );
    setImageUrl('');
    setOpenPopover('none');
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        insertHtmlAtCursor(`<p><img src="${dataUrl}" alt="${escapeHtmlAttr(file.name)}" /></p><p><br /></p>`);
        setOpenPopover('none');
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const handleReplaceAll = (e: React.FormEvent) => {
    e.preventDefault();
    const el = editorRef.current;
    if (!el || !findQuery) return;
    let count = 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let current: Node | null;
    while ((current = walker.nextNode())) {
      if (current.nodeType === Node.TEXT_NODE) nodes.push(current as Text);
    }
    for (const textNode of nodes) {
      const val = textNode.nodeValue || '';
      if (val.includes(findQuery)) {
        const parts = val.split(findQuery);
        count += parts.length - 1;
        textNode.nodeValue = parts.join(replaceQuery);
      }
    }
    if (count > 0) {
      syncFromDom();
      setFindNotice(`${count} keer vervangen.`);
    } else {
      setFindNotice('Geen overeenkomsten gevonden.');
    }
  };

  const scrollToHeading = (headingIndex: number) => {
    const el = editorRef.current;
    if (!el) return;
    const headings = Array.from(el.querySelectorAll('h1, h2, h3'));
    const target = headings[headingIndex];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const fontClass =
    fontFamily === 'serif'
      ? 'font-serif'
      : fontFamily === 'mono'
        ? 'font-mono'
        : 'font-sans';

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-slate-100 dark:bg-[#0B0F17]'
          : 'flex flex-col rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs'
      }
    >
      {/* Top Google Docs-style Header */}
      <div className="px-4 py-3 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <FileText className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="text"
                value={title}
                onChange={(e) => onChangeTitle(e.target.value)}
                placeholder="Naamloos document"
                className="text-base font-bold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 rounded px-1 -ml-1 min-w-[160px] flex-1 max-w-md"
              />
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                {badgeLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <label className="inline-flex items-center gap-1">
                <span>Vak:</span>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => onChangeSubject(e.target.value)}
                  placeholder="Algemeen"
                  className="w-24 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none text-slate-700 dark:text-slate-300 font-medium"
                />
              </label>
              <span className="tabular-nums">
                {stats.words} woorden · {stats.chars} tekens · ~{stats.readMinutes} min leestijd
              </span>
              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                {saveStatus === 'saving' && 'Opslaan...'}
                {saveStatus === 'saved' && (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Opgeslagen
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Top Actions */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {hasOriginalPdf && onShowOriginalPdf && (
            <button
              type="button"
              onClick={onShowOriginalPdf}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Originele PDF
            </button>
          )}

          {onStartTest && (
            <button
              type="button"
              onClick={onStartTest}
              className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Maak toets hiervan</span>
            </button>
          )}

          {driveUrl && (
            <a
              href={driveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Bron</span>
            </a>
          )}

          <select
            value={folderId}
            onChange={(e) => onChangeFolder(e.target.value)}
            title="Verplaats naar map"
            className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 max-w-[125px]"
          >
            <option value="">Hoofdmap</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((p) => (p === 'export' ? 'none' : 'export'))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              title="Document exporteren"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exporteren</span>
            </button>

            {openPopover === 'export' && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-40 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsWord(title, subject, lastInternalHtmlRef.current || normalizedHtml);
                    setOpenPopover('none');
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 font-medium"
                >
                  Word-document (.doc)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsHtml(title, subject, lastInternalHtmlRef.current || normalizedHtml);
                    setOpenPopover('none');
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 font-medium"
                >
                  Webpagina (.html)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportDocumentAsTxt(title, lastInternalHtmlRef.current || normalizedHtml);
                    setOpenPopover('none');
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 font-medium"
                >
                  Platte tekst (.txt)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover('none');
                    handlePrint();
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 font-medium flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 mt-1 pt-2"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Afdrukken / PDF</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            title={isFullscreen ? 'Volledig scherm sluiten' : 'Volledig scherm'}
            aria-label={isFullscreen ? 'Volledig scherm sluiten' : 'Volledig scherm'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsFullscreen(false);
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Document sluiten"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Google Docs Formatting Toolbar */}
      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1 shrink-0 relative">
        {/* Undo / Redo */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('undo')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Ongedaan maken (Ctrl+Z)"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('redo')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Opnieuw uitvoeren (Ctrl+Y)"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Block Styles */}
        <select
          value={blockFormat}
          onChange={(e) => applyBlockStyle(e.target.value)}
          className="px-2 py-1 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          title="Tekststijl"
        >
          <option value="P">Normale tekst</option>
          <option value="H1">Kop 1 (Titel)</option>
          <option value="H2">Kop 2</option>
          <option value="H3">Kop 3</option>
          <option value="BLOCKQUOTE">Citaat</option>
        </select>

        {/* Font Family */}
        <select
          value={fontFamily}
          onChange={(e) => setFontFamily(e.target.value as 'sans' | 'serif' | 'mono')}
          className="px-2 py-1 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          title="Lettertype"
        >
          <option value="sans">Sans-serif</option>
          <option value="serif">Serif (Boek)</option>
          <option value="mono">Monospace</option>
        </select>

        {/* Font Size */}
        <select
          defaultValue="3"
          onChange={(e) => execCommand('fontSize', e.target.value)}
          className="px-2 py-1 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          title="Tekengrootte"
        >
          <option value="2">Klein</option>
          <option value="3">Normaal</option>
          <option value="4">Middel</option>
          <option value="5">Groot</option>
          <option value="6">Extra groot</option>
        </select>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Inline formatting */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('bold')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Vet (Ctrl+B)"
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('italic')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Cursief (Ctrl+I)"
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('underline')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Onderstrepen (Ctrl+U)"
        >
          <Underline className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('strikeThrough')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Doorhalen"
        >
          <Strikethrough className="w-4 h-4" />
        </button>

        {/* Text Color */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              captureSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'textColor' ? 'none' : 'textColor'))}
            className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            title="Tekstkleur"
          >
            <Palette className="w-4 h-4" />
          </button>
          {openPopover === 'textColor' && (
            <div className="absolute left-0 mt-1.5 p-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-40 grid grid-cols-4 gap-1.5 w-36">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (c.value === 'inherit') execCommand('removeFormat');
                    else execCommand('foreColor', c.value);
                    setOpenPopover('none');
                  }}
                  title={c.label}
                  className="w-6 h-6 rounded-full border border-slate-200 dark:border-slate-700 hover:scale-110 transition-transform"
                  style={{ backgroundColor: c.swatch }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Highlight Color */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              captureSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'highlight' ? 'none' : 'highlight'))}
            className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            title="Markeren"
          >
            <Highlighter className="w-4 h-4" />
          </button>
          {openPopover === 'highlight' && (
            <div className="absolute left-0 mt-1.5 p-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-40 grid grid-cols-3 gap-1.5 w-28">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    execCommand('hiliteColor', c.value);
                    setOpenPopover('none');
                  }}
                  title={c.label}
                  className="w-6 h-6 rounded-md border border-slate-300 dark:border-slate-600 hover:scale-110 transition-transform"
                  style={{ backgroundColor: c.swatch }}
                />
              ))}
            </div>
          )}
        </div>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Alignment */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('justifyLeft')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Links uitlijnen"
        >
          <AlignLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('justifyCenter')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Centreren"
        >
          <AlignCenter className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('justifyRight')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Rechts uitlijnen"
        >
          <AlignRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('justifyFull')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Uitvullen"
        >
          <AlignJustify className="w-4 h-4" />
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Lists & Indentation */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('insertUnorderedList')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Opsommingslijst"
        >
          <List className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('insertOrderedList')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Genummerde lijst"
        >
          <ListOrdered className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            captureSelection();
          }}
          onClick={handleInsertChecklist}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Checklist invoegen"
        >
          <CheckSquare className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('outdent')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Inspringing verkleinen"
        >
          <IndentDecrease className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('indent')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Inspringing vergroten"
        >
          <IndentIncrease className="w-4 h-4" />
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Insert Link */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              captureSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'link' ? 'none' : 'link'))}
            className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            title="Link invoegen"
          >
            <Link2 className="w-4 h-4" />
          </button>
          {openPopover === 'link' && (
            <form
              onSubmit={handleInsertLink}
              className="absolute left-0 mt-1.5 p-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-40 w-64 space-y-2 text-xs"
            >
              <p className="font-bold text-slate-800 dark:text-slate-200">Link invoegen</p>
              <input
                type="url"
                required
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="Weergavetekst (optioneel)"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setOpenPopover('none')}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 rounded-md bg-indigo-600 text-white font-semibold"
                >
                  Invoegen
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Insert Image */}
        <div className="relative">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              captureSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'image' ? 'none' : 'image'))}
            className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            title="Afbeelding invoegen"
          >
            <ImageIcon className="w-4 h-4" />
          </button>
          {openPopover === 'image' && (
            <div className="absolute left-0 mt-1.5 p-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-40 w-64 space-y-2.5 text-xs">
              <p className="font-bold text-slate-800 dark:text-slate-200">Afbeelding invoegen</p>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="w-full py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
              >
                Kies vanaf apparaat
              </button>
              <form onSubmit={handleInsertImageUrl} className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Of plak afbeelding-URL (https://...)"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="submit"
                  disabled={!imageUrl.trim()}
                  className="w-full py-1 rounded-md border border-slate-200 dark:border-slate-700 font-medium disabled:opacity-50"
                >
                  URL invoegen
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Insert Table */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              captureSelection();
            }}
            onClick={() => setOpenPopover((p) => (p === 'table' ? 'none' : 'table'))}
            className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            title="Tabel invoegen"
          >
            <TableIcon className="w-4 h-4" />
          </button>
          {openPopover === 'table' && (
            <div className="absolute right-0 sm:left-0 mt-1.5 p-3 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl z-40 w-56 space-y-2.5 text-xs">
              <p className="font-bold text-slate-800 dark:text-slate-200">Tabel invoegen</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500">Rijen</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={tableRows}
                    onChange={(e) => setTableRows(Number(e.target.value) || 2)}
                    className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500">Kolommen</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={tableCols}
                    onChange={(e) => setTableCols(Number(e.target.value) || 2)}
                    className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => handleInsertTable(tableRows, tableCols)}
                className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
              >
                Tabel ({tableRows}×{tableCols}) invoegen
              </button>
            </div>
          )}
        </div>

        {/* Quote, Divider, Clear Formatting */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => applyBlockStyle('BLOCKQUOTE')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Citaatblok"
        >
          <Quote className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            captureSelection();
          }}
          onClick={() => insertHtmlAtCursor('<hr /><p><br /></p>')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Horizontale lijn / scheiding"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('removeFormat')}
          className="p-1.5 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Opmaak wissen"
        >
          <RemoveFormatting className="w-4 h-4" />
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

        {/* Outline & Find/Replace */}
        <button
          type="button"
          onClick={() => setShowOutline((o) => !o)}
          className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 ${
            showOutline
              ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
              : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
          title="Documentoverzicht (koppen)"
        >
          <ListTree className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Overzicht</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setFindNotice(null);
            setShowFindReplace((s) => !s);
          }}
          className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 ${
            showFindReplace
              ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
              : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
          title="Zoeken en vervangen (Ctrl+F)"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Zoeken</span>
        </button>
      </div>

      {/* Find & Replace Bar */}
      {showFindReplace && (
        <form
          onSubmit={handleReplaceAll}
          className="px-4 py-2 bg-amber-50/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs shrink-0"
        >
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Zoek tekst..."
            className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 w-40"
          />
          <input
            type="text"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder="Vervang door..."
            className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 w-40"
          />
          <button
            type="submit"
            disabled={!findQuery}
            className="px-3 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold"
          >
            Alles vervangen
          </button>
          {findNotice && (
            <span className="text-slate-600 dark:text-slate-300 font-medium">{findNotice}</span>
          )}
          <button
            type="button"
            onClick={() => setShowFindReplace(false)}
            className="ml-auto p-1 text-slate-400 hover:text-slate-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      {/* Workspace Body: Optional Document Outline + Centered Page Sheet */}
      <div className="flex-1 min-h-0 flex bg-slate-100/90 dark:bg-[#0B0F17] overflow-hidden">
        {showOutline && (
          <aside className="w-56 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#111827]/80 p-3 overflow-y-auto space-y-2 hidden sm:block">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
              Overzicht
            </p>
            {outline.length === 0 ? (
              <p className="text-xs text-slate-400 px-1">
                Voeg een Kop 1, Kop 2 of Kop 3 toe om hier een inhoudsopgave te zien.
              </p>
            ) : (
              <nav className="space-y-0.5">
                {outline.map((h) => (
                  <button
                    key={h.index}
                    type="button"
                    onClick={() => scrollToHeading(h.index)}
                    style={{ paddingLeft: `${(h.level - 1) * 10 + 8}px` }}
                    className="w-full text-left py-1.5 pr-2 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-700 dark:hover:text-indigo-300 truncate block"
                  >
                    {h.text}
                  </button>
                ))}
              </nav>
            )}
          </aside>
        )}

        <div className="flex-1 overflow-y-auto p-3 sm:p-6">
          <div className="max-w-[820px] mx-auto bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-sm min-h-[520px] px-6 sm:px-14 py-8 sm:py-11">
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={syncFromDom}
              onBlur={captureSelection}
              onKeyUp={captureSelection}
              onMouseUp={captureSelection}
              onClick={(e) => {
                const target = e.target as HTMLElement;
                if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
                  window.setTimeout(syncFromDom, 0);
                }
              }}
              aria-label="Documentinhoud bewerken"
              className={`studyflow-doc-editor ${fontClass} outline-none text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 min-h-[440px]`}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
