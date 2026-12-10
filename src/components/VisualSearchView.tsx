import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  ITEM_CATEGORIES,
  type ItemCategory,
  type VisualSearchMatch,
} from '../types/domain';

interface VisualSearchResponse {
  extractedQuery: {
    summary: string;
    colors: string[];
    brand: string | null;
    category: string | null;
    keywords: string[];
    mode: string;
  };
  results: VisualSearchMatch[];
}

interface VisualSearchViewProps {
  initialQuery?: string;
  onGoToReportLost?: () => void;
}

export function VisualSearchView({
  initialQuery = '',
  onGoToReportLost,
}: VisualSearchViewProps) {
  const [queryText, setQueryText] = useState(initialQuery);
  const [category, setCategory] = useState<'All' | ItemCategory>('All');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<VisualSearchResponse | null>(null);

  useEffect(() => {
    if (initialQuery && initialQuery !== queryText) {
      setQueryText(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  }

  function clearImage() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
  }

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!queryText.trim() && !selectedFile) {
      setError('Enter a natural-language item description or attach a photo to search.');
      return;
    }
    setError(null);
    setSearching(true);
    try {
      const formData = new FormData();
      if (queryText.trim()) formData.append('query', queryText.trim());
      formData.append('category', category);
      if (selectedFile) formData.append('file', selectedFile);

      const res = await apiRequest<VisualSearchResponse>('/search/visual', {
        method: 'POST',
        body: formData,
      });
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Visual Search request failed.');
    } finally {
      setSearching(false);
    }
  }

  const duplicateMatches = (response?.results || []).filter((r) => r.is_potential_duplicate);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            AI Visual Search 2.0
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Search across lost reports and found intake using photos, natural language, and multimodal Gemini embeddings.
          </p>
        </div>
        {onGoToReportLost && (
          <button
            onClick={onGoToReportLost}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            + File New Lost Report
          </button>
        )}
      </div>

      {/* Multimodal Query Panel */}
      <form
        onSubmit={runSearch}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Photo Dropzone */}
          <div className="lg:col-span-4">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Reference Photo (Optional)
            </label>
            {previewUrl ? (
              <div className="relative aspect-[4/3] rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-950">
                <img
                  src={previewUrl}
                  alt="Search query preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={clearImage}
                  aria-label="Clear query image"
                  className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-red-600 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <label className="aspect-[4/3] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-cyan-400 flex flex-col items-center justify-center gap-2 cursor-pointer text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-400 transition-colors bg-slate-50/70 dark:bg-slate-950/50">
                <ImagePlus className="w-6 h-6" />
                <span className="text-xs font-medium">Upload Reference Photo</span>
                <span className="text-[11px] text-slate-400">JPEG, PNG, WebP · Max 5MB</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          {/* Natural Language + Category */}
          <div className="lg:col-span-8 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Natural Language Query
              </label>
              <textarea
                rows={3}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder='e.g., "Matte black Apple laptop with a small scratch near the USB-C port left in Engineering Quad"'
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex-1 max-w-xs">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Category Scope
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as 'All' | ItemCategory)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="All">All Categories</option>
                  {ITEM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={searching}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {searching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                {searching ? 'Extracting & Embedding...' : 'Run Visual Search 2.0'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Extracted Attributes & Duplicate Detection Banner */}
      {response && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                <span>Extracted Query Signature ({response.extractedQuery.mode})</span>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {response.results.length} candidate(s) ranked
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {response.extractedQuery.summary}
            </p>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
              {response.extractedQuery.category && (
                <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  category: {response.extractedQuery.category}
                </span>
              )}
              {response.extractedQuery.brand && (
                <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                  brand: {response.extractedQuery.brand}
                </span>
              )}
              {response.extractedQuery.colors.map((c) => (
                <span
                  key={c}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  color: {c}
                </span>
              ))}
            </div>
          </div>

          {duplicateMatches.length > 0 && (
            <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold mb-0.5">Potential Duplicate Submission Detected</p>
                <p>
                  You already have {duplicateMatches.length} active lost report(s) closely matching this query ({duplicateMatches.map((d) => d.item_name).join(', ')}). Check Item Tracking before creating a duplicate report.
                </p>
              </div>
            </div>
          )}

          {response.results.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-10 text-center">
              <Search className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                No matching items found above similarity threshold
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try broadening keywords, removing the category filter, or filing a lost report so our agents monitor incoming submissions automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {response.results.map((item, idx) => (
                <motion.div
                  key={`${item.item_type}-${item.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.03 }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-[11px] uppercase text-slate-500 dark:text-slate-400">
                          {item.item_type} · {item.category}
                        </p>
                        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                          {item.item_name}
                        </h3>
                      </div>
                      <span className="font-mono text-lg font-bold tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                        {item.similarity_score}%
                      </span>
                    </div>

                    {item.signed_image_url && (
                      <div className="aspect-[16/10] rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800">
                        <img
                          src={item.signed_image_url}
                          alt={item.item_name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>

                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                      <p className="text-slate-700 dark:text-slate-200 flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{item.explanation}</span>
                      </p>
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 pt-1">
                        <span>Vector: {item.vector_similarity}%</span>
                        <span>Attributes: {item.attribute_similarity}%</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {item.location_zone}
                    </span>
                    <span className="font-mono text-[11px] uppercase">
                      {item.is_potential_duplicate ? 'Duplicate Alert' : item.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
