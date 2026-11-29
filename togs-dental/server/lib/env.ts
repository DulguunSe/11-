import './tz.ts'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const dataDir = resolve(process.env.DATA_DIR ?? 'data')
mkdirSync(dataDir, { recursive: true })

// Render.com зэрэг хостинг RENDER_EXTERNAL_URL-ийг автоматаар өгнө
const publicUrl = (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/+$/, '')

export const env = {
  port: Number(process.env.PORT ?? 3000),
  dataDir,
  dbPath: process.env.DB_PATH ?? resolve(dataDir, 'togs.db'),
  uploadsDir: resolve(dataDir, 'uploads'),
  backupsDir: resolve(dataDir, 'backups'),
  /** Сайтын бүтэн хаяг: пост дахь холбоос, Instagram-д зураг өгөхөд хэрэгтэй */
  publicUrl,
  secureCookies: publicUrl.startsWith('https://'),
  isProd: process.env.NODE_ENV === 'production',
  /** Тест хийхэд Graph API-г орлуулах боломж */
  graphApiBase: (process.env.GRAPH_API_BASE ?? 'https://graph.facebook.com').replace(/\/+$/, ''),
  claudeModel: process.env.CLAUDE_MODEL ?? 'claude-opus-5-5',
  /** Google Gemini (үнэгүй багцтай): GEMINI_API_KEY, GEMINI_MODEL */
  geminiModel: process.env.GEMINI_MODEL ?? 'gemini-flash-latest',
  geminiApiBase: (process.env.GEMINI_API_BASE ?? 'https://generativelanguage.googleapis.com').replace(/\/+$/, ''),
  schedulerEnabled: process.env.SCHEDULER !== 'off',
  seedDemo: process.env.SEED_DEMO === '1',
}

const hasClaude = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
const hasGemini = () => Boolean(process.env.GEMINI_API_KEY)

/**
 * Аль AI-г ашиглах: AI_PROVIDER=claude|gemini, эсвэл аль түлхүүр нь байгаагаар (Claude давуу).
 */
export function aiProvider(): 'claude' | 'gemini' | null {
  const want = process.env.AI_PROVIDER?.toLowerCase()
  if (want === 'gemini') return hasGemini() ? 'gemini' : null
  if (want === 'claude') return hasClaude() ? 'claude' : null
  return hasClaude() ? 'claude' : hasGemini() ? 'gemini' : null
}

/** AI түлхүүр тохируулсан эсэх (ANTHROPIC_API_KEY эсвэл GEMINI_API_KEY) */
export const aiConfigured = () => aiProvider() !== null

/** Самбарт харуулах нэр */
export const aiModelLabel = () => {
  const p = aiProvider()
  return p === 'gemini' ? `Gemini · ${env.geminiModel}` : p === 'claude' ? `Claude · ${env.claudeModel}` : ''
}
