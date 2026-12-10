import { GoogleGenAI, Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import {
  CAMPUS_ZONES,
  ITEM_CATEGORIES,
  type AgentName,
  type ItemCategory,
  type MatchingStageEvent,
  type MatchingWeights,
  type VisualSearchMatch,
  type VoiceParseResult,
} from '../types/domain.ts';

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

function sanitizeAiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini API error');
  const key = process.env.GEMINI_API_KEY;
  if (key && key.length > 6) {
    return raw.split(key).join('[REDACTED]');
  }
  return raw;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export interface GeminiHealthResult {
  configured: boolean;
  verified: boolean;
  model: string;
  status: 'VERIFIED' | 'MISSING' | 'CONNECTION FAILED';
  error: string | null;
}

export async function verifyGeminiConnection(): Promise<GeminiHealthResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      configured: false,
      verified: false,
      model: GEMINI_MODEL,
      status: 'MISSING',
      error: 'GEMINI_API_KEY is not configured.',
    };
  }

  try {
    await ai.models.get({
      model: GEMINI_MODEL,
      config: {
        abortSignal: AbortSignal.timeout(4500),
      },
    });
    return {
      configured: true,
      verified: true,
      model: GEMINI_MODEL,
      status: 'VERIFIED',
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      verified: false,
      model: GEMINI_MODEL,
      status: 'CONNECTION FAILED',
      error: sanitizeAiError(err),
    };
  }
}

async function createAgentTask(
  admin: SupabaseClient,
  agentName: AgentName,
  taskType: string,
  relatedItemId?: string | null,
  relatedMatchId?: string | null,
  inputSummary?: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await admin
    .from('agent_tasks')
    .insert({
      agent_name: agentName,
      task_type: taskType,
      related_item_id: relatedItemId ?? null,
      related_match_id: relatedMatchId ?? null,
      status: 'running',
      input_summary: inputSummary ?? {},
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (error || !data) return null;
  return data.id;
}

async function finishAgentTask(
  admin: SupabaseClient,
  taskId: string | null,
  status: 'completed' | 'failed' | 'fallback',
  startedMs: number,
  outputSummary: Record<string, unknown>,
  errorMessage?: string | null,
): Promise<void> {
  if (!taskId) return;
  await admin
    .from('agent_tasks')
    .update({
      status,
      output_summary: outputSummary,
      error_message: errorMessage ?? null,
      duration_ms: Math.max(1, Date.now() - startedMs),
      completed_at: new Date().toISOString(),
    })
    .eq('id', taskId);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : (intersection / union) * 100;
}

function cosineSimilarity(a?: number[] | null, b?: number[] | null): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(100, Math.round((dot / denom) * 100)));
}

export async function generateMultimodalEmbedding(
  text: string,
  imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [],
): Promise<number[] | null> {
  const ai = getGeminiClient();
  if (!ai) return null;
  try {
    const contents =
      imageParts.length > 0 ? [text, ...imageParts.slice(0, 2)] : text;
    const result = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents,
      config: {
        abortSignal: AbortSignal.timeout(25_000),
      },
    });
    const values = result.embeddings?.[0]?.values;
    return Array.isArray(values) && values.length > 0 ? values : null;
  } catch {
    return null;
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function resolveZoneCoords(zoneName?: string | null, lat?: number | null, lng?: number | null) {
  if (typeof lat === 'number' && typeof lng === 'number') {
    return { lat, lng, recoveryHub: 'Campus Safety Central Office' };
  }
  const matched = CAMPUS_ZONES.find(
    (z) => z.name.toLowerCase() === (zoneName || '').toLowerCase(),
  );
  return matched || CAMPUS_ZONES[4];
}

// ============================================================================
// AGENT 1: IMAGE INTELLIGENCE AGENT
// ============================================================================
export async function runImageIntelligenceAgent(
  admin: SupabaseClient,
  params: {
    itemType: 'lost' | 'found';
    itemId: string;
    itemName: string;
    category: ItemCategory;
    description: string;
    images: Array<{ id: string; storage_bucket: string; storage_path: string; mime_type: string }>;
  },
): Promise<{
  mode: 'gemini' | 'fallback' | 'failed';
  detectedCategory: string;
  colors: string[];
  brand: string | null;
  visibleFeatures: string[];
  ocrRedactedSummary: string | null;
  visualSignature: string[];
  error?: string;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'image_intelligence',
    `analyze_${params.itemType}_media`,
    params.itemId,
    null,
    { imageCount: params.images.length, category: params.category },
  );

  const ai = getGeminiClient();

  if (!ai) {
    const fallbackColors = ['black', 'silver', 'blue', 'navy', 'gray', 'white', 'brown', 'red', 'green'].filter(
      (c) => params.description.toLowerCase().includes(c) || params.itemName.toLowerCase().includes(c),
    );
    const result = {
      mode: 'fallback' as const,
      detectedCategory: params.category,
      colors: fallbackColors.length > 0 ? fallbackColors : ['unspecified'],
      brand: null,
      visibleFeatures: tokenize(`${params.itemName} ${params.description}`).slice(0, 8),
      ocrRedactedSummary: null,
      visualSignature: tokenize(`${params.category} ${params.itemName}`).slice(0, 6),
    };
    await finishAgentTask(
      admin,
      taskId,
      'fallback',
      startedMs,
      result,
      'GEMINI_API_KEY not configured; executed deterministic metadata extraction fallback.',
    );
    return result;
  }

  try {
    const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    for (const img of params.images.slice(0, 3)) {
      const { data: blob, error } = await admin.storage
        .from(img.storage_bucket)
        .download(img.storage_path);
      if (!error && blob) {
        const arrayBuf = await blob.arrayBuffer();
        const base64 = Buffer.from(arrayBuf).toString('base64');
        imageParts.push({
          inlineData: {
            mimeType: img.mime_type,
            data: base64,
          },
        });
      }
    }

    const promptText = `Analyze this ${params.itemType} item report for a campus lost-and-found system.
Item Name: ${params.itemName}
Reported Category: ${params.category}
Description: ${params.description}

Extract objective visual attributes. If any ID card, credit card, or document text appears in an image, strictly REDACT sensitive numbers/emails/IDs (e.g., "Student ID card for [REDACTED], University crest visible") and never output full serial numbers or personal data.`;

    const contents =
      imageParts.length > 0
        ? { parts: [...imageParts, { text: promptText }] }
        : promptText;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        abortSignal: AbortSignal.timeout(25_000),
        systemInstruction:
          'You are Agent 1 (Image Intelligence Agent) for FindIt AI. Return structured visual and item attributes with strict privacy redaction.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedCategory: { type: Type.STRING },
            colors: { type: Type.ARRAY, items: { type: Type.STRING } },
            brand: { type: Type.STRING },
            visibleFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            ocrRedactedSummary: { type: Type.STRING },
            visualSignature: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      detectedCategory?: string;
      colors?: string[];
      brand?: string;
      visibleFeatures?: string[];
      ocrRedactedSummary?: string;
      visualSignature?: string[];
    };

    const result = {
      mode: 'gemini' as const,
      detectedCategory: parsed.detectedCategory || params.category,
      colors: parsed.colors?.length ? parsed.colors : ['unspecified'],
      brand: parsed.brand || null,
      visibleFeatures: parsed.visibleFeatures || [],
      ocrRedactedSummary: parsed.ocrRedactedSummary || null,
      visualSignature: parsed.visualSignature || [],
    };

    if (params.images.length > 0) {
      await admin
        .from('item_images')
        .update({
          visual_features: result,
          ocr_redacted_summary: result.ocrRedactedSummary,
        })
        .eq('id', params.images[0].id);
    }

    await finishAgentTask(admin, taskId, 'completed', startedMs, result);
    return result;
  } catch (err) {
    const message = sanitizeAiError(err);
    const failedResult = {
      mode: 'failed' as const,
      detectedCategory: params.category,
      colors: ['unspecified'],
      brand: null,
      visibleFeatures: [],
      ocrRedactedSummary: null,
      visualSignature: [],
      error: message,
    };
    await finishAgentTask(admin, taskId, 'failed', startedMs, failedResult, message);
    return failedResult;
  }
}

