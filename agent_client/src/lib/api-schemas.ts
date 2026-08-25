/**
 * API response validation and type definitions using Zod
 * Ensures type safety for all API responses
 */

import { z } from 'zod';

// Document Reference Schema
export const DocumentReferenceSchema = z.object({
  doc_id: z.string(),
  file_name: z.string(),
  file_url: z.string().optional(),
  chunks_count: z.number().optional(),
  max_score: z.number().optional(),
  pages: z.array(z.any()).optional(),
  page_display: z.string().optional(),
  html: z.string().optional(),
});

export type DocumentReference = z.infer<typeof DocumentReferenceSchema>;

// Chat Answer Schema
export const ChatAnswerSchema = z.object({
  text: z.string(),
  doc_id: z.string().optional(),
  file_name: z.string().optional(),
  file_url: z.string().optional(),
  score: z.number().optional(),
  page: z.number().optional(),  // Add page number field
  pages: z.array(z.any()).optional(),
  page_display: z.string().optional(),
  published_date: z.string().optional(),
  question_id: z.string().optional(),
  id: z.number().optional(),
  is_relevant: z.number().optional(),
  document_reference: DocumentReferenceSchema.optional(),
  document_references: z.array(DocumentReferenceSchema).optional(),
  html: z.string().optional(),
});

export type ChatAnswer = z.infer<typeof ChatAnswerSchema>;

// Chat Message Schema
export const ChatMessageSchema = z.object({
  id: z.string(),
  session: z.string(),
  question: z.string(),
  answer: z.union([z.string(), z.array(ChatAnswerSchema)]),
  document_references: z.array(DocumentReferenceSchema).optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;

// Chat Session Schema
export const ChatSessionSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  is_archived: z.boolean().optional(),
  archived_at: z.string().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export type ChatSession = z.infer<typeof ChatSessionSchema>;

// Generic API Response Schema
export const ApiResponseSchema = z.object({
  status: z.number().optional(),
  body: z.any(),
  message: z.string().optional(),
});

export type ApiResponse<T = unknown> = {
  status?: number;
  body: T;
  message?: string;
};

// Streaming Response Schema
export const StreamingEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('answer'),
    data: z.object({ text: z.string() }),
    is_partial: z.boolean(),
    session_id: z.string().optional(),
    answers: z.array(ChatAnswerSchema).optional(),
    combined_answer: z.string().optional(),
    table_html: z.string().optional(),  // Add HTML table format
    full_answer: ChatAnswerSchema.optional(),
    document_references: z.array(DocumentReferenceSchema).optional(),
    suggestions: z.array(z.union([z.string(), z.object({}).passthrough()])).optional(),  // Allow string/object suggestion payloads
  }),
  z.object({
    type: z.literal('status'),
    message: z.string(),
  }),
  z.object({
    type: z.literal('error'),
    message: z.string(),
  }),
  z.object({
    type: z.literal('done'),
  }),
  z.object({
    type: z.literal('start'),
  }),
]);

export type StreamingEvent = z.infer<typeof StreamingEventSchema>;

// Auth Schemas
export const LoginResponseSchema = z.object({
  body: z.object({
    access_token: z.string(),
    refresh_token: z.string(),
    expires: z.string().optional(),
  }),
});

export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const UserSchema = z.object({
  id: z.string().optional(),
  username: z.string(),
  email: z.string().email(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  permissions: z.array(z.string()).optional(),
  groups: z.array(z.string()).optional(),
  is_active: z.boolean().optional(),
  language: z.enum(['en', 'km']).optional(),
  avatar: z.string().nullable().optional(),
  employee_id: z.string().optional(),
});

export type User = z.infer<typeof UserSchema>;

// Create validation function with error handling
export function validateResponse<T>(schema: z.ZodSchema<T>, data: unknown): T {
  try {
    return schema.parse(data);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(`Response validation failed: ${error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ')}`);
    }
    throw error;
  }
}

