import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  ScanEye,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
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

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;

export function VisualSearchView({
  initialQuery = '',
  onGoToReportLost,
}: VisualSearchViewProps) {
  const [queryText, setQueryText] = useState(initialQuery);
  const [category, setCategory] = useState<'All' | ItemCategory>('All');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<VisualSearchResponse | null>(null);

  // Camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function applyValidatedFile(file: File) {
    setError(null);
    if (!ALLOWED_TYPES.has(file.type)) {
      setError('Unsupported image format. Please upload a JPEG, PNG, or WebP file.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Image exceeds the 5MB upload limit.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      applyValidatedFile(file);
    }
    e.target.value = '';
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      applyValidatedFile(file);
    }
  }

  function clearImage() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
  }

  async function openCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera capture is unavailable in this browser. Use Upload Photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError('Camera access was denied or no camera device was found.');
    }
  }

  function closeCamera() {
    stopCameraStream();
    setCameraOpen(false);
  }

  function capturePhotoFromCamera() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const capturedFile = new File([blob], `scan-capture-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        applyValidatedFile(capturedFile);
        closeCamera();
      },
      'image/jpeg',
      0.9,
    );
  }

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!queryText.trim() && !selectedFile) {
      setError('Upload or capture an item photo, or describe the item in natural language.');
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
      setError(err instanceof Error ? err.message : 'Scan & Find request failed.');
    } finally {
      setSearching(false);
    }
  }

  const duplicateMatches = (response?.results || []).filter((r) => r.is_potential_duplicate);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <ScanEye className="w-6 h-6 text-blue-600 dark:text-cyan-400" />
            AI Scan &amp; Find
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload or capture an item photo and search real Supabase lost &amp; found records with Gemini multimodal embeddings.
          </p>
        </div>
        {onGoToReportLost && (
          <button
            onClick={onGoToReportLost}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
          >
            + File New Lost Report
          </button>
        )}
      </div>

      {/* Multimodal Query Panel */}
      <form
        onSubmit={runSearch}
        className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Photo Dropzone + Camera Capture + Animated Scanning Beam */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Item Photo Scanner
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cameraOpen ? closeCamera : openCamera}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {cameraOpen ? <X className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                  {cameraOpen ? 'Close Camera' : 'Use Camera'}
                </button>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="sr-only"
            />

            {cameraOpen ? (
              <div className="relative aspect-[4/3] rounded-xl border border-cyan-500/40 overflow-hidden bg-slate-950">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-3 flex justify-center gap-3 px-4">
                  <button
                    type="button"
                    onClick={capturePhotoFromCamera}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold shadow-lg"
                  >
                    <Camera className="w-4 h-4" />
                    Capture Photo
                  </button>
                </div>
              </div>
            ) : previewUrl ? (
              <div className="relative aspect-[4/3] rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden bg-slate-950">
                <img
                  src={previewUrl}
                  alt="Uploaded scan preview"
                  className="w-full h-full object-cover"
                />

                {/* Scanning laser beam active strictly while backend request is running */}
                {searching && (
                  <>
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-blue-950/30 backdrop-blur-[1px]"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 h-[3px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_20px_4px_rgba(34,211,238,0.85)] animate-scan-beam"
                    />
                    <div className="absolute inset-x-3 bottom-3 px-3 py-2 rounded-lg bg-slate-950/85 border border-cyan-500/40 flex items-center gap-2 text-xs text-cyan-200 font-mono">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
                      <span>Scanning image &amp; querying Supabase...</span>
                    </div>
                  </>
                )}

                {!searching && (
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Replace photo"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-blue-600 text-[11px] font-medium transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={clearImage}
                      aria-label="Remove image"
                      className="p-1.5 rounded-lg bg-slate-950/80 text-white hover:bg-red-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`aspect-[4/3] rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2.5 cursor-pointer transition-all px-4 text-center ${
                  dragActive
                    ? 'border-cyan-400 bg-cyan-500/10 text-cyan-300 scale-[1.01]'
                    : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-cyan-400 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400'
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-blue-500/10 dark:bg-cyan-500/10 flex items-center justify-center text-blue-600 dark:text-cyan-400">
                  {dragActive ? <Upload className="w-5 h-5" /> : <ImagePlus className="w-5 h-5" />}
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {dragActive ? 'Drop image to scan' : 'Drag & drop or click to upload'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">JPEG, PNG, WebP · Max 5MB</p>
                </div>
              </div>
            )}

            {cameraError && (
              <p className="text-xs text-amber-600 dark:text-amber-400">{cameraError}</p>
            )}
          </div>

          {/* Natural Language + Category + Progress */}
          <div className="lg:col-span-7 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Natural Language Description (Optional with photo)
              </label>
              <textarea
                rows={4}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder='e.g., "Matte black Apple laptop with a small scratch near the USB-C port left in Engineering Quad"'
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex-1 max-w-xs">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Category Scope
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as 'All' | ItemCategory)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 text-slate-900 dark:text-white"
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
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white text-sm font-semibold btn-glow transition-all whitespace-nowrap shrink-0"
              >
                {searching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                {searching ? 'Scanning & Matching...' : 'Scan & Find Matches'}
              </button>
            </div>

            {searching && (
              <div className="space-y-1.5 pt-1">
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '100%' }}
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                    className="h-full w-1/2 rounded-full bg-gradient-to-r from-blue-600 via-cyan-400 to-violet-500"
                  />
                </div>
                <p className="text-[11px] font-mono text-slate-500 dark:text-cyan-300">
                  Running live Agent 1 visual extraction and Supabase catalog matching...
                </p>
              </div>
            )}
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
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                <span>
                  AI Image &amp; Query Analysis ({response.extractedQuery.mode === 'gemini' ? 'Live Gemini Vision' : 'Deterministic Fallback'})
                </span>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {response.results.length} matching record(s)
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {response.extractedQuery.summary}
            </p>

            <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-200">
              {response.extractedQuery.category && (
                <span className="px-2.5 py-1 rounded-lg border border-blue-200 dark:border-cyan-800/70 bg-blue-50/70 dark:bg-cyan-950/30">
                  category: {response.extractedQuery.category}
                </span>
              )}
              {response.extractedQuery.brand && (
                <span className="px-2.5 py-1 rounded-lg border border-violet-200 dark:border-violet-800/70 bg-violet-50/70 dark:bg-violet-950/30">
                  brand: {response.extractedQuery.brand}
                </span>
              )}
              {response.extractedQuery.colors.map((c) => (
                <span
                  key={c}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  color: {c}
                </span>
              ))}
              {response.extractedQuery.keywords.slice(0, 6).map((kw) => (
                <span
                  key={kw}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900"
                >
                  #{kw}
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
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-10 text-center">
              <Search className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                No matching items found in Supabase
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                No records exceeded the similarity threshold. Try broadening your description, removing the category filter, or filing a lost report for automatic background matching.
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
                  whileHover={{ y: -3 }}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-5 flex flex-col justify-between gap-4 hover:border-blue-500/40 dark:hover:border-cyan-400/40 transition-all"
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
                      <div className="aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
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

                    <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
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

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 truncate">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {item.location_zone}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                      <Clock className="w-3 h-3 shrink-0" />
                      {new Date(item.event_time).toLocaleDateString()}
                    </span>
                    <span className="font-mono text-[11px] uppercase text-blue-600 dark:text-cyan-400">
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