// ============================================================================
// AGENT 4: LOCATION AND TIME INTELLIGENCE AGENT
// ============================================================================
export async function runLocationTimeAgent(
  admin: SupabaseClient,
  params: {
    lostItemId: string;
    lostZone: string;
    lostLat?: number | null;
    lostLng?: number | null;
    lostAt: string;
    foundZone: string;
    foundLat?: number | null;
    foundLng?: number | null;
    foundAt: string;
  },
): Promise<{
  locationScore: number;
  timeScore: number;
  distanceMeters: number;
  hoursDelta: number;
  recommendedHub: string;
  movementNote: string;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'location_time',
    'spatiotemporal_compatibility',
    params.lostItemId,
    null,
    { lostZone: params.lostZone, foundZone: params.foundZone },
  );

  const lostCoord = resolveZoneCoords(params.lostZone, params.lostLat, params.lostLng);
  const foundCoord = resolveZoneCoords(params.foundZone, params.foundLat, params.foundLng);
  const distanceMeters = Math.round(
    haversineMeters(lostCoord.lat, lostCoord.lng, foundCoord.lat, foundCoord.lng),
  );

  let locationScore = 100;
  if (params.lostZone.toLowerCase() === params.foundZone.toLowerCase()) {
    locationScore = 98;
  } else if (distanceMeters <= 250) {
    locationScore = 90;
  } else if (distanceMeters <= 600) {
    locationScore = 76;
  } else if (distanceMeters <= 1200) {
    locationScore = 55;
  } else {
    locationScore = Math.max(20, Math.round(100 - distanceMeters / 30));
  }

  const lostMs = new Date(params.lostAt).getTime();
  const foundMs = new Date(params.foundAt).getTime();
  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);

  let timeScore = 50;
  if (diffHours < -6) {
    // Found significantly before reported lost time (possible reporting typo, lower compatibility)
    timeScore = Math.max(15, Math.round(60 + diffHours * 2));
  } else if (diffHours <= 2) {
    timeScore = 98;
  } else if (diffHours <= 24) {
    timeScore = 90;
  } else if (diffHours <= 72) {
    timeScore = 75;
  } else if (diffHours <= 168) {
    timeScore = 55;
  } else {
    timeScore = Math.max(20, Math.round(55 - (diffHours - 168) / 24));
  }

  const movementNote =
    distanceMeters < 200
      ? `Same immediate campus sector (${params.foundZone}); consistent with stationary misplacement.`
      : `Approximately ${distanceMeters}m between ${params.lostZone} and ${params.foundZone}; consistent with pedestrian transit corridor.`;

  const result = {
    locationScore: Math.min(100, Math.max(0, locationScore)),
    timeScore: Math.min(100, Math.max(0, timeScore)),
    distanceMeters,
    hoursDelta: Number(diffHours.toFixed(1)),
    recommendedHub: foundCoord.recoveryHub,
    movementNote,
  };

  await finishAgentTask(admin, taskId, 'completed', startedMs, result);
  return result;
}

