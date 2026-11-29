import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { all } from '../db.ts'
import { aiConfigured, aiProvider, env } from '../lib/env.ts'
import { getSettings } from '../lib/settings.ts'
import { WEEKDAYS, parseYmd } from '../lib/time.ts'
import { HttpError } from '../http.ts'

/**
 * AI контент үүсгэгч. Хоёр сонголттой:
 *  - Claude (Anthropic): ANTHROPIC_API_KEY, CLAUDE_MODEL (анхдагч claude-opus-5-5). Монгол хэлний чанар хамгийн сайн.
 *  - Google Gemini: GEMINI_API_KEY, GEMINI_MODEL (анхдагч gemini-flash-latest). Үнэгүй багцтай.
 */
let client: Anthropic | null = null
function claude() {
  if (!aiConfigured()) throw new HttpError(503, 'AI тохируулаагүй байна: серверт GEMINI_API_KEY эсвэл ANTHROPIC_API_KEY орчны хувьсагч оруулна уу.')
  return (client ??= new Anthropic())
}

/** Refusal болон алдааг монгол мессеж болгоно */
function aiError(e: unknown): never {
  if (e instanceof HttpError) throw e
  if (e instanceof Anthropic.AuthenticationError) throw new HttpError(502, 'AI түлхүүр (ANTHROPIC_API_KEY) буруу байна.')
  if (e instanceof Anthropic.RateLimitError) throw new HttpError(503, 'AI үйлчилгээ завгүй байна. Хэдэн минутын дараа дахин оролдоно уу.')
  if (e instanceof Anthropic.BadRequestError) throw new HttpError(502, `AI хүсэлт буруу: ${e.message}`)
  if (e instanceof Anthropic.APIError) throw new HttpError(502, `AI үйлчилгээний алдаа (${e.status ?? 'сүлжээ'}). Дахин оролдоно уу.`)
  throw new HttpError(502, `AI алдаа: ${e instanceof Error ? e.message : String(e)}`)
}

/* ------------------------------------------------------------------ */
/* Постын төлөвлөгөө                                                    */
/* ------------------------------------------------------------------ */
export const POST_KINDS = ['tip', 'service', 'promo', 'faq', 'kids', 'whitening', 'trust', 'seasonal'] as const

const PostSchema = z.object({
  kind: z.enum(POST_KINDS),
  topic: z.string().describe('Short internal title of the post in Mongolian (max ~60 chars)'),
  caption: z
    .string()
    .describe('Facebook/Instagram caption in natural Mongolian Cyrillic. No hashtags, no URLs. 300-900 characters, short paragraphs.'),
  hashtags: z.array(z.string()).describe('3-6 hashtags without spaces, each starting with #'),
  template: z.enum(['photo', 'tip', 'promo', 'quote']),
  headline: z.string().describe('Text on the image, Mongolian, max 45 characters, no emoji'),
  subline: z.string().describe('Supporting line on the image, Mongolian, max 90 characters, no emoji. Empty string if not needed.'),
  points: z.array(z.string()).describe('For the "tip" template: 3-4 short bullet points (max 45 characters each). Otherwise an empty array.'),
  badge: z.string().describe('Small label on the image, 1-2 words, max 16 characters (e.g. "Зөвлөгөө", "Онцлох")'),
  media_id: z
    .number()
    .int()
    .nullable()
    .describe('ID of the photo from the photo library to use for "photo" or "promo" templates, or null'),
})
const PlanSchema = z.object({ posts: z.array(PostSchema) })
export type PlannedPost = z.infer<typeof PostSchema>

