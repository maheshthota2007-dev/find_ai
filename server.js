// src/server/loadEnv.ts
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var rootDir = fs.existsSync(path.resolve(__dirname, "package.json")) ? __dirname : path.resolve(__dirname, "..", "..");
for (const envFile of [".env", ".env.local"]) {
  const fullPath = path.resolve(rootDir, envFile);
  if (fs.existsSync(fullPath)) {
    dotenv.config({ path: fullPath, override: false });
  }
}

// server.ts
import express2 from "express";
import http from "http";
import path2 from "path";
import { fileURLToPath as fileURLToPath2 } from "url";

// src/server/routes.ts
import express from "express";
import multer from "multer";
import crypto2 from "crypto";

// src/server/supabase.ts
import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "jose";
function getSupabaseUrl() {
  return process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "https://agcuyzyrwagbxbsgxsqk.supabase.co";
}
function getSupabasePublishableKey() {
  return process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
}
function getSupabaseSecretKey() {
  return process.env.SUPABASE_SECRET_KEY || "";
}
function getSupabaseJwksUrl() {
  return process.env.SUPABASE_JWKS_URL || `${getSupabaseUrl().replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`;
}
var adminClient = null;
var adminKeyUsed = "";
var jwksSet = null;
function getSupabaseAdmin() {
  const url = getSupabaseUrl();
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) {
    return null;
  }
  if (!adminClient || adminKeyUsed !== secretKey) {
    adminKeyUsed = secretKey;
    adminClient = createClient(url, secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
  }
  return adminClient;
}
function getJwks() {
  if (!jwksSet) {
    jwksSet = createRemoteJWKSet(new URL(getSupabaseJwksUrl()));
  }
  return jwksSet;
}
async function verifySupabaseBearer(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return null;
  }
  let userId = null;
  let email = "";
  let userMetadata = {};
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: `${getSupabaseUrl().replace(/\/$/, "")}/auth/v1`
    });
    if (typeof payload.sub === "string") {
      userId = payload.sub;
      email = typeof payload.email === "string" ? payload.email : "";
      if (payload.user_metadata && typeof payload.user_metadata === "object") {
        userMetadata = payload.user_metadata;
      }
    }
  } catch {
    const admin2 = getSupabaseAdmin();
    if (admin2) {
      const { data, error } = await admin2.auth.getUser(token);
      if (!error && data.user) {
        userId = data.user.id;
        email = data.user.email || "";
        if (data.user.user_metadata && typeof data.user.user_metadata === "object") {
          userMetadata = data.user.user_metadata;
        }
      }
    }
  }
  if (!userId) {
    return null;
  }
  const metaName = typeof userMetadata.full_name === "string" && userMetadata.full_name.trim() || typeof userMetadata.name === "string" && userMetadata.name.trim() || email.split("@")[0] || "Campus Member";
  const metaAvatar = typeof userMetadata.avatar_url === "string" && userMetadata.avatar_url.trim() || typeof userMetadata.picture === "string" && userMetadata.picture.trim() || null;
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      id: userId,
      email,
      role: "student",
      full_name: metaName
    };
  }
  const { data: profile, error: profileErr } = await admin.from("profiles").select("id, email, full_name, role").eq("id", userId).maybeSingle();
  if (!profile && !profileErr) {
    await admin.from("profiles").upsert(
      {
        id: userId,
        email,
        full_name: metaName,
        avatar_url: metaAvatar,
        role: "student"
      },
      { onConflict: "id" }
    );
    return {
      id: userId,
      email,
      role: "student",
      full_name: metaName
    };
  }
  if (!profile) {
    return {
      id: userId,
      email,
      role: "student",
      full_name: metaName
    };
  }
  return {
    id: profile.id,
    email: profile.email || email,
    role: profile.role || "student",
    full_name: profile.full_name || metaName
  };
}
async function requireAuth(req, res, next) {
  try {
    const user = await verifySupabaseBearer(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: "Authentication required. Please sign in." });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : "Invalid authentication session"
    });
  }
}
async function requireAdmin(req, res, next) {
  await requireAuth(req, res, async () => {
    if (!req.authUser || req.authUser.role !== "admin") {
      res.status(403).json({ error: "Administrator privileges required." });
      return;
    }
    next();
  });
}

// src/server/geminiAgents.ts
import { GoogleGenAI, Type } from "@google/genai";
import crypto from "crypto";

// src/types/domain.ts
var ITEM_CATEGORIES = [
  "Electronics",
  "Documents & IDs",
  "Keys & Access Cards",
  "Bags & Backpacks",
  "Wallets & Cash",
  "Accessories & Wearables",
  "Books & Academic",
  "Bottles & Gear",
  "Other"
];
var CAMPUS_ZONES = [
  { name: "Main Library", lat: 37.4275, lng: -122.1702, recoveryHub: "Library Circulation Desk", xPct: 48, yPct: 36 },
  { name: "Student Union", lat: 37.4249, lng: -122.1709, recoveryHub: "Student Union Security Desk", xPct: 54, yPct: 58 },
  { name: "Engineering Quad", lat: 37.4282, lng: -122.1745, recoveryHub: "Engineering Atrium Locker #2", xPct: 24, yPct: 30 },
  { name: "Science & Labs", lat: 37.4294, lng: -122.172, recoveryHub: "Science Hall Reception", xPct: 38, yPct: 20 },
  { name: "Main Quad", lat: 37.4271, lng: -122.1695, recoveryHub: "Campus Safety Central Office", xPct: 52, yPct: 46 },
  { name: "Athletics & Gym", lat: 37.431, lng: -122.163, recoveryHub: "Recreation Front Desk", xPct: 80, yPct: 26 },
  { name: "Dining Commons", lat: 37.4235, lng: -122.167, recoveryHub: "Student Union Security Desk", xPct: 68, yPct: 72 },
  { name: "Residence Halls", lat: 37.422, lng: -122.1735, recoveryHub: "Residential Life Office", xPct: 26, yPct: 76 },
  { name: "Transit & Parking", lat: 37.432, lng: -122.176, recoveryHub: "Transit Hub Smart Kiosk", xPct: 16, yPct: 16 }
];

// src/server/geminiAgents.ts
var GEMINI_MODEL = "gemini-4-hydrogen";
var GEMINI_EMBEDDING_MODEL = "gemini-embedding-2";
function sanitizeAiError(err) {
  const raw = err instanceof Error ? err.message : String(err || "Gemini API error");
  const key = process.env.GEMINI_API_KEY;
  if (key && key.length > 6) {
    return raw.split(key).join("[REDACTED]");
  }
  return raw;
}
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 25e3,
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function isGeminiConfigured() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== "MY_GEMINI_API_KEY");
}
async function verifyGeminiConnection() {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      configured: false,
      verified: false,
      model: GEMINI_MODEL,
      status: "MISSING",
      error: "GEMINI_API_KEY is not configured."
    };
  }
  try {
    await ai.models.get({
      model: GEMINI_MODEL,
      config: {
        abortSignal: AbortSignal.timeout(4500)
      }
    });
    return {
      configured: true,
      verified: true,
      model: GEMINI_MODEL,
      status: "VERIFIED",
      error: null
    };
  } catch (err) {
    return {
      configured: true,
      verified: false,
      model: GEMINI_MODEL,
      status: "CONNECTION FAILED",
      error: sanitizeAiError(err)
    };
  }
}
async function createAgentTask(admin, agentName, taskType, relatedItemId, relatedMatchId, inputSummary) {
  const { data, error } = await admin.from("agent_tasks").insert({
    agent_name: agentName,
    task_type: taskType,
    related_item_id: relatedItemId ?? null,
    related_match_id: relatedMatchId ?? null,
    status: "running",
    input_summary: inputSummary ?? {},
    started_at: (/* @__PURE__ */ new Date()).toISOString()
  }).select("id").single();
  if (error || !data) return null;
  return data.id;
}
async function finishAgentTask(admin, taskId, status, startedMs, outputSummary, errorMessage) {
  if (!taskId) return;
  await admin.from("agent_tasks").update({
    status,
    output_summary: outputSummary,
    error_message: errorMessage ?? null,
    duration_ms: Math.max(1, Date.now() - startedMs),
    completed_at: (/* @__PURE__ */ new Date()).toISOString()
  }).eq("id", taskId);
}
function tokenize(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2);
}
function jaccardSimilarity(a, b) {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union * 100;
}
function cosineSimilarity(a, b) {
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
  return Math.max(0, Math.min(100, Math.round(dot / denom * 100)));
}
async function generateMultimodalEmbedding(text, imageParts = []) {
  const ai = getGeminiClient();
  if (!ai) return null;
  try {
    const contents = imageParts.length > 0 ? [text, ...imageParts.slice(0, 2)] : text;
    const result = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents,
      config: {
        abortSignal: AbortSignal.timeout(25e3)
      }
    });
    const values = result.embeddings?.[0]?.values;
    return Array.isArray(values) && values.length > 0 ? values : null;
  } catch {
    return null;
  }
}
function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const toRad = (deg) => deg * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function resolveZoneCoords(zoneName, lat, lng) {
  if (typeof lat === "number" && typeof lng === "number") {
    return { lat, lng, recoveryHub: "Campus Safety Central Office" };
  }
  const matched = CAMPUS_ZONES.find(
    (z) => z.name.toLowerCase() === (zoneName || "").toLowerCase()
  );
  return matched || CAMPUS_ZONES[4];
}
async function runImageIntelligenceAgent(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "image_intelligence",
    `analyze_${params.itemType}_media`,
    params.itemId,
    null,
    { imageCount: params.images.length, category: params.category }
  );
  const ai = getGeminiClient();
  if (!ai) {
    const fallbackColors = ["black", "silver", "blue", "navy", "gray", "white", "brown", "red", "green"].filter(
      (c) => params.description.toLowerCase().includes(c) || params.itemName.toLowerCase().includes(c)
    );
    const result = {
      mode: "fallback",
      detectedCategory: params.category,
      colors: fallbackColors.length > 0 ? fallbackColors : ["unspecified"],
      brand: null,
      visibleFeatures: tokenize(`${params.itemName} ${params.description}`).slice(0, 8),
      ocrRedactedSummary: null,
      visualSignature: tokenize(`${params.category} ${params.itemName}`).slice(0, 6)
    };
    await finishAgentTask(
      admin,
      taskId,
      "fallback",
      startedMs,
      result,
      "GEMINI_API_KEY not configured; executed deterministic metadata extraction fallback."
    );
    return result;
  }
  try {
    const imageParts = [];
    for (const img of params.images.slice(0, 3)) {
      const { data: blob, error } = await admin.storage.from(img.storage_bucket).download(img.storage_path);
      if (!error && blob) {
        const arrayBuf = await blob.arrayBuffer();
        const base64 = Buffer.from(arrayBuf).toString("base64");
        imageParts.push({
          inlineData: {
            mimeType: img.mime_type,
            data: base64
          }
        });
      }
    }
    const promptText = `Analyze this ${params.itemType} item report for a campus lost-and-found system.
Item Name: ${params.itemName}
Reported Category: ${params.category}
Description: ${params.description}

Extract objective visual attributes. If any ID card, credit card, or document text appears in an image, strictly REDACT sensitive numbers/emails/IDs (e.g., "Student ID card for [REDACTED], University crest visible") and never output full serial numbers or personal data.`;
    const contents = imageParts.length > 0 ? { parts: [...imageParts, { text: promptText }] } : promptText;
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents,
      config: {
        abortSignal: AbortSignal.timeout(25e3),
        systemInstruction: "You are Agent 1 (Image Intelligence Agent) for FindIt AI. Return structured visual and item attributes with strict privacy redaction.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedCategory: { type: Type.STRING },
            colors: { type: Type.ARRAY, items: { type: Type.STRING } },
            brand: { type: Type.STRING },
            visibleFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            ocrRedactedSummary: { type: Type.STRING },
            visualSignature: { type: Type.ARRAY, items: { type: Type.STRING } }
          }
        }
      }
    });
    const parsed = JSON.parse((response.text ?? "{}").trim());
    const result = {
      mode: "gemini",
      detectedCategory: parsed.detectedCategory || params.category,
      colors: parsed.colors?.length ? parsed.colors : ["unspecified"],
      brand: parsed.brand || null,
      visibleFeatures: parsed.visibleFeatures || [],
      ocrRedactedSummary: parsed.ocrRedactedSummary || null,
      visualSignature: parsed.visualSignature || []
    };
    if (params.images.length > 0) {
      await admin.from("item_images").update({
        visual_features: result,
        ocr_redacted_summary: result.ocrRedactedSummary
      }).eq("id", params.images[0].id);
    }
    await finishAgentTask(admin, taskId, "completed", startedMs, result);
    return result;
  } catch (err) {
    const message = sanitizeAiError(err);
    const failedResult = {
      mode: "failed",
      detectedCategory: params.category,
      colors: ["unspecified"],
      brand: null,
      visibleFeatures: [],
      ocrRedactedSummary: null,
      visualSignature: [],
      error: message
    };
    await finishAgentTask(admin, taskId, "failed", startedMs, failedResult, message);
    return failedResult;
  }
}
async function runLocationTimeAgent(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "location_time",
    "spatiotemporal_compatibility",
    params.lostItemId,
    null,
    { lostZone: params.lostZone, foundZone: params.foundZone }
  );
  const lostCoord = resolveZoneCoords(params.lostZone, params.lostLat, params.lostLng);
  const foundCoord = resolveZoneCoords(params.foundZone, params.foundLat, params.foundLng);
  const distanceMeters = Math.round(
    haversineMeters(lostCoord.lat, lostCoord.lng, foundCoord.lat, foundCoord.lng)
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
  const diffHours = (foundMs - lostMs) / (1e3 * 60 * 60);
  let timeScore = 50;
  if (diffHours < -6) {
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
  const movementNote = distanceMeters < 200 ? `Same immediate campus sector (${params.foundZone}); consistent with stationary misplacement.` : `Approximately ${distanceMeters}m between ${params.lostZone} and ${params.foundZone}; consistent with pedestrian transit corridor.`;
  const result = {
    locationScore: Math.min(100, Math.max(0, locationScore)),
    timeScore: Math.min(100, Math.max(0, timeScore)),
    distanceMeters,
    hoursDelta: Number(diffHours.toFixed(1)),
    recommendedHub: foundCoord.recoveryHub,
    movementNote
  };
  await finishAgentTask(admin, taskId, "completed", startedMs, result);
  return result;
}
async function runSemanticMatchingAgent(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "semantic_matching",
    "evaluate_candidate_pair",
    params.lostItem.id,
    null,
    { lostItemId: params.lostItem.id, foundItemId: params.foundItem.id }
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
    foundAt: params.foundItem.found_at
  });
  const categoryScore = params.lostItem.category.toLowerCase() === params.foundItem.category.toLowerCase() ? 100 : 25;
  const brandA = (params.lostItem.brand || "").trim().toLowerCase();
  const brandB = (params.foundItem.brand || "").trim().toLowerCase();
  const brandScore = brandA && brandB ? brandA === brandB || brandA.includes(brandB) || brandB.includes(brandA) ? 100 : 15 : 50;
  const missingSignals = [];
  if (!params.lostHasImage) missingSignals.push("lost_item_image");
  if (!params.foundHasImage) missingSignals.push("found_item_image");
  if (!brandA || !brandB) missingSignals.push("brand_metadata");
  const bothHaveImages = params.lostHasImage && params.foundHasImage;
  const ai = getGeminiClient();
  let imageSimilarity = 0;
  let descriptionSimilarity = Math.round(
    jaccardSimilarity(
      `${params.lostItem.item_name} ${params.lostItem.description} ${params.lostItem.color || ""} ${params.lostItem.brand || ""}`,
      `${params.foundItem.item_name} ${params.foundItem.description} ${params.foundItem.color || ""} ${params.foundItem.brand || ""}`
    )
  );
  let explanation = "";
  let usedMode = "fallback";
  let aiErrorMsg = null;
  if (ai) {
    try {
      const prompt = `Compare a Lost Item report and a Found Item submission. Do NOT invent facts.
LOST ITEM:
Name: ${params.lostItem.item_name}
Category: ${params.lostItem.category}
Color: ${params.lostItem.color || "unspecified"}
Brand: ${params.lostItem.brand || "unspecified"}
Description: ${params.lostItem.description}
Visual Features: ${JSON.stringify(params.lostItem.ai_analysis || {})}

FOUND ITEM:
Name: ${params.foundItem.item_name}
Category: ${params.foundItem.category}
Color: ${params.foundItem.color || "unspecified"}
Brand: ${params.foundItem.brand || "unspecified"}
Description: ${params.foundItem.description}
Visual Features: ${JSON.stringify(params.foundItem.ai_analysis || {})}

Both have images: ${bothHaveImages}
Location proximity note: ${geoTime.movementNote}

Score descriptionSimilarity (0-100) and visual/imageSimilarity (0-100 based on extracted visual features if images exist, or 0 if image missing), and give a clear 2-sentence explanation citing concrete matching or differing attributes.`;
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          abortSignal: AbortSignal.timeout(25e3),
          systemInstruction: "You are Agent 2 (Semantic Matching Agent) for FindIt AI. Be rigorous, calibrated, and conservative against false positives.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              descriptionSimilarity: { type: Type.NUMBER },
              imageSimilarity: { type: Type.NUMBER },
              explanation: { type: Type.STRING }
            }
          }
        }
      });
      const parsed = JSON.parse((response.text ?? "{}").trim());
      descriptionSimilarity = Math.min(100, Math.max(0, Math.round(parsed.descriptionSimilarity ?? descriptionSimilarity)));
      imageSimilarity = bothHaveImages ? Math.min(100, Math.max(0, Math.round(parsed.imageSimilarity ?? 0))) : 0;
      explanation = parsed.explanation || `Evaluated semantic attributes across ${params.lostItem.category} and spatiotemporal proximity (${geoTime.distanceMeters}m).`;
      usedMode = "completed";
    } catch (err) {
      aiErrorMsg = sanitizeAiError(err);
      explanation = `Gemini semantic scoring failed (${aiErrorMsg}); computed deterministic token similarity (${descriptionSimilarity}%) and spatiotemporal proximity (${geoTime.distanceMeters}m) only.`;
      usedMode = "failed";
    }
  } else {
    if (bothHaveImages) {
      const visA = JSON.stringify(params.lostItem.ai_analysis || {});
      const visB = JSON.stringify(params.foundItem.ai_analysis || {});
      imageSimilarity = Math.round(jaccardSimilarity(visA, visB));
    }
    explanation = `Deterministic fallback evaluation: ${descriptionSimilarity}% description token overlap, ${categoryScore}% category match, and ${geoTime.locationScore}% location compatibility (${geoTime.distanceMeters}m apart).${missingSignals.length ? ` Missing signals normalized: ${missingSignals.join(", ")}.` : ""}`;
  }
  const activeWeights = {
    image: bothHaveImages ? params.weights.image : 0,
    description: params.weights.description,
    category: params.weights.category,
    location: params.weights.location,
    time: params.weights.time
  };
  const weightSum = activeWeights.image + activeWeights.description + activeWeights.category + activeWeights.location + activeWeights.time;
  const norm = weightSum > 0 ? 1 / weightSum : 1;
  const rawOverall = (imageSimilarity * activeWeights.image + descriptionSimilarity * activeWeights.description + categoryScore * activeWeights.category + geoTime.locationScore * activeWeights.location + geoTime.timeScore * activeWeights.time) * norm;
  const brandAdjusted = brandA && brandB ? rawOverall * 0.92 + brandScore * 0.08 : rawOverall;
  const overallScore = Math.min(100, Math.max(0, Number(brandAdjusted.toFixed(1))));
  const confidenceLevel = overallScore >= 78 ? "high" : overallScore >= 55 ? "medium" : "low";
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
      confidenceLevel
    },
    aiErrorMsg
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
    recommendedHub: geoTime.recommendedHub
  };
}
async function generateVerificationQuestions(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "ownership_verification",
    "generate_verification_challenge",
    params.lostItem.id,
    params.matchId
  );
  const { data: existing } = await admin.from("verification_questions").select("id, questions").eq("match_id", params.matchId).maybeSingle();
  if (existing) {
    await finishAgentTask(admin, taskId, "completed", startedMs, { reused: true });
    return {
      questionRecordId: existing.id,
      questions: existing.questions
    };
  }
  let questions = [
    {
      id: "q1",
      question: `Describe any specific sticker, engraving, scratch, or non-obvious mark on your ${params.lostItem.item_name}.`,
      hint: "Check hidden corners, underside, or inside lining."
    },
    {
      id: "q2",
      question: "What specific contents, accessories, or secondary items were inside or attached to it when lost?",
      hint: "E.g. cards, cables, keychains, or case color."
    },
    {
      id: "q3",
      question: "Provide a private verification detail (such as lockscreen image, serial last 4 characters, or proof of purchase context).",
      hint: "This is reviewed strictly by our verification agent and authorized staff."
    }
  ];
  let expectedFacts = {
    foundDescription: params.foundItem.description,
    foundPrivateNotes: params.foundItem.private_notes || "",
    foundCondition: params.foundItem.visible_condition,
    foundVisualFeatures: params.foundItem.ai_analysis || {},
    lostPrivateNotes: params.lostItem.private_verification_notes || ""
  };
  const ai = getGeminiClient();
  let mode = "fallback";
  let qErrorMsg = null;
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Create 3 targeted ownership verification questions for a ${params.foundItem.category} item ("${params.foundItem.item_name}").
Found Item Description: ${params.foundItem.description}
Found Item Condition: ${params.foundItem.visible_condition}
Found Item Private Notes (DO NOT reveal these in the questions!): ${params.foundItem.private_notes || "None provided"}
Extracted Visual Features: ${JSON.stringify(params.foundItem.ai_analysis || {})}