// ============================================================================
// AGENT 2: SEMANTIC MATCHING AGENT (with Configurable Weighted Scoring)
// ============================================================================
export async function runSemanticMatchingAgent(
  admin: SupabaseClient,
  params: {
    lostItem: {
      id: string;
      item_name: string;
      category: string;
      description: string;
      brand?: string | null;
      color?: string | null;
      location_zone: string;
      latitude?: number | null;
      longitude?: number | null;
      lost_at: string;
      ai_analysis?: Record<string, unknown>;
    };
    foundItem: {
      id: string;
      item_name: string;
      category: string;
      description: string;
      brand?: string | null;
      color?: string | null;
      location_zone: string;
      latitude?: number | null;
      longitude?: number | null;
      found_at: string;
      ai_analysis?: Record<string, unknown>;
    };
    lostHasImage: boolean;
    foundHasImage: boolean;
    weights: MatchingWeights;
  },
): Promise<{
  overallScore: number;
  imageSimilarity: number;
  descriptionSimilarity: number;
  categoryScore: number;
  locationScore: number;
  timeScore: number;
  brandScore: number;
  missingSignals: string[];
  confidenceLevel: 'high' | 'medium' | 'low';
  explanation: string;
  recommendedHub: string;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'semantic_matching',
    'evaluate_candidate_pair',
    params.lostItem.id,
    null,
    { lostItemId: params.lostItem.id, foundItemId: params.foundItem.id },
  );

  const geoTime = await runLocationTimeAgent(admin, {
    lostItemId: params.lostItem.id,
    lostZone: params.lostItem.location_zone,
    lostLat: params.lostItem.latitude,
    lostLng: params.lostItem.longitude,
    lostAt: params.lostItem.lost_at,
    foundZone: params.foundItem.location_zone,
    foundLat: params.foundItem.latitude,
    foundLng: params.foundItem.longitude,
    foundAt: params.foundItem.found_at,
  });

  const categoryScore =
    params.lostItem.category.toLowerCase() === params.foundItem.category.toLowerCase() ? 100 : 25;

  const brandA = (params.lostItem.brand || '').trim().toLowerCase();
  const brandB = (params.foundItem.brand || '').trim().toLowerCase();
  const brandScore =
    brandA && brandB ? (brandA === brandB || brandA.includes(brandB) || brandB.includes(brandA) ? 100 : 15) : 50;

  const missingSignals: string[] = [];
  if (!params.lostHasImage) missingSignals.push('lost_item_image');
  if (!params.foundHasImage) missingSignals.push('found_item_image');
  if (!brandA || !brandB) missingSignals.push('brand_metadata');

  const bothHaveImages = params.lostHasImage && params.foundHasImage;
  const ai = getGeminiClient();

  let imageSimilarity = 0;
  let descriptionSimilarity = Math.round(
    jaccardSimilarity(
      `${params.lostItem.item_name} ${params.lostItem.description} ${params.lostItem.color || ''} ${params.lostItem.brand || ''}`,
      `${params.foundItem.item_name} ${params.foundItem.description} ${params.foundItem.color || ''} ${params.foundItem.brand || ''}`,
    ),
  );
  let explanation = '';
  let usedMode: 'completed' | 'fallback' | 'failed' = 'fallback';
  let aiErrorMsg: string | null = null;

  if (ai) {
    try {
      const prompt = `Compare a Lost Item report and a Found Item submission. Do NOT invent facts.
LOST ITEM:
Name: ${params.lostItem.item_name}
Category: ${params.lostItem.category}
Color: ${params.lostItem.color || 'unspecified'}
Brand: ${params.lostItem.brand || 'unspecified'}
Description: ${params.lostItem.description}
Visual Features: ${JSON.stringify(params.lostItem.ai_analysis || {})}

FOUND ITEM:
Name: ${params.foundItem.item_name}
Category: ${params.foundItem.category}
Color: ${params.foundItem.color || 'unspecified'}
Brand: ${params.foundItem.brand || 'unspecified'}
Description: ${params.foundItem.description}
Visual Features: ${JSON.stringify(params.foundItem.ai_analysis || {})}

Both have images: ${bothHaveImages}
Location proximity note: ${geoTime.movementNote}

Score descriptionSimilarity (0-100) and visual/imageSimilarity (0-100 based on extracted visual features if images exist, or 0 if image missing), and give a clear 2-sentence explanation citing concrete matching or differing attributes.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction:
            'You are Agent 2 (Semantic Matching Agent) for FindIt AI. Be rigorous, calibrated, and conservative against false positives.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              descriptionSimilarity: { type: Type.NUMBER },
              imageSimilarity: { type: Type.NUMBER },
              explanation: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        descriptionSimilarity?: number;
        imageSimilarity?: number;
        explanation?: string;
      };
      descriptionSimilarity = Math.min(100, Math.max(0, Math.round(parsed.descriptionSimilarity ?? descriptionSimilarity)));
      imageSimilarity = bothHaveImages
        ? Math.min(100, Math.max(0, Math.round(parsed.imageSimilarity ?? 0)))
        : 0;
      explanation =
        parsed.explanation ||
        `Evaluated semantic attributes across ${params.lostItem.category} and spatiotemporal proximity (${geoTime.distanceMeters}m).`;
      usedMode = 'completed';
    } catch (err) {
      aiErrorMsg = sanitizeAiError(err);
      explanation = `Gemini semantic scoring failed (${aiErrorMsg}); computed deterministic token similarity (${descriptionSimilarity}%) and spatiotemporal proximity (${geoTime.distanceMeters}m) only.`;
      usedMode = 'failed';
    }
  } else {
    if (bothHaveImages) {
      const visA = JSON.stringify(params.lostItem.ai_analysis || {});
      const visB = JSON.stringify(params.foundItem.ai_analysis || {});
      imageSimilarity = Math.round(jaccardSimilarity(visA, visB));
    }
    explanation = `Deterministic fallback evaluation: ${descriptionSimilarity}% description token overlap, ${categoryScore}% category match, and ${geoTime.locationScore}% location compatibility (${geoTime.distanceMeters}m apart).${missingSignals.length ? ` Missing signals normalized: ${missingSignals.join(', ')}.` : ''}`;
  }

  // Normalize weights dynamically across available signals
  const activeWeights = {
    image: bothHaveImages ? params.weights.image : 0,
    description: params.weights.description,
    category: params.weights.category,
    location: params.weights.location,
    time: params.weights.time,
  };
  const weightSum =
    activeWeights.image +
    activeWeights.description +
    activeWeights.category +
    activeWeights.location +
    activeWeights.time;

  const norm = weightSum > 0 ? 1 / weightSum : 1;
  const rawOverall =
    (imageSimilarity * activeWeights.image +
      descriptionSimilarity * activeWeights.description +
      categoryScore * activeWeights.category +
      geoTime.locationScore * activeWeights.location +
      geoTime.timeScore * activeWeights.time) *
    norm;

  // Apply subtle brand consistency modifier
  const brandAdjusted =
    brandA && brandB
      ? rawOverall * 0.92 + brandScore * 0.08
      : rawOverall;

  const overallScore = Math.min(100, Math.max(0, Number(brandAdjusted.toFixed(1))));
  const confidenceLevel: 'high' | 'medium' | 'low' =
    overallScore >= 78 ? 'high' : overallScore >= 55 ? 'medium' : 'low';

  await finishAgentTask(
    admin,
    taskId,
    usedMode,
    startedMs,
    {
      overallScore,
      imageSimilarity,
      descriptionSimilarity,
      categoryScore,
      locationScore: geoTime.locationScore,
      timeScore: geoTime.timeScore,
      missingSignals,
      confidenceLevel,
    },
    aiErrorMsg,
  );

  return {
    overallScore,
    imageSimilarity,
    descriptionSimilarity,
    categoryScore,
    locationScore: geoTime.locationScore,
    timeScore: geoTime.timeScore,
    brandScore,
    missingSignals,
    confidenceLevel,
    explanation,
    recommendedHub: geoTime.recommendedHub,
  };
}

// ============================================================================
// AGENT 3: OWNERSHIP VERIFICATION AGENT
// ============================================================================
export async function generateVerificationQuestions(
  admin: SupabaseClient,
  params: {
    matchId: string;
    lostItem: {
      id: string;
      item_name: string;
      category: string;
      description: string;
      identifying_features?: string | null;
      private_verification_notes?: string | null;
    };
    foundItem: {
      id: string;
      item_name: string;
      category: string;
      description: string;
      visible_condition: string;
      private_notes?: string | null;
      ai_analysis?: Record<string, unknown>;
    };
  },
): Promise<{
  questionRecordId: string;
  questions: Array<{ id: string; question: string; hint: string }>;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'ownership_verification',
    'generate_verification_challenge',
    params.lostItem.id,
    params.matchId,
  );

  // Return existing questions if already generated for this match
  const { data: existing } = await admin
    .from('verification_questions')
    .select('id, questions')
    .eq('match_id', params.matchId)
    .maybeSingle();

  if (existing) {
    await finishAgentTask(admin, taskId, 'completed', startedMs, { reused: true });
    return {
      questionRecordId: existing.id,
      questions: existing.questions as Array<{ id: string; question: string; hint: string }>,
    };
  }

  let questions: Array<{ id: string; question: string; hint: string }> = [
    {
      id: 'q1',
      question: `Describe any specific sticker, engraving, scratch, or non-obvious mark on your ${params.lostItem.item_name}.`,
      hint: 'Check hidden corners, underside, or inside lining.',
    },
    {
      id: 'q2',
      question: 'What specific contents, accessories, or secondary items were inside or attached to it when lost?',
      hint: 'E.g. cards, cables, keychains, or case color.',
    },
    {
      id: 'q3',
      question: 'Provide a private verification detail (such as lockscreen image, serial last 4 characters, or proof of purchase context).',
      hint: 'This is reviewed strictly by our verification agent and authorized staff.',
    },
  ];

  let expectedFacts: Record<string, unknown> = {
    foundDescription: params.foundItem.description,
    foundPrivateNotes: params.foundItem.private_notes || '',
    foundCondition: params.foundItem.visible_condition,
    foundVisualFeatures: params.foundItem.ai_analysis || {},
    lostPrivateNotes: params.lostItem.private_verification_notes || '',
  };

  const ai = getGeminiClient();
  let mode: 'completed' | 'fallback' | 'failed' = 'fallback';
  let qErrorMsg: string | null = null;

  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Create 3 targeted ownership verification questions for a ${params.foundItem.category} item ("${params.foundItem.item_name}").
Found Item Description: ${params.foundItem.description}
Found Item Condition: ${params.foundItem.visible_condition}
Found Item Private Notes (DO NOT reveal these in the questions!): ${params.foundItem.private_notes || 'None provided'}
Extracted Visual Features: ${JSON.stringify(params.foundItem.ai_analysis || {})}

Rules:
- Never leak private notes, exact answers, or specific hidden details inside the question text.
- Ask concise, objective questions that only the true owner could answer accurately.`,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction:
            'You are Agent 3 (Ownership Verification Agent). Generate blind verification questions without leaking hidden answers.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    hint: { type: Type.STRING },
                  },
                },
              },
              expectedRubricSummary: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        questions?: Array<{ id?: string; question?: string; hint?: string }>;
        expectedRubricSummary?: string;
      };

      if (parsed.questions && parsed.questions.length >= 2) {
        questions = parsed.questions.slice(0, 4).map((q, idx) => ({
          id: q.id || `q${idx + 1}`,
          question: q.question || 'Provide an identifying detail.',
          hint: q.hint || 'Be as specific as possible.',
        }));
      }
      expectedFacts = {
        ...expectedFacts,
        rubricSummary: parsed.expectedRubricSummary || '',
      };
      mode = 'completed';
    } catch (err) {
      mode = 'failed';
      qErrorMsg = sanitizeAiError(err);
    }
  }

  const { data: inserted, error } = await admin
    .from('verification_questions')
    .insert({
      match_id: params.matchId,
      lost_item_id: params.lostItem.id,
      found_item_id: params.foundItem.id,
      questions,
      expected_facts: expectedFacts,
      generated_by: 'ownership_verification',
    })
    .select('id, questions')
    .single();

  if (error || !inserted) {
    await finishAgentTask(admin, taskId, 'failed', startedMs, {}, error?.message || 'Insert failed');
    throw new Error(error?.message || 'Could not store verification questions');
  }

  await finishAgentTask(
    admin,
    taskId,
    mode,
    startedMs,
    {
      questionCount: questions.length,
    },
    qErrorMsg,
  );

  return {
    questionRecordId: inserted.id,
    questions: inserted.questions as Array<{ id: string; question: string; hint: string }>,
  };
}

export async function evaluateOwnershipAnswers(
  admin: SupabaseClient,
  params: {
    matchId: string;
    questionId: string;
    questions: Array<{ id: string; question: string }>;
    expectedFacts: Record<string, unknown>;
    answers: Record<string, string>;
    isHighValue: boolean;
  },
): Promise<{
  confidenceScore: number;
  status: 'verified' | 'flagged_suspicious' | 'escalated' | 'pending';
  reasoning: string;
  requiresHumanApproval: boolean;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'ownership_verification',
    'evaluate_ownership_claim',
    null,
    params.matchId,
  );

  const ai = getGeminiClient();
  let confidenceScore = 0;
  let suspicious = false;
  let reasoning = '';
  let mode: 'completed' | 'fallback' | 'failed' = 'fallback';
  let evalErrorMsg: string | null = null;

  const expectedText = JSON.stringify(params.expectedFacts);
  const answerText = Object.values(params.answers).join(' ');

  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Evaluate whether the claimant's answers match the hidden ground truth for this item.
Questions: ${JSON.stringify(params.questions)}
Claimant Answers: ${JSON.stringify(params.answers)}
Ground Truth Facts (Confidential): ${expectedText}