function brandContext() {
  const clinic = getSettings('clinic')
  const brand = getSettings('brand')
  const services = all<{ name: string; description: string; price: number; price_note: string }>(
    'SELECT name, description, price, price_note FROM services WHERE active = 1 ORDER BY sort, id',
  )
  const emoji = { none: 'Do not use emoji.', light: 'Use at most 1-2 emoji per post.', moderate: 'Use a few relevant emoji (3-5 per post).' }[brand.emoji]
  return [
    `Clinic: ${clinic.name} (${clinic.city}). Address: ${clinic.address}. Phones: ${[clinic.phone1, clinic.phone2].filter(Boolean).join(', ')}.`,
    `About the clinic:\n${brand.about}`,
    `Target audience:\n${brand.audience}`,
    `Tone of voice:\n${brand.tone}`,
    `Emoji: ${emoji}`,
    `Brand hashtags (always include 1-2 of these): ${brand.hashtags}`,
    `Services:\n${services.map((s) => `- ${s.name}: ${s.description}${s.price ? ` (үнэ: ${s.price.toLocaleString('en-US')}₮${s.price_note ? ', ' + s.price_note : ''})` : ''}`).join('\n')}`,
    brand.promos ? `Current promotions (mention only these, exactly as written):\n${brand.promos}` : 'There are no current promotions or discounts. Never invent prices, discounts or offers.',
    `Rules that must always be followed:\n${brand.rules}`,
    brand.styleGuide ? `Writing style learned from the clinic's own past posts:\n${brand.styleGuide}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

const SYSTEM = `You are the social media manager of a family dental clinic in Mongolia. You write organic Facebook and Instagram posts in natural, fluent Mongolian (Cyrillic) for the clinic's own page.

Each post has a caption plus a designed image. You choose one of four image templates:
- "photo": a clinic photo with a headline below it. Good for services, trust, the clinic itself. Choose a fitting media_id.
- "tip": a list of 3-4 short tips. Good for dental-health advice.
- "promo": a bold dark design with a photo. Good for a featured service (e.g. Japanese whitening) or a real current promotion.
- "quote": a short bold message on a blue gradient. Good for greetings, holidays, short facts.

Write captions that a local family would actually stop to read: a strong first line, 2-4 short paragraphs, practical and accurate dental information, warm and trustworthy. End the caption with a short call to action to book online or call (the booking link and phone numbers are added automatically after your caption, so do not write URLs or phone numbers yourself). Do not put hashtags inside the caption; return them separately.

Medical accuracy matters: give only well-established, general dental advice; never promise guaranteed results; never diagnose; suggest seeing the dentist for anything specific. Vary the post types across the plan and do not repeat recent topics.`


/* ------------------------------------------------------------------ */
/* Google Gemini (REST, нэмэлт сангүй)                                  */
/* ------------------------------------------------------------------ */
type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } }
async function gemini(opts: { system?: string; parts: GeminiPart[]; maxTokens: number; schema?: z.ZodType; schemaInPrompt?: boolean }): Promise<string> {
  const generationConfig: Record<string, unknown> = { maxOutputTokens: opts.maxTokens }
  let parts = opts.parts
  if (opts.schema) {
    const { $schema: _drop, ...schema } = z.toJSONSchema(opts.schema) as Record<string, unknown>
    generationConfig.responseMimeType = 'application/json'
    // Зарим загвар JSON schema-г хүлээж авахгүй бол схемийг зааварт бичээд дахин оролдоно
    if (opts.schemaInPrompt) parts = [...parts, { text: `Respond with JSON only, matching this JSON Schema exactly:\n${JSON.stringify(schema)}` }]
    else generationConfig.responseJsonSchema = schema
  }
  let res: Response
  try {
    res = await fetch(`${env.geminiApiBase}/v1beta/models/${encodeURIComponent(env.geminiModel)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
        contents: [{ role: 'user', parts }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(180_000),
    })
  } catch (e) {
    throw new HttpError(502, `AI (Gemini) холбогдож чадсангүй: ${e instanceof Error ? e.message : String(e)}`)
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string }
    promptFeedback?: { blockReason?: string }
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[]
  }
  if (!res.ok) {
    const msg = data.error?.message ?? ''
    if (res.status === 429) throw new HttpError(503, 'Gemini-ийн үнэгүй хязгаар түр дууссан байна. Хэдэн минутын дараа (эсвэл маргааш) дахин оролдоно уу.')
    if (res.status === 403 || /api key/i.test(msg)) throw new HttpError(502, 'AI түлхүүр (GEMINI_API_KEY) буруу байна.')
    if (res.status === 400 && opts.schema && !opts.schemaInPrompt && /schema|response_json|responseJson/i.test(msg)) return gemini({ ...opts, schemaInPrompt: true })
    if (res.status === 404) throw new HttpError(502, `Gemini загвар олдсонгүй (${env.geminiModel}). GEMINI_MODEL-ийг шалгана уу.`)
    throw new HttpError(502, `AI (Gemini) алдаа (${res.status}): ${msg.slice(0, 200)}`)
  }
  if (data.promptFeedback?.blockReason) throw new HttpError(422, 'AI энэ хүсэлтэд хариулахаас татгалзлаа. Сэдвээ өөрчлөөд дахин оролдоно уу.')
  const cand = data.candidates?.[0]
  const text = (cand?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join('').trim()
  if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw new HttpError(422, 'AI энэ хүсэлтэд хариулахаас татгалзлаа.')
  if (cand?.finishReason === 'MAX_TOKENS' && opts.schema) throw new HttpError(502, 'AI хариулт хэт урт болсон. Цөөн пост үүсгэж үзнэ үү.')
  if (!text) throw new HttpError(502, 'AI хариулт хоосон ирлээ. Дахин оролдоно уу.')
  return text
}

async function geminiPlan(system: string, user: string) {
  const text = await gemini({ system, parts: [{ text: user }], maxTokens: 16000, schema: PlanSchema })
  let json: unknown
  try {
    json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    throw new HttpError(502, 'AI хариултыг уншиж чадсангүй. Дахин оролдоно уу.')
  }
  const parsed = PlanSchema.safeParse(json)
  if (!parsed.success) throw new HttpError(502, 'AI хариулт дутуу ирлээ. Дахин оролдоно уу.')
  return parsed.data
}

async function claudePlan(user: string) {
  const res = await claude().beta.messages.parse({
    model: env.claudeModel,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(PlanSchema) },
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  })
  if (res.stop_reason === 'refusal') throw new HttpError(422, 'AI энэ хүсэлтэд хариулахаас татгалзлаа. Сэдвээ өөрчлөөд дахин оролдоно уу.')
  if (res.stop_reason === 'max_tokens') throw new HttpError(502, 'AI хариулт хэт урт болсон. Цөөн пост үүсгэж үзнэ үү.')
  return res.parsed_output
}

