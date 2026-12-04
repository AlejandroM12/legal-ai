export interface DocumentRecord {
  id: string;
  filename: string;
  status: "UPLOADED" | "PROCESSING" | "PROCESSED" | "FAILED";
  size: number;
  errorMessage: string | null;
  createdAt: string;
  workspaceId: string | null;
  pageCount: number | null;
  chunkCount: number;
  ocrPages: number;
  stage: string | null;
  progress: number;
  indexedAt: string | null;
  stale: boolean;
  duplicate?: boolean;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  documentCount: number;
  conversationCount: number;
}

export interface ConversationRecord {
  id: string;
  workspaceId: string | null;
  title: string;
  documentIds: string[];
  updatedAt: string;
}

/** Cita textual comprobada por la API contra el fragmento recuperado. */
export interface Citation {
  documentId: string;
  filename: string;
  page: number;
  pageLabel: string | null;
  chunkId: string;
  heading: string | null;
  quote: string;
  text: string;
  quoteStart: number | null;
  quoteEnd: number | null;
}

export type Verification = "verified" | "inferred" | "partial" | "unverified";

export interface MessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  abstained: boolean;
  verification: Verification | null;
  warnings: string[];
  traceId: string | null;
  /** Solo en el cliente */
  pending?: boolean;
  stage?: "retrieving" | "generating";
  failed?: string;
  /** La persona detuvo la respuesta: no es un error. */
  cancelled?: boolean;
}

export interface PageRecord {
  page: number;
  label: string | null;
  ocr: boolean;
  text: string;
}

export interface AnalysisToolInfo {
  id: string;
  title: string;
  description: string;
  needsMany: boolean;
}

export interface AnalysisItem {
  label: string;
  detail: string;
  citations: Citation[];
}

export interface AnalysisResult {
  tool: string;
  title: string;
  documents: Array<{ id: string; filename: string }>;
  items: AnalysisItem[];
  dropped: number;
  note: string | null;
  disclaimer: string;
}

export interface SystemStatus {
  database: boolean;
  vectorStore: boolean;
  profile: { name: string; label: string; description: string };
  ollama: {
    reachable: boolean;
    version: string | null;
    host: string;
    error: string | null;
    chatModel: string;
    chatModelInstalled: boolean;
    embeddingModel: string;
    embeddingModelInstalled: boolean;
    models: Array<{
      name: string;
      sizeBytes: number;
      parameterSize: string | null;
      quantization: string | null;
    }>;
  };
  limits: Record<string, number>;
  hardware: {
    totalMemoryGb: number;
    freeMemoryGb: number;
    cpuCores: number;
    cpuModel: string | null;
  };
  privacy: { inferenceIsLocal: boolean };
  recommendations: string[];
}

export type StreamEvent =
  | { type: "start"; userMessageId: string }
  | { type: "status"; stage: "retrieving" | "generating" }
  | { type: "delta"; text: string }
  | {
      type: "final";
      message: Omit<MessageRecord, "pending" | "stage" | "failed">;
    }
  | { type: "error"; message: string };