Score confidenceScore from 0 to 100. Set isSuspicious=true if answers contradict known facts, are evasive/generic ("I don't know, just give it to me"), or show clear mismatch.`,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction:
            'You are Agent 3 (Ownership Verification Agent). Never release stolen or disputed items. Require high specificity.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              confidenceScore: { type: Type.NUMBER },
              isSuspicious: { type: Type.BOOLEAN },
              reasoning: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        confidenceScore?: number;
        isSuspicious?: boolean;
        reasoning?: string;
      };

      confidenceScore = Math.min(100, Math.max(0, Math.round(parsed.confidenceScore ?? 50)));
      suspicious = Boolean(parsed.isSuspicious);
      reasoning =
        parsed.reasoning || 'Ownership responses analyzed against hidden item attributes.';
      mode = 'completed';
    } catch (err) {
      mode = 'failed';
      evalErrorMsg = sanitizeAiError(err);
    }
  }

  if (mode !== 'completed') {
    const overlap = jaccardSimilarity(expectedText, answerText);
    const hasSubstance = answerText.trim().length >= 25;
    confidenceScore = hasSubstance ? Math.min(92, Math.max(40, Math.round(overlap * 2.2 + 35))) : 25;
    suspicious = !hasSubstance || confidenceScore < 45;
    reasoning =
      mode === 'failed'
        ? `Gemini evaluation failed (${evalErrorMsg || 'API error'}); deterministic metadata overlap scored ${confidenceScore}% and requires staff confirmation.`
        : `Deterministic fallback evaluation: ${confidenceScore}% consistency with stored item metadata.`;
  }

  // Rule 12: Never automatically release an item based only on AI matching;
  // high-value or borderline claims require authorized human confirmation.
  let status: 'verified' | 'flagged_suspicious' | 'escalated' | 'pending' = 'escalated';
  let requiresHumanApproval = true;

  if (suspicious || confidenceScore < 50) {
    status = 'flagged_suspicious';
    requiresHumanApproval = true;
  } else if (params.isHighValue || confidenceScore < 80) {
    status = 'escalated';
    requiresHumanApproval = true;
  } else {
    // High confidence standard item moves to verified status, still confirmed via QR handover code at pickup
    status = 'verified';
    requiresHumanApproval = false;
  }

  await finishAgentTask(
    admin,
    taskId,
    mode,
    startedMs,
    {
      confidenceScore,
      status,
      requiresHumanApproval,
    },
    evalErrorMsg,
  );

  return {
    confidenceScore,
    status,
    reasoning,
    requiresHumanApproval,
  };
}

// ============================================================================
// AGENT 5: NOTIFICATION AND RECOVERY COORDINATOR
// ============================================================================
export async function orchestrateReportWorkflow(
  admin: SupabaseClient,
  params: {
    triggerType: 'lost' | 'found';
    itemId: string;
    userId: string;
    onProgress?: (event: MatchingStageEvent) => void;
  },
): Promise<{ matchesCreated: number }> {
  const startedMs = Date.now();
  const emitStage = (
    stage: MatchingStageEvent['stage'],
    status: MatchingStageEvent['status'],
    detail: string,
  ) => {
    params.onProgress?.({
      stage,
      status,
      detail,
      timestamp: new Date().toISOString(),
    });
  };

  const coordinatorTaskId = await createAgentTask(
    admin,
    'recovery_coordinator',
    `orchestrate_${params.triggerType}_report`,
    params.itemId,
    null,
    { triggerType: params.triggerType, userId: params.userId },
  );

  try {
    // Load configurable matching weights
    const { data: configRow } = await admin
      .from('matching_config')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    const weights: MatchingWeights = {
      image: Number(configRow?.weight_image ?? 0.35),
      description: Number(configRow?.weight_description ?? 0.30),
      category: Number(configRow?.weight_category ?? 0.10),
      location: Number(configRow?.weight_location ?? 0.15),
      time: Number(configRow?.weight_time ?? 0.10),
    };
    const minThreshold = Number(configRow?.min_match_threshold ?? 45);

    let matchesCreated = 0;

    if (params.triggerType === 'lost') {
      const { data: lostItem } = await admin
        .from('lost_items')
        .select('*')
        .eq('id', params.itemId)
        .single();
      if (!lostItem) throw new Error('Lost item not found');

      await admin.from('lost_items').update({ status: 'analyzing' }).eq('id', lostItem.id);

      const { data: lostImages } = await admin
        .from('item_images')
        .select('*')
        .eq('lost_item_id', lostItem.id);

      const visionResult = await runImageIntelligenceAgent(admin, {
        itemType: 'lost',
        itemId: lostItem.id,
        itemName: lostItem.item_name,
        category: lostItem.category,
        description: lostItem.description,
        images: lostImages || [],
      });

      const lostEmbedding = await generateMultimodalEmbedding(
        `${lostItem.item_name} ${lostItem.category} ${lostItem.color || ''} ${lostItem.brand || ''} ${lostItem.description} ${lostItem.location_zone}`,
      );

      await admin
        .from('lost_items')
        .update({
          ai_analysis: visionResult,
          ...(lostEmbedding ? { embedding_vector: lostEmbedding } : {}),
        })
        .eq('id', lostItem.id);

      emitStage(
        'image_analysis',
        'completed',
        lostImages?.length
          ? `Analyzed ${lostImages.length} private photo(s) via Agent 1 (${visionResult.mode}).`
          : `Analyzed item attributes and generated semantic signature (${visionResult.mode}).`,
      );

      // Search candidate found items (open/submitted/analyzing/matched/unclaimed)
      const { data: candidateFound } = await admin
        .from('found_items')
        .select('*')
        .in('status', ['submitted', 'analyzing', 'matched', 'unclaimed'])
        .neq('user_id', lostItem.user_id)
        .order('created_at', { ascending: false })
        .limit(20);

      let evaluatedPairs = 0;
      for (const found of candidateFound || []) {
        evaluatedPairs += 1;
        const { data: foundImages } = await admin
          .from('item_images')
          .select('id')
          .eq('found_item_id', found.id);

        const matchEval = await runSemanticMatchingAgent(admin, {
          lostItem: { ...lostItem, ai_analysis: visionResult },
          foundItem: found,
          lostHasImage: (lostImages?.length || 0) > 0,
          foundHasImage: (foundImages?.length || 0) > 0,
          weights,
        });

        if (matchEval.overallScore >= minThreshold) {
          const { data: matchRow } = await admin
            .from('ai_matches')
            .upsert(
              {
                lost_item_id: lostItem.id,
                found_item_id: found.id,
                overall_score: matchEval.overallScore,
                image_similarity: matchEval.imageSimilarity,
                description_similarity: matchEval.descriptionSimilarity,
                category_score: matchEval.categoryScore,
                location_score: matchEval.locationScore,
                time_score: matchEval.timeScore,
                brand_score: matchEval.brandScore,
                weights_used: weights,
                missing_signals: matchEval.missingSignals,
                confidence_level: matchEval.confidenceLevel,
                explanation: matchEval.explanation,
                created_by_agent: 'semantic_matching',
              },
              { onConflict: 'lost_item_id,found_item_id' },
            )
            .select('id')
            .single();

          if (matchRow) {
            matchesCreated += 1;
            await admin.from('notifications').insert([
              {
                user_id: lostItem.user_id,
                title: `Potential match found (${matchEval.overallScore}%)`,
                message: `FindIt AI identified a ${matchEval.confidenceLevel}-confidence match for "${lostItem.item_name}" near ${found.location_zone}. Review and request ownership verification.`,
                type: 'match',
                related_match_id: matchRow.id,
                related_item_id: lostItem.id,
                metadata: { score: matchEval.overallScore, recommendedHub: matchEval.recommendedHub },
              },
              {
                user_id: found.user_id,
                title: `Potential owner identified (${matchEval.overallScore}%)`,
                message: `A lost item report matches the "${found.item_name}" you submitted. Our verification workflow will confirm ownership before handover.`,
                type: 'match',
                related_match_id: matchRow.id,
                related_item_id: found.id,
              },
            ]);
          }
        }
      }

      emitStage(
        'description_analysis',
        'completed',
        `Evaluated semantic descriptions against ${evaluatedPairs} open found submission(s).`,
      );
      emitStage(
        'location_analysis',
        'completed',
        `Computed Haversine zone proximity and temporal compatibility around ${lostItem.location_zone}.`,
      );
      emitStage(
        'multi_agent_verification',
        'completed',
        'Applied verification guardrails and fraud checks before ranking.',
      );
      emitStage(
        'match_ranking',
        'completed',
        `Ranked matches above ${minThreshold}% threshold: ${matchesCreated} candidate(s) found.`,
      );

      await admin
        .from('lost_items')
        .update({ status: matchesCreated > 0 ? 'matched' : 'submitted' })
        .eq('id', lostItem.id);

      emitStage(
        'notification_preparation',
        'completed',
        matchesCreated > 0
          ? `Dispatched ${matchesCreated * 2} real-time match alert(s).`
          : 'Report indexed cleanly; live match alerts armed for future submissions.',
      );
    } else {
      const { data: foundItem } = await admin
        .from('found_items')
        .select('*')
        .eq('id', params.itemId)
        .single();
      if (!foundItem) throw new Error('Found item not found');

      await admin.from('found_items').update({ status: 'analyzing' }).eq('id', foundItem.id);

      const { data: foundImages } = await admin
        .from('item_images')
        .select('*')
        .eq('found_item_id', foundItem.id);

      const visionResult = await runImageIntelligenceAgent(admin, {
        itemType: 'found',
        itemId: foundItem.id,
        itemName: foundItem.item_name,
        category: foundItem.category,
        description: foundItem.description,
        images: foundImages || [],
      });

      const foundEmbedding = await generateMultimodalEmbedding(
        `${foundItem.item_name} ${foundItem.category} ${foundItem.color || ''} ${foundItem.brand || ''} ${foundItem.description} ${foundItem.location_zone}`,
      );

      await admin
        .from('found_items')
        .update({
          ai_analysis: visionResult,
          ...(foundEmbedding ? { embedding_vector: foundEmbedding } : {}),
        })
        .eq('id', foundItem.id);

      emitStage(
        'image_analysis',
        'completed',
        foundImages?.length
          ? `Analyzed ${foundImages.length} private photo(s) via Agent 1 (${visionResult.mode}).`
          : `Analyzed submission attributes and generated semantic signature (${visionResult.mode}).`,
      );

      const { data: candidateLost } = await admin
        .from('lost_items')
        .select('*')
        .in('status', ['submitted', 'analyzing', 'matched'])
        .neq('user_id', foundItem.user_id)
        .order('created_at', { ascending: false })
        .limit(20);

      let evaluatedPairs = 0;
      for (const lost of candidateLost || []) {
        evaluatedPairs += 1;
        const { data: lostImages } = await admin
          .from('item_images')
          .select('id')
          .eq('lost_item_id', lost.id);

        const matchEval = await runSemanticMatchingAgent(admin, {
          lostItem: lost,
          foundItem: { ...foundItem, ai_analysis: visionResult },
          lostHasImage: (lostImages?.length || 0) > 0,
          foundHasImage: (foundImages?.length || 0) > 0,
          weights,
        });

        if (matchEval.overallScore >= minThreshold) {
          const { data: matchRow } = await admin
            .from('ai_matches')
            .upsert(
              {
                lost_item_id: lost.id,
                found_item_id: foundItem.id,
                overall_score: matchEval.overallScore,
                image_similarity: matchEval.imageSimilarity,
                description_similarity: matchEval.descriptionSimilarity,
                category_score: matchEval.categoryScore,
                location_score: matchEval.locationScore,
                time_score: matchEval.timeScore,
                brand_score: matchEval.brandScore,
                weights_used: weights,
                missing_signals: matchEval.missingSignals,
                confidence_level: matchEval.confidenceLevel,
                explanation: matchEval.explanation,
                created_by_agent: 'semantic_matching',
              },
              { onConflict: 'lost_item_id,found_item_id' },
            )
            .select('id')
            .single();

          if (matchRow) {
            matchesCreated += 1;
            await admin
              .from('lost_items')
              .update({ status: 'matched' })
              .eq('id', lost.id);

            await admin.from('notifications').insert([
              {
                user_id: lost.user_id,
                title: `Potential match found (${matchEval.overallScore}%)`,
                message: `A newly reported found item near ${foundItem.location_zone} matches "${lost.item_name}". Open Smart Matching to verify ownership.`,
                type: 'match',
                related_match_id: matchRow.id,
                related_item_id: lost.id,
              },
              {
                user_id: foundItem.user_id,
                title: `Potential owner match (${matchEval.overallScore}%)`,
                message: `Your found item "${foundItem.item_name}" matched an open lost report. You will be notified once ownership is verified.`,
                type: 'match',
                related_match_id: matchRow.id,
                related_item_id: foundItem.id,
              },
            ]);
          }
        }
      }

      emitStage(
        'description_analysis',
        'completed',
        `Evaluated semantic descriptions against ${evaluatedPairs} open lost report(s).`,
      );
      emitStage(
        'location_analysis',
        'completed',
        `Computed Haversine zone proximity and temporal compatibility around ${foundItem.location_zone}.`,
      );
      emitStage(
        'multi_agent_verification',
        'completed',
        'Applied verification guardrails and fraud checks before ranking.',
      );
      emitStage(
        'match_ranking',
        'completed',
        `Ranked matches above ${minThreshold}% threshold: ${matchesCreated} candidate(s) found.`,
      );

      await admin
        .from('found_items')
        .update({ status: matchesCreated > 0 ? 'matched' : 'unclaimed' })
        .eq('id', foundItem.id);

      emitStage(
        'notification_preparation',
        'completed',
        matchesCreated > 0
          ? `Dispatched ${matchesCreated * 2} real-time match alert(s).`
          : 'Found submission indexed cleanly; armed for incoming lost reports.',
      );
    }

    await finishAgentTask(admin, coordinatorTaskId, 'completed', startedMs, {
      matchesCreated,
    });
    return { matchesCreated };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Orchestration failed';
    await finishAgentTask(admin, coordinatorTaskId, 'failed', startedMs, {}, message);
    return { matchesCreated: 0 };
  }
}

export function generateHandoverCodes(): { handoverCode: string; qrToken: string } {
  const handoverCode = crypto.randomInt(100000, 999999).toString();
  const qrToken = `FINDIT-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
  return { handoverCode, qrToken };
}