export async function planPosts(opts: { dates: string[]; focus?: string; recentTopics: string[] }) {
  const media = all<{ id: number; description: string }>(`SELECT id, description FROM media WHERE kind = 'photo' ORDER BY id DESC LIMIT 40`)
  const dateList = opts.dates.map((d) => `- ${d} (${WEEKDAYS[parseYmd(d.slice(0, 10)).getDay()]})`).join('\n')
  const user = [
    brandContext(),
    `Photo library (choose media_id from these for "photo"/"promo" templates):\n${media.length ? media.map((m) => `- id ${m.id}: ${m.description || 'тайлбаргүй зураг'}`).join('\n') : '(no photos; use the "tip" or "quote" templates, or media_id null)'}`,
    `Recently published or planned topics (do not repeat these):\n${opts.recentTopics.length ? opts.recentTopics.map((t) => `- ${t}`).join('\n') : '(none yet)'}`,
    `Create exactly ${opts.dates.length} posts, one for each of these publication dates, in this order. If a date is a well-known Mongolian holiday or occasion, you may make that day's post a greeting.\n${dateList}`,
    opts.focus ? `Special request from the clinic for this batch: ${opts.focus}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')

  try {
    const plan = aiProvider() === 'gemini' ? await geminiPlan(SYSTEM, user) : await claudePlan(user)
    if (!plan?.posts?.length) throw new HttpError(502, 'AI хариулт хоосон ирлээ. Дахин оролдоно уу.')
    const mediaIds = new Set(media.map((m) => m.id))
    return plan.posts.slice(0, opts.dates.length).map((p) => ({
      ...p,
      media_id: p.media_id && mediaIds.has(p.media_id) ? p.media_id : null,
      headline: p.headline.slice(0, 60),
      subline: p.subline.slice(0, 120),
      badge: p.badge.slice(0, 20),
      points: p.points.slice(0, 4).map((x) => x.slice(0, 60)),
      hashtags: p.hashtags
        .map((t) => (t.startsWith('#') ? t : `#${t}`).replace(/\s+/g, ''))
        .slice(0, 8),
    }))
  } catch (e) {
    aiError(e)
  }
}

const STYLE_SYSTEM =
  'You analyse a Mongolian dental clinic\'s past social media posts and write a concise style guide (in Mongolian, 6-10 bullet points, under 1200 characters) describing their tone, typical structure, sentence length, emoji and hashtag habits, recurring phrases and how they address readers. Output only the bullet list.'

/** Эмнэлгийн өмнөх постуудаас бичих хэв маягийг сурах */
export async function learnStyle(samples: string) {
  if (aiProvider() === 'gemini') {
    const text = await gemini({ system: STYLE_SYSTEM, parts: [{ text: `Past posts:\n\n${samples.slice(0, 12000)}` }], maxTokens: 4000 })
    return text.slice(0, 4000)
  }
  try {
    const res = await claude().beta.messages.create({
      model: env.claudeModel,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: STYLE_SYSTEM,
      messages: [{ role: 'user', content: `Past posts:\n\n${samples.slice(0, 12000)}` }],
    })
    if (res.stop_reason === 'refusal') throw new HttpError(422, 'AI энэ хүсэлтэд хариулахаас татгалзлаа.')
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim()
    if (!text) throw new HttpError(502, 'AI хариулт хоосон ирлээ.')
    return text.slice(0, 4000)
  } catch (e) {
    aiError(e)
  }
}

const DESCRIBE_PROMPT =
  'Энэ зураг шүдний эмнэлгийн сошиал постонд ашиглагдана. Зурагт юу байгааг монголоор 1 өгүүлбэрээр (120 тэмдэгтээс ихгүй) товч тайлбарла. Зөвхөн тайлбараа бич.'

/** Зургийн товч тайлбар (AI аль зургийг ашиглахаа сонгоход) */
export async function describeImage(absPath: string) {
  const jpeg = await sharp(readFileSync(absPath)).rotate().resize({ width: 1024, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
  if (aiProvider() === 'gemini') {
    const text = await gemini({
      parts: [{ inlineData: { mimeType: 'image/jpeg', data: jpeg.toString('base64') } }, { text: DESCRIBE_PROMPT }],
      maxTokens: 1000,
    }).catch((e) => (e instanceof HttpError && e.status === 422 ? '' : Promise.reject(e)))
    return text.replace(/\s+/g, ' ').trim().slice(0, 200)
  }
  try {
    const res = await claude().beta.messages.create({
      model: env.claudeModel,
      max_tokens: 1000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
            {
              type: 'text',
              text: DESCRIBE_PROMPT,
            },
          ],
        },
      ],
    })
    if (res.stop_reason === 'refusal') return ''
    return res.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join(' ')
      .trim()
      .slice(0, 200)
  } catch (e) {
    aiError(e)
  }
}