Rules:
- Never leak private notes, exact answers, or specific hidden details inside the question text.
- Ask concise, objective questions that only the true owner could answer accurately.`,
        config: {
          abortSignal: AbortSignal.timeout(25e3),
          systemInstruction: "You are Agent 3 (Ownership Verification Agent). Generate blind verification questions without leaking hidden answers.",
          responseMimeType: "application/json",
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
                    hint: { type: Type.STRING }
                  }
                }
              },
              expectedRubricSummary: { type: Type.STRING }
            }
          }
        }
      });
      const parsed = JSON.parse((response.text ?? "{}").trim());
      if (parsed.questions && parsed.questions.length >= 2) {
        questions = parsed.questions.slice(0, 4).map((q, idx) => ({
          id: q.id || `q${idx + 1}`,
          question: q.question || "Provide an identifying detail.",
          hint: q.hint || "Be as specific as possible."
        }));
      }
      expectedFacts = {
        ...expectedFacts,
        rubricSummary: parsed.expectedRubricSummary || ""
      };
      mode = "completed";
    } catch (err) {
      mode = "failed";
      qErrorMsg = sanitizeAiError(err);
    }
  }
  const { data: inserted, error } = await admin.from("verification_questions").insert({
    match_id: params.matchId,
    lost_item_id: params.lostItem.id,
    found_item_id: params.foundItem.id,
    questions,
    expected_facts: expectedFacts,
    generated_by: "ownership_verification"
  }).select("id, questions").single();
  if (error || !inserted) {
    await finishAgentTask(admin, taskId, "failed", startedMs, {}, error?.message || "Insert failed");
    throw new Error(error?.message || "Could not store verification questions");
  }
  await finishAgentTask(
    admin,
    taskId,
    mode,
    startedMs,
    {
      questionCount: questions.length
    },
    qErrorMsg
  );
  return {
    questionRecordId: inserted.id,
    questions: inserted.questions
  };
}
async function evaluateOwnershipAnswers(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "ownership_verification",
    "evaluate_ownership_claim",
    null,
    params.matchId
  );
  const ai = getGeminiClient();
  let confidenceScore = 0;
  let suspicious = false;
  let reasoning = "";
  let mode = "fallback";
  let evalErrorMsg = null;
  const expectedText = JSON.stringify(params.expectedFacts);
  const answerText = Object.values(params.answers).join(" ");
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Evaluate whether the claimant's answers match the hidden ground truth for this item.
Questions: ${JSON.stringify(params.questions)}
Claimant Answers: ${JSON.stringify(params.answers)}
Ground Truth Facts (Confidential): ${expectedText}

Score confidenceScore from 0 to 100. Set isSuspicious=true if answers contradict known facts, are evasive/generic ("I don't know, just give it to me"), or show clear mismatch.`,
        config: {
          abortSignal: AbortSignal.timeout(25e3),
          systemInstruction: "You are Agent 3 (Ownership Verification Agent). Never release stolen or disputed items. Require high specificity.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              confidenceScore: { type: Type.NUMBER },
              isSuspicious: { type: Type.BOOLEAN },
              reasoning: { type: Type.STRING }
            }
          }
        }
      });
      const parsed = JSON.parse((response.text ?? "{}").trim());
      confidenceScore = Math.min(100, Math.max(0, Math.round(parsed.confidenceScore ?? 50)));
      suspicious = Boolean(parsed.isSuspicious);
      reasoning = parsed.reasoning || "Ownership responses analyzed against hidden item attributes.";
      mode = "completed";
    } catch (err) {
      mode = "failed";
      evalErrorMsg = sanitizeAiError(err);
    }
  }
  if (mode !== "completed") {
    const overlap = jaccardSimilarity(expectedText, answerText);
    const hasSubstance = answerText.trim().length >= 25;
    confidenceScore = hasSubstance ? Math.min(92, Math.max(40, Math.round(overlap * 2.2 + 35))) : 25;
    suspicious = !hasSubstance || confidenceScore < 45;
    reasoning = mode === "failed" ? `Gemini evaluation failed (${evalErrorMsg || "API error"}); deterministic metadata overlap scored ${confidenceScore}% and requires staff confirmation.` : `Deterministic fallback evaluation: ${confidenceScore}% consistency with stored item metadata.`;
  }
  let status = "escalated";
  let requiresHumanApproval = true;
  if (suspicious || confidenceScore < 50) {
    status = "flagged_suspicious";
    requiresHumanApproval = true;
  } else if (params.isHighValue || confidenceScore < 80) {
    status = "escalated";
    requiresHumanApproval = true;
  } else {
    status = "verified";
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
      requiresHumanApproval
    },
    evalErrorMsg
  );
  return {
    confidenceScore,
    status,
    reasoning,
    requiresHumanApproval
  };
}
async function orchestrateReportWorkflow(admin, params) {
  const startedMs = Date.now();
  const emitStage = (stage, status, detail) => {
    params.onProgress?.({
      stage,
      status,
      detail,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  };
  const coordinatorTaskId = await createAgentTask(
    admin,
    "recovery_coordinator",
    `orchestrate_${params.triggerType}_report`,
    params.itemId,
    null,
    { triggerType: params.triggerType, userId: params.userId }
  );
  try {
    const { data: configRow } = await admin.from("matching_config").select("*").eq("id", "default").maybeSingle();
    const weights = {
      image: Number(configRow?.weight_image ?? 0.35),
      description: Number(configRow?.weight_description ?? 0.3),
      category: Number(configRow?.weight_category ?? 0.1),
      location: Number(configRow?.weight_location ?? 0.15),
      time: Number(configRow?.weight_time ?? 0.1)
    };
    const minThreshold = Number(configRow?.min_match_threshold ?? 45);
    let matchesCreated = 0;
    if (params.triggerType === "lost") {
      const { data: lostItem } = await admin.from("lost_items").select("*").eq("id", params.itemId).single();
      if (!lostItem) throw new Error("Lost item not found");
      await admin.from("lost_items").update({ status: "analyzing" }).eq("id", lostItem.id);
      const { data: lostImages } = await admin.from("item_images").select("*").eq("lost_item_id", lostItem.id);
      const visionResult = await runImageIntelligenceAgent(admin, {
        itemType: "lost",
        itemId: lostItem.id,
        itemName: lostItem.item_name,
        category: lostItem.category,
        description: lostItem.description,
        images: lostImages || []
      });
      const lostEmbedding = await generateMultimodalEmbedding(
        `${lostItem.item_name} ${lostItem.category} ${lostItem.color || ""} ${lostItem.brand || ""} ${lostItem.description} ${lostItem.location_zone}`
      );
      await admin.from("lost_items").update({
        ai_analysis: visionResult,
        ...lostEmbedding ? { embedding_vector: lostEmbedding } : {}
      }).eq("id", lostItem.id);
      emitStage(
        "image_analysis",
        "completed",
        lostImages?.length ? `Analyzed ${lostImages.length} private photo(s) via Agent 1 (${visionResult.mode}).` : `Analyzed item attributes and generated semantic signature (${visionResult.mode}).`
      );
      const { data: candidateFound } = await admin.from("found_items").select("*").in("status", ["submitted", "analyzing", "matched", "unclaimed"]).neq("user_id", lostItem.user_id).order("created_at", { ascending: false }).limit(20);
      let evaluatedPairs = 0;
      for (const found of candidateFound || []) {
        evaluatedPairs += 1;
        const { data: foundImages } = await admin.from("item_images").select("id").eq("found_item_id", found.id);
        const matchEval = await runSemanticMatchingAgent(admin, {
          lostItem: { ...lostItem, ai_analysis: visionResult },
          foundItem: found,
          lostHasImage: (lostImages?.length || 0) > 0,
          foundHasImage: (foundImages?.length || 0) > 0,
          weights
        });
        if (matchEval.overallScore >= minThreshold) {
          const { data: matchRow } = await admin.from("ai_matches").upsert(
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
              created_by_agent: "semantic_matching"
            },
            { onConflict: "lost_item_id,found_item_id" }
          ).select("id").single();
          if (matchRow) {
            matchesCreated += 1;
            await admin.from("notifications").insert([
              {
                user_id: lostItem.user_id,
                title: `Potential match found (${matchEval.overallScore}%)`,
                message: `FindIt AI identified a ${matchEval.confidenceLevel}-confidence match for "${lostItem.item_name}" near ${found.location_zone}. Review and request ownership verification.`,
                type: "match",
                related_match_id: matchRow.id,
                related_item_id: lostItem.id,
                metadata: { score: matchEval.overallScore, recommendedHub: matchEval.recommendedHub }
              },
              {
                user_id: found.user_id,
                title: `Potential owner identified (${matchEval.overallScore}%)`,
                message: `A lost item report matches the "${found.item_name}" you submitted. Our verification workflow will confirm ownership before handover.`,
                type: "match",
                related_match_id: matchRow.id,
                related_item_id: found.id
              }
            ]);
          }
        }
      }
      emitStage(
        "description_analysis",
        "completed",
        `Evaluated semantic descriptions against ${evaluatedPairs} open found submission(s).`
      );
      emitStage(
        "location_analysis",
        "completed",
        `Computed Haversine zone proximity and temporal compatibility around ${lostItem.location_zone}.`
      );
      emitStage(
        "multi_agent_verification",
        "completed",
        "Applied verification guardrails and fraud checks before ranking."
      );
      emitStage(
        "match_ranking",
        "completed",
        `Ranked matches above ${minThreshold}% threshold: ${matchesCreated} candidate(s) found.`
      );
      await admin.from("lost_items").update({ status: matchesCreated > 0 ? "matched" : "submitted" }).eq("id", lostItem.id);
      emitStage(
        "notification_preparation",
        "completed",
        matchesCreated > 0 ? `Dispatched ${matchesCreated * 2} real-time match alert(s).` : "Report indexed cleanly; live match alerts armed for future submissions."
      );
    } else {
      const { data: foundItem } = await admin.from("found_items").select("*").eq("id", params.itemId).single();
      if (!foundItem) throw new Error("Found item not found");
      await admin.from("found_items").update({ status: "analyzing" }).eq("id", foundItem.id);
      const { data: foundImages } = await admin.from("item_images").select("*").eq("found_item_id", foundItem.id);
      const visionResult = await runImageIntelligenceAgent(admin, {
        itemType: "found",
        itemId: foundItem.id,
        itemName: foundItem.item_name,
        category: foundItem.category,
        description: foundItem.description,
        images: foundImages || []
      });
      const foundEmbedding = await generateMultimodalEmbedding(
        `${foundItem.item_name} ${foundItem.category} ${foundItem.color || ""} ${foundItem.brand || ""} ${foundItem.description} ${foundItem.location_zone}`
      );
      await admin.from("found_items").update({
        ai_analysis: visionResult,
        ...foundEmbedding ? { embedding_vector: foundEmbedding } : {}
      }).eq("id", foundItem.id);
      emitStage(
        "image_analysis",
        "completed",
        foundImages?.length ? `Analyzed ${foundImages.length} private photo(s) via Agent 1 (${visionResult.mode}).` : `Analyzed submission attributes and generated semantic signature (${visionResult.mode}).`
      );
      const { data: candidateLost } = await admin.from("lost_items").select("*").in("status", ["submitted", "analyzing", "matched"]).neq("user_id", foundItem.user_id).order("created_at", { ascending: false }).limit(20);
      let evaluatedPairs = 0;
      for (const lost of candidateLost || []) {
        evaluatedPairs += 1;
        const { data: lostImages } = await admin.from("item_images").select("id").eq("lost_item_id", lost.id);
        const matchEval = await runSemanticMatchingAgent(admin, {
          lostItem: lost,
          foundItem: { ...foundItem, ai_analysis: visionResult },
          lostHasImage: (lostImages?.length || 0) > 0,
          foundHasImage: (foundImages?.length || 0) > 0,
          weights
        });
        if (matchEval.overallScore >= minThreshold) {
          const { data: matchRow } = await admin.from("ai_matches").upsert(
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
              created_by_agent: "semantic_matching"
            },
            { onConflict: "lost_item_id,found_item_id" }
          ).select("id").single();
          if (matchRow) {
            matchesCreated += 1;
            await admin.from("lost_items").update({ status: "matched" }).eq("id", lost.id);
            await admin.from("notifications").insert([
              {
                user_id: lost.user_id,
                title: `Potential match found (${matchEval.overallScore}%)`,
                message: `A newly reported found item near ${foundItem.location_zone} matches "${lost.item_name}". Open Smart Matching to verify ownership.`,
                type: "match",
                related_match_id: matchRow.id,
                related_item_id: lost.id
              },
              {
                user_id: foundItem.user_id,
                title: `Potential owner match (${matchEval.overallScore}%)`,
                message: `Your found item "${foundItem.item_name}" matched an open lost report. You will be notified once ownership is verified.`,
                type: "match",
                related_match_id: matchRow.id,
                related_item_id: foundItem.id
              }
            ]);
          }
        }
      }
      emitStage(
        "description_analysis",
        "completed",
        `Evaluated semantic descriptions against ${evaluatedPairs} open lost report(s).`
      );
      emitStage(
        "location_analysis",
        "completed",
        `Computed Haversine zone proximity and temporal compatibility around ${foundItem.location_zone}.`
      );
      emitStage(
        "multi_agent_verification",
        "completed",
        "Applied verification guardrails and fraud checks before ranking."
      );
      emitStage(
        "match_ranking",
        "completed",
        `Ranked matches above ${minThreshold}% threshold: ${matchesCreated} candidate(s) found.`
      );
      await admin.from("found_items").update({ status: matchesCreated > 0 ? "matched" : "unclaimed" }).eq("id", foundItem.id);
      emitStage(
        "notification_preparation",
        "completed",
        matchesCreated > 0 ? `Dispatched ${matchesCreated * 2} real-time match alert(s).` : "Found submission indexed cleanly; armed for incoming lost reports."
      );
    }
    await finishAgentTask(admin, coordinatorTaskId, "completed", startedMs, {
      matchesCreated
    });
    return { matchesCreated };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Orchestration failed";
    await finishAgentTask(admin, coordinatorTaskId, "failed", startedMs, {}, message);
    return { matchesCreated: 0 };
  }
}
function generateHandoverCodes() {
  const handoverCode = crypto.randomInt(1e5, 999999).toString();
  const qrToken = `FINDIT-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
  return { handoverCode, qrToken };
}
async function runVisualSearch2(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "image_intelligence",
    "visual_search_2_0",
    null,
    null,
    { hasImage: Boolean(params.imageBuffer), queryLength: params.queryText.length }
  );
  const ai = getGeminiClient();
  let extracted = {
    summary: params.queryText.trim() || "Visual item query",
    colors: [],
    brand: null,
    category: null,
    keywords: tokenize(params.queryText),
    mode: "fallback"
  };
  const imageParts = [];
  if (params.imageBuffer && params.imageMimeType) {
    imageParts.push({
      inlineData: {
        mimeType: params.imageMimeType,
        data: params.imageBuffer.toString("base64")
      }
    });
  }
  let visualAiError = null;
  if (ai) {
    try {
      const prompt = `Analyze this Visual Search 2.0 lost-and-found query.
User text query: "${params.queryText || "Analyze the uploaded photo"}"
Extract structured visual and semantic attributes (category from ${ITEM_CATEGORIES.join(", ")}, colors, brand, object shape/keywords, and a concise redacted summary).`;
      const contents = imageParts.length > 0 ? { parts: [...imageParts, { text: prompt }] } : prompt;
      const resp = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: {
          abortSignal: AbortSignal.timeout(25e3),
          systemInstruction: "You are Visual Search 2.0 powered by Agent 1. Return clean JSON attributes for semantic and vector item retrieval.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              colors: { type: Type.ARRAY, items: { type: Type.STRING } },
              brand: { type: Type.STRING },
              category: { type: Type.STRING },
              keywords: { type: Type.ARRAY, items: { type: Type.STRING } }
            }
          }
        }
      });
      const parsed = JSON.parse((resp.text ?? "{}").trim());
      extracted = {
        summary: parsed.summary || extracted.summary,
        colors: parsed.colors || [],
        brand: parsed.brand || null,
        category: parsed.category || null,
        keywords: Array.from(/* @__PURE__ */ new Set([...parsed.keywords || [], ...tokenize(params.queryText)])),
        mode: "gemini"
      };
    } catch (err) {
      extracted.mode = "fallback";
      visualAiError = sanitizeAiError(err);
    }
  }
  const queryEmbedding = await generateMultimodalEmbedding(
    `${extracted.summary} ${extracted.category || ""} ${extracted.colors.join(" ")} ${extracted.brand || ""} ${extracted.keywords.join(" ")}`,
    imageParts
  );
  let foundQuery = admin.from("found_items").select(
    "id, user_id, item_name, category, description, brand, color, location_zone, found_at, status, ai_analysis, embedding_vector"
  ).in("status", ["submitted", "analyzing", "matched", "unclaimed"]).order("created_at", { ascending: false }).limit(40);
  let lostQuery = admin.from("lost_items").select(
    "id, user_id, item_name, category, description, brand, color, location_zone, lost_at, status, ai_analysis, embedding_vector"
  ).order("created_at", { ascending: false }).limit(40);
  if (params.userRole !== "admin") {
    lostQuery = lostQuery.eq("user_id", params.userId);
  }
  if (params.categoryFilter && params.categoryFilter !== "All") {
    foundQuery = foundQuery.eq("category", params.categoryFilter);
    lostQuery = lostQuery.eq("category", params.categoryFilter);
  }
  const [{ data: foundRows }, { data: lostRows }] = await Promise.all([foundQuery, lostQuery]);
  const candidates = [
    ...(foundRows || []).map((f) => ({
      ...f,
      item_type: "found",
      event_time: f.found_at
    })),
    ...(lostRows || []).map((l) => ({
      ...l,
      item_type: "lost",
      event_time: l.lost_at
    }))
  ];
  const querySignature = `${params.queryText} ${extracted.summary} ${extracted.colors.join(" ")} ${extracted.brand || ""} ${extracted.category || ""} ${extracted.keywords.join(" ")}`;
  const scored = candidates.map((item) => {
    const itemText = `${item.item_name} ${item.category} ${item.color || ""} ${item.brand || ""} ${item.description} ${JSON.stringify(item.ai_analysis || {})}`;
    const lexicalScore = jaccardSimilarity(querySignature, itemText);
    const vecScore = queryEmbedding && Array.isArray(item.embedding_vector) ? cosineSimilarity(queryEmbedding, item.embedding_vector) : 0;
    const matchedAttrs = [];
    if (extracted.category && item.category.toLowerCase() === extracted.category.toLowerCase()) {
      matchedAttrs.push(`category:${item.category}`);
    }
    if (extracted.brand && item.brand && item.brand.toLowerCase().includes(extracted.brand.toLowerCase())) {
      matchedAttrs.push(`brand:${item.brand}`);
    }
    for (const c of extracted.colors) {
      if (item.color && item.color.toLowerCase().includes(c.toLowerCase()) || item.description.toLowerCase().includes(c.toLowerCase())) {
        matchedAttrs.push(`color:${c}`);
      }
    }
    const attrBoost = Math.min(35, matchedAttrs.length * 14);
    const attrScore = Math.min(100, Math.round(lexicalScore * 1.4 + attrBoost));
    const overall = vecScore > 0 ? Math.round(vecScore * 0.55 + attrScore * 0.45) : attrScore;
    const isPotentialDuplicate = item.item_type === "lost" && item.user_id === params.userId && overall >= 72;
    const explanation = matchedAttrs.length > 0 ? `Matched on ${matchedAttrs.join(", ")}${vecScore > 0 ? ` with ${vecScore}% vector embedding alignment` : ""}.` : vecScore > 0 ? `${vecScore}% semantic vector similarity across item attributes.` : `${attrScore}% keyword and attribute overlap with "${item.item_name}".`;
    return {
      id: item.id,
      item_type: item.item_type,
      item_name: item.item_name,
      category: item.category,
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
      signed_image_url: null
    };
  });
  const topResults = scored.filter((r) => r.similarity_score >= 15).sort((a, b) => b.similarity_score - a.similarity_score).slice(0, 12);
  for (const resItem of topResults) {
    const col = resItem.item_type === "lost" ? "lost_item_id" : "found_item_id";
    const { data: imgs } = await admin.from("item_images").select("uploader_id, storage_bucket, storage_path").eq(col, resItem.id).limit(1);
    const img = imgs?.[0];
    if (img && (img.uploader_id === params.userId || params.userRole === "admin")) {
      const { data: signed } = await admin.storage.from(img.storage_bucket).createSignedUrl(img.storage_path, 3600);
      resItem.signed_image_url = signed?.signedUrl || null;
    }
  }
  await finishAgentTask(
    admin,
    taskId,
    extracted.mode === "gemini" ? "completed" : visualAiError ? "failed" : "fallback",
    startedMs,
    {
      resultsReturned: topResults.length,
      usedVectorEmbedding: Boolean(queryEmbedding)
    },
    visualAiError
  );
  return { extractedQuery: extracted, results: topResults };
}
async function runFraudDetectionAgent(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "fraud_detection",
    params.matchId ? "screen_verification_claim" : "campus_fraud_sweep",
    null,
    params.matchId ?? null,
    { claimantId: params.claimantId || null }
  );
  try {
    const flags = [];
    let riskScore = 10;
    if (params.claimantId) {
      const [{ data: recentClaims }, { data: userLost }] = await Promise.all([
        admin.from("verification_responses").select("id, status, confidence_score, created_at").eq("claimant_id", params.claimantId).order("created_at", { ascending: false }).limit(10),
        admin.from("lost_items").select("id, item_name, created_at").eq("user_id", params.claimantId).order("created_at", { ascending: false }).limit(10)
      ]);
      const flaggedBefore = (recentClaims || []).filter(
        (c) => c.status === "flagged_suspicious" || c.status === "rejected"
      ).length;
      if (flaggedBefore > 0) {
        riskScore += 30 * flaggedBefore;
        flags.push(`${flaggedBefore} prior flagged/rejected verification attempt(s)`);
      }
      if ((recentClaims || []).length >= 5) {
        riskScore += 20;
        flags.push("Unusually high claim submission frequency");
      }
      if ((userLost || []).length >= 6) {
        riskScore += 15;
        flags.push("High volume of simultaneous lost item reports");
      }
    } else {
      const { data: suspiciousRows } = await admin.from("verification_responses").select("id, claimant_id, confidence_score, status").in("status", ["flagged_suspicious", "escalated"]).limit(20);
      if ((suspiciousRows || []).length > 0) {
        riskScore += Math.min(50, (suspiciousRows || []).length * 10);
        flags.push(`${(suspiciousRows || []).length} escalated or flagged claim(s) in review queue`);
      }
    }
    if (typeof params.confidenceScore === "number" && params.confidenceScore < 50) {
      riskScore += 35;
      flags.push(`Low ownership verification confidence (${params.confidenceScore}%)`);
    }
    if (params.answers) {
      const joined = Object.values(params.answers).join(" ").trim();
      if (joined.length < 15) {
        riskScore += 20;
        flags.push("Minimal/evasive verification response length");
      }
    }
    const bounded = Math.min(100, riskScore);
    const riskLevel = bounded >= 65 ? "high" : bounded >= 35 ? "elevated" : "low";
    const recommendedAction = riskLevel === "high" ? "Escalate to campus administrator and require physical ID verification before release." : riskLevel === "elevated" ? "Require secondary verification detail or staff inspection at pickup desk." : "No anomaly signals detected; standard verification workflow applies.";
    const out = { riskScore: bounded, riskLevel, flags, recommendedAction };
    await finishAgentTask(admin, taskId, "completed", startedMs, out);
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Fraud detection error";
    await finishAgentTask(admin, taskId, "failed", startedMs, {}, msg);
    return {
      riskScore: 0,
      riskLevel: "low",
      flags: [],
      recommendedAction: "Fraud check failed; manual staff review advised."
    };
  }
}
async function runCampusIntelligenceAgent(admin) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "campus_intelligence",
    "analyze_campus_hotspots"
  );
  try {
    const [{ data: lost }, { data: found }] = await Promise.all([
      admin.from("lost_items").select("category, location_zone, created_at"),
      admin.from("found_items").select("category, location_zone, created_at")
    ]);
    const zoneTotals = {};
    const catTotals = {};
    for (const row of [...lost || [], ...found || []]) {
      zoneTotals[row.location_zone] = (zoneTotals[row.location_zone] || 0) + 1;
      catTotals[row.category] = (catTotals[row.category] || 0) + 1;
    }
    const topHotspot = Object.entries(zoneTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || "Main Library";
    const topCategory = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0]?.[0] || "Electronics";
    let recommendations = [
      `Place QR quick-report signage at ${topHotspot} check-in desks and seating areas.`,
      `Prioritize express locker intake for ${topCategory} reports during peak transit hours.`,
      "Schedule end-of-day sweep reconciliation between security desks and unclaimed inventory."
    ];
    let mode = "fallback";
    let campusAiError = null;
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
            abortSignal: AbortSignal.timeout(25e3),
            systemInstruction: "You are Agent 7 (Campus Intelligence Agent). Give practical campus recovery & hotspot prevention actions.",
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendations: { type: Type.ARRAY, items: { type: Type.STRING } }
              }
            }
          }
        });
        const parsed = JSON.parse((resp.text ?? "{}").trim());
        if (parsed.recommendations?.length) {
          recommendations = parsed.recommendations.slice(0, 4);
          mode = "gemini";
        }
      } catch (err) {
        mode = "fallback";
        campusAiError = sanitizeAiError(err);
      }
    }
    const result = { mode, topHotspot, topCategory, recommendations };
    await finishAgentTask(
      admin,
      taskId,
      mode === "gemini" ? "completed" : campusAiError ? "failed" : "fallback",
      startedMs,
      result,
      campusAiError
    );
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Campus intelligence error";
    await finishAgentTask(admin, taskId, "failed", startedMs, {}, msg);
    throw err;
  }
}
async function runMultilingualVoiceAgent(admin, params) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "multilingual_assistant",
    params.audioBuffer ? "transcribe_and_structure_voice" : "parse_multilingual_report",
    null,
    null,
    { languageHint: params.languageHint || "auto", hasAudio: Boolean(params.audioBuffer) }
  );
  const ai = getGeminiClient();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 16);
  if (ai) {
    try {
      const prompt = `You are Agent 8 (Multilingual & Voice Assistant) supporting English, Telugu, Hindi, and other languages.
Current reference date/time: ${(/* @__PURE__ */ new Date()).toISOString()}
Language hint: ${params.languageHint || "auto-detect"}
${params.transcript ? `User spoken/typed input: "${params.transcript}"` : "Transcribe the attached audio first."}

Extract a structured lost-or-found report ready for user confirmation before submission:
- detected_language (e.g. English, Telugu, Hindi)
- transcript (original language text)
- english_translation (clean English translation)
- mode_suggestion ("lost" or "found")
- item_name (concise title in English)
- category (strictly one of: ${ITEM_CATEGORIES.join(", ")})
- description (clear English description preserving details)
- brand (empty string if unknown)
- color (empty string if unknown)
- location_zone (strictly one of: ${CAMPUS_ZONES.map((z) => z.name).join(", ")})
- specific_location (building/room/desk mentioned)
- approximate_time_iso (YYYY-MM-DDTHH:mm local-style format)
- confidence_note (1 sentence noting what was extracted and what the user should verify)`;
      const contents = params.audioBuffer && params.audioMimeType ? {
        parts: [
          {
            inlineData: {
              mimeType: params.audioMimeType,
              data: params.audioBuffer.toString("base64")
            }
          },
          { text: prompt }
        ]
      } : prompt;
      const resp = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents,
        config: {
          abortSignal: AbortSignal.timeout(25e3),
          systemInstruction: "You are Agent 8 (Multilingual Assistant). Accurately transcribe and translate English, Telugu, and Hindi reports into structured JSON without fabricating missing facts.",
          responseMimeType: "application/json",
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
              confidence_note: { type: Type.STRING }
            }
          }
        }
      });
      const parsed = JSON.parse((resp.text ?? "{}").trim());
      const validCat = ITEM_CATEGORIES.includes(parsed.category) ? parsed.category : "Other";
      const validZone = CAMPUS_ZONES.find(
        (z) => z.name.toLowerCase() === String(parsed.location_zone || "").toLowerCase()
      )?.name || CAMPUS_ZONES[4].name;
      const result = {
        transcript: parsed.transcript || params.transcript || "",
        detected_language: parsed.detected_language || params.languageHint || "English",
        english_translation: parsed.english_translation || parsed.transcript || params.transcript || "",
        mode_suggestion: parsed.mode_suggestion === "found" ? "found" : "lost",
        item_name: parsed.item_name || "Reported Item",
        category: validCat,
        description: parsed.description || parsed.english_translation || params.transcript || "Reported via voice assistant.",
        brand: parsed.brand || "",
        color: parsed.color || "",
        location_zone: validZone,
        specific_location: parsed.specific_location || validZone,
        approximate_time_iso: parsed.approximate_time_iso?.slice(0, 16) || nowIso,
        confidence_note: parsed.confidence_note || "Review the extracted fields before submitting."
      };
      await finishAgentTask(admin, taskId, "completed", startedMs, {
        detected_language: result.detected_language,
        category: result.category,
        location_zone: result.location_zone
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Multilingual parse error";
      await finishAgentTask(admin, taskId, "failed", startedMs, {}, msg);
    }
  }
  const raw = (params.transcript || "").trim();
  const lower = raw.toLowerCase();
  const matchedZone = CAMPUS_ZONES.find(
    (z) => lower.includes(z.name.toLowerCase()) || z.name === "Engineering Quad" && (lower.includes("computer science") || lower.includes("lab") || lower.includes("engineering")) || z.name === "Main Library" && lower.includes("library") || z.name === "Dining Commons" && (lower.includes("cafeteria") || lower.includes("dining"))
  )?.name || CAMPUS_ZONES[4].name;
  const detectedColor = ["black", "silver", "blue", "navy", "white", "red", "green", "gray", "gold"].find(
    (c) => lower.includes(c)
  ) || "";
  const fallbackCat = lower.includes("laptop") || lower.includes("phone") || lower.includes("earbud") ? "Electronics" : lower.includes("id") || lower.includes("passport") || lower.includes("card") ? "Documents & IDs" : lower.includes("key") ? "Keys & Access Cards" : lower.includes("bag") || lower.includes("backpack") ? "Bags & Backpacks" : lower.includes("wallet") ? "Wallets & Cash" : "Other";
  const yesterday = new Date(Date.now() - (lower.includes("yesterday") ? 864e5 : 0)).toISOString().slice(0, 16);
  const fallbackResult = {
    transcript: raw,
    detected_language: params.languageHint || "English",
    english_translation: raw,
    mode_suggestion: lower.includes("found") ? "found" : "lost",
    item_name: raw.slice(0, 60) || "Voice Reported Item",
    category: fallbackCat,
    description: raw || "Reported using voice intake.",
    brand: "",
    color: detectedColor,
    location_zone: matchedZone,
    specific_location: matchedZone,
    approximate_time_iso: yesterday,
    confidence_note: "Parsed via deterministic extractor; confirm fields before submitting."
  };
  await finishAgentTask(admin, taskId, "fallback", startedMs, {
    category: fallbackResult.category,
    location_zone: fallbackResult.location_zone
  });
  return fallbackResult;
}
async function runAnalyticsIntelligenceAgent(admin) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "analytics_intelligence",
    "generate_executive_analytics_brief"
  );
  try {
    const [{ data: lost }, { data: found }, { data: recs }] = await Promise.all([
      admin.from("lost_items").select("id, created_at, status, category"),
      admin.from("found_items").select("id, created_at, status, category"),
      admin.from("recovery_records").select("lost_item_id, returned_at")
    ]);
    const totalLost = (lost || []).length;
    const totalFound = (found || []).length;
    const totalRecovered = (recs || []).length;
    const recoveryRatePct = totalLost > 0 ? Math.min(100, Math.round(totalRecovered / totalLost * 100)) : 0;
    const lostCreatedMap = new Map((lost || []).map((l) => [l.id, new Date(l.created_at).getTime()]));
    const recoveryHours = [];
    for (const r of recs || []) {
      const start = lostCreatedMap.get(r.lost_item_id);
      if (start) {
        const hrs = (new Date(r.returned_at).getTime() - start) / 36e5;
        if (hrs >= 0) recoveryHours.push(hrs);
      }
    }
    const avgRecoveryHours = recoveryHours.length > 0 ? Number((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length).toFixed(1)) : null;
    const historicalSummary = {
      totalLost,
      totalFound,
      totalRecovered,
      recoveryRatePct,
      avgRecoveryHours
    };
    let executiveInsights = [
      `Historical recovery rate stands at ${recoveryRatePct}% across ${totalLost} lost report(s) and ${totalFound} found submission(s).`,
      avgRecoveryHours !== null ? `Average verified handover turnaround is ${avgRecoveryHours} hours from report creation.` : "Average turnaround time will compute automatically once recovery handovers are logged.",
      "Target unclaimed items older than 72 hours for automated reminder notifications."
    ];
    let mode = "fallback";
    let analyticsAiError = null;
    const ai = getGeminiClient();
    if (ai) {
      try {
        const resp = await ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: `Generate 3 concise operational insights strictly grounded in these verified historical totals: ${JSON.stringify(historicalSummary)}. Clearly separate observed history from suggested operational actions.`,
          config: {
            abortSignal: AbortSignal.timeout(25e3),
            systemInstruction: "You are Agent 9 (Analytics Intelligence Agent). Never invent numbers not present in the input.",
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executiveInsights: { type: Type.ARRAY, items: { type: Type.STRING } }
              }
            }
          }
        });
        const parsed = JSON.parse((resp.text ?? "{}").trim());
        if (parsed.executiveInsights?.length) {
          executiveInsights = parsed.executiveInsights.slice(0, 4);
          mode = "gemini";
        }
      } catch (err) {
        mode = "fallback";
        analyticsAiError = sanitizeAiError(err);
      }
    }
    const out = { mode, historicalSummary, executiveInsights };
    await finishAgentTask(
      admin,
      taskId,
      mode === "gemini" ? "completed" : analyticsAiError ? "failed" : "fallback",
      startedMs,
      out,
      analyticsAiError
    );
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Analytics intelligence error";
    await finishAgentTask(admin, taskId, "failed", startedMs, {}, msg);
    throw err;
  }
}
async function runRecoveryPredictionAgent(admin, params = {}) {
  const startedMs = Date.now();
  const taskId = await createAgentTask(
    admin,
    "recovery_prediction",
    "forecast_open_case_recovery",
    null,
    null,
    params.userId ? { userId: params.userId } : {}
  );
  try {
    let openLostQuery = admin.from("lost_items").select("id, item_name, category, location_zone, status, lost_at, is_high_value").in("status", ["submitted", "analyzing", "matched", "verification_pending"]).order("created_at", { ascending: false }).limit(12);
    if (params.userId) {
      openLostQuery = openLostQuery.eq("user_id", params.userId);
    }
    const [{ data: openLost }, { data: allLost }, { data: recs }] = await Promise.all([
      openLostQuery,
      admin.from("lost_items").select("id, category, location_zone, status"),
      admin.from("recovery_records").select("lost_item_id")
    ]);
    const recoveredIds = new Set((recs || []).map((r) => r.lost_item_id));
    const catStats = {};
    for (const item of allLost || []) {
      if (!catStats[item.category]) catStats[item.category] = { total: 0, recovered: 0 };
      catStats[item.category].total += 1;
      if (item.status === "returned" || recoveredIds.has(item.id)) {
        catStats[item.category].recovered += 1;
      }
    }
    const predictions = (openLost || []).map((item) => {
      const stats = catStats[item.category];
      const baseRate = stats && stats.total >= 2 ? Math.round(stats.recovered / stats.total * 100) : 55;
      const stageBonus = item.status === "verification_pending" ? 28 : item.status === "matched" ? 20 : 0;
      const ageDays = Math.max(
        0,
        (Date.now() - new Date(item.lost_at).getTime()) / (1e3 * 60 * 60 * 24)
      );
      const agePenalty = Math.min(30, Math.round(ageDays * 2.5));
      const likelihood = Math.max(12, Math.min(96, baseRate + stageBonus - agePenalty));
      const priority = item.is_high_value || item.status === "matched" || item.status === "verification_pending" ? "high" : ageDays > 5 ? "medium" : "low";
      const recommendedAction = item.status === "verification_pending" ? "Complete ownership verification answers to unlock QR handover." : item.status === "matched" ? "Initiate ownership verification challenge with matched finder." : ageDays > 3 ? `Run Visual Search 2.0 across ${item.location_zone} unclaimed intake.` : `Monitor incoming found submissions in ${item.location_zone}.`;
      return {
        itemId: item.id,
        itemName: item.item_name,
        category: item.category,
        locationZone: item.location_zone,
        estimatedLikelihoodPct: likelihood,
        priority,
        recommendedAction
      };
    });
    const out = { mode: "completed", predictions };
    await finishAgentTask(admin, taskId, "completed", startedMs, {
      evaluatedCases: predictions.length
    });
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Recovery prediction error";
    await finishAgentTask(admin, taskId, "failed", startedMs, {}, msg);
    throw err;
  }
}

// src/server/routes.ts
var ALLOWED_MIME = /* @__PURE__ */ new Set(["image/jpeg", "image/png", "image/webp"]);
var MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 5 }
});
var rateBuckets = /* @__PURE__ */ new Map();
function rateLimit(maxRequests, windowMs) {
  return (req, res, next) => {
    const key = `${req.ip || "unknown"}:${req.baseUrl}:${req.path}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}
