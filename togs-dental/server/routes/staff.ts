import { Hono } from 'hono'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { env } from '../lib/env.ts'
import { z } from 'zod'
import { all, one, run } from '../db.ts'
import { hashPassword, randomToken } from '../lib/crypto.ts'
import { audit } from '../lib/audit.ts'
import { nowStamp } from '../lib/time.ts'
import { destroyUserSessions, listDoctors, me, requireAuth } from '../auth.ts'
import { bad, body, intParam, notFound, type AppEnv } from '../http.ts'
import { passwordSchema } from './auth.ts'

export const staffRoutes = new Hono<AppEnv>()

/** Эмч нарын жагсаалт (бүх ажилтанд) */
staffRoutes.get('/doctors', requireAuth(), (c) => c.json({ items: listDoctors() }))

const fields = {
  name: z.string().trim().min(2).max(80),
  role: z.enum(['admin', 'doctor', 'reception']),
  is_doctor: z.boolean(),
  phone: z.string().trim().max(40),
  specialty: z.string().trim().max(120),
  bio: z.string().trim().max(600),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  online_booking: z.boolean(),
  show_on_site: z.boolean(),
  active: z.boolean(),
}

staffRoutes.get('/staff', requireAuth('admin'), (c) =>
  c.json({
    items: all(
      `SELECT id, username, name, role, is_doctor, phone, specialty, bio, photo, color, online_booking, show_on_site, active, must_change_password, created_at
         FROM users ORDER BY active DESC, role, name`,
    ),
  }),
)

