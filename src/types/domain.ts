export type UserRole = 'student' | 'staff' | 'admin';

export type ItemCategory =
  | 'Electronics'
  | 'Documents & IDs'
  | 'Keys & Access Cards'
  | 'Bags & Backpacks'
  | 'Wallets & Cash'
  | 'Accessories & Wearables'
  | 'Books & Academic'
  | 'Bottles & Gear'
  | 'Other';

export type LostItemStatus =
  | 'submitted'
  | 'analyzing'
  | 'matched'
  | 'verification_pending'
  | 'verified'
  | 'recovery_scheduled'
  | 'returned'
  | 'closed';

export type FoundItemStatus =
  | 'submitted'
  | 'analyzing'
  | 'matched'
  | 'verification_pending'
  | 'verified'
  | 'recovery_scheduled'
  | 'returned'
  | 'unclaimed'
  | 'closed';

export type AgentName =
  | 'image_intelligence'
  | 'semantic_matching'
  | 'ownership_verification'
  | 'location_time'
  | 'recovery_coordinator'
  | 'fraud_detection'
  | 'campus_intelligence'
  | 'multilingual_assistant'
  | 'analytics_intelligence'
  | 'recovery_prediction';

export type AgentTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'fallback';

export type OrganizationSector =
  | 'university'
  | 'airport'
  | 'railway'
  | 'mall'
  | 'hospital'
  | 'corporate'
  | 'hotel'
  | 'stadium'
  | 'conference'
  | 'transit'
  | 'smart_city';

export interface Organization {
  id: string;
  name: string;
  sector_type: OrganizationSector;
  city: string;
  is_active: boolean;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  role: UserRole;
  department?: string | null;
  campus_zone?: string | null;
  phone?: string | null;
  contact_preference: 'in_app' | 'email' | 'phone';
  institution_id?: string;
  preferred_language?: string;
  created_at: string;
}

export interface ItemImage {
  id: string;
  item_type: 'lost' | 'found' | 'profile';
  lost_item_id?: string | null;
  found_item_id?: string | null;
  uploader_id: string;
  storage_bucket: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  visual_features?: Record<string, unknown>;
  ocr_redacted_summary?: string | null;
  is_primary: boolean;
  signed_url?: string | null;
  created_at: string;
}

export interface LostItem {
  id: string;
  user_id: string;
  institution_id?: string;
  item_name: string;
  category: ItemCategory;
  description: string;
  brand?: string | null;
  color?: string | null;
  identifying_features?: string | null;
  private_verification_notes?: string | null;
  last_seen_location: string;
  location_zone: string;
  latitude?: number | null;
  longitude?: number | null;
  lost_at: string;
  contact_preference: 'in_app' | 'email' | 'phone';
  status: LostItemStatus;
  ai_analysis?: Record<string, unknown>;
  is_high_value?: boolean;
  images?: ItemImage[];
  created_at: string;
  updated_at: string;
}

export interface FoundItem {
  id: string;
  user_id: string;
  institution_id?: string;
  item_name: string;
  category: ItemCategory;
  description: string;
  brand?: string | null;
  color?: string | null;
  visible_condition: string;
  safe_storage_location: string;
  found_location: string;
  location_zone: string;
  latitude?: number | null;
  longitude?: number | null;
  found_at: string;
  contact_preference: 'in_app' | 'email' | 'phone';
  status: FoundItemStatus;
  ai_analysis?: Record<string, unknown>;
  is_high_value?: boolean;
  images?: ItemImage[];
  created_at: string;
  updated_at: string;
}

export interface MatchingWeights {
  image: number;
  description: number;
  category: number;
  location: number;
  time: number;
}

