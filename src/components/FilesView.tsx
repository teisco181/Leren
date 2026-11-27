import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  Globe,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { Folder, StudyFlowStofPayload, StudyItem, Summary } from '../types';
import { apiPost } from '../lib/apiClient';
import { buildStofFromStudyItem } from '../lib/formulierPro';
import {
  createFolder,
  createStudyItem,
  deleteFolder,
  deleteStudyItem,
  updateFolder,
  updateStudyItem,
} from '../lib/studyStore';
import { extractStudyDocument } from '../lib/docParser';
import { cachePdfLocally, getCachedPdfLocally } from '../lib/localPdfCache';
import { ensureDocumentHtml, htmlToPlainText } from '../lib/richDocUtils';
import { ConfirmModal } from './ConfirmModal';
import { RichDocumentEditor } from './RichDocumentEditor';
import { SummariesView } from './SummariesView';
import { ListSkeleton } from './Skeletons';

interface FilesViewProps {
  userId: string;
  folders: Folder[];
  items: StudyItem[];
  summaries: Summary[];
  loading: boolean;
  aiEnabled?: boolean;
  initialViewTab?: { tab: 'docs' | 'summaries'; nonce: number } | null;
  onClearInitialViewTab?: () => void;
  onStartTest?: (stof: StudyFlowStofPayload) => void;
  onStartLearnRunners?: (summaryId: string) => void;
}

const FOLDER_COLORS = [
  '#4F46E5',
  '#0284C7',
  '#059669',
  '#D97706',
  '#DC2626',
  '#7C3AED',
];

type SortField = 'name' | 'date' | 'type';

