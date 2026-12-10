import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  ImagePlus,
  Languages,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, streamJsonPost } from '../lib/api';
import {
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  type ItemCategory,
  type ItemImage,
  type MatchingStageEvent,
  type MatchingStageKey,
  type VoiceParseResult,
} from '../types/domain';

interface ReportFormViewProps {
  mode: 'lost' | 'found';
  onCompleted: (matchesCreated: number) => void;
}

const MATCHING_STAGE_LABELS: Array<{ key: MatchingStageKey; label: string }> = [
  { key: 'image_analysis', label: '01 · Image Analysis' },
  { key: 'description_analysis', label: '02 · Description Analysis' },
  { key: 'location_analysis', label: '03 · Location Analysis' },
  { key: 'multi_agent_verification', label: '04 · Multi-Agent Verification' },
  { key: 'match_ranking', label: '05 · Match Ranking' },
  { key: 'notification_preparation', label: '06 · Notification Preparation' },
];

type SseReportEvent =
  | ({ type: 'stage' } & MatchingStageEvent)
  | { type: 'complete'; matchesCreated: number };

const VOICE_EXAMPLES: Record<string, string> = {
  English: 'I lost my black laptop near the computer science laboratory yesterday.',
  Telugu: 'నిన్న కంప్యూటర్ సైన్స్ ల్యాబ్ దగ్గర నా నల్ల ల్యాప్‌టాప్ పోయింది.',
  Hindi: 'कल कंप्यूटर साइंस लैब के पास मेरा काला लैपटॉप खो गया।',
};

