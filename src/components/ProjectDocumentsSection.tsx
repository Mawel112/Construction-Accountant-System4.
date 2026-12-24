import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { formatDisplayDate } from '../utils/format.ts';
import {
  ACCEPT_DOCUMENT_TYPES,
  DOCUMENT_CATEGORIES,
  categoryBadgeClass,
  defaultDocTitleFromFile,
  fileToBase64,
  formatFileSize,
  inferCategoryFromFile,
  isImageMime,
  isPdfMime,
  validateDocumentFile,
} from '../utils/documents.ts';
import type { ProjectDocument, ProjectDocumentCategory } from '../types/index.ts';

interface ProjectDocumentsSectionProps {
  projectId: number;
  projectCode: string;
  documents: ProjectDocument[];
  onRefresh: () => Promise<void> | void;
}

interface QueuedUploadItem {
  key: string;
  file: File;
  title: string;
  category: ProjectDocumentCategory;
  reference_number: string;
  notes: string;
}

function DocumentThumbnail({
  projectId,
  doc,
}: {
  projectId: number;
  doc: ProjectDocument;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const isImg = isImageMime(doc.mime_type);

  useEffect(() => {
    if (!isImg) return;
    let active = true;
    let objectUrl: string | null = null;

    api
      .get<Blob>(`/projects/${projectId}/documents/${doc.id}/file`, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(res.data);
        setThumbUrl(objectUrl);
      })
      .catch(() => {
        // Fallback to icon tile cleanly
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, doc.id, isImg]);

  if (isImg && thumbUrl) {
    return (
      <div className="w-full h-36 bg-[#F1F5F9] overflow-hidden rounded-t-2xl border-b border-slate-100">
        <img
          src={thumbUrl}
          alt={doc.title}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  const isPdf = isPdfMime(doc.mime_type);
  const isSheet = doc.mime_type.includes('sheet') || doc.mime_type.includes('excel');

  return (
    <div className="w-full h-36 bg-[#F5F8FC] rounded-t-2xl border-b border-slate-100 flex flex-col items-center justify-center gap-2">
      <div
        className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
          isImg
            ? 'app-icon-cyan'
            : isPdf
            ? 'app-icon-rose'
            : isSheet
            ? 'app-icon-emerald'
            : 'app-icon-blue'
        }`}
      >
        {isImg ? (
          <ImageIcon className="w-6 h-6 text-white" />
        ) : isSheet ? (
          <FileSpreadsheet className="w-6 h-6 text-white" />
        ) : (
          <FileText className="w-6 h-6 text-white" />
        )}
      </div>
      <span className="text-[11px] font-mono font-semibold text-slate-500 uppercase">
        {doc.file_name.includes('.') ? doc.file_name.split('.').pop() : 'FILE'}
      </span>
    </div>
  );
}

export function ProjectDocumentsSection({
  projectId,
  projectCode,
  documents,
  onRefresh,
}: ProjectDocumentsSectionProps) {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();
  const isAdmin = user?.role === 'admin';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProjectDocumentCategory>('All');

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [queue, setQueue] = useState<QueuedUploadItem[]>([]);
  const [uploading, setUploading] = useState(false);

  // Preview modal
  const [previewDoc, setPreviewDoc] = useState<ProjectDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<ProjectDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter !== 'All' && doc.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.file_name.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q) ||
        (doc.reference_number || '').toLowerCase().includes(q) ||
        (doc.notes || '').toLowerCase().includes(q)
      );
    });
  }, [documents, search, categoryFilter]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleOpenPreview = async (doc: ProjectDocument) => {
    setPreviewDoc(doc);
    setPreviewLoading(true);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    try {
      const res = await api.get<Blob>(`/projects/${projectId}/documents/${doc.id}/file`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      setPreviewUrl(url);
    } catch (err) {
      showError(extractApiError(err, 'Failed to load document preview.'));
      setPreviewDoc(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewDoc(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  const handleDownload = async (doc: ProjectDocument) => {
    try {
      const res = await api.get<Blob>(`/projects/${projectId}/documents/${doc.id}/file`, {
        params: { download: '1' },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showError(extractApiError(err, 'Failed to download document.'));
    }
  };

  const handlePickFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validItems: QueuedUploadItem[] = [];
    for (const file of Array.from(files)) {
      const err = validateDocumentFile(file);
      if (err) {
        showError(err);
        continue;
      }
      validItems.push({
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: defaultDocTitleFromFile(file.name),
        category: inferCategoryFromFile(file),
        reference_number: '',
        notes: '',
      });
    }
    if (validItems.length > 0) {
      setQueue((prev) => [...prev, ...validItems]);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUploadAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (queue.length === 0) {
      showError('Please choose at least one document or photo to upload.');
      return;
    }
    setUploading(true);
    let uploadedCount = 0;
    try {
      for (const item of queue) {
        const base64 = await fileToBase64(item.file);
        await api.post(`/projects/${projectId}/documents`, {
          title: item.title.trim() || defaultDocTitleFromFile(item.file.name),
          category: item.category,
          reference_number: item.reference_number.trim(),
          notes: item.notes.trim(),
          file_name: item.file.name,
          mime_type: item.file.type,
          file_data_base64: base64,
        });
        uploadedCount += 1;
      }
      showSuccess(
        uploadedCount === 1
          ? `Uploaded 1 document to ${projectCode}.`
          : `Uploaded ${uploadedCount} documents to ${projectCode}.`
      );
      setQueue([]);
      setUploadOpen(false);
      await onRefresh();
    } catch (err) {
      showError(extractApiError(err, 'Failed to upload document.'));
      if (uploadedCount > 0) {
        await onRefresh();
      }
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/projects/${projectId}/documents/${deleteTarget.id}`);
      showSuccess(`Removed "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      showError(extractApiError(err, 'Failed to delete document.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, reference #, filename..."
              className="w-full pl-10 pr-3 py-2 text-sm border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | ProjectDocumentCategory)}
            className="px-3 py-2 text-sm border border-slate-200 bg-[#F8FAFC] focus:bg-white rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
          >
            <option value="All">All Categories</option>
            {DOCUMENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setQueue([]);
            setUploadOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white app-btn-gradient rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Upload Document</span>
        </button>
      </div>

      {/* Document Grid */}
      {filteredDocs.length === 0 ? (
        <div className="border border-dashed border-slate-200 rounded-2xl bg-[#F8FAFC] px-6 py-12 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl app-icon-blue flex items-center justify-center mb-3">
            <FolderOpen className="w-6 h-6 text-white" />
          </div>
          <p className="text-sm font-semibold text-[#071E3D]">
            {documents.length === 0 ? 'No reference documents attached yet' : 'No documents match your filter'}
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {documents.length === 0
              ? 'Upload signed notary agreements, project contracts, permits, BOQs, or site photos so your team can reference them anytime.'
              : 'Try clearing your search term or switching the category filter.'}
          </p>
          {documents.length === 0 && (
            <button
              type="button"
              onClick={() => {
                setQueue([]);
                setUploadOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white app-btn-gradient rounded-xl cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Attach First Document</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDocs.map((doc) => {
            const canInlinePreview = isImageMime(doc.mime_type) || isPdfMime(doc.mime_type);
            return (
              <div
                key={doc.id}
                className="group bg-white border border-slate-200/80 rounded-2xl overflow-hidden flex flex-col hover:shadow-md transition-shadow"
              >
                <button
                  type="button"
                  onClick={() => (canInlinePreview ? void handleOpenPreview(doc) : void handleDownload(doc))}
                  className="text-left w-full cursor-pointer"
                  title={canInlinePreview ? 'Preview document' : 'Download document'}
                >
                  <DocumentThumbnail projectId={projectId} doc={doc} />
                </button>

                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${categoryBadgeClass(doc.category)}`}>
                      {doc.category}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                      {formatFileSize(doc.file_size)}
                    </span>
                  </div>

                  <h4 className="mt-2.5 text-sm font-bold text-[#071E3D] line-clamp-1" title={doc.title}>
                    {doc.title}
                  </h4>

                  <p className="text-[11px] text-slate-500 truncate mt-0.5" title={doc.file_name}>
                    {doc.file_name}
                  </p>

                  {doc.reference_number && (
                    <p className="mt-1.5 text-[11px] font-mono text-[#0B4A99] font-semibold">
                      Ref: {doc.reference_number}
                    </p>
                  )}

                  {doc.notes && (
                    <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">{doc.notes}</p>
                  )}

                  <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="truncate">
                      {formatDisplayDate(doc.created_at.slice(0, 10))}
                      {doc.uploaded_by_name ? ` · ${doc.uploaded_by_name}` : ''}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {canInlinePreview && (
                        <button
                          type="button"
                          onClick={() => void handleOpenPreview(doc)}
                          className="p-1.5 text-slate-600 hover:text-[#0B4A99] rounded-lg hover:bg-blue-50 cursor-pointer"
                          title="Preview"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownload(doc)}
                        className="p-1.5 text-slate-600 hover:text-[#0B4A99] rounded-lg hover:bg-blue-50 cursor-pointer"
                        title="Download"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          className="p-1.5 text-slate-500 hover:text-red-700 rounded-lg hover:bg-red-50 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Upload Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-[#041D3D]/55 backdrop-blur-[1px] overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div className="min-h-full flex items-end sm:items-center justify-center">
            <div className="w-full max-w-2xl bg-white border border-slate-200/80 rounded-2xl shadow-[0_24px_50px_rgba(4,29,61,0.22)] flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-hidden">
              <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
                <h3 className="text-base font-bold text-[#071E3D]">
                  Upload Documents &amp; Photos — {projectCode}
                </h3>
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleUploadAll} className="flex flex-col flex-1 min-h-0">
                <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-200 hover:border-[#0F8FF4] rounded-2xl bg-[#F8FAFC] hover:bg-[#EFF6FF]/60 p-6 text-center cursor-pointer transition-colors"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={ACCEPT_DOCUMENT_TYPES}
                      onChange={(e) => handlePickFiles(e.target.files)}
                      className="hidden"
                    />
                    <div className="w-11 h-11 mx-auto rounded-2xl app-icon-blue flex items-center justify-center mb-2.5">
                      <Upload className="w-5 h-5 text-white" />
                    </div>
                    <p className="text-sm font-semibold text-[#071E3D]">
                      Click to select files or photos
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      PDF, JPG, PNG, WEBP, Word, Excel, TXT · Max 8 MB per file
                    </p>
                  </div>

                  {queue.length > 0 && (
                    <div className="space-y-3">
                      {queue.map((item, idx) => (
                        <div
                          key={item.key}
                          className="p-3.5 rounded-2xl border border-slate-200 bg-[#F8FAFC] space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#071E3D] truncate">
                                {item.file.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500">
                                {formatFileSize(item.file.size)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setQueue((prev) => prev.filter((q) => q.key !== item.key))}
                              className="p-1 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                              title="Remove file"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Title *
                              </label>
                              <input
                                type="text"
                                required
                                value={item.title}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQueue((prev) =>
                                    prev.map((q, i) => (i === idx ? { ...q, title: val } : q))
                                  );
                                }}
                                placeholder="e.g., Notary Signed Agreement"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Category
                              </label>
                              <select
                                value={item.category}
                                onChange={(e) => {
                                  const val = e.target.value as ProjectDocumentCategory;
                                  setQueue((prev) =>
                                    prev.map((q, i) => (i === idx ? { ...q, category: val } : q))
                                  );
                                }}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                              >
                                {DOCUMENT_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Ref # (optional)
                              </label>
                              <input
                                type="text"
                                value={item.reference_number}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQueue((prev) =>
                                    prev.map((q, i) => (i === idx ? { ...q, reference_number: val } : q))
                                  );
                                }}
                                placeholder="NOT-2026-001"
                                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                              />
                            </div>
                          </div>

                          <div>
                            <input
                              type="text"
                              value={item.notes}
                              onChange={(e) => {
                                const val = e.target.value;
                                setQueue((prev) =>
                                  prev.map((q, i) => (i === idx ? { ...q, notes: val } : q))
                                );
                              }}
                              placeholder="Optional note (e.g., Signed at Hargeisa Notary Office)"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F8FF4]/25 focus:border-[#0F8FF4]"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 bg-[#F5F8FC] flex items-center justify-end gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setUploadOpen(false)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || queue.length === 0}
                    className="px-5 py-2 text-sm font-semibold text-white app-btn-gradient rounded-xl disabled:opacity-50 cursor-pointer"
                  >
                    {uploading ? 'Uploading...' : `Upload ${queue.length > 0 ? `(${queue.length})` : ''}`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* In-App Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-[#041D3D]/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
          onClick={handleClosePreview}
        >
          <div
            className="w-full max-w-4xl bg-white rounded-2xl shadow-[0_24px_60px_rgba(2,18,45,0.4)] overflow-hidden flex flex-col max-h-[90dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-bold text-[#071E3D] truncate">
                    {previewDoc.title}
                  </h3>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${categoryBadgeClass(previewDoc.category)}`}>
                    {previewDoc.category}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {previewDoc.file_name} · {formatFileSize(previewDoc.file_size)}
                  {previewDoc.reference_number ? ` · Ref: ${previewDoc.reference_number}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white app-btn-gradient rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </button>
                <button
                  type="button"
                  onClick={handleClosePreview}
                  className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#F1F5F9] flex items-center justify-center p-4 min-h-[300px]">
              {previewLoading || !previewUrl ? (
                <div className="text-sm text-slate-500 animate-pulse">Loading preview...</div>
              ) : isImageMime(previewDoc.mime_type) ? (
                <img
                  src={previewUrl}
                  alt={previewDoc.title}
                  className="max-w-full max-h-[72dvh] object-contain rounded-xl shadow-md bg-white"
                />
              ) : isPdfMime(previewDoc.mime_type) ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.title}
                  className="w-full h-[72dvh] rounded-xl bg-white border border-slate-200"
                />
              ) : (
                <div className="text-center py-10">
                  <p className="text-sm text-slate-600">Preview is not available for this file format.</p>
                  <button
                    type="button"
                    onClick={() => void handleDownload(previewDoc)}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white app-btn-gradient rounded-xl cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download File</span>
                  </button>
                </div>
              )}
            </div>

            {previewDoc.notes && (
              <div className="px-4 sm:px-6 py-2.5 border-t border-slate-100 bg-[#F8FAFC] text-xs text-slate-600">
                <strong className="text-[#071E3D]">Notes:</strong> {previewDoc.notes}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.title}"?`}
        description="This permanently removes the attached file from this project's reference archive. This action is logged in the audit trail."
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