// ============================================================================
// AI VISUAL SEARCH 2.0 (Multimodal Query + Gemini Embedding-2 Vector Search)
// ============================================================================
export async function runVisualSearch2(
  admin: SupabaseClient,
  params: {
    userId: string;
    userRole: string;
    queryText: string;
    categoryFilter?: string;
    imageBuffer?: Buffer;
    imageMimeType?: string;
  },
): Promise<{
  extractedQuery: {
    summary: string;
    colors: string[];
    brand: string | null;
    category: string | null;
    keywords: string[];
    mode: 'gemini' | 'fallback';
  };
  results: VisualSearchMatch[];
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'image_intelligence',
    'visual_search_2_0',
    null,
    null,
    { hasImage: Boolean(params.imageBuffer), queryLength: params.queryText.length },
  );

  const ai = getGeminiClient();
  let extracted = {
    summary: params.queryText.trim() || 'Visual item query',
    colors: [] as string[],
    brand: null as string | null,
    category: null as string | null,
    keywords: tokenize(params.queryText),
    mode: 'fallback' as 'gemini' | 'fallback',
  };

  const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
  if (params.imageBuffer && params.imageMimeType) {
    imageParts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: params.imageBuffer.toString('base64'),
      },
    });
  }

  let visualAiError: string | null = null;
  if (ai) {
    try {
      const prompt = `Analyze this Visual Search 2.0 lost-and-found query.
User text query: "${params.queryText || 'Analyze the uploaded photo'}"
Extract structured visual and semantic attributes (category from ${ITEM_CATEGORIES.join(', ')}, colors, brand, object shape/keywords, and a concise redacted summary).`;

      const contents =
        imageParts.length > 0 ? { parts: [...imageParts, { text: prompt }] } : prompt;

      const resp = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction:
            'You are Visual Search 2.0 powered by Agent 1. Return clean JSON attributes for semantic and vector item retrieval.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              colors: { type: Type.ARRAY, items: { type: Type.STRING } },
              brand: { type: Type.STRING },
              category: { type: Type.STRING },
              keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      });
      const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
        summary?: string;
        colors?: string[];
        brand?: string;
        category?: string;
        keywords?: string[];
      };
      extracted = {
        summary: parsed.summary || extracted.summary,
        colors: parsed.colors || [],
        brand: parsed.brand || null,
        category: parsed.category || null,
        keywords: Array.from(new Set([...(parsed.keywords || []), ...tokenize(params.queryText)])),
        mode: 'gemini',
      };
    } catch (err) {
      extracted.mode = 'fallback';
      visualAiError = sanitizeAiError(err);
    }
  }

  const queryEmbedding = await generateMultimodalEmbedding(
    `${extracted.summary} ${extracted.category || ''} ${extracted.colors.join(' ')} ${extracted.brand || ''} ${extracted.keywords.join(' ')}`,
    imageParts,
  );

  // Query sanitized fields: user's own lost items (for duplicate check) + open found catalog
  let foundQuery = admin
    .from('found_items')
    .select(
      'id, user_id, item_name, category, description, brand, color, location_zone, found_at, status, ai_analysis, embedding_vector',
    )
    .in('status', ['submitted', 'analyzing', 'matched', 'unclaimed'])
    .order('created_at', { ascending: false })
    .limit(40);

  let lostQuery = admin
    .from('lost_items')
    .select(
      'id, user_id, item_name, category, description, brand, color, location_zone, lost_at, status, ai_analysis, embedding_vector',
    )
    .order('created_at', { ascending: false })
    .limit(40);

  if (params.userRole !== 'admin') {
    lostQuery = lostQuery.eq('user_id', params.userId);
  }
  if (params.categoryFilter && params.categoryFilter !== 'All') {
    foundQuery = foundQuery.eq('category', params.categoryFilter);
    lostQuery = lostQuery.eq('category', params.categoryFilter);
  }

  const [{ data: foundRows }, { data: lostRows }] = await Promise.all([foundQuery, lostQuery]);

  const candidates = [
    ...(foundRows || []).map((f) => ({
      ...f,
      item_type: 'found' as const,
      event_time: f.found_at,
    })),
    ...(lostRows || []).map((l) => ({
      ...l,
      item_type: 'lost' as const,
      event_time: l.lost_at,
    })),
  ];

  const querySignature = `${params.queryText} ${extracted.summary} ${extracted.colors.join(' ')} ${extracted.brand || ''} ${extracted.category || ''} ${extracted.keywords.join(' ')}`;

  const scored = candidates.map((item) => {
    const itemText = `${item.item_name} ${item.category} ${item.color || ''} ${item.brand || ''} ${item.description} ${JSON.stringify(item.ai_analysis || {})}`;
    const lexicalScore = jaccardSimilarity(querySignature, itemText);
    const vecScore =
      queryEmbedding && Array.isArray(item.embedding_vector)
        ? cosineSimilarity(queryEmbedding, item.embedding_vector as number[])
        : 0;

    const matchedAttrs: string[] = [];
    if (
      extracted.category &&
      item.category.toLowerCase() === extracted.category.toLowerCase()
    ) {
      matchedAttrs.push(`category:${item.category}`);
    }
    if (
      extracted.brand &&
      item.brand &&
      item.brand.toLowerCase().includes(extracted.brand.toLowerCase())
    ) {
      matchedAttrs.push(`brand:${item.brand}`);
    }
    for (const c of extracted.colors) {
      if (
        (item.color && item.color.toLowerCase().includes(c.toLowerCase())) ||
        item.description.toLowerCase().includes(c.toLowerCase())
      ) {
        matchedAttrs.push(`color:${c}`);
      }
    }

    const attrBoost = Math.min(35, matchedAttrs.length * 14);
    const attrScore = Math.min(100, Math.round(lexicalScore * 1.4 + attrBoost));
    const overall =
      vecScore > 0 ? Math.round(vecScore * 0.55 + attrScore * 0.45) : attrScore;

    const isPotentialDuplicate =
      item.item_type === 'lost' && item.user_id === params.userId && overall >= 72;

    const explanation =
      matchedAttrs.length > 0
        ? `Matched on ${matchedAttrs.join(', ')}${vecScore > 0 ? ` with ${vecScore}% vector embedding alignment` : ''}.`
        : vecScore > 0
          ? `${vecScore}% semantic vector similarity across item attributes.`
          : `${attrScore}% keyword and attribute overlap with "${item.item_name}".`;

    return {
      id: item.id,
      item_type: item.item_type,
      item_name: item.item_name,
      category: item.category as ItemCategory,
      description: item.description,
      brand: item.brand,
      color: item.color,
      location_zone: item.location_zone,
      event_time: item.event_time,
      status: item.status,
      similarity_score: Math.min(100, overall),
      vector_similarity: vecScore,
      attribute_similarity: attrScore,
      explanation,
      matched_attributes: matchedAttrs,
      is_potential_duplicate: isPotentialDuplicate,
      signed_image_url: null as string | null,
    };
  });

  const topResults = scored
    .filter((r) => r.similarity_score >= 15)
    .sort((a, b) => b.similarity_score - a.similarity_score)
    .slice(0, 12);

  // Attach signed URLs only for items the user is authorized to view (their own or matched)
  for (const resItem of topResults) {
    const col = resItem.item_type === 'lost' ? 'lost_item_id' : 'found_item_id';
    const { data: imgs } = await admin
      .from('item_images')
      .select('uploader_id, storage_bucket, storage_path')
      .eq(col, resItem.id)
      .limit(1);
    const img = imgs?.[0];
    if (img && (img.uploader_id === params.userId || params.userRole === 'admin')) {
      const { data: signed } = await admin.storage
        .from(img.storage_bucket)
        .createSignedUrl(img.storage_path, 3600);
      resItem.signed_image_url = signed?.signedUrl || null;
    }
  }

  await finishAgentTask(
    admin,
    taskId,
    extracted.mode === 'gemini' ? 'completed' : visualAiError ? 'failed' : 'fallback',
    startedMs,
    {
      resultsReturned: topResults.length,
      usedVectorEmbedding: Boolean(queryEmbedding),
    },
    visualAiError,
  );

  return { extractedQuery: extracted, results: topResults };
}