export const FilesView: React.FC<FilesViewProps> = ({
  userId,
  folders,
  items,
  summaries,
  loading,
  aiEnabled = false,
  initialViewTab,
  onClearInitialViewTab,
  onStartTest,
  onStartLearnRunners,
}) => {
  const [activeViewTab, setActiveViewTab] = useState<'docs' | 'summaries'>('docs');
  const [currentFolderId, setCurrentFolderId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('date');

  // Folder Modal (Create / Rename)
  const [folderModalMode, setFolderModalMode] = useState<'create' | 'rename' | null>(null);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [folderName, setFolderName] = useState('');
  const [folderSubject, setFolderSubject] = useState('');
  const [folderColor, setFolderColor] = useState(FOLDER_COLORS[0]);
  const [folderBusy, setFolderBusy] = useState(false);

  // Item Editor state (Google Docs-style editor for notes AND converted PDF/DOCX/PPTX/TXT)
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editContent, setEditContent] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [pdfTab, setPdfTab] = useState<'editor' | 'viewer'>('editor');
  const [localPdfUrl, setLocalPdfUrl] = useState<string | null>(null);

  // Upload status & errors
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  // URL / YouTube Link Import Modal
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importTitleOverride, setImportTitleOverride] = useState('');
  const [importSubjectOverride, setImportSubjectOverride] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);
  const [importModalError, setImportModalError] = useState<string | null>(null);

  // Delete confirmation
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'folder'; id: string; name: string } | { kind: 'item'; id: string; name: string } | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedSnapshotRef = useRef<{
    id: string;
    title: string;
    subject: string;
    content: string;
  } | null>(null);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) || null,
    [items, selectedItemId]
  );

  // Sync sub-tab when launched from another view (Dashboard / Games)
  useEffect(() => {
    if (!initialViewTab) return;
    setActiveViewTab(initialViewTab.tab);
    onClearInitialViewTab?.();
  }, [initialViewTab, onClearInitialViewTab]);

  // Sync editor state when selecting an item (auto-converts PDF/markdown/plain text to editable HTML)
  useEffect(() => {
    if (!selectedItem) {
      lastSavedSnapshotRef.current = null;
      return;
    }
    const initialHtml = ensureDocumentHtml(selectedItem.content);
    lastSavedSnapshotRef.current = {
      id: selectedItem.id,
      title: selectedItem.title,
      subject: selectedItem.subject,
      content: initialHtml,
    };
    setEditTitle(selectedItem.title);
    setEditSubject(selectedItem.subject);
    setEditContent(initialHtml);
    setSaveStatus('idle');
    setPdfTab('editor');

    if (selectedItem.type === 'pdf') {
      if (selectedItem.fileDataUrl) {
        setLocalPdfUrl(selectedItem.fileDataUrl);
      } else {
        getCachedPdfLocally(selectedItem.id).then((cached) => {
          setLocalPdfUrl(cached);
        });
      }
    } else {
      setLocalPdfUrl(null);
    }
  }, [selectedItem?.id]);

  // Auto-save document changes for all editable documents (notes, converted PDFs, DOCX, PPTX, TXT)
  useEffect(() => {
    if (!selectedItem) return;
    const snap = lastSavedSnapshotRef.current;
    if (!snap || snap.id !== selectedItem.id) return;
    if (
      editTitle === snap.title &&
      editSubject === snap.subject &&
      editContent === snap.content
    ) {
      return;
    }

    setSaveStatus('saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    const itemId = selectedItem.id;
    const nextTitle = editTitle || 'Naamloos document';
    const nextSubject = editSubject;
    const nextContent = editContent;

    saveTimerRef.current = window.setTimeout(async () => {
      try {
        await updateStudyItem(userId, itemId, {
          title: nextTitle,
          subject: nextSubject,
          content: nextContent,
        });
        lastSavedSnapshotRef.current = {
          id: itemId,
          title: nextTitle,
          subject: nextSubject,
          content: nextContent,
        };
        setSaveStatus('saved');
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Kon document niet opslaan.');
        setSaveStatus('idle');
      }
    }, 750);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [editTitle, editSubject, editContent, selectedItem, userId]);

  // Breadcrumbs for currentFolderId
  const breadcrumbs = useMemo(() => {
    const chain: Folder[] = [];
    let cursor = currentFolderId;
    const guard = new Set<string>();
    while (cursor && !guard.has(cursor)) {
      guard.add(cursor);
      const found = folders.find((f) => f.id === cursor);
      if (!found) break;
      chain.unshift(found);
      cursor = found.parentId;
    }
    return chain;
  }, [folders, currentFolderId]);

  const currentFolder = useMemo(
    () => folders.find((f) => f.id === currentFolderId) || null,
    [folders, currentFolderId]
  );

  const visibleFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = folders.filter((f) => {
      if (q) return f.name.toLowerCase().includes(q) || f.subject.toLowerCase().includes(q);
      return (f.parentId || '') === currentFolderId;
    });
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'nl'));
  }, [folders, currentFolderId, searchQuery]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q) ||
          htmlToPlainText(item.content || '').toLowerCase().includes(q)
        );
      }
      return (item.folderId || '') === currentFolderId;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.title.localeCompare(b.title, 'nl');
      if (sortBy === 'type') return a.type.localeCompare(b.type);
      const aSec = (a.updatedAt as { seconds?: number })?.seconds || 0;
      const bSec = (b.updatedAt as { seconds?: number })?.seconds || 0;
      return bSec - aSec;
    });
  }, [items, currentFolderId, searchQuery, sortBy]);

  const handleSaveFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    setFolderBusy(true);
    setActionError(null);
    try {
      if (folderModalMode === 'create') {
        await createFolder(userId, {
          name: folderName,
          parentId: currentFolderId,
          subject: folderSubject || currentFolder?.subject || '',
          color: folderColor,
        });
      } else if (folderModalMode === 'rename' && editingFolder) {
        await updateFolder(userId, editingFolder.id, {
          name: folderName,
          subject: folderSubject,
          color: folderColor,
        });
      }
      setFolderModalMode(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Kon map niet opslaan.');
    } finally {
      setFolderBusy(false);
    }
  };

  const handleNewNote = async () => {
    setActionError(null);
    try {
      const id = await createStudyItem(userId, {
        folderId: currentFolderId,
        title: 'Nieuw studiedocument',
        type: 'note',
        subject: currentFolder?.subject || 'Algemeen',
        content: '<h1>Nieuw studiedocument</h1><p>Begin hier met schrijven, maak kopjes, checklists of tabellen...</p>',
      });
      setSelectedItemId(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Kon document niet aanmaken.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setUploadingPdf(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const extracted = await extractStudyDocument(file);
      const id = await createStudyItem(userId, {
        folderId: currentFolderId,
        title: extracted.title,
        type: extracted.type,
        subject: currentFolder?.subject || 'Algemeen',
        content: extracted.html || extracted.text,
        fileDataUrl: extracted.dataUrl,
        fileName: file.name,
        fileSize: file.size,
        mimeType: extracted.mimeType,
      });
      if (extracted.type === 'pdf' && extracted.dataUrl) {
        await cachePdfLocally(id, extracted.dataUrl);
      }
      if (extracted.warning) {
        setActionError(extracted.warning);
      } else if (extracted.type === 'pdf') {
        setActionNotice(
          `PDF "${extracted.title}" automatisch omgezet naar een bewerkbaar document.`
        );
      }
      setSelectedItemId(id);
      setPdfTab('editor');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Kon dit bestand niet verwerken.'
      );
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleImportUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importUrl.trim()) return;
    setImportingUrl(true);
    setImportModalError(null);
    setActionError(null);
    setActionNotice(null);
    try {
      const imported = await apiPost<{
        title: string;
        subject: string;
        content: string;
        sourceUrl: string;
        sourceKind: 'youtube' | 'website';
        mimeType: string;
        notice?: string;
      }>('/api/materials/import-url', { url: importUrl.trim() }, { requireAuth: true });

      const newId = await createStudyItem(userId, {
        folderId: currentFolderId,
        title: importTitleOverride.trim() || imported.title,
        type: 'note',
        subject: importSubjectOverride.trim() || currentFolder?.subject || imported.subject || 'Algemeen',
        content: ensureDocumentHtml(imported.content),
        driveUrl: imported.sourceUrl,
        mimeType: imported.mimeType,
      });

      setUrlModalOpen(false);
      setImportUrl('');
      setImportTitleOverride('');
      setImportSubjectOverride('');
      setSelectedItemId(newId);
      if (imported.notice) {
        setActionNotice(imported.notice);
      }
    } catch (err) {
      setImportModalError(
        err instanceof Error ? err.message : 'Kon de inhoud van deze link niet uitlezen.'
      );
    } finally {
      setImportingUrl(false);
    }
  };

  const typeLabel = (item: StudyItem) => {
    if (item.type === 'pdf') return 'PDF';
    if (item.type === 'docx') return 'Word (DOCX)';
    if (item.type === 'pptx') return 'PowerPoint (PPTX)';
    if (item.type === 'txt') return 'Tekstbestand';
    if (item.mimeType === 'text/x-youtube') return 'YouTube-uitleg';
    if (item.mimeType === 'text/html') return 'Web-samenvatting';
    return 'Notitie';
  };

  if (loading) {
    return <ListSkeleton rows={6} />;
  }

  return (
    <div className="space-y-6">
      {/* Unified Header + Tab Switcher (Mappen & Documenten / Samenvattingen & Lijsten) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Documenten &amp; Samenvattingen
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Maak rijke documenten, zet PDF&apos;s automatisch om naar bewerkbare tekst en beheer al je samenvattingen, woordenlijsten en vragenlijsten.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-200/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shrink-0 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setActiveViewTab('docs')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              activeViewTab === 'docs'
                ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Mappen &amp; Documenten ({items.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveViewTab('summaries')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              activeViewTab === 'summaries'
                ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Samenvattingen &amp; Lijsten ({summaries.length})</span>
          </button>
        </div>
      </div>

      {activeViewTab === 'summaries' ? (
        <SummariesView
          embedded
          userId={userId}
          summaries={summaries}
          items={items}
          loading={false}
          aiEnabled={aiEnabled}
          onStartTest={onStartTest}
          onStartLearnRunners={onStartLearnRunners}
        />
      ) : (
        <>
          {/* Docs Action Bar */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setFolderModalMode('create');
                  setEditingFolder(null);
                  setFolderName('');
                  setFolderSubject(currentFolder?.subject || '');
                  setFolderColor(FOLDER_COLORS[0]);
                }}
                className="px-3.5 py-2 rounded-lg text-sm font-medium bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Nieuwe map</span>
              </button>

              <button
                type="button"
                onClick={handleNewNote}
                className="px-3.5 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Nieuw document</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setImportUrl('');
                  setImportTitleOverride('');
                  setImportSubjectOverride(currentFolder?.subject || '');
                  setImportModalError(null);
                  setUrlModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg text-sm font-medium bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Link2 className="w-4 h-4" />
                <span>Link uitlezen</span>
              </button>

              <button
                type="button"
                disabled={uploadingPdf}
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-lg text-sm font-medium bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                <span>{uploadingPdf ? 'PDF omzetten...' : 'PDF / Bestand uploaden'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.pptx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>

      {actionError && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionNotice && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search, Breadcrumbs & Sort Toolbar */}
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <nav className="flex items-center gap-1.5 text-sm overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setCurrentFolderId('');
              setSelectedItemId(null);
            }}
            className={`px-2 py-1 rounded-md font-medium whitespace-nowrap ${
              currentFolderId === ''
                ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Alle vakken
          </button>
          {breadcrumbs.map((crumb) => (
            <React.Fragment key={crumb.id}>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <button
                type="button"
                onClick={() => {
                  setCurrentFolderId(crumb.id);
                  setSelectedItemId(null);
                }}
                className={`px-2 py-1 rounded-md font-medium whitespace-nowrap ${
                  crumb.id === currentFolderId
                    ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {crumb.name}
              </button>
            </React.Fragment>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Zoek bestanden..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>

          <div className="flex items-center gap-1 text-xs border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 bg-slate-50 dark:bg-slate-900">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortField)}
              className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none"
            >
              <option value="date">Datum</option>
              <option value="name">Naam</option>
              <option value="type">Type</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Split: File Explorer + Active Google-Docs Document Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div
          className={`${
            selectedItem ? 'lg:col-span-4' : 'lg:col-span-12'
          } space-y-4`}
        >
          {/* Subfolders Grid */}
          {visibleFolders.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleFolders.map((folder) => (
                <div
                  key={folder.id}
                  className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentFolderId(folder.id);
                      setSearchQuery('');
                      setSelectedItemId(null);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: folder.color || '#4F46E5' }}
                    >
                      <FolderIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {folder.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {folder.subject || 'Map'}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setFolderModalMode('rename');
                        setEditingFolder(folder);
                        setFolderName(folder.name);
                        setFolderSubject(folder.subject);
                        setFolderColor(folder.color || FOLDER_COLORS[0]);
                      }}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Map bewerken"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDelete({ kind: 'folder', id: folder.id, name: folder.name })
                      }
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Map verwijderen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Items Table / List */}
          <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
            {visibleItems.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {searchQuery
                    ? 'Geen bestanden gevonden voor je zoekopdracht.'
                    : 'Deze map bevat nog geen bestanden.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Maak een notitie aan of upload een PDF, Word (.docx), PowerPoint (.pptx) of TXT-bestand.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleItems.map((item) => {
                  const isActive = selectedItem?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                        isActive
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedItemId(item.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                          {item.type === 'pdf' ? (
                            <Upload className="w-4 h-4 text-red-600 dark:text-red-400" />
                          ) : item.type === 'docx' || item.type === 'pptx' ? (
                            <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          ) : item.mimeType === 'text/x-youtube' ? (
                            <Youtube className="w-4 h-4 text-red-600 dark:text-red-400" />
                          ) : item.mimeType === 'text/html' ? (
                            <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                          ) : (
                            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {typeLabel(item)} · {item.subject || 'Algemeen'}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {onStartTest && (
                          <button
                            type="button"
                            onClick={() => onStartTest(buildStofFromStudyItem(item))}
                            className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            aria-label="Maak toets hiervan"
                            title="Maak toets hiervan"
                          >
                            <ClipboardCheck className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ kind: 'item', id: item.id, name: item.title })
                          }
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                          aria-label="Bestand verwijderen"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Google Docs-style Rich Document Editor OR Original PDF Viewer */}
        {selectedItem && (
          <div className="lg:col-span-8">
            {selectedItem.type === 'pdf' && pdfTab === 'viewer' ? (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setPdfTab('editor')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Terug naar bewerkbaar document</span>
                    </button>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                      Originele PDF: {selectedItem.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedItemId(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    aria-label="Sluiten"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4">
                  {localPdfUrl ? (
                    <iframe
                      title={selectedItem.title}
                      src={localPdfUrl}
                      className="w-full h-[640px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900"
                    />
                  ) : (
                    <div className="p-10 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2 text-sm text-slate-600 dark:text-slate-400">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Origineel PDF-bestand is groter dan 650 KB
                      </p>
                      <p className="text-xs">
                        De volledige tekst is al automatisch omgezet naar een bewerkbaar Google Document. Klik hierboven op &ldquo;Terug naar bewerkbaar document&rdquo;.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <RichDocumentEditor
                docId={selectedItem.id}
                title={editTitle}
                subject={editSubject}
                content={editContent}
                folderId={selectedItem.folderId}
                folders={folders}
                driveUrl={selectedItem.driveUrl}
                badgeLabel={
                  selectedItem.type === 'pdf'
                    ? 'PDF → Bewerkbaar document'
                    : typeLabel(selectedItem)
                }
                saveStatus={saveStatus}
                hasOriginalPdf={selectedItem.type === 'pdf'}
                onShowOriginalPdf={() => setPdfTab('viewer')}
                onChangeTitle={setEditTitle}
                onChangeSubject={setEditSubject}
                onChangeContent={setEditContent}
                onChangeFolder={(nextFolderId) =>
                  updateStudyItem(userId, selectedItem.id, { folderId: nextFolderId })
                }
                onStartTest={
                  onStartTest
                    ? () =>
                        onStartTest(
                          buildStofFromStudyItem(selectedItem, {
                            title: editTitle,
                            subject: editSubject,
                            content: editContent,
                          })
                        )
                    : undefined
                }
                onClose={() => setSelectedItemId(null)}
              />
            )}
          </div>
        )}
      </div>
        </>
      )}

      {/* Folder Create/Rename Modal */}
      {folderModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {folderModalMode === 'create' ? 'Nieuwe map aanmaken' : 'Map bewerken'}
              </h3>
              <button
                type="button"
                onClick={() => setFolderModalMode(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFolder} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Mapnaam
                </label>
                <input
                  type="text"
                  required
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="Bijv. Biologie of Hoofdstuk 2"
                  className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Vaknaam
                </label>
                <input
                  type="text"
                  value={folderSubject}
                  onChange={(e) => setFolderSubject(e.target.value)}
                  placeholder="Biologie"
                  className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Mapkleur
                </label>
                <div className="flex items-center gap-2.5">
                  {FOLDER_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setFolderColor(c)}
                      className={`w-7 h-7 rounded-full transition-transform ${
                        folderColor === c ? 'scale-115 ring-2 ring-offset-2 ring-indigo-500' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setFolderModalMode(null)}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  disabled={folderBusy}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60"
                >
                  {folderBusy ? 'Opslaan...' : 'Opslaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import YouTube / Website URL Modal */}
      {urlModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                YouTube-video of websitelink uitlezen
              </h3>
              <button
                type="button"
                onClick={() => setUrlModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Plak een link van een YouTube-uitlegvideo of een webpagina met een samenvatting.
              De inhoud wordt automatisch uitgelezen en opgeslagen als studienotitie in deze map.
            </p>

            {importModalError && (
              <div className="mt-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {importModalError}
              </div>
            )}

            <form onSubmit={handleImportUrlSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  YouTube- of website-link
                </label>
                <input
                  type="text"
                  required
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... of https://..."
                  className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Titel (optioneel)
                  </label>
                  <input
                    type="text"
                    value={importTitleOverride}
                    onChange={(e) => setImportTitleOverride(e.target.value)}
                    placeholder="Automatisch uit link"
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vak (optioneel)
                  </label>
                  <input
                    type="text"
                    value={importSubjectOverride}
                    onChange={(e) => setImportSubjectOverride(e.target.value)}
                    placeholder={currentFolder?.subject || 'Bijv. Biologie'}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setUrlModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  disabled={importingUrl}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {importingUrl ? 'Uitlezen...' : 'Link uitlezen & opslaan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={confirmDelete?.kind === 'folder' ? 'Map verwijderen?' : 'Bestand verwijderen?'}
        description={`Weet je zeker dat je "${confirmDelete?.name}" definitief wilt verwijderen?`}
        busy={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          setDeleting(true);
          try {
            if (confirmDelete.kind === 'folder') {
              await deleteFolder(userId, confirmDelete.id);
              if (currentFolderId === confirmDelete.id) setCurrentFolderId('');
            } else {
              await deleteStudyItem(userId, confirmDelete.id);
              if (selectedItemId === confirmDelete.id) setSelectedItemId(null);
            }
            setConfirmDelete(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