export interface AIMatch {
  id: string;
  lost_item_id: string;
  found_item_id: string;
  overall_score: number;
  image_similarity: number;
  description_similarity: number;
  category_score: number;
  location_score: number;
  time_score: number;
  brand_score: number;
  weights_used: MatchingWeights;
  missing_signals: string[];
  confidence_level: 'high' | 'medium' | 'low';
  explanation: string;
  status: 'potential' | 'verification_requested' | 'verified' | 'rejected' | 'escalated' | 'recovered';
  created_by_agent: string;
  lost_item?: Partial<LostItem>;
  found_item?: Partial<FoundItem>;
  verification_question?: {
    id: string;
    questions: Array<{ id: string; question: string; hint?: string }>;
  } | null;
  verification_response?: {
    id: string;
    confidence_score: number;
    status: string;
    ai_assessment?: Record<string, unknown>;
    created_at: string;
  } | null;
  recovery_request?: RecoveryRequest | null;
  created_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'match' | 'verification_request' | 'verification_result' | 'recovery_appointment' | 'item_returned' | 'admin_update';
  related_match_id?: string | null;
  related_item_id?: string | null;
  is_read: boolean;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface RecoveryRequest {
  id: string;
  match_id: string;
  claimant_id: string;
  finder_id: string;
  verification_response_id?: string | null;
  pickup_location: string;
  scheduled_at?: string | null;
  handover_code: string;
  qr_token: string;
  status: 'pending_verification' | 'awaiting_schedule' | 'scheduled' | 'confirmed_by_staff' | 'completed' | 'cancelled' | 'disputed';
  created_at: string;
  updated_at: string;
}

export interface AgentTask {
  id: string;
  agent_name: AgentName;
  task_type: string;
  related_item_id?: string | null;
  related_match_id?: string | null;
  status: AgentTaskStatus;
  input_summary?: Record<string, unknown>;
  output_summary?: Record<string, unknown>;
  error_message?: string | null;
  duration_ms?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export type MatchingStageKey =
  | 'image_analysis'
  | 'description_analysis'
  | 'location_analysis'
  | 'multi_agent_verification'
  | 'match_ranking'
  | 'notification_preparation';

export interface MatchingStageEvent {
  stage: MatchingStageKey;
  status: 'completed' | 'running' | 'skipped';
  detail: string;
  timestamp: string;
}

export interface VisualSearchMatch {
  id: string;
  item_type: 'lost' | 'found';
  item_name: string;
  category: ItemCategory;
  description: string;
  brand?: string | null;
  color?: string | null;
  location_zone: string;
  event_time: string;
  status: string;
  similarity_score: number;
  vector_similarity: number;
  attribute_similarity: number;
  explanation: string;
  matched_attributes: string[];
  is_potential_duplicate: boolean;
  signed_image_url?: string | null;
}

export interface VoiceParseResult {
  transcript: string;
  detected_language: string;
  english_translation: string;
  mode_suggestion: 'lost' | 'found';
  item_name: string;
  category: ItemCategory;
  description: string;
  brand: string;
  color: string;
  location_zone: string;
  specific_location: string;
  approximate_time_iso: string;
  confidence_note: string;
}

export interface RuntimeConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  jwksUrl: string;
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  aiConfigured: boolean;
  googleMapsConfigured?: boolean;
  storageBuckets: string[];
}

export type BackendDiagnosticStatus =
  | 'CONNECTED'
  | 'MISSING CONFIGURATION'
  | 'MISSING TABLES'
  | 'PERMISSION DENIED'
  | 'MISSING POLICIES'
  | 'STORAGE NOT CONFIGURED'
  | 'API ERROR';

export interface HealthDiagnostics {
  ok: boolean;
  status: BackendDiagnosticStatus;
  supabaseUrlConfigured?: boolean;
  supabaseConfigured: boolean;
  supabaseAdminConfigured: boolean;
  authReachable: boolean;
  authError: string | null;
  googleOAuthEnabled?: boolean;
  googleOAuthError?: string | null;
  oauthCallbackUrl?: string;
  postgresConnected?: boolean;
  databaseReachable: boolean;
  databaseError: string | null;
  tableErrors?: Record<string, string>;
  tablePermissionsReady?: boolean;
  permissionDeniedTables?: string[];
  matchingConfigAccessible?: boolean;
  matchingConfigError?: string | null;
  schemaReady: boolean;
  missingTables: string[];
  rlsReady: boolean;
  rlsError?: string | null;
  missingPolicies: string[];
  storageBucketsReady: boolean;
  missingBuckets: string[];
  storageError: string | null;
  aiConfigured: boolean;
  aiVerified?: boolean;
  aiStatus?: 'VERIFIED' | 'MISSING' | 'CONNECTION FAILED';
  aiModel?: string;
  aiError?: string | null;
  missingEnvVars: string[];
  checkedAt: string;
}

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Electronics',
  'Documents & IDs',
  'Keys & Access Cards',
  'Bags & Backpacks',
  'Wallets & Cash',
  'Accessories & Wearables',
  'Books & Academic',
  'Bottles & Gear',
  'Other',
];

export const CAMPUS_ZONES: Array<{
  name: string;
  lat: number;
  lng: number;
  recoveryHub: string;
  xPct: number;
  yPct: number;
}> = [
  { name: 'Main Library', lat: 37.4275, lng: -122.1702, recoveryHub: 'Library Circulation Desk', xPct: 48, yPct: 36 },
  { name: 'Student Union', lat: 37.4249, lng: -122.1709, recoveryHub: 'Student Union Security Desk', xPct: 54, yPct: 58 },
  { name: 'Engineering Quad', lat: 37.4282, lng: -122.1745, recoveryHub: 'Engineering Atrium Locker #2', xPct: 24, yPct: 30 },
  { name: 'Science & Labs', lat: 37.4294, lng: -122.1720, recoveryHub: 'Science Hall Reception', xPct: 38, yPct: 20 },
  { name: 'Main Quad', lat: 37.4271, lng: -122.1695, recoveryHub: 'Campus Safety Central Office', xPct: 52, yPct: 46 },
  { name: 'Athletics & Gym', lat: 37.4310, lng: -122.1630, recoveryHub: 'Recreation Front Desk', xPct: 80, yPct: 26 },
  { name: 'Dining Commons', lat: 37.4235, lng: -122.1670, recoveryHub: 'Student Union Security Desk', xPct: 68, yPct: 72 },
  { name: 'Residence Halls', lat: 37.4220, lng: -122.1735, recoveryHub: 'Residential Life Office', xPct: 26, yPct: 76 },
  { name: 'Transit & Parking', lat: 37.4320, lng: -122.1760, recoveryHub: 'Transit Hub Smart Kiosk', xPct: 16, yPct: 16 },
];