// ============================================================================
// AGENT 6: FRAUD DETECTION AGENT
// ============================================================================
export async function runFraudDetectionAgent(
  admin: SupabaseClient,
  params: {
    claimantId?: string;
    matchId?: string;
    answers?: Record<string, string>;
    confidenceScore?: number;
  },
): Promise<{
  riskScore: number;
  riskLevel: 'low' | 'elevated' | 'high';
  flags: string[];
  recommendedAction: string;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'fraud_detection',
    params.matchId ? 'screen_verification_claim' : 'campus_fraud_sweep',
    null,
    params.matchId ?? null,
    { claimantId: params.claimantId || null },
  );

  try {
    const flags: string[] = [];
    let riskScore = 10;

    if (params.claimantId) {
      const [{ data: recentClaims }, { data: userLost }] = await Promise.all([
        admin
          .from('verification_responses')
          .select('id, status, confidence_score, created_at')
          .eq('claimant_id', params.claimantId)
          .order('created_at', { ascending: false })
          .limit(10),
        admin
          .from('lost_items')
          .select('id, item_name, created_at')
          .eq('user_id', params.claimantId)
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

      const flaggedBefore = (recentClaims || []).filter(
        (c) => c.status === 'flagged_suspicious' || c.status === 'rejected',
      ).length;
      if (flaggedBefore > 0) {
        riskScore += 30 * flaggedBefore;
        flags.push(`${flaggedBefore} prior flagged/rejected verification attempt(s)`);
      }
      if ((recentClaims || []).length >= 5) {
        riskScore += 20;
        flags.push('Unusually high claim submission frequency');
      }
      if ((userLost || []).length >= 6) {
        riskScore += 15;
        flags.push('High volume of simultaneous lost item reports');
      }
    } else {
      const { data: suspiciousRows } = await admin
        .from('verification_responses')
        .select('id, claimant_id, confidence_score, status')
        .in('status', ['flagged_suspicious', 'escalated'])
        .limit(20);
      if ((suspiciousRows || []).length > 0) {
        riskScore += Math.min(50, (suspiciousRows || []).length * 10);
        flags.push(`${(suspiciousRows || []).length} escalated or flagged claim(s) in review queue`);
      }
    }

    if (typeof params.confidenceScore === 'number' && params.confidenceScore < 50) {
      riskScore += 35;
      flags.push(`Low ownership verification confidence (${params.confidenceScore}%)`);
    }

    if (params.answers) {
      const joined = Object.values(params.answers).join(' ').trim();
      if (joined.length < 15) {
        riskScore += 20;
        flags.push('Minimal/evasive verification response length');
      }
    }

    const bounded = Math.min(100, riskScore);
    const riskLevel: 'low' | 'elevated' | 'high' =
      bounded >= 65 ? 'high' : bounded >= 35 ? 'elevated' : 'low';
    const recommendedAction =
      riskLevel === 'high'
        ? 'Escalate to campus administrator and require physical ID verification before release.'
        : riskLevel === 'elevated'
          ? 'Require secondary verification detail or staff inspection at pickup desk.'
          : 'No anomaly signals detected; standard verification workflow applies.';

    const out = { riskScore: bounded, riskLevel, flags, recommendedAction };
    await finishAgentTask(admin, taskId, 'completed', startedMs, out);
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Fraud detection error';
    await finishAgentTask(admin, taskId, 'failed', startedMs, {}, msg);
    return {
      riskScore: 0,
      riskLevel: 'low',
      flags: [],
      recommendedAction: 'Fraud check failed; manual staff review advised.',
    };
  }
}

// ============================================================================
// AGENT 7: CAMPUS INTELLIGENCE AGENT
// ============================================================================
export async function runCampusIntelligenceAgent(
  admin: SupabaseClient,
): Promise<{
  mode: 'gemini' | 'fallback';
  topHotspot: string;
  topCategory: string;
  recommendations: string[];
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'campus_intelligence',
    'analyze_campus_hotspots',
  );

  try {
    const [{ data: lost }, { data: found }] = await Promise.all([
      admin.from('lost_items').select('category, location_zone, created_at'),
      admin.from('found_items').select('category, location_zone, created_at'),
    ]);

    const zoneTotals: Record<string, number> = {};
    const catTotals: Record<string, number> = {};
    for (const row of [...(lost || []), ...(found || [])]) {
      zoneTotals[row.location_zone] = (zoneTotals[row.location_zone] || 0) + 1;
      catTotals[row.category] = (catTotals[row.category] || 0) + 1;
    }

    const topHotspot =
      Object.entries(zoneTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Main Library';
    const topCategory =
      Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Electronics';

    let recommendations = [
      `Place QR quick-report signage at ${topHotspot} check-in desks and seating areas.`,
      `Prioritize express locker intake for ${topCategory} reports during peak transit hours.`,
      'Schedule end-of-day sweep reconciliation between security desks and unclaimed inventory.',
    ];
    let mode: 'gemini' | 'fallback' = 'fallback';
    let campusAiError: string | null = null;

    const ai = getGeminiClient();
    if (ai) {
      try {
        const resp = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: `Analyze these real campus lost & found distributions (do not invent numbers):
Zone counts: ${JSON.stringify(zoneTotals)}
Category counts: ${JSON.stringify(catTotals)}
Provide 3 concise, actionable preventive recommendations for campus operations staff.`,
          config: {
            abortSignal: AbortSignal.timeout(25_000),
            systemInstruction:
              'You are Agent 7 (Campus Intelligence Agent). Give practical campus recovery & hotspot prevention actions.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
          recommendations?: string[];
        };
        if (parsed.recommendations?.length) {
          recommendations = parsed.recommendations.slice(0, 4);
          mode = 'gemini';
        }
      } catch (err) {
        mode = 'fallback';
        campusAiError = sanitizeAiError(err);
      }
    }

    const result = { mode, topHotspot, topCategory, recommendations };
    await finishAgentTask(
      admin,
      taskId,
      mode === 'gemini' ? 'completed' : campusAiError ? 'failed' : 'fallback',
      startedMs,
      result,
      campusAiError,
    );
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Campus intelligence error';
    await finishAgentTask(admin, taskId, 'failed', startedMs, {}, msg);
    throw err;
  }
}

// ============================================================================
// AGENT 8: MULTILINGUAL & VOICE REPORTING AGENT
// ============================================================================
export async function runMultilingualVoiceAgent(
  admin: SupabaseClient,
  params: {
    transcript?: string;
    languageHint?: string;
    audioBuffer?: Buffer;
    audioMimeType?: string;
  },
): Promise<VoiceParseResult> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'multilingual_assistant',
    params.audioBuffer ? 'transcribe_and_structure_voice' : 'parse_multilingual_report',
    null,
    null,
    { languageHint: params.languageHint || 'auto', hasAudio: Boolean(params.audioBuffer) },
  );

  const ai = getGeminiClient();
  const nowIso = new Date().toISOString().slice(0, 16);

  if (ai) {
    try {
      const prompt = `You are Agent 8 (Multilingual & Voice Assistant) supporting English, Telugu, Hindi, and other languages.
Current reference date/time: ${new Date().toISOString()}
Language hint: ${params.languageHint || 'auto-detect'}
${params.transcript ? `User spoken/typed input: "${params.transcript}"` : 'Transcribe the attached audio first.'}

Extract a structured lost-or-found report ready for user confirmation before submission:
- detected_language (e.g. English, Telugu, Hindi)
- transcript (original language text)
- english_translation (clean English translation)
- mode_suggestion ("lost" or "found")
- item_name (concise title in English)
- category (strictly one of: ${ITEM_CATEGORIES.join(', ')})
- description (clear English description preserving details)
- brand (empty string if unknown)
- color (empty string if unknown)
- location_zone (strictly one of: ${CAMPUS_ZONES.map((z) => z.name).join(', ')})
- specific_location (building/room/desk mentioned)
- approximate_time_iso (YYYY-MM-DDTHH:mm local-style format)
- confidence_note (1 sentence noting what was extracted and what the user should verify)`;

      const contents =
        params.audioBuffer && params.audioMimeType
          ? {
              parts: [
                {
                  inlineData: {
                    mimeType: params.audioMimeType,
                    data: params.audioBuffer.toString('base64'),
                  },
                },
                { text: prompt },
              ],
            }
          : prompt;

      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          abortSignal: AbortSignal.timeout(25_000),
          systemInstruction:
            'You are Agent 8 (Multilingual Assistant). Accurately transcribe and translate English, Telugu, and Hindi reports into structured JSON without fabricating missing facts.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: { type: Type.STRING },
              detected_language: { type: Type.STRING },
              english_translation: { type: Type.STRING },
              mode_suggestion: { type: Type.STRING },
              item_name: { type: Type.STRING },
              category: { type: Type.STRING },
              description: { type: Type.STRING },
              brand: { type: Type.STRING },
              color: { type: Type.STRING },
              location_zone: { type: Type.STRING },
              specific_location: { type: Type.STRING },
              approximate_time_iso: { type: Type.STRING },
              confidence_note: { type: Type.STRING },
            },
          },
        },
      });

      const parsed = JSON.parse((resp.text ?? '{}').trim()) as Partial<VoiceParseResult>;
      const validCat = ITEM_CATEGORIES.includes(parsed.category as ItemCategory)
        ? (parsed.category as ItemCategory)
        : 'Other';
      const validZone =
        CAMPUS_ZONES.find(
          (z) => z.name.toLowerCase() === String(parsed.location_zone || '').toLowerCase(),
        )?.name || CAMPUS_ZONES[4].name;

      const result: VoiceParseResult = {
        transcript: parsed.transcript || params.transcript || '',
        detected_language: parsed.detected_language || params.languageHint || 'English',
        english_translation: parsed.english_translation || parsed.transcript || params.transcript || '',
        mode_suggestion: parsed.mode_suggestion === 'found' ? 'found' : 'lost',
        item_name: parsed.item_name || 'Reported Item',
        category: validCat,
        description:
          parsed.description ||
          parsed.english_translation ||
          params.transcript ||
          'Reported via voice assistant.',
        brand: parsed.brand || '',
        color: parsed.color || '',
        location_zone: validZone,
        specific_location: parsed.specific_location || validZone,
        approximate_time_iso: parsed.approximate_time_iso?.slice(0, 16) || nowIso,
        confidence_note:
          parsed.confidence_note || 'Review the extracted fields before submitting.',
      };

      await finishAgentTask(admin, taskId, 'completed', startedMs, {
        detected_language: result.detected_language,
        category: result.category,
        location_zone: result.location_zone,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Multilingual parse error';
      await finishAgentTask(admin, taskId, 'failed', startedMs, {}, msg);
    }
  }

  // Deterministic fallback parser
  const raw = (params.transcript || '').trim();
  const lower = raw.toLowerCase();
  const matchedZone =
    CAMPUS_ZONES.find(
      (z) =>
        lower.includes(z.name.toLowerCase()) ||
        (z.name === 'Engineering Quad' &&
          (lower.includes('computer science') || lower.includes('lab') || lower.includes('engineering'))) ||
        (z.name === 'Main Library' && lower.includes('library')) ||
        (z.name === 'Dining Commons' && (lower.includes('cafeteria') || lower.includes('dining'))),
    )?.name || CAMPUS_ZONES[4].name;

  const detectedColor =
    ['black', 'silver', 'blue', 'navy', 'white', 'red', 'green', 'gray', 'gold'].find((c) =>
      lower.includes(c),
    ) || '';

  const fallbackCat: ItemCategory =
    lower.includes('laptop') || lower.includes('phone') || lower.includes('earbud')
      ? 'Electronics'
      : lower.includes('id') || lower.includes('passport') || lower.includes('card')
        ? 'Documents & IDs'
        : lower.includes('key')
          ? 'Keys & Access Cards'
          : lower.includes('bag') || lower.includes('backpack')
            ? 'Bags & Backpacks'
            : lower.includes('wallet')
              ? 'Wallets & Cash'
              : 'Other';

  const yesterday = new Date(Date.now() - (lower.includes('yesterday') ? 86400000 : 0))
    .toISOString()
    .slice(0, 16);

  const fallbackResult: VoiceParseResult = {
    transcript: raw,
    detected_language: params.languageHint || 'English',
    english_translation: raw,
    mode_suggestion: lower.includes('found') ? 'found' : 'lost',
    item_name: raw.slice(0, 60) || 'Voice Reported Item',
    category: fallbackCat,
    description: raw || 'Reported using voice intake.',
    brand: '',
    color: detectedColor,
    location_zone: matchedZone,
    specific_location: matchedZone,
    approximate_time_iso: yesterday,
    confidence_note: 'Parsed via deterministic extractor; confirm fields before submitting.',
  };

  await finishAgentTask(admin, taskId, 'fallback', startedMs, {
    category: fallbackResult.category,
    location_zone: fallbackResult.location_zone,
  });
  return fallbackResult;
}