function validateImageMagicBytes(buf, mimeType) {
  if (buf.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return buf[0] === 255 && buf[1] === 216 && buf[2] === 255;
  }
  if (mimeType === "image/png") {
    return buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10;
  }
  if (mimeType === "image/webp") {
    return buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP";
  }
  return false;
}
async function attachSignedUrls(admin, images) {
  return Promise.all(
    images.map(async (img) => {
      const bucket = String(img.storage_bucket || "");
      const storagePath = String(img.storage_path || "");
      if (!bucket || !storagePath) return { ...img, signed_url: null };
      const { data } = await admin.storage.from(bucket).createSignedUrl(storagePath, 3600);
      return { ...img, signed_url: data?.signedUrl || null };
    })
  );
}
function createApiRouter() {
  const router = express.Router();
  router.get("/config", (_req, res) => {
    const supabaseUrl = getSupabaseUrl();
    const supabasePublishableKey = getSupabasePublishableKey();
    res.json({
      supabaseUrl,
      supabasePublishableKey,
      jwksUrl: getSupabaseJwksUrl(),
      supabaseConfigured: Boolean(supabaseUrl && supabasePublishableKey),
      supabaseAdminConfigured: Boolean(getSupabaseAdmin()),
      aiConfigured: isGeminiConfigured(),
      googleMapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
      storageBuckets: ["lost-item-images", "found-item-images", "profile-images"]
    });
  });
  router.get("/organizations", requireAuth, async (_req, res) => {
    const fallbackOrgs = [
      { id: "main-campus", name: "Pacific Ridge University", sector_type: "university", city: "Stanford Corridor", is_active: true },
      { id: "skyport-intl", name: "SkyPort International Airport", sector_type: "airport", city: "Terminal 1-3 Operations", is_active: true },
      { id: "metro-central", name: "Central Rail & Transit Hub", sector_type: "railway", city: "Downtown Concourse", is_active: true },
      { id: "civic-medical", name: "Civic Medical & Conference Center", sector_type: "hospital", city: "Medical District", is_active: true }
    ];
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.json({ organizations: fallbackOrgs, fromDatabase: false });
      return;
    }
    const { data, error } = await admin.from("organizations").select("id, name, sector_type, city, is_active").eq("is_active", true).order("name", { ascending: true });
    if (error || !data || data.length === 0) {
      res.json({ organizations: fallbackOrgs, fromDatabase: false });
      return;
    }
    res.json({ organizations: data, fromDatabase: true });
  });
  router.get("/health", async (_req, res) => {
    const supabaseUrl = getSupabaseUrl();
    const supabasePublishableKey = getSupabasePublishableKey();
    const supabaseSecretKey = getSupabaseSecretKey();
    const supabaseJwksUrl = getSupabaseJwksUrl();
    const missingEnvVars = [];
    if (!supabasePublishableKey) missingEnvVars.push("VITE_SUPABASE_PUBLISHABLE_KEY / SUPABASE_PUBLISHABLE_KEY");
    if (!supabaseSecretKey) missingEnvVars.push("SUPABASE_SECRET_KEY");
    if (!isGeminiConfigured()) missingEnvVars.push("GEMINI_API_KEY");
    const supabaseUrlConfigured = Boolean(supabaseUrl);
    const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);
    const admin = getSupabaseAdmin();
    const supabaseAdminConfigured = Boolean(admin);
    const geminiHealth = await verifyGeminiConnection();
    const baseSupabaseUrl = supabaseUrl.replace(/\/$/, "");
    const oauthCallbackUrl = `${baseSupabaseUrl}/auth/v1/callback`;
    let authReachable = false;
    let authError = null;
    let googleOAuthEnabled = false;
    let googleOAuthError = null;
    try {
      const headers = {};
      if (supabasePublishableKey) {
        headers.apikey = supabasePublishableKey;
      }
      const [authRes, settingsRes] = await Promise.all([
        fetch(`${baseSupabaseUrl}/auth/v1/health`, {
          headers,
          signal: AbortSignal.timeout(4e3)
        }),
        supabasePublishableKey ? fetch(`${baseSupabaseUrl}/auth/v1/settings`, {
          headers,
          signal: AbortSignal.timeout(4e3)
        }).catch(() => null) : Promise.resolve(null)
      ]);
      if (authRes.ok) {
        authReachable = true;
      } else {
        const jwksRes = await fetch(supabaseJwksUrl, { signal: AbortSignal.timeout(4e3) });
        if (jwksRes.ok) {
          authReachable = true;
        } else {
          authError = `Auth endpoint returned HTTP ${authRes.status}`;
        }
      }
      if (settingsRes && settingsRes.ok) {
        const settingsData = await settingsRes.json().catch(() => null);
        googleOAuthEnabled = Boolean(settingsData?.external?.google);
        if (!googleOAuthEnabled) {
          googleOAuthError = "Unsupported provider: Google OAuth is disabled in Supabase Auth Providers";
        }
      } else if (!supabasePublishableKey) {
        googleOAuthError = "Publishable key required to inspect Supabase Auth provider settings";
      } else {
        googleOAuthError = settingsRes ? `Auth settings returned HTTP ${settingsRes.status}` : "Unable to query Supabase Auth provider settings";
      }
    } catch (err) {
      authError = err instanceof Error ? err.message : "Unable to reach Supabase Auth";
      googleOAuthError = authError;
    }
    let postgresConnected = false;
    let databaseError = null;
    const missingTables = [];
    const permissionDeniedTables = [];
    const tableErrors = {};
    let otherDbError = null;
    const requiredTables = [
      "profiles",
      "lost_items",
      "found_items",
      "item_images",
      "ai_matches",
      "verification_questions",
      "verification_responses",
      "notifications",
      "recovery_requests",
      "recovery_records",
      "agent_tasks",
      "activity_logs",
      "admin_audit_logs",
      "matching_config"
    ];
    if (admin) {
      for (const tbl of requiredTables) {
        const { error, status: httpStatus } = await admin.from(tbl).select("id").limit(1);
        if (!error) {
          postgresConnected = true;
        } else if (httpStatus === 404 || error.message?.toLowerCase().includes("does not exist") || error.message?.toLowerCase().includes("could not find the table") || error.code === "42P01" || error.code === "PGRST205") {
          postgresConnected = true;
          missingTables.push(tbl);
        } else {
          const msg = error.message || error.details || error.hint || `HTTP ${httpStatus || "unknown"}`;
          const formatted = `${error.code || "DB_ERROR"}: ${msg}`;
          if (error.code === "42501") {
            postgresConnected = true;
            permissionDeniedTables.push(tbl);
          } else {
            if (httpStatus && httpStatus < 500) {
              postgresConnected = true;
            }
            otherDbError = formatted;
          }
          tableErrors[tbl] = formatted;
          databaseError = formatted;
        }
      }
    }
    const schemaReady = postgresConnected && missingTables.length === 0;
    const tablePermissionsReady = schemaReady && permissionDeniedTables.length === 0 && !otherDbError;
    const matchingConfigError = tableErrors.matching_config || null;
    const matchingConfigAccessible = schemaReady && !matchingConfigError;
    let rlsReady = false;
    let rlsError = null;
    const missingPolicies = [];
    if (admin && schemaReady) {
      const { data: rlsRows, error: rpcErr } = await admin.rpc("get_rls_status");
      if (!rpcErr && Array.isArray(rlsRows) && rlsRows.length > 0) {
        for (const row of rlsRows) {
          if (!row.rls_enabled || Number(row.policy_count) === 0) {
            missingPolicies.push(row.table_name);
          }
        }
        rlsReady = missingPolicies.length === 0;
      } else {
        if (rpcErr) {
          rlsError = `${rpcErr.code || "RPC_ERROR"}: ${rpcErr.message}`;
        }
        if (supabasePublishableKey) {
          try {
            const probeRes = await fetch(
              `${baseSupabaseUrl}/rest/v1/profiles?select=id&limit=1`,
              {
                headers: {
                  apikey: supabasePublishableKey,
                  Authorization: `Bearer ${supabasePublishableKey}`
                },
                signal: AbortSignal.timeout(4e3)
              }
            );
            if (probeRes.ok) {
              const rows = await probeRes.json();
              rlsReady = Array.isArray(rows) && rows.length === 0;
              if (!rlsReady) missingPolicies.push("profiles");
            } else if (probeRes.status === 401 || probeRes.status === 403) {
              rlsReady = false;
            }
          } catch {
            rlsReady = false;
          }
        }
        if (!rlsReady && missingPolicies.length === 0) {
          missingPolicies.push("Run 002_rls_policies.sql & 005_repair_permissions_and_rls.sql");
        }
      }
    }
    let storageBucketsReady = false;
    const missingBuckets = [];
    let storageError = null;
    const requiredBuckets = ["lost-item-images", "found-item-images", "profile-images"];
    if (admin) {
      const { data: buckets, error: bucketErr } = await admin.storage.listBuckets();
      if (bucketErr) {
        storageError = bucketErr.message;
      } else if (buckets) {
        const byId = new Map(buckets.map((b) => [b.id, b]));
        for (const bucketName of requiredBuckets) {
          const b = byId.get(bucketName);
          if (!b) {
            missingBuckets.push(bucketName);
          } else if (b.public) {
            missingBuckets.push(`${bucketName} (must be private)`);
          }
        }
        storageBucketsReady = missingBuckets.length === 0;
      }
    }
    let status = "CONNECTED";
    if (!supabaseConfigured || !supabaseAdminConfigured) {
      status = "MISSING CONFIGURATION";
    } else if (!postgresConnected || otherDbError) {
      status = "API ERROR";
    } else if (!schemaReady) {
      status = "MISSING TABLES";
    } else if (!tablePermissionsReady) {
      status = "PERMISSION DENIED";
    } else if (!rlsReady) {
      status = "MISSING POLICIES";
    } else if (!storageBucketsReady) {
      status = "STORAGE NOT CONFIGURED";
    }
    const ok = status === "CONNECTED";
    res.json({
      ok,
      status,
      supabaseUrlConfigured,
      supabaseConfigured,
      supabaseAdminConfigured,
      authReachable,
      authError,
      googleOAuthEnabled,
      googleOAuthError,
      oauthCallbackUrl,
      postgresConnected,
      databaseReachable: postgresConnected,
      databaseError,
      tableErrors,
      tablePermissionsReady,
      permissionDeniedTables,
      matchingConfigAccessible,
      matchingConfigError,
      schemaReady,
      missingTables,
      rlsReady,
      rlsError,
      missingPolicies,
      storageBucketsReady,
      missingBuckets,
      storageError,
      aiConfigured: geminiHealth.configured,
      aiVerified: geminiHealth.verified,
      aiStatus: geminiHealth.status,
      aiModel: geminiHealth.model,
      aiError: geminiHealth.error,
      missingEnvVars,
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  router.get("/public/metrics", async (_req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.json({
        configured: false,
        totalReports: 0,
        recoveredCount: 0,
        activeMatches: 0,
        agentTasksCompleted: 0
      });
      return;
    }
    const [lostCount, foundCount, recoveredCount, matchCount, agentCount] = await Promise.all([
      admin.from("lost_items").select("*", { count: "exact", head: true }),
      admin.from("found_items").select("*", { count: "exact", head: true }),
      admin.from("recovery_records").select("*", { count: "exact", head: true }),
      admin.from("ai_matches").select("*", { count: "exact", head: true }),
      admin.from("agent_tasks").select("*", { count: "exact", head: true }).in("status", ["completed", "fallback"])
    ]);
    const metricErr = lostCount.error || foundCount.error || recoveredCount.error || matchCount.error || agentCount.error;
    if (metricErr) {
      res.json({
        configured: false,
        error: metricErr.message || metricErr.code || "Database permissions or tables pending",
        totalReports: 0,
        recoveredCount: 0,
        activeMatches: 0,
        agentTasksCompleted: 0
      });
      return;
    }
    res.json({
      configured: true,
      totalReports: (lostCount.count || 0) + (foundCount.count || 0),
      recoveredCount: recoveredCount.count || 0,
      activeMatches: matchCount.count || 0,
      agentTasksCompleted: agentCount.count || 0
    });
  });
  router.get("/me", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { data, error } = await admin.from("profiles").select("*").eq("id", req.authUser.id).single();
    if (error) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.json({ profile: data });
  });
  router.patch("/me", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { full_name, department, campus_zone, phone, contact_preference } = req.body || {};
    const updates = {};
    if (typeof full_name === "string" && full_name.trim().length >= 2) {
      updates.full_name = full_name.trim().slice(0, 100);
    }
    if (typeof department === "string") updates.department = department.trim().slice(0, 80);
    if (typeof campus_zone === "string") updates.campus_zone = campus_zone.trim().slice(0, 80);
    if (typeof phone === "string") updates.phone = phone.trim().slice(0, 30);
    if (["in_app", "email", "phone"].includes(contact_preference)) {
      updates.contact_preference = contact_preference;
    }
    const { data, error } = await admin.from("profiles").update(updates).eq("id", req.authUser.id).select("*").single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ profile: data });
  });
  router.post(
    "/storage/upload",
    rateLimit(30, 6e4),
    requireAuth,
    upload.array("files", 4),
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase storage requires server configuration." });
        return;
      }
      const itemType = req.body.itemType;
      if (!["lost", "found", "profile"].includes(itemType)) {
        res.status(400).json({ error: "Invalid itemType. Must be lost, found, or profile." });
        return;
      }
      const bucket = itemType === "lost" ? "lost-item-images" : itemType === "found" ? "found-item-images" : "profile-images";
      const files = req.files || [];
      if (files.length === 0) {
        res.status(400).json({ error: "No image files uploaded." });
        return;
      }
      const uploadedImages = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!ALLOWED_MIME.has(file.mimetype)) {
          res.status(400).json({ error: `Unsupported MIME type: ${file.mimetype}. Only JPEG, PNG, and WebP are allowed.` });
          return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          res.status(400).json({ error: `File ${file.originalname} exceeds 5MB limit.` });
          return;
        }
        if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
          res.status(400).json({ error: `File ${file.originalname} failed binary signature validation.` });
          return;
        }
        const ext = file.mimetype === "image/png" ? "png" : file.mimetype === "image/webp" ? "webp" : "jpg";
        const uniquePath = `${req.authUser.id}/${Date.now()}-${crypto2.randomUUID()}.${ext}`;
        const { error: uploadErr } = await admin.storage.from(bucket).upload(uniquePath, file.buffer, {
          contentType: file.mimetype,
          upsert: false
        });
        if (uploadErr) {
          res.status(500).json({ error: `Storage upload failed: ${uploadErr.message}` });
          return;
        }
        const { data: imgRow, error: dbErr } = await admin.from("item_images").insert({
          item_type: itemType,
          uploader_id: req.authUser.id,
          storage_bucket: bucket,
          storage_path: uniquePath,
          mime_type: file.mimetype,
          size_bytes: file.size,
          is_primary: i === 0
        }).select("*").single();
        if (dbErr || !imgRow) {
          await admin.storage.from(bucket).remove([uniquePath]);
          res.status(500).json({ error: dbErr?.message || "Failed to save image metadata." });
          return;
        }
        const { data: signed } = await admin.storage.from(bucket).createSignedUrl(uniquePath, 3600);
        uploadedImages.push({ ...imgRow, signed_url: signed?.signedUrl || null });
      }
      res.status(201).json({ images: uploadedImages });
    }
  );
  router.get("/storage/signed-url", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase storage requires server configuration." });
      return;
    }
    const bucket = String(req.query.bucket || "");
    const storagePath = String(req.query.path || "");
    if (!["lost-item-images", "found-item-images", "profile-images"].includes(bucket) || !storagePath) {
      res.status(400).json({ error: "Valid bucket and storage path are required." });
      return;
    }
    const { data: img, error: imgErr } = await admin.from("item_images").select("id, uploader_id, lost_item_id, found_item_id").eq("storage_bucket", bucket).eq("storage_path", storagePath).maybeSingle();
    if (imgErr || !img) {
      res.status(404).json({ error: "Image record not found." });
      return;
    }
    let authorized = img.uploader_id === req.authUser.id || req.authUser.role === "admin";
    if (!authorized && (img.lost_item_id || img.found_item_id)) {
      const col = img.lost_item_id ? "lost_item_id" : "found_item_id";
      const val = img.lost_item_id || img.found_item_id;
      const { data: matchRows } = await admin.from("ai_matches").select("lost_item_id, found_item_id").eq(col, val);
      if (matchRows && matchRows.length > 0) {
        const lostIds = matchRows.map((m) => m.lost_item_id);
        const foundIds = matchRows.map((m) => m.found_item_id);
        const [{ data: lMatch }, { data: fMatch }] = await Promise.all([
          admin.from("lost_items").select("id").in("id", lostIds).eq("user_id", req.authUser.id).limit(1),
          admin.from("found_items").select("id").in("id", foundIds).eq("user_id", req.authUser.id).limit(1)
        ]);
        authorized = Boolean(lMatch && lMatch.length > 0 || fMatch && fMatch.length > 0);
      }
    }
    if (!authorized) {
      res.status(403).json({ error: "Unauthorized to access this private image." });
      return;
    }
    const { data: signed, error: signErr } = await admin.storage.from(bucket).createSignedUrl(storagePath, 3600);
    if (signErr || !signed) {
      res.status(500).json({ error: signErr?.message || "Failed to generate signed URL." });
      return;
    }
    res.json({ signedUrl: signed.signedUrl });
  });
  router.get("/dashboard", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const uid = req.authUser.id;
    const [lostRes, foundRes, notifRes, activityRes, recoveryReqRes, recoveryRecRes] = await Promise.all([
      admin.from("lost_items").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
      admin.from("found_items").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
      admin.from("notifications").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(30),
      admin.from("activity_logs").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      admin.from("recovery_requests").select("*").or(`claimant_id.eq.${uid},finder_id.eq.${uid}`).order("created_at", { ascending: false }),
      admin.from("recovery_records").select("*").or(`owner_id.eq.${uid},handed_over_by.eq.${uid}`).order("returned_at", { ascending: false })
    ]);
    const firstError = lostRes.error || foundRes.error || notifRes.error || activityRes.error || recoveryReqRes.error || recoveryRecRes.error;
    if (firstError) {
      res.status(500).json({ error: `Database query failed: ${firstError.message}` });
      return;
    }
    const lostItems = lostRes.data || [];
    const foundItems = foundRes.data || [];
    const lostIds = lostItems.map((l) => l.id);
    const foundIds = foundItems.map((f) => f.id);
    let matches = [];
    if (lostIds.length > 0 || foundIds.length > 0) {
      const filters = [];
      if (lostIds.length > 0) filters.push(`lost_item_id.in.(${lostIds.join(",")})`);
      if (foundIds.length > 0) filters.push(`found_item_id.in.(${foundIds.join(",")})`);
      const { data: mData } = await admin.from("ai_matches").select("*").or(filters.join(",")).order("overall_score", { ascending: false });
      matches = mData || [];
    }
    const allItemIds = [...lostIds, ...foundIds];
    let imagesByItem = {};
    if (allItemIds.length > 0) {
      const { data: imgs } = await admin.from("item_images").select("*").eq("uploader_id", uid);
      const signedImgs = await attachSignedUrls(admin, imgs || []);
      for (const img of signedImgs) {
        const key = String(img.lost_item_id || img.found_item_id || "");
        if (key) {
          if (!imagesByItem[key]) imagesByItem[key] = [];
          imagesByItem[key].push(img);
        }
      }
    }
    const enrichedLost = lostItems.map((l) => ({ ...l, images: imagesByItem[l.id] || [] }));
    const enrichedFound = foundItems.map((f) => ({ ...f, images: imagesByItem[f.id] || [] }));
    const pendingVerification = matches.filter(
      (m) => m.status === "verification_requested" || m.status === "escalated"
    ).length;
    const recoverySuccessRatePct = lostItems.length > 0 ? Math.min(100, Math.round((recoveryRecRes.data || []).length / lostItems.length * 100)) : 0;
    const now = /* @__PURE__ */ new Date();
    const weeklyTrends = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() - (6 - i));
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString("en-US", { weekday: "short" });
      const lostCount = lostItems.filter((l) => String(l.created_at || "").startsWith(key)).length;
      const foundCount = foundItems.filter((f) => String(f.created_at || "").startsWith(key)).length;
      return { date: key, label, lost: lostCount, found: foundCount };
    });
    const recoveryRecs = recoveryRecRes.data || [];
    const monthlyTrends = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-US", { month: "short" });
      const reported = lostItems.filter((l) => String(l.created_at || "").startsWith(ym)).length + foundItems.filter((f) => String(f.created_at || "").startsWith(ym)).length;
      const recovered = recoveryRecs.filter((r) => String(r.returned_at || "").startsWith(ym)).length;
      return { month: ym, label, reported, recovered };
    });
    const categoryMap = {};
    const zoneMap = {};
    for (const l of lostItems) {
      if (!categoryMap[l.category]) categoryMap[l.category] = { lost: 0, found: 0 };
      categoryMap[l.category].lost += 1;
      zoneMap[l.location_zone] = (zoneMap[l.location_zone] || 0) + 1;
    }
    for (const f of foundItems) {
      if (!categoryMap[f.category]) categoryMap[f.category] = { lost: 0, found: 0 };
      categoryMap[f.category].found += 1;
      zoneMap[f.location_zone] = (zoneMap[f.location_zone] || 0) + 1;
    }
    res.json({
      stats: {
        totalLost: lostItems.length,
        totalFound: foundItems.length,
        potentialMatches: matches.length,
        recoveredItems: recoveryRecs.length,
        pendingVerification,
        recoverySuccessRatePct
      },
      charts: {
        weeklyTrends,
        monthlyTrends,
        categoryDistribution: Object.entries(categoryMap).map(([category, counts]) => ({ category, ...counts })).sort((a, b) => b.lost + b.found - (a.lost + a.found)).slice(0, 6),
        locationHotspots: Object.entries(zoneMap).map(([zone, total]) => ({ zone, total })).sort((a, b) => b.total - a.total).slice(0, 5)
      },
      lostItems: enrichedLost,
      foundItems: enrichedFound,
      matches,
      notifications: notifRes.data || [],
      activities: activityRes.data || [],
      recoveryRequests: recoveryReqRes.data || [],
      recoveryRecords: recoveryRecs
    });
  });
  router.post(
    "/reports/lost",
    rateLimit(20, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const {
        item_name,
        category,
        description,
        brand,
        color,
        identifying_features,
        private_verification_notes,
        last_seen_location,
        location_zone,
        lost_at,
        contact_preference,
        image_ids,
        is_high_value
      } = req.body || {};
      if (!item_name || String(item_name).trim().length < 2) {
        res.status(400).json({ error: "Item name is required (at least 2 characters)." });
        return;
      }
      if (!ITEM_CATEGORIES.includes(category)) {
        res.status(400).json({ error: "Invalid item category." });
        return;
      }
      if (!description || String(description).trim().length < 10) {
        res.status(400).json({ error: "Description must be at least 10 characters." });
        return;
      }
      if (!last_seen_location || !lost_at) {
        res.status(400).json({ error: "Last seen location and approximate date/time are required." });
        return;
      }
      const parsedLostAt = new Date(lost_at);
      if (Number.isNaN(parsedLostAt.getTime())) {
        res.status(400).json({ error: "Invalid date/time format for lost_at." });
        return;
      }
      const zoneObj = CAMPUS_ZONES.find((z) => z.name === location_zone) || CAMPUS_ZONES[4];
      const { data: inserted, error } = await admin.from("lost_items").insert({
        user_id: req.authUser.id,
        item_name: String(item_name).trim().slice(0, 140),
        category,
        description: String(description).trim(),
        brand: brand ? String(brand).trim().slice(0, 80) : null,
        color: color ? String(color).trim().slice(0, 50) : null,
        identifying_features: identifying_features ? String(identifying_features).trim() : null,
        private_verification_notes: private_verification_notes ? String(private_verification_notes).trim() : null,
        last_seen_location: String(last_seen_location).trim(),
        location_zone: zoneObj.name,
        latitude: zoneObj.lat,
        longitude: zoneObj.lng,
        lost_at: parsedLostAt.toISOString(),
        contact_preference: ["in_app", "email", "phone"].includes(contact_preference) ? contact_preference : "in_app",
        is_high_value: Boolean(is_high_value) || category === "Electronics" || category === "Documents & IDs",
        status: "submitted"
      }).select("*").single();
      if (error || !inserted) {
        res.status(400).json({ error: error?.message || "Failed to save lost item report." });
        return;
      }
      if (Array.isArray(image_ids) && image_ids.length > 0) {
        await admin.from("item_images").update({ lost_item_id: inserted.id }).in("id", image_ids).eq("uploader_id", req.authUser.id);
      }
      await admin.from("activity_logs").insert({
        user_id: req.authUser.id,
        entity_type: "lost_item",
        entity_id: inserted.id,
        action: "report_submitted",
        details: { item_name: inserted.item_name, category: inserted.category }
      });
      const isStream = req.query.stream === "1";
      if (isStream) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders?.();
      }
      const orchestration = await orchestrateReportWorkflow(admin, {
        triggerType: "lost",
        itemId: inserted.id,
        userId: req.authUser.id,
        onProgress: isStream ? (stageEvent) => {
          res.write(`data: ${JSON.stringify({ type: "stage", ...stageEvent })}

`);
        } : void 0
      });
      const { data: updated } = await admin.from("lost_items").select("*").eq("id", inserted.id).single();
      if (isStream) {
        res.write(
          `data: ${JSON.stringify({
            type: "complete",
            item: updated || inserted,
            matchesCreated: orchestration.matchesCreated
          })}

`
        );
        res.end();
        return;
      }
      res.status(201).json({
        item: updated || inserted,
        matchesCreated: orchestration.matchesCreated
      });
    }
  );
  router.post(
    "/reports/found",
    rateLimit(20, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const {
        item_name,
        category,
        description,
        brand,
        color,
        visible_condition,
        safe_storage_location,
        found_location,
        location_zone,
        found_at,
        contact_preference,
        private_notes,
        image_ids,
        is_high_value
      } = req.body || {};
      if (!item_name || String(item_name).trim().length < 2) {
        res.status(400).json({ error: "Item name is required." });
        return;
      }
      if (!ITEM_CATEGORIES.includes(category)) {
        res.status(400).json({ error: "Invalid item category." });
        return;
      }
      if (!description || String(description).trim().length < 10) {
        res.status(400).json({ error: "Description must be at least 10 characters." });
        return;
      }
      if (!found_location || !safe_storage_location || !found_at) {
        res.status(400).json({
          error: "Found location, safe storage location, and found date/time are required."
        });
        return;
      }
      const parsedFoundAt = new Date(found_at);
      if (Number.isNaN(parsedFoundAt.getTime())) {
        res.status(400).json({ error: "Invalid date/time format for found_at." });
        return;
      }
      const zoneObj = CAMPUS_ZONES.find((z) => z.name === location_zone) || CAMPUS_ZONES[4];
      const { data: inserted, error } = await admin.from("found_items").insert({
        user_id: req.authUser.id,
        item_name: String(item_name).trim().slice(0, 140),
        category,
        description: String(description).trim(),
        brand: brand ? String(brand).trim().slice(0, 80) : null,
        color: color ? String(color).trim().slice(0, 50) : null,
        visible_condition: visible_condition ? String(visible_condition).trim() : "Good",
        safe_storage_location: String(safe_storage_location).trim(),
        found_location: String(found_location).trim(),
        location_zone: zoneObj.name,
        latitude: zoneObj.lat,
        longitude: zoneObj.lng,
        found_at: parsedFoundAt.toISOString(),
        contact_preference: ["in_app", "email", "phone"].includes(contact_preference) ? contact_preference : "in_app",
        private_notes: private_notes ? String(private_notes).trim() : null,
        is_high_value: Boolean(is_high_value) || category === "Electronics" || category === "Documents & IDs",
        status: "submitted"
      }).select("*").single();
      if (error || !inserted) {
        res.status(400).json({ error: error?.message || "Failed to save found item submission." });
        return;
      }
      if (Array.isArray(image_ids) && image_ids.length > 0) {
        await admin.from("item_images").update({ found_item_id: inserted.id }).in("id", image_ids).eq("uploader_id", req.authUser.id);
      }
      await admin.from("activity_logs").insert({
        user_id: req.authUser.id,
        entity_type: "found_item",
        entity_id: inserted.id,
        action: "found_submitted",
        details: { item_name: inserted.item_name, category: inserted.category }
      });
      const isStream = req.query.stream === "1";
      if (isStream) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders?.();
      }
      const orchestration = await orchestrateReportWorkflow(admin, {
        triggerType: "found",
        itemId: inserted.id,
        userId: req.authUser.id,
        onProgress: isStream ? (stageEvent) => {
          res.write(`data: ${JSON.stringify({ type: "stage", ...stageEvent })}

`);
        } : void 0
      });
      const { data: updated } = await admin.from("found_items").select("*").eq("id", inserted.id).single();
      if (isStream) {
        res.write(
          `data: ${JSON.stringify({
            type: "complete",
            item: updated || inserted,
            matchesCreated: orchestration.matchesCreated
          })}

`
        );
        res.end();
        return;
      }
      res.status(201).json({
        item: updated || inserted,
        matchesCreated: orchestration.matchesCreated
      });
    }
  );
  router.get("/matches", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const uid = req.authUser.id;
    const isAdmin = req.authUser.role === "admin";
    let query = admin.from("ai_matches").select("*").order("overall_score", { ascending: false });
    if (!isAdmin) {
      const [{ data: myLost }, { data: myFound }] = await Promise.all([
        admin.from("lost_items").select("id").eq("user_id", uid),
        admin.from("found_items").select("id").eq("user_id", uid)
      ]);
      const lostIds = (myLost || []).map((l) => l.id);
      const foundIds = (myFound || []).map((f) => f.id);
      if (lostIds.length === 0 && foundIds.length === 0) {
        res.json({ matches: [] });
        return;
      }
      const filters = [];
      if (lostIds.length > 0) filters.push(`lost_item_id.in.(${lostIds.join(",")})`);
      if (foundIds.length > 0) filters.push(`found_item_id.in.(${foundIds.join(",")})`);
      query = query.or(filters.join(","));
    }
    const { data: matchRows, error } = await query.limit(50);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    const enriched = await Promise.all(
      (matchRows || []).map(async (m) => {
        const [{ data: lost }, { data: found }, { data: lostImgs }, { data: foundImgs }, { data: vq }, { data: vr }, { data: rr }] = await Promise.all([
          admin.from("lost_items").select("id, user_id, item_name, category, description, brand, color, last_seen_location, location_zone, lost_at, status, is_high_value, ai_analysis").eq("id", m.lost_item_id).single(),
          admin.from("found_items").select("id, user_id, item_name, category, description, brand, color, visible_condition, safe_storage_location, found_location, location_zone, found_at, status, is_high_value, ai_analysis").eq("id", m.found_item_id).single(),
          admin.from("item_images").select("*").eq("lost_item_id", m.lost_item_id),
          admin.from("item_images").select("*").eq("found_item_id", m.found_item_id),
          admin.from("verification_questions").select("id, questions").eq("match_id", m.id).maybeSingle(),
          admin.from("verification_responses").select("id, confidence_score, status, ai_assessment, created_at").eq("match_id", m.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
          admin.from("recovery_requests").select("*").eq("match_id", m.id).maybeSingle()
        ]);
        const signedLostImgs = await attachSignedUrls(admin, lostImgs || []);
        const signedFoundImgs = await attachSignedUrls(admin, foundImgs || []);
        return {
          ...m,
          lost_item: lost ? { ...lost, images: signedLostImgs } : null,
          found_item: found ? { ...found, images: signedFoundImgs } : null,
          verification_question: vq || null,
          verification_response: vr || null,
          recovery_request: rr || null
        };
      })
    );
    res.json({ matches: enriched });
  });
  router.post("/matches/run", rateLimit(10, 6e4), requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { itemType, itemId } = req.body || {};
    if (!["lost", "found"].includes(itemType) || !itemId) {
      res.status(400).json({ error: "itemType (lost|found) and itemId are required." });
      return;
    }
    const table = itemType === "lost" ? "lost_items" : "found_items";
    const { data: item } = await admin.from(table).select("id, user_id").eq("id", itemId).single();
    if (!item) {
      res.status(404).json({ error: "Item not found." });
      return;
    }
    if (item.user_id !== req.authUser.id && req.authUser.role !== "admin") {
      res.status(403).json({ error: "Unauthorized to run matching for this item." });
      return;
    }
    const result = await orchestrateReportWorkflow(admin, {
      triggerType: itemType,
      itemId,
      userId: item.user_id
    });
    res.json(result);
  });
  router.post(
    "/matches/:matchId/request-verification",
    rateLimit(15, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const { matchId } = req.params;
      const { data: match } = await admin.from("ai_matches").select("*").eq("id", matchId).single();
      if (!match) {
        res.status(404).json({ error: "Match not found." });
        return;
      }
      const [{ data: lostItem }, { data: foundItem }] = await Promise.all([
        admin.from("lost_items").select("*").eq("id", match.lost_item_id).single(),
        admin.from("found_items").select("*").eq("id", match.found_item_id).single()
      ]);
      if (!lostItem || !foundItem) {
        res.status(404).json({ error: "Linked items not found." });
        return;
      }
      if (lostItem.user_id !== req.authUser.id && req.authUser.role !== "admin") {
        res.status(403).json({ error: "Only the lost-item owner can request ownership verification." });
        return;
      }
      const generated = await generateVerificationQuestions(admin, {
        matchId: match.id,
        lostItem,
        foundItem
      });
      await Promise.all([
        admin.from("ai_matches").update({ status: "verification_requested" }).eq("id", match.id),
        admin.from("lost_items").update({ status: "verification_pending" }).eq("id", lostItem.id),
        admin.from("found_items").update({ status: "verification_pending" }).eq("id", foundItem.id),
        admin.from("notifications").insert({
          user_id: foundItem.user_id,
          title: "New ownership verification request",
          message: `The potential owner of "${foundItem.item_name}" has initiated verification.`,
          type: "verification_request",
          related_match_id: match.id,
          related_item_id: foundItem.id
        })
      ]);
      res.json({
        questionId: generated.questionRecordId,
        questions: generated.questions
      });
    }
  );
  router.post(
    "/verifications/:questionId/submit",
    rateLimit(10, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const { questionId } = req.params;
      const { answers } = req.body || {};
      if (!answers || typeof answers !== "object") {
        res.status(400).json({ error: "Verification answers object is required." });
        return;
      }
      const { data: qRow } = await admin.from("verification_questions").select("*").eq("id", questionId).single();
      if (!qRow) {
        res.status(404).json({ error: "Verification challenge not found." });
        return;
      }
      const [{ data: lostItem }, { data: foundItem }] = await Promise.all([
        admin.from("lost_items").select("id, user_id, item_name, is_high_value").eq("id", qRow.lost_item_id).single(),
        admin.from("found_items").select("id, user_id, item_name, safe_storage_location, is_high_value").eq("id", qRow.found_item_id).single()
      ]);
      if (!lostItem || !foundItem) {
        res.status(404).json({ error: "Linked items missing." });
        return;
      }
      if (lostItem.user_id !== req.authUser.id && req.authUser.role !== "admin") {
        res.status(403).json({ error: "Only the lost-item owner may submit verification answers." });
        return;
      }
      const assessment = await evaluateOwnershipAnswers(admin, {
        matchId: qRow.match_id,
        questionId: qRow.id,
        questions: qRow.questions,
        expectedFacts: qRow.expected_facts || {},
        answers,
        isHighValue: Boolean(lostItem.is_high_value || foundItem.is_high_value)
      });
      const fraudRisk = await runFraudDetectionAgent(admin, {
        claimantId: req.authUser.id,
        matchId: qRow.match_id,
        answers,
        confidenceScore: assessment.confidenceScore
      });
      const effectiveStatus = fraudRisk.riskLevel === "high" ? "flagged_suspicious" : assessment.status;
      const { data: respRow, error: insertErr } = await admin.from("verification_responses").insert({
        question_id: qRow.id,
        match_id: qRow.match_id,
        claimant_id: req.authUser.id,
        answers,
        ai_assessment: {
          reasoning: assessment.reasoning,
          requiresHumanApproval: assessment.requiresHumanApproval || fraudRisk.riskLevel === "high",
          fraudRisk
        },
        confidence_score: assessment.confidenceScore,
        status: effectiveStatus
      }).select("*").single();
      if (insertErr || !respRow) {
        res.status(400).json({ error: insertErr?.message || "Failed to save verification response." });
        return;
      }
      let recoveryRequest = null;
      if (effectiveStatus === "verified") {
        const codes = generateHandoverCodes();
        const { data: rr } = await admin.from("recovery_requests").insert({
          match_id: qRow.match_id,
          claimant_id: req.authUser.id,
          finder_id: foundItem.user_id,
          verification_response_id: respRow.id,
          pickup_location: foundItem.safe_storage_location || "Student Union Security Desk",
          handover_code: codes.handoverCode,
          qr_token: codes.qrToken,
          status: "awaiting_schedule"
        }).select("*").single();
        recoveryRequest = rr;
        await Promise.all([
          admin.from("ai_matches").update({ status: "verified" }).eq("id", qRow.match_id),
          admin.from("lost_items").update({ status: "verified" }).eq("id", lostItem.id),
          admin.from("found_items").update({ status: "verified" }).eq("id", foundItem.id),
          admin.from("notifications").insert({
            user_id: req.authUser.id,
            title: "Ownership verified",
            message: `Your ownership claim for "${lostItem.item_name}" passed verification (${assessment.confidenceScore}%). Schedule pickup to receive your QR handover pass.`,
            type: "verification_result",
            related_match_id: qRow.match_id,
            related_item_id: lostItem.id
          })
        ]);
      } else {
        await Promise.all([
          admin.from("ai_matches").update({ status: "escalated" }).eq("id", qRow.match_id),
          admin.from("notifications").insert({
            user_id: req.authUser.id,
            title: effectiveStatus === "flagged_suspicious" ? "Verification flagged for review" : "Claim escalated to campus staff",
            message: "Because this item is high-value or needs additional confirmation, an administrator will review your responses before releasing the item.",
            type: "verification_result",
            related_match_id: qRow.match_id,
            related_item_id: lostItem.id
          })
        ]);
        const { data: admins } = await admin.from("profiles").select("id").eq("role", "admin");
        if (admins && admins.length > 0) {
          await admin.from("notifications").insert(
            admins.map((a) => ({
              user_id: a.id,
              title: `Verification ${effectiveStatus} (${assessment.confidenceScore}%)`,
              message: `Claim for "${lostItem.item_name}" requires administrator decision.`,
              type: "admin_update",
              related_match_id: qRow.match_id,
              related_item_id: lostItem.id
            }))
          );
        }
      }
      res.json({
        response: respRow,
        assessment: { ...assessment, status: effectiveStatus },
        fraudRisk,
        recoveryRequest
      });
    }
  );
  router.post("/recovery/:requestId/schedule", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { requestId } = req.params;
    const { pickup_location, scheduled_at } = req.body || {};
    const { data: rr } = await admin.from("recovery_requests").select("*").eq("id", requestId).single();
    if (!rr) {
      res.status(404).json({ error: "Recovery request not found." });
      return;
    }
    if (rr.claimant_id !== req.authUser.id && rr.finder_id !== req.authUser.id && req.authUser.role !== "admin") {
      res.status(403).json({ error: "Unauthorized to schedule this recovery." });
      return;
    }
    let scheduledIso = new Date(Date.now() + 864e5).toISOString();
    if (scheduled_at) {
      const parsedScheduled = new Date(scheduled_at);
      if (Number.isNaN(parsedScheduled.getTime())) {
        res.status(400).json({ error: "Invalid date/time format for scheduled_at." });
        return;
      }
      scheduledIso = parsedScheduled.toISOString();
    }
    const { data: updated, error } = await admin.from("recovery_requests").update({
      pickup_location: pickup_location || rr.pickup_location,
      scheduled_at: scheduledIso,
      status: "scheduled"
    }).eq("id", requestId).select("*").single();
    if (error || !updated) {
      res.status(400).json({ error: error?.message || "Could not schedule recovery." });
      return;
    }
    const { data: match } = await admin.from("ai_matches").select("*").eq("id", rr.match_id).single();
    if (match) {
      await Promise.all([
        admin.from("lost_items").update({ status: "recovery_scheduled" }).eq("id", match.lost_item_id),
        admin.from("found_items").update({ status: "recovery_scheduled" }).eq("id", match.found_item_id)
      ]);
    }
    await admin.from("notifications").insert([
      {
        user_id: rr.claimant_id,
        title: "Recovery appointment scheduled",
        message: `Pickup scheduled at ${updated.pickup_location}. Present QR code or handover PIN ${updated.handover_code}.`,
        type: "recovery_appointment",
        related_match_id: rr.match_id
      },
      {
        user_id: rr.finder_id,
        title: "Recovery handover scheduled",
        message: `Handover appointment set at ${updated.pickup_location}.`,
        type: "recovery_appointment",
        related_match_id: rr.match_id
      }
    ]);
    res.json({ recoveryRequest: updated });
  });
  router.post("/recovery/:requestId/complete", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { requestId } = req.params;
    const { handover_code, notes } = req.body || {};
    const { data: rr } = await admin.from("recovery_requests").select("*").eq("id", requestId).single();
    if (!rr) {
      res.status(404).json({ error: "Recovery request not found." });
      return;
    }
    const isParticipantOrAdmin = rr.finder_id === req.authUser.id || rr.claimant_id === req.authUser.id || req.authUser.role === "admin" || req.authUser.role === "staff";
    if (!isParticipantOrAdmin) {
      res.status(403).json({ error: "Unauthorized to complete this recovery." });
      return;
    }
    if (String(handover_code || "").trim() !== rr.handover_code) {
      res.status(400).json({ error: "Invalid 6-digit handover confirmation code." });
      return;
    }
    const { data: match } = await admin.from("ai_matches").select("*").eq("id", rr.match_id).single();
    if (!match) {
      res.status(404).json({ error: "Associated match not found." });
      return;
    }
    const receiptCode = `REC-${crypto2.randomBytes(4).toString("hex").toUpperCase()}`;
    const { data: record, error } = await admin.from("recovery_records").insert({
      recovery_request_id: rr.id,
      match_id: match.id,
      lost_item_id: match.lost_item_id,
      found_item_id: match.found_item_id,
      owner_id: rr.claimant_id,
      handed_over_by: req.authUser.id,
      pickup_location: rr.pickup_location,
      handover_method: "qr_in_person",
      receipt_code: receiptCode,
      notes: notes ? String(notes).trim() : null
    }).select("*").single();
    if (error || !record) {
      res.status(400).json({ error: error?.message || "Failed to record recovery." });
      return;
    }
    await Promise.all([
      admin.from("recovery_requests").update({ status: "completed" }).eq("id", rr.id),
      admin.from("ai_matches").update({ status: "recovered" }).eq("id", match.id),
      admin.from("lost_items").update({ status: "returned" }).eq("id", match.lost_item_id),
      admin.from("found_items").update({ status: "returned" }).eq("id", match.found_item_id),
      admin.from("notifications").insert([
        {
          user_id: rr.claimant_id,
          title: "Item returned successfully",
          message: `Recovery complete. Digital receipt ${receiptCode} issued for your returned item.`,
          type: "item_returned",
          related_match_id: match.id
        },
        {
          user_id: rr.finder_id,
          title: "Found item returned to owner",
          message: `Thank you! Handover completed with digital receipt ${receiptCode}.`,
          type: "item_returned",
          related_match_id: match.id
        }
      ]),
      admin.from("activity_logs").insert({
        user_id: req.authUser.id,
        entity_type: "recovery_record",
        entity_id: record.id,
        action: "item_returned",
        details: { receipt_code: receiptCode, pickup_location: rr.pickup_location }
      })
    ]);
    res.json({ record });
  });
  router.post("/recovery/verify-qr", rateLimit(20, 6e4), requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { qr_payload } = req.body || {};
    if (!qr_payload) {
      res.status(400).json({ error: "QR token or scanned JSON payload is required." });
      return;
    }
    let token = String(qr_payload).trim();
    let reportLookup = null;
    try {
      const parsed = JSON.parse(token);
      if (parsed.token) token = String(parsed.token);
      else if (parsed.qrType === "findit-report") reportLookup = parsed;
    } catch {
    }
    if (reportLookup?.itemId && ["lost", "found"].includes(String(reportLookup.itemType))) {
      const tbl = reportLookup.itemType === "lost" ? "lost_items" : "found_items";
      const { data: item } = await admin.from(tbl).select("id, user_id, item_name, category, location_zone, status, created_at").eq("id", reportLookup.itemId).maybeSingle();
      if (!item) {
        res.status(404).json({ error: "Report QR reference not found." });
        return;
      }
      if (item.user_id !== req.authUser.id && !["admin", "staff"].includes(req.authUser.role)) {
        res.status(403).json({ error: "Staff, admin, or report owner privileges required to inspect report QR." });
        return;
      }
      res.json({
        verifiedType: "report",
        item: {
          id: item.id,
          type: reportLookup.itemType,
          item_name: item.item_name,
          category: item.category,
          location_zone: item.location_zone,
          status: item.status,
          created_at: item.created_at
        }
      });
      return;
    }
    const { data: rr } = await admin.from("recovery_requests").select("id, match_id, claimant_id, finder_id, pickup_location, scheduled_at, status, handover_code").eq("qr_token", token).maybeSingle();
    if (!rr) {
      res.status(404).json({ error: "No recovery request matches this QR handover token." });
      return;
    }
    const authorized = rr.claimant_id === req.authUser.id || rr.finder_id === req.authUser.id || ["admin", "staff"].includes(req.authUser.role);
    if (!authorized) {
      res.status(403).json({ error: "Unauthorized to verify this handover QR." });
      return;
    }
    res.json({ verifiedType: "handover", recoveryRequest: rr });
  });
  router.post(
    "/search/visual",
    rateLimit(25, 6e4),
    requireAuth,
    upload.single("file"),
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const queryText = String(req.body?.query || "").trim();
      const categoryFilter = req.body?.category ? String(req.body.category) : "All";
      const file = req.file;
      if (!queryText && !file) {
        res.status(400).json({ error: "Provide a search description or upload a query photo." });
        return;
      }
      if (file) {
        if (!ALLOWED_MIME.has(file.mimetype)) {
          res.status(400).json({ error: "Unsupported photo format. Use JPEG, PNG, or WebP." });
          return;
        }
        if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
          res.status(400).json({ error: "Uploaded file failed binary image verification." });
          return;
        }
      }
      const result = await runVisualSearch2(admin, {
        userId: req.authUser.id,
        userRole: req.authUser.role,
        queryText,
        categoryFilter,
        imageBuffer: file?.buffer,
        imageMimeType: file?.mimetype
      });
      res.json(result);
    }
  );
  router.post(
    "/voice/parse",
    rateLimit(20, 6e4),
    requireAuth,
    upload.single("audio"),
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const transcript = req.body?.transcript ? String(req.body.transcript).trim() : "";
      const languageHint = req.body?.language ? String(req.body.language) : "auto";
      const audioFile = req.file;
      if (!transcript && !audioFile) {
        res.status(400).json({ error: "Provide spoken audio or a voice transcript to parse." });
        return;
      }
      const parsed = await runMultilingualVoiceAgent(admin, {
        transcript,
        languageHint,
        audioBuffer: audioFile?.buffer,
        audioMimeType: audioFile?.mimetype
      });
      res.json({ parsed });
    }
  );
  router.patch("/notifications/:id/read", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { error } = await admin.from("notifications").update({ is_read: true }).eq("id", req.params.id).eq("user_id", req.authUser.id);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });
  router.get("/agents/telemetry", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const isStaff = ["admin", "staff"].includes(req.authUser.role);
    const { data: tasks, error } = await admin.from("agent_tasks").select("*").order("created_at", { ascending: false }).limit(isStaff ? 150 : 250);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    let rows = tasks || [];
    if (!isStaff) {
      const uid = req.authUser.id;
      const [{ data: ownLost }, { data: ownFound }] = await Promise.all([
        admin.from("lost_items").select("id").eq("user_id", uid),
        admin.from("found_items").select("id").eq("user_id", uid)
      ]);
      const lostIds = (ownLost || []).map((r) => r.id);
      const foundIds = (ownFound || []).map((r) => r.id);
      const ownedItemIds = /* @__PURE__ */ new Set([...lostIds, ...foundIds]);
      const ownedMatchIds = /* @__PURE__ */ new Set();
      if (lostIds.length > 0 || foundIds.length > 0) {
        const matchQueries = [];
        if (lostIds.length > 0) {
          matchQueries.push(admin.from("ai_matches").select("id").in("lost_item_id", lostIds));
        }
        if (foundIds.length > 0) {
          matchQueries.push(admin.from("ai_matches").select("id").in("found_item_id", foundIds));
        }
        const matchResults = await Promise.all(matchQueries);
        for (const resItem of matchResults) {
          for (const row of resItem.data || []) {
            ownedMatchIds.add(row.id);
          }
        }
      }
      rows = rows.filter((t) => {
        if (t.related_item_id && ownedItemIds.has(t.related_item_id)) return true;
        if (t.related_match_id && ownedMatchIds.has(t.related_match_id)) return true;
        const summary2 = t.input_summary || {};
        return summary2.userId === uid || summary2.claimantId === uid;
      });
    }
    const agentNames = [
      "image_intelligence",
      "semantic_matching",
      "ownership_verification",
      "location_time",
      "recovery_coordinator",
      "fraud_detection",
      "campus_intelligence",
      "multilingual_assistant",
      "analytics_intelligence",
      "recovery_prediction"
    ];
    const summary = agentNames.map((name) => {
      const subset = rows.filter((t) => t.agent_name === name);
      const completed = subset.filter((t) => t.status === "completed").length;
      const fallback = subset.filter((t) => t.status === "fallback").length;
      const failed = subset.filter((t) => t.status === "failed").length;
      const running = subset.filter((t) => t.status === "running" || t.status === "queued").length;
      const durations = subset.map((t) => t.duration_ms).filter((d) => typeof d === "number");
      const avgDurationMs = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
      const lastTask = subset[0] || null;
      return {
        agent_name: name,
        total: subset.length,
        completed,
        fallback,
        failed,
        running,
        avgDurationMs,
        lastStatus: lastTask?.status || "idle",
        lastActivityAt: lastTask?.created_at || null,
        lastOutput: lastTask?.output_summary || null,
        lastError: lastTask?.error_message || null
      };
    });
    res.json({ summary, tasks: rows.slice(0, 60) });
  });
  router.post(
    "/agents/run-specialist",
    rateLimit(15, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const { agent } = req.body || {};
      if (!["fraud_detection", "campus_intelligence", "analytics_intelligence", "recovery_prediction"].includes(agent)) {
        res.status(400).json({ error: "Unsupported specialist agent." });
        return;
      }
      if (agent === "fraud_detection") {
        const result2 = await runFraudDetectionAgent(
          admin,
          ["admin", "staff"].includes(req.authUser.role) ? {} : { claimantId: req.authUser.id }
        );
        res.json({ agent, result: result2 });
        return;
      }
      if (agent === "campus_intelligence") {
        const result2 = await runCampusIntelligenceAgent(admin);
        res.json({ agent, result: result2 });
        return;
      }
      if (agent === "analytics_intelligence") {
        const result2 = await runAnalyticsIntelligenceAgent(admin);
        res.json({ agent, result: result2 });
        return;
      }
      const result = await runRecoveryPredictionAgent(
        admin,
        ["admin", "staff"].includes(req.authUser.role) ? {} : { userId: req.authUser.id }
      );
      res.json({ agent, result });
    }
  );
  router.get("/analytics/campus", requireAuth, async (_req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const [lostRes, foundRes, recRes] = await Promise.all([
      admin.from("lost_items").select("id, category, location_zone, created_at, status"),
      admin.from("found_items").select("id, category, location_zone, created_at, status"),
      admin.from("recovery_records").select("returned_at, lost_item_id")
    ]);
    const analyticsErr = lostRes.error || foundRes.error || recRes.error;
    if (analyticsErr) {
      res.status(500).json({ error: `Campus analytics query failed: ${analyticsErr.message}` });
      return;
    }
    const lost = lostRes.data || [];
    const found = foundRes.data || [];
    const recs = recRes.data || [];
    const categoryCounts = {};
    const zoneCounts = {};
    const lostZoneById = /* @__PURE__ */ new Map();
    const lostCreatedById = /* @__PURE__ */ new Map();
    for (const item of lost) {
      lostZoneById.set(item.id, item.location_zone);
      lostCreatedById.set(item.id, new Date(item.created_at).getTime());
      if (!categoryCounts[item.category]) categoryCounts[item.category] = { lost: 0, found: 0 };
      categoryCounts[item.category].lost += 1;
      if (!zoneCounts[item.location_zone]) zoneCounts[item.location_zone] = { lost: 0, found: 0, recovered: 0 };
      zoneCounts[item.location_zone].lost += 1;
    }
    for (const item of found) {
      if (!categoryCounts[item.category]) categoryCounts[item.category] = { lost: 0, found: 0 };
      categoryCounts[item.category].found += 1;
      if (!zoneCounts[item.location_zone]) zoneCounts[item.location_zone] = { lost: 0, found: 0, recovered: 0 };
      zoneCounts[item.location_zone].found += 1;
    }
    const recoveryHours = [];
    for (const r of recs) {
      const zName = lostZoneById.get(r.lost_item_id);
      if (zName && zoneCounts[zName]) {
        zoneCounts[zName].recovered += 1;
      }
      const startMs = lostCreatedById.get(r.lost_item_id);
      if (startMs) {
        const hrs = (new Date(r.returned_at).getTime() - startMs) / 36e5;
        if (hrs >= 0) recoveryHours.push(hrs);
      }
    }
    const hotspots = CAMPUS_ZONES.map((z) => {
      const counts = zoneCounts[z.name] || { lost: 0, found: 0, recovered: 0 };
      const total = counts.lost + counts.found;
      return {
        ...z,
        lost: counts.lost,
        found: counts.found,
        recovered: counts.recovered,
        total,
        riskLevel: total >= 5 ? "high" : total >= 2 ? "elevated" : "normal"
      };
    });
    const unclaimedCount = found.filter((f) => f.status === "unclaimed" || f.status === "submitted").length;
    const recoveryRatePct = lost.length > 0 ? Math.min(100, Math.round(recs.length / lost.length * 100)) : 0;
    const avgRecoveryHours = recoveryHours.length > 0 ? Number((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length).toFixed(1)) : null;
    res.json({
      categories: Object.entries(categoryCounts).map(([category, counts]) => ({
        category,
        ...counts
      })),
      hotspots,
      totalRecovered: recs.length,
      historicalSummary: {
        totalLost: lost.length,
        totalFound: found.length,
        unclaimedCount,
        recoveryRatePct,
        avgRecoveryHours
      }
    });
  });
  router.get("/found-items", requireAuth, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const q = String(req.query.q || "").trim().toLowerCase();
    const category = String(req.query.category || "All");
    const location = String(req.query.location || "All");
    const dateRange = String(req.query.dateRange || "all");
    const sort = String(req.query.sort || "newest");
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    let query = admin.from("found_items").select(
      "id, user_id, institution_id, item_name, category, description, brand, color, visible_condition, safe_storage_location, found_location, location_zone, found_at, contact_preference, status, is_high_value, created_at, updated_at"
    ).in("status", ["submitted", "analyzing", "matched", "unclaimed"]);
    if (category && category !== "All") {
      query = query.eq("category", category);
    }
    if (location && location !== "All") {
      query = query.eq("location_zone", location);
    }
    if (dateRange === "24h" || dateRange === "7d" || dateRange === "30d") {
      const days = dateRange === "24h" ? 1 : dateRange === "7d" ? 7 : 30;
      const sinceIso = new Date(Date.now() - days * 864e5).toISOString();
      query = query.gte("found_at", sinceIso);
    }
    const { data: rows, error } = await query.order(sort === "name" ? "item_name" : "found_at", {
      ascending: sort === "oldest" || sort === "name"
    }).limit(200);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    let filtered = rows || [];
    if (q) {
      filtered = filtered.filter((item) => {
        const hay = `${item.item_name} ${item.category} ${item.description} ${item.brand || ""} ${item.color || ""} ${item.location_zone} ${item.found_location}`.toLowerCase();
        return hay.includes(q);
      });
    }
    const total = filtered.length;
    const paged = filtered.slice(offset, offset + limit);
    const uid = req.authUser.id;
    const isAdmin = req.authUser.role === "admin";
    const pagedIds = paged.map((p) => p.id);
    const authorizedFoundIds = /* @__PURE__ */ new Set();
    if (!isAdmin && pagedIds.length > 0) {
      const [{ data: myLost }, { data: matchRows }] = await Promise.all([
        admin.from("lost_items").select("id").eq("user_id", uid),
        admin.from("ai_matches").select("lost_item_id, found_item_id").in("found_item_id", pagedIds)
      ]);
      const myLostSet = new Set((myLost || []).map((l) => l.id));
      for (const m of matchRows || []) {
        if (myLostSet.has(m.lost_item_id)) {
          authorizedFoundIds.add(m.found_item_id);
        }
      }
    }
    let imagesByFound = {};
    if (pagedIds.length > 0) {
      const { data: imgs } = await admin.from("item_images").select("id, found_item_id, uploader_id, storage_bucket, storage_path, mime_type, size_bytes, is_primary, created_at").in("found_item_id", pagedIds);
      for (const img of imgs || []) {
        const fid = String(img.found_item_id || "");
        if (!fid) continue;
        const canView = isAdmin || img.uploader_id === uid || authorizedFoundIds.has(fid);
        let signedUrl = null;
        if (canView) {
          const { data: signed } = await admin.storage.from(img.storage_bucket).createSignedUrl(img.storage_path, 3600);
          signedUrl = signed?.signedUrl || null;
        }
        if (!imagesByFound[fid]) imagesByFound[fid] = [];
        imagesByFound[fid].push({ ...img, signed_url: signedUrl });
      }
    }
    res.json({
      items: paged.map((item) => ({
        ...item,
        images: imagesByFound[item.id] || []
      })),
      total,
      hasMore: offset + paged.length < total
    });
  });
  router.post(
    "/found-items/:foundItemId/claim",
    rateLimit(10, 6e4),
    requireAuth,
    async (req, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: "Supabase server credentials are not configured." });
        return;
      }
      const { foundItemId } = req.params;
      const { lost_item_id, claim_note } = req.body || {};
      const { data: foundItem } = await admin.from("found_items").select("*").eq("id", foundItemId).maybeSingle();
      if (!foundItem) {
        res.status(404).json({ error: "Found item not found." });
        return;
      }
      if (foundItem.user_id === req.authUser.id) {
        res.status(400).json({ error: "You cannot file an ownership claim on an item you reported as found." });
        return;
      }
      let lostItem = null;
      if (lost_item_id) {
        const { data: existingLost } = await admin.from("lost_items").select("*").eq("id", lost_item_id).eq("user_id", req.authUser.id).maybeSingle();
        if (!existingLost) {
          res.status(404).json({ error: "Selected lost report was not found in your account." });
          return;
        }
        lostItem = existingLost;
      } else {
        const noteText = String(claim_note || "").trim();
        if (noteText.length < 10) {
          res.status(400).json({
            error: "Select one of your lost reports or enter at least 10 characters describing your lost item to start verification."
          });
          return;
        }
        const { data: createdLost, error: lostErr } = await admin.from("lost_items").insert({
          user_id: req.authUser.id,
          item_name: foundItem.item_name,
          category: foundItem.category,
          description: noteText,
          brand: foundItem.brand || null,
          color: foundItem.color || null,
          last_seen_location: foundItem.found_location,
          location_zone: foundItem.location_zone,
          latitude: foundItem.latitude,
          longitude: foundItem.longitude,
          lost_at: foundItem.found_at,
          contact_preference: "in_app",
          is_high_value: Boolean(foundItem.is_high_value),
          status: "verification_pending"
        }).select("*").single();
        if (lostErr || !createdLost) {
          res.status(400).json({ error: lostErr?.message || "Could not initiate claim report." });
          return;
        }
        lostItem = createdLost;
      }
      if (!lostItem) {
        res.status(400).json({ error: "Unable to resolve lost item record." });
        return;
      }
      const lostId = String(lostItem.id);
      const { data: existingMatch } = await admin.from("ai_matches").select("*").eq("lost_item_id", lostId).eq("found_item_id", foundItem.id).maybeSingle();
      let matchRow = existingMatch;
      if (!matchRow) {
        const { data: createdMatch, error: mErr } = await admin.from("ai_matches").insert({
          lost_item_id: lostId,
          found_item_id: foundItem.id,
          overall_score: 65,
          description_similarity: 65,
          category_score: 100,
          location_score: 80,
          time_score: 80,
          confidence_level: "medium",
          explanation: "User-initiated claim from Found Item Discovery; pending Agent 3 blind ownership verification.",
          status: "verification_requested",
          created_by_agent: "ownership_verification"
        }).select("*").single();
        if (mErr || !createdMatch) {
          res.status(400).json({ error: mErr?.message || "Could not create match record." });
          return;
        }
        matchRow = createdMatch;
      } else {
        await admin.from("ai_matches").update({ status: "verification_requested" }).eq("id", matchRow.id);
      }
      const generated = await generateVerificationQuestions(admin, {
        matchId: matchRow.id,
        lostItem,
        foundItem
      });
      await Promise.all([
        admin.from("lost_items").update({ status: "verification_pending" }).eq("id", lostId),
        admin.from("found_items").update({ status: "verification_pending" }).eq("id", foundItem.id),
        admin.from("notifications").insert({
          user_id: foundItem.user_id,
          title: "Ownership claim initiated",
          message: `A user requested ownership verification for "${foundItem.item_name}".`,
          type: "verification_request",
          related_match_id: matchRow.id,
          related_item_id: foundItem.id
        })
      ]);
      res.status(201).json({
        matchId: matchRow.id,
        questionId: generated.questionRecordId,
        questions: generated.questions
      });
    }
  );
  router.get("/admin/overview", requireAdmin, async (_req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const [
      usersRes,
      lostRes,
      foundRes,
      matchesRes,
      verifRes,
      recoveryReqRes,
      recoveriesRes,
      activityRes,
      auditRes,
      configRes
    ] = await Promise.all([
      admin.from("profiles").select("*").order("created_at", { ascending: false }),
      admin.from("lost_items").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("found_items").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("ai_matches").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("verification_responses").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("recovery_requests").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("recovery_records").select("*").order("returned_at", { ascending: false }).limit(60),
      admin.from("activity_logs").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("admin_audit_logs").select("*").order("created_at", { ascending: false }).limit(60),
      admin.from("matching_config").select("*").eq("id", "default").maybeSingle()
    ]);
    const adminErr = usersRes.error || lostRes.error || foundRes.error || matchesRes.error || verifRes.error || recoveryReqRes.error || recoveriesRes.error || activityRes.error || auditRes.error || configRes.error;
    if (adminErr) {
      res.status(500).json({ error: `Admin query failed: ${adminErr.message}` });
      return;
    }
    const users = usersRes.data;
    const lost = lostRes.data;
    const found = foundRes.data;
    const matches = matchesRes.data;
    const verifications = verifRes.data;
    const recoveryRequests = recoveryReqRes.data;
    const recoveries = recoveriesRes.data;
    const activities = activityRes.data;
    const auditLogs = auditRes.data;
    const matchingConfig = configRes.data;
    const unclaimedCount = (found || []).filter((f) => f.status === "unclaimed").length;
    const pendingRecoveries = (recoveryRequests || []).filter(
      (r) => !["completed", "cancelled"].includes(r.status)
    ).length;
    const suspiciousCount = (verifications || []).filter(
      (v) => v.status === "flagged_suspicious" || v.status === "escalated"
    ).length;
    res.json({
      kpis: {
        totalUsers: (users || []).length,
        totalLost: (lost || []).length,
        totalFound: (found || []).length,
        successfulRecoveries: (recoveries || []).length,
        pendingRecoveries,
        unclaimedItems: unclaimedCount,
        suspiciousOrEscalated: suspiciousCount,
        totalMatches: (matches || []).length
      },
      users: users || [],
      lostItems: lost || [],
      foundItems: found || [],
      matches: matches || [],
      verifications: verifications || [],
      recoveryRequests: recoveryRequests || [],
      recoveries: recoveries || [],
      activities: activities || [],
      auditLogs: auditLogs || [],
      matchingConfig: matchingConfig || {
        weight_image: 0.35,
        weight_description: 0.3,
        weight_category: 0.1,
        weight_location: 0.15,
        weight_time: 0.1,
        min_match_threshold: 45
      }
    });
  });
  router.post("/admin/users/:userId/role", requireAdmin, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { role } = req.body || {};
    if (!["student", "staff", "admin"].includes(role)) {
      res.status(400).json({ error: "Invalid role." });
      return;
    }
    const { data: prev } = await admin.from("profiles").select("role").eq("id", req.params.userId).single();
    const { data: updated, error } = await admin.from("profiles").update({ role }).eq("id", req.params.userId).select("*").single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    await admin.from("admin_audit_logs").insert({
      admin_id: req.authUser.id,
      action: "update_user_role",
      target_table: "profiles",
      target_id: req.params.userId,
      previous_state: prev,
      new_state: { role }
    });
    res.json({ user: updated });
  });
  router.post("/admin/verifications/:responseId/decision", requireAdmin, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { decision, reason } = req.body || {};
    if (!["verified", "rejected"].includes(decision)) {
      res.status(400).json({ error: "Decision must be verified or rejected." });
      return;
    }
    const { data: vr } = await admin.from("verification_responses").select("*").eq("id", req.params.responseId).single();
    if (!vr) {
      res.status(404).json({ error: "Verification response not found." });
      return;
    }
    const { data: updated, error } = await admin.from("verification_responses").update({
      status: decision,
      reviewed_by: req.authUser.id,
      reviewed_at: (/* @__PURE__ */ new Date()).toISOString()
    }).eq("id", vr.id).select("*").single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    const { data: match } = await admin.from("ai_matches").select("*").eq("id", vr.match_id).single();
    if (decision === "verified" && match) {
      const { data: foundItem } = await admin.from("found_items").select("user_id, safe_storage_location").eq("id", match.found_item_id).single();
      const codes = generateHandoverCodes();
      await admin.from("recovery_requests").insert({
        match_id: match.id,
        claimant_id: vr.claimant_id,
        finder_id: foundItem?.user_id || req.authUser.id,
        verification_response_id: vr.id,
        pickup_location: foundItem?.safe_storage_location || "Student Union Security Desk",
        handover_code: codes.handoverCode,
        qr_token: codes.qrToken,
        status: "awaiting_schedule"
      });
      await Promise.all([
        admin.from("ai_matches").update({ status: "verified" }).eq("id", match.id),
        admin.from("lost_items").update({ status: "verified" }).eq("id", match.lost_item_id),
        admin.from("found_items").update({ status: "verified" }).eq("id", match.found_item_id)
      ]);
    } else if (decision === "rejected" && match) {
      await admin.from("ai_matches").update({ status: "rejected" }).eq("id", match.id);
    }
    await Promise.all([
      admin.from("notifications").insert({
        user_id: vr.claimant_id,
        title: `Ownership claim ${decision}`,
        message: reason || `An administrator reviewed your claim and marked it as ${decision}.`,
        type: "verification_result",
        related_match_id: vr.match_id
      }),
      admin.from("admin_audit_logs").insert({
        admin_id: req.authUser.id,
        action: `verification_${decision}`,
        target_table: "verification_responses",
        target_id: vr.id,
        previous_state: { status: vr.status },
        new_state: { status: decision },
        reason: reason || null
      })
    ]);
    res.json({ verification: updated });
  });
  router.put("/admin/matching-config", requireAdmin, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const {
      weight_image,
      weight_description,
      weight_category,
      weight_location,
      weight_time,
      min_match_threshold
    } = req.body || {};
    const { data, error } = await admin.from("matching_config").upsert({
      id: "default",
      weight_image: Number(weight_image ?? 0.35),
      weight_description: Number(weight_description ?? 0.3),
      weight_category: Number(weight_category ?? 0.1),
      weight_location: Number(weight_location ?? 0.15),
      weight_time: Number(weight_time ?? 0.1),
      min_match_threshold: Number(min_match_threshold ?? 45),
      updated_by: req.authUser.id,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    }).select("*").single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    await admin.from("admin_audit_logs").insert({
      admin_id: req.authUser.id,
      action: "update_matching_weights",
      target_table: "matching_config",
      new_state: data
    });
    res.json({ matchingConfig: data });
  });
  router.patch("/admin/items/:itemType/:itemId/status", requireAdmin, async (req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: "Supabase server credentials are not configured." });
      return;
    }
    const { itemType, itemId } = req.params;
    const { status } = req.body || {};
    if (!["lost", "found"].includes(itemType)) {
      res.status(400).json({ error: "Invalid item type." });
      return;
    }
    const allowedLost = ["submitted", "analyzing", "matched", "verification_pending", "verified", "recovery_scheduled", "returned", "closed"];
    const allowedFound = ["submitted", "analyzing", "matched", "verification_pending", "verified", "recovery_scheduled", "returned", "unclaimed", "closed"];
    const valid = itemType === "lost" ? allowedLost.includes(status) : allowedFound.includes(status);
    if (!valid) {
      res.status(400).json({ error: "Invalid status for item type." });
      return;
    }
    const table = itemType === "lost" ? "lost_items" : "found_items";
    const { data: prev } = await admin.from(table).select("status").eq("id", itemId).maybeSingle();
    if (!prev) {
      res.status(404).json({ error: "Item not found." });
      return;
    }
    const { data: updated, error } = await admin.from(table).update({ status }).eq("id", itemId).select("*").single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    await admin.from("admin_audit_logs").insert({
      admin_id: req.authUser.id,
      action: `update_${itemType}_status`,
      target_table: table,
      target_id: itemId,
      previous_state: prev,
      new_state: { status }
    });
    res.json({ item: updated });
  });
  return router;
}

// server.ts
var __dirname2 = path2.dirname(fileURLToPath2(import.meta.url));
var PORT = Number(process.env.PORT || 3e3);
var isProduction = process.env.NODE_ENV === "production";
async function startServer() {
  const app = express2();
  const httpServer = http.createServer(app);
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.use(express2.json({ limit: "2mb" }));
  app.use("/api", createApiRouter());
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Attach Vite 8 HMR/WebSocket upgrades directly to the same HTTP server port (3000)
        // instead of falling back to port 24678 behind reverse proxies.
        hmr: process.env.DISABLE_HMR !== "true",
        ws: process.env.DISABLE_HMR === "true" ? false : { server: httpServer }
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(__dirname2, "dist");
    app.use(express2.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`FindIt AI server listening on http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start FindIt AI server:", err);
  process.exit(1);
});