export function ReportFormView({ mode, onCompleted }: ReportFormViewProps) {
  const isLost = mode === 'lost';

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<ItemCategory>('Electronics');
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [color, setColor] = useState('');
  const [locationZone, setLocationZone] = useState(CAMPUS_ZONES[0].name);
  const [specificLocation, setSpecificLocation] = useState('');
  const [eventTime, setEventTime] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [identifyingFeatures, setIdentifyingFeatures] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [visibleCondition, setVisibleCondition] = useState('Good — minor surface wear');
  const [safeStorageLocation, setSafeStorageLocation] = useState('Student Union Security Desk');
  const [contactPreference, setContactPreference] = useState<'in_app' | 'email' | 'phone'>('in_app');
  const [isHighValue, setIsHighValue] = useState(false);

  const [uploadedImages, setUploadedImages] = useState<ItemImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [stageState, setStageState] = useState<Record<string, MatchingStageEvent>>({});
  const [error, setError] = useState<string | null>(null);

  // Voice & Multilingual Intake state (Agent 8)
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState<'auto' | 'English' | 'Telugu' | 'Hindi' | 'Spanish'>('auto');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [parsingVoice, setParsingVoice] = useState(false);
  const [parsedPreview, setParsedPreview] = useState<VoiceParseResult | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  async function uploadFiles(fileList: FileList | File[]) {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const incoming = Array.from(fileList).slice(0, 4 - uploadedImages.length);
    if (incoming.length === 0) return;

    for (const f of incoming) {
      if (!allowed.has(f.type)) {
        setError(`Unsupported image format (${f.name}). Use JPEG, PNG, or WebP.`);
        return;
      }
      if (f.size > 5 * 1024 * 1024) {
        setError(`File ${f.name} exceeds the 5MB upload limit.`);
        return;
      }
    }

    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('itemType', mode);
      incoming.forEach((f) => formData.append('files', f));

      const res = await apiRequest<{ images: ItemImage[] }>('/storage/upload', {
        method: 'POST',
        body: formData,
      });

      setUploadedImages((prev) => [...prev, ...res.images].slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      await uploadFiles(e.target.files);
    }
    e.target.value = '';
  }

  async function handleDropUpload(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (uploading || uploadedImages.length >= 4) return;
    if (e.dataTransfer.files?.length) {
      await uploadFiles(e.dataTransfer.files);
    }
  }

  function removeImage(id: string) {
    setUploadedImages((prev) => prev.filter((img) => img.id !== id));
  }

  async function parseVoiceText(textOverride?: string) {
    const text = (textOverride ?? voiceTranscript).trim();
    if (!text) {
      setError('Speak into the microphone or type a phrase in English, Telugu, or Hindi.');
      return;
    }
    setError(null);
    setParsingVoice(true);
    try {
      const formData = new FormData();
      formData.append('transcript', text);
      formData.append('language', voiceLanguage);
      const res = await apiRequest<{ parsed: VoiceParseResult }>('/voice/parse', {
        method: 'POST',
        body: formData,
      });
      setParsedPreview(res.parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice parsing failed.');
    } finally {
      setParsingVoice(false);
    }
  }

  async function toggleAudioRecording() {
    setError(null);
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is unavailable in this browser context. Type or paste your phrase instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;
        setParsingVoice(true);
        try {
          const formData = new FormData();
          formData.append('audio', blob, 'voice-report.webm');
          formData.append('language', voiceLanguage);
          const res = await apiRequest<{ parsed: VoiceParseResult }>('/voice/parse', {
            method: 'POST',
            body: formData,
          });
          setVoiceTranscript(res.parsed.transcript || '');
          setParsedPreview(res.parsed);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Audio transcription failed.');
        } finally {
          setParsingVoice(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  }

  function applyParsedVoiceReport() {
    if (!parsedPreview) return;
    setItemName(parsedPreview.item_name);
    setCategory(parsedPreview.category);
    setDescription(parsedPreview.description);
    if (parsedPreview.brand) setBrand(parsedPreview.brand);
    if (parsedPreview.color) setColor(parsedPreview.color);
    setLocationZone(parsedPreview.location_zone);
    setSpecificLocation(parsedPreview.specific_location);
    if (parsedPreview.approximate_time_iso) {
      setEventTime(parsedPreview.approximate_time_iso.slice(0, 16));
    }
    setParsedPreview(null);
    setVoiceOpen(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    setStageState({});

    try {
      const imageIds = uploadedImages.map((img) => img.id);
      let finalMatchesCreated = 0;

      if (isLost) {
        await streamJsonPost<SseReportEvent>(
          '/reports/lost?stream=1',
          {
            item_name: itemName,
            category,
            description,
            brand: brand || null,
            color: color || null,
            identifying_features: identifyingFeatures || null,
            private_verification_notes: privateNotes || null,
            last_seen_location: specificLocation,
            location_zone: locationZone,
            lost_at: new Date(eventTime).toISOString(),
            contact_preference: contactPreference,
            image_ids: imageIds,
            is_high_value: isHighValue,
          },
          (ev) => {
            if (ev.type === 'stage') {
              setStageState((prev) => ({ ...prev, [ev.stage]: ev }));
            } else if (ev.type === 'complete') {
              finalMatchesCreated = ev.matchesCreated;
            }
          },
        );
      } else {
        await streamJsonPost<SseReportEvent>(
          '/reports/found?stream=1',
          {
            item_name: itemName,
            category,
            description,
            brand: brand || null,
            color: color || null,
            visible_condition: visibleCondition,
            safe_storage_location: safeStorageLocation,
            found_location: specificLocation,
            location_zone: locationZone,
            found_at: new Date(eventTime).toISOString(),
            contact_preference: contactPreference,
            private_notes: privateNotes || null,
            image_ids: imageIds,
            is_high_value: isHighValue,
          },
          (ev) => {
            if (ev.type === 'stage') {
              setStageState((prev) => ({ ...prev, [ev.stage]: ev }));
            } else if (ev.type === 'complete') {
              finalMatchesCreated = ev.matchesCreated;
            }
          },
        );
      }

      onCompleted(finalMatchesCreated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mb-1">
            {isLost ? 'Report a Lost Item' : 'Report a Found Item'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isLost
              ? 'Provide details, photos, or speak in English, Telugu, or Hindi. Our multi-agent pipeline runs live matching.'
              : 'Log items turned in or discovered. Private identifying notes remain hidden and are used strictly for ownership verification.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setVoiceOpen((o) => !o)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-blue-300 dark:border-cyan-700 bg-blue-50/70 dark:bg-blue-950/30 text-xs font-medium text-blue-800 dark:text-cyan-300 hover:bg-blue-100 dark:hover:bg-blue-950/50 whitespace-nowrap shrink-0"
        >
          <Languages className="w-4 h-4" />
          {voiceOpen ? 'Hide AI Voice Assistant' : 'AI Voice & Multilingual Intake'}
        </button>
      </div>

      {/* Agent 8: AI Voice & Multilingual Intake */}
      {voiceOpen && (
        <div className="rounded-xl border border-blue-200 dark:border-cyan-900/60 bg-white dark:bg-slate-900/80 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                Agent 8 · AI Voice &amp; Multilingual Structuring (English, Telugu, Hindi)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Speak or type naturally. Agent 8 translates and extracts structured fields for your review before submitting.
              </p>
            </div>

            <select
              value={voiceLanguage}
              onChange={(e) => setVoiceLanguage(e.target.value as typeof voiceLanguage)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="auto">Auto-Detect Language</option>
              <option value="English">English</option>
              <option value="Telugu">Telugu (తెలుగు)</option>
              <option value="Hindi">Hindi (हिन्दी)</option>
              <option value="Spanish">Spanish</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px]">
            {Object.entries(VOICE_EXAMPLES).map(([lang, phrase]) => (
              <button
                key={lang}
                type="button"
                onClick={() => {
                  setVoiceTranscript(phrase);
                  setVoiceLanguage(lang as typeof voiceLanguage);
                }}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                Sample ({lang})
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <textarea
              rows={2}
              value={voiceTranscript}
              onChange={(e) => setVoiceTranscript(e.target.value)}
              placeholder='e.g., "I lost my black laptop near the computer science laboratory yesterday."'
              className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
            <div className="flex sm:flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleAudioRecording}
                disabled={parsingVoice}
                className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium ${
                  isRecording
                    ? 'bg-red-600 text-white'
                    : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isRecording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {isRecording ? 'Stop & Transcribe' : 'Record Voice'}
              </button>
              <button
                type="button"
                onClick={() => parseVoiceText()}
                disabled={parsingVoice || isRecording}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50"
              >
                {parsingVoice && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Extract Fields
              </button>
            </div>
          </div>

          {parsedPreview && (
            <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Detected Language: {parsedPreview.detected_language} · Review Before Applying
                </span>
                <span className="font-mono text-emerald-700 dark:text-emerald-300">
                  {parsedPreview.category}
                </span>
              </div>
              <p className="text-slate-700 dark:text-slate-300">
                <strong>English Translation:</strong> {parsedPreview.english_translation}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                <div className="p-2 rounded bg-white/70 dark:bg-slate-950/50">
                  Item: {parsedPreview.item_name}
                </div>
                <div className="p-2 rounded bg-white/70 dark:bg-slate-950/50">
                  Zone: {parsedPreview.location_zone}
                </div>
                <div className="p-2 rounded bg-white/70 dark:bg-slate-950/50">
                  Color: {parsedPreview.color || '—'}
                </div>
                <div className="p-2 rounded bg-white/70 dark:bg-slate-950/50">
                  Time: {parsedPreview.approximate_time_iso}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-slate-500 dark:text-slate-400">{parsedPreview.confidence_note}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setParsedPreview(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={applyParsedVoiceReport}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                  >
                    Confirm &amp; Fill Report
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Real-Time 6-Stage AI Matching Progress (Driven strictly by SSE backend events) */}
      {submitting && (
        <div className="rounded-xl border border-blue-300 dark:border-cyan-800 bg-white dark:bg-slate-900/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-white">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-cyan-400" />
              Live Multi-Agent AI Matching Sequence
            </div>
            <span className="font-mono text-xs text-slate-500">Backend SSE Stream</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MATCHING_STAGE_LABELS.map((stage) => {
              const ev = stageState[stage.key];
              const done = ev?.status === 'completed' || ev?.status === 'skipped';
              const running = ev?.status === 'running';
              return (
                <motion.div
                  key={stage.key}
                  initial={{ opacity: 0.7 }}
                  animate={{ opacity: 1 }}
                  className={`p-3 rounded-lg border text-xs ${
                    done
                      ? 'border-emerald-400/60 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : running
                        ? 'border-blue-500 dark:border-cyan-500 bg-blue-50/40 dark:bg-blue-950/20'
                        : 'border-slate-200 dark:border-slate-800 text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-white mb-1">
                    {done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : running ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-cyan-400 shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{stage.label}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                    {ev?.detail || 'Awaiting backend confirmation...'}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 sm:p-8 space-y-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Item Name *
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={isLost ? 'e.g., MacBook Pro 14-inch Space Black' : 'e.g., Black Wireless Earbuds Case'}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Category *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ItemCategory)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Brand (Optional)
            </label>
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g., Apple, Sony, Hydro Flask"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Primary Color
            </label>
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="e.g., Matte Black, Navy Blue"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Contact Preference
            </label>
            <select
              value={contactPreference}
              onChange={(e) => setContactPreference(e.target.value as 'in_app' | 'email' | 'phone')}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="in_app">In-App Relay (Private)</option>
              <option value="email">Campus Email</option>
              <option value="phone">Phone / SMS</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Detailed Description *
          </label>
          <textarea
            required
            minLength={10}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe appearance, model, size, case, or stickers. Avoid pasting full credit card or government ID numbers."
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Campus Zone *
            </label>
            <select
              value={locationZone}
              onChange={(e) => setLocationZone(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {CAMPUS_ZONES.map((z) => (
                <option key={z.name} value={z.name}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {isLost ? 'Last Seen Location *' : 'Found Location *'}
            </label>
            <input
              type="text"
              required
              value={specificLocation}
              onChange={(e) => setSpecificLocation(e.target.value)}
              placeholder="e.g., 2nd Floor Quiet Study Table B"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {isLost ? 'Date & Approximate Time *' : 'Found Date & Time *'}
            </label>
            <input
              type="datetime-local"
              required
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {isLost ? (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Visible Identifying Features
            </label>
            <input
              type="text"
              value={identifyingFeatures}
              onChange={(e) => setIdentifyingFeatures(e.target.value)}
              placeholder="e.g., Small dent near USB-C port, navy silicone sleeve"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Visible Condition *
              </label>
              <input
                type="text"
                required
                value={visibleCondition}
                onChange={(e) => setVisibleCondition(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Safe Storage Location *
              </label>
              <input
                type="text"
                required
                value={safeStorageLocation}
                onChange={(e) => setSafeStorageLocation(e.target.value)}
                placeholder="e.g., Library Circulation Desk / Locker #4"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        )}

        {/* Private Verification Notes */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
            <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
            {isLost ? 'Private Proof Details (Optional)' : 'Private Hidden Verification Facts (Recommended)'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Never published publicly. Used exclusively by Agent 3 (Ownership Verification) to test claimants.
          </p>
          <textarea
            rows={2}
            value={privateNotes}
            onChange={(e) => setPrivateNotes(e.target.value)}
            placeholder={
              isLost
                ? 'e.g., Wallpaper photo of Golden Gate Bridge, name written inside flap'
                : 'e.g., Contains library receipt inside pocket, engraved initials J.K. on back'
            }
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Private Image Uploader */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Item Photographs (Up to 4 · JPEG, PNG, WebP · Max 5MB each)
            </label>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {uploadedImages.length}/4 uploaded
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {uploadedImages.map((img) => (
              <div
                key={img.id}
                className="relative aspect-square rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-800 group"
              >
                {img.signed_url ? (
                  <img
                    src={img.signed_url}
                    alt="Uploaded item preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                    Stored
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(img.id)}
                  aria-label="Remove image"
                  className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-950/80 text-white hover:bg-red-600 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {uploadedImages.length < 4 && (
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDropUpload}
                className={`aspect-square rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition-all px-2 text-center ${
                  dragActive
                    ? 'border-cyan-400 bg-cyan-500/10 text-cyan-300'
                    : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-cyan-400 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-400'
                }`}
              >
                {uploading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ImagePlus className="w-5 h-5" />
                )}
                <span className="text-xs font-medium">
                  {uploading ? 'Uploading...' : dragActive ? 'Drop Photo' : 'Add or Drop Photo'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={uploading}
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isHighValue}
              onChange={(e) => setIsHighValue(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            High-value or sensitive item (requires administrator confirmation before release)
          </label>

          <button
            type="submit"
            disabled={submitting || uploading}
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {submitting
              ? 'Running 6-Stage AI Pipeline...'
              : isLost
                ? 'Submit Lost Report'
                : 'Submit Found Item'}
          </button>
        </div>
      </form>
    </div>
  );
}