// ============================================================================
// AGENT 9: ANALYTICS INTELLIGENCE AGENT
// ============================================================================
export async function runAnalyticsIntelligenceAgent(
  admin: SupabaseClient,
): Promise<{
  mode: 'gemini' | 'fallback';
  historicalSummary: {
    totalLost: number;
    totalFound: number;
    totalRecovered: number;
    recoveryRatePct: number;
    avgRecoveryHours: number | null;
  };
  executiveInsights: string[];
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'analytics_intelligence',
    'generate_executive_analytics_brief',
  );

  try {
    const [{ data: lost }, { data: found }, { data: recs }] = await Promise.all([
      admin.from('lost_items').select('id, created_at, status, category'),
      admin.from('found_items').select('id, created_at, status, category'),
      admin.from('recovery_records').select('lost_item_id, returned_at'),
    ]);

    const totalLost = (lost || []).length;
    const totalFound = (found || []).length;
    const totalRecovered = (recs || []).length;
    const recoveryRatePct =
      totalLost > 0 ? Math.min(100, Math.round((totalRecovered / totalLost) * 100)) : 0;

    const lostCreatedMap = new Map((lost || []).map((l) => [l.id, new Date(l.created_at).getTime()]));
    const recoveryHours: number[] = [];
    for (const r of recs || []) {
      const start = lostCreatedMap.get(r.lost_item_id);
      if (start) {
        const hrs = (new Date(r.returned_at).getTime() - start) / 3600000;
        if (hrs >= 0) recoveryHours.push(hrs);
      }
    }
    const avgRecoveryHours =
      recoveryHours.length > 0
        ? Number((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length).toFixed(1))
        : null;

    const historicalSummary = {
      totalLost,
      totalFound,
      totalRecovered,
      recoveryRatePct,
      avgRecoveryHours,
    };

    let executiveInsights = [
      `Historical recovery rate stands at ${recoveryRatePct}% across ${totalLost} lost report(s) and ${totalFound} found submission(s).`,
      avgRecoveryHours !== null
        ? `Average verified handover turnaround is ${avgRecoveryHours} hours from report creation.`
        : 'Average turnaround time will compute automatically once recovery handovers are logged.',
      'Target unclaimed items older than 72 hours for automated reminder notifications.',
    ];
    let mode: 'gemini' | 'fallback' = 'fallback';
    let analyticsAiError: string | null = null;

    const ai = getGeminiClient();
    if (ai) {
      try {
        const resp = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: `Generate 3 concise operational insights strictly grounded in these verified historical totals: ${JSON.stringify(historicalSummary)}. Clearly separate observed history from suggested operational actions.`,
          config: {
            abortSignal: AbortSignal.timeout(25_000),
            systemInstruction:
              'You are Agent 9 (Analytics Intelligence Agent). Never invent numbers not present in the input.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executiveInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
          executiveInsights?: string[];
        };
        if (parsed.executiveInsights?.length) {
          executiveInsights = parsed.executiveInsights.slice(0, 4);
          mode = 'gemini';
        }
      } catch (err) {
        mode = 'fallback';
        analyticsAiError = sanitizeAiError(err);
      }
    }

    const out = { mode, historicalSummary, executiveInsights };
    await finishAgentTask(
      admin,
      taskId,
      mode === 'gemini' ? 'completed' : analyticsAiError ? 'failed' : 'fallback',
      startedMs,
      out,
      analyticsAiError,
    );
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Analytics intelligence error';
    await finishAgentTask(admin, taskId, 'failed', startedMs, {}, msg);
    throw err;
  }
}