staffRoutes.post('/staff', requireAuth('admin'), async (c) => {
  const b = await body(
    c,
    z.object({
      username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/, 'Зөвхөн латин үсэг, тоо'),
      password: passwordSchema,
      ...fields,
      active: fields.active.default(true),
    }),
  )
  if (one('SELECT 1 FROM users WHERE username = ?', b.username)) throw bad('Ийм нэвтрэх нэр бүртгэлтэй байна')
  const isDoctor = b.role === 'doctor' || b.is_doctor
  const { id } = run(
    `INSERT INTO users (username, name, role, is_doctor, password_hash, phone, specialty, bio, color, online_booking, show_on_site, active, must_change_password, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
    b.username,
    b.name,
    b.role,
    isDoctor,
    hashPassword(b.password),
    b.phone,
    b.specialty,
    b.bio,
    b.color,
    b.online_booking,
    b.show_on_site,
    b.active,
    nowStamp(),
  )
  audit(me(c).id, 'create', 'user', id, `${b.username} (${b.role})`)
  return c.json({ id }, 201)
})

staffRoutes.patch('/staff/:id', requireAuth('admin'), async (c) => {
  const id = intParam(c.req.param('id'))
  const u = me(c)
  const cur = one<{ role: string; is_doctor: number }>('SELECT role, is_doctor FROM users WHERE id = ?', id)
  if (!cur) throw notFound()
  const b = await body(c, z.object(fields).partial())
  if (id === u.id && (b.role && b.role !== 'admin')) throw bad('Өөрийн админ эрхийг хасах боломжгүй')
  if (id === u.id && b.active === false) throw bad('Өөрийгөө идэвхгүй болгох боломжгүй')
  const sets: string[] = []
  const vals: (string | number | boolean)[] = []
  for (const [k, v] of Object.entries(b)) {
    sets.push(`${k} = ?`)
    vals.push(v as string | number | boolean)
  }
  const role = b.role ?? cur.role
  if (role === 'doctor') sets.push('is_doctor = 1')
  if (!sets.length) return c.json({ ok: true })
  run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, id)
  if (b.active === false) destroyUserSessions(id)
  audit(u.id, 'update', 'user', id, Object.keys(b).join(','))
  return c.json({ ok: true })
})

staffRoutes.post('/staff/:id/password', requireAuth('admin'), async (c) => {
  const id = intParam(c.req.param('id'))
  const { password } = await body(c, z.object({ password: passwordSchema }))
  const r = run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hashPassword(password), id)
  if (!r.changes) throw notFound()
  destroyUserSessions(id)
  audit(me(c).id, 'password_reset', 'user', id)
  return c.json({ ok: true })
})

/* ---------------- Эмчийн зураг ---------------- */
const removePhotoFile = (photo: string) => {
  if (!photo.startsWith('/media/staff/')) return
  const f = resolve(env.uploadsDir, photo.slice(1))
  if (existsSync(f)) unlinkSync(f)
}

staffRoutes.post('/staff/:id/photo', requireAuth('admin'), async (c) => {
  const id = intParam(c.req.param('id'))
  const cur = one<{ photo: string }>('SELECT photo FROM users WHERE id = ?', id)
  if (!cur) throw notFound()
  const form = await c.req.parseBody()
  const file = form.file
  if (!(file instanceof File)) throw bad('Зураг сонгоно уу')
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type)) throw bad('Зөвхөн JPG, PNG, WEBP зураг')
  if (file.size > 15 * 1024 * 1024) throw bad('Зураг 15MB-аас ихгүй байна')
  let out: Buffer
  try {
    out = await sharp(Buffer.from(await file.arrayBuffer())).rotate().resize(480, 480, { fit: 'cover', position: 'attention' }).jpeg({ quality: 84, mozjpeg: true }).toBuffer()
  } catch {
    throw bad('Зургийг уншиж чадсангүй')
  }
  const rel = `media/staff/${id}-${randomToken(6)}.jpg`
  mkdirSync(resolve(env.uploadsDir, 'media/staff'), { recursive: true })
  writeFileSync(resolve(env.uploadsDir, rel), out)
  run('UPDATE users SET photo = ? WHERE id = ?', `/${rel}`, id)
  removePhotoFile(cur.photo)
  audit(me(c).id, 'upload', 'user_photo', id)
  return c.json({ photo: `/${rel}` }, 201)
})

staffRoutes.delete('/staff/:id/photo', requireAuth('admin'), (c) => {
  const id = intParam(c.req.param('id'))
  const cur = one<{ photo: string }>('SELECT photo FROM users WHERE id = ?', id)
  if (!cur) throw notFound()
  run("UPDATE users SET photo = '' WHERE id = ?", id)
  removePhotoFile(cur.photo)
  return c.json({ ok: true })
})

/**
 * Ажилтан устгах. Цаг, эмчилгээ, төлбөрийн түүхтэй бол түүхийг хадгалахын тулд
 * бүрмөсөн устгахгүй, идэвхгүй болгож вэбсайтаас нуудаг (archived: true).
 */
staffRoutes.delete('/staff/:id', requireAuth('admin'), (c) => {
  const id = intParam(c.req.param('id'))
  const u = me(c)
  if (id === u.id) throw bad('Өөрийгөө устгах боломжгүй')
  const cur = one<{ name: string; role: string; photo: string }>('SELECT name, role, photo FROM users WHERE id = ?', id)
  if (!cur) throw notFound()
  if (cur.role === 'admin' && (one<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id != ?", id)?.n ?? 0) === 0)
    throw bad('Сүүлийн админыг устгах боломжгүй')
  const used = one(
    `SELECT 1 FROM appointments WHERE doctor_id = ?1 UNION ALL SELECT 1 FROM visits WHERE doctor_id = ?1
     UNION ALL SELECT 1 FROM payments WHERE doctor_id = ?1 OR received_by = ?1 LIMIT 1`,
    id,
  )
  destroyUserSessions(id)
  if (used) {
    run('UPDATE users SET active = 0, show_on_site = 0, online_booking = 0 WHERE id = ?', id)
    audit(u.id, 'archive', 'user', id, cur.name)
    return c.json({ archived: true })
  }
  run('DELETE FROM users WHERE id = ?', id)
  removePhotoFile(cur.photo)
  audit(u.id, 'delete', 'user', id, cur.name)
  return c.json({ archived: false })
})