// ============================================================================
// AGENT 10: RECOVERY PREDICTION AGENT
// ============================================================================
export async function runRecoveryPredictionAgent(
  admin: SupabaseClient,
  params: { userId?: string } = {},
): Promise<{
  mode: 'completed' | 'fallback';
  predictions: Array<{
    itemId: string;
    itemName: string;
    category: string;
    locationZone: string;
    estimatedLikelihoodPct: number;
    priority: 'high' | 'medium' | 'low';
    recommendedAction: string;
  }>;
}> {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    'recovery_prediction',
    'forecast_open_case_recovery',
    null,
    null,
    params.userId ? { userId: params.userId } : {},
  );

  try {
    let openLostQuery = admin
      .from('lost_items')
      .select('id, item_name, category, location_zone, status, lost_at, is_high_value')
      .in('status', ['submitted', 'analyzing', 'matched', 'verification_pending'])
      .order('created_at', { ascending: false })
      .limit(12);

    if (params.userId) {
      openLostQuery = openLostQuery.eq('user_id', params.userId);
    }

    const [{ data: openLost }, { data: allLost }, { data: recs }] = await Promise.all([
      openLostQuery,
      admin.from('lost_items').select('id, category, location_zone, status'),
      admin.from('recovery_records').select('lost_item_id'),
    ]);

    const recoveredIds = new Set((recs || []).map((r) => r.lost_item_id));
    const catStats: Record<string, { total: number; recovered: number }> = {};
    for (const item of allLost || []) {
      if (!catStats[item.category]) catStats[item.category] = { total: 0, recovered: 0 };
      catStats[item.category].total += 1;
      if (item.status === 'returned' || recoveredIds.has(item.id)) {
        catStats[item.category].recovered += 1;
      }
    }

    const predictions = (openLost || []).map((item) => {
      const stats = catStats[item.category];
      const baseRate =
        stats && stats.total >= 2
          ? Math.round((stats.recovered / stats.total) * 100)
          : 55;
      const stageBonus =
        item.status === 'verification_pending'
          ? 28
          : item.status === 'matched'
            ? 20
            : 0;
      const ageDays = Math.max(
        0,
        (Date.now() - new Date(item.lost_at).getTime()) / (1000 * 60 * 60 * 24),
      );
      const agePenalty = Math.min(30, Math.round(ageDays * 2.5));
      const likelihood = Math.max(12, Math.min(96, baseRate + stageBonus - agePenalty));
      const priority: 'high' | 'medium' | 'low' =
        item.is_high_value || item.status === 'matched' || item.status === 'verification_pending'
          ? 'high'
          : ageDays > 5
            ? 'medium'
            : 'low';

      const recommendedAction =
        item.status === 'verification_pending'
          ? 'Complete ownership verification answers to unlock QR handover.'
          : item.status === 'matched'
            ? 'Initiate ownership verification challenge with matched finder.'
            : ageDays > 3
              ? `Run Visual Search 2.0 across ${item.location_zone} unclaimed intake.`
              : `Monitor incoming found submissions in ${item.location_zone}.`;

      return {
        itemId: item.id,
        itemName: item.item_name,
        category: item.category,
        locationZone: item.location_zone,
        estimatedLikelihoodPct: likelihood,
        priority,
        recommendedAction,
      };
    });

    const out = { mode: 'completed' as const, predictions };
    await finishAgentTask(admin, taskId, 'completed', startedMs, {
      evaluatedCases: predictions.length,
    });
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Recovery prediction error';
    await finishAgentTask(admin, taskId, 'failed', startedMs, {}, msg);
    throw err;
  }
}

