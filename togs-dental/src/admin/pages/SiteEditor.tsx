import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { api } from '../../shared/api.ts'
import { siteContentDefaults, type SiteContent, type TextItem } from '../../shared/siteContent.ts'
import { useAction, useLoad } from '../lib.tsx'
import { Button, Card, ErrorBox, Input, Modal, Spinner, Textarea, Toggle } from '../ui.tsx'

type Media = { id: number; url: string; kind: 'photo' | 'logo'; description: string }

/** Тохиргоо → Вэбсайт: нүүр хуудасны бүх текст, зураг, хэсгүүдийг засах */
export function SiteTab() {
  const data = useLoad(() => api.get<SiteContent>('/api/settings/site'), [])
  const [c, setC] = useState<SiteContent | null>(null)
  const [dirty, setDirty] = useState(false)
  const { busy, run } = useAction()
  useEffect(() => {
    if (data.data) setC({ ...siteContentDefaults, ...data.data })
  }, [data.data])
  if (data.error) return <ErrorBox message={data.error} onRetry={data.reload} />
  if (!c) return <Spinner />
  const set = <K extends keyof SiteContent>(k: K, v: SiteContent[K]) => {
    setC({ ...c, [k]: v })
    setDirty(true)
  }
  const save = () =>
    run(async () => {
      setC(await api.put<SiteContent>('/api/settings/site', c))
      setDirty(false)
    }, 'Хадгалагдлаа. Вэбсайт шинэчлэгдлээ.')
  const txt = (k: keyof SiteContent, label: string, opts: { area?: boolean; hint?: ReactNode } = {}) => {
    const v = c[k] as string
    const Comp = opts.area ? Textarea : Input
    return <Comp label={label} hint={opts.hint} value={v} onChange={(e) => set(k, e.target.value as never)} />
  }
  const hl = 'Тодруулах үгийг [[ ]] дотор бичнэ'

  return (
    <div className="space-y-5 pb-24">
      <p className="text-sm text-muted">
        Энд өөрчилсөн зүйл “Хадгалах” дармагц вэбсайтад шууд харагдана. Эмнэлгийн хаяг, утас, цагийн хуваарийг “Эмнэлэг” хэсгээс, үйлчилгээ, үнийг “Үйлчилгээ” хэсгээс, эмч нарыг “Ажилтнууд”
        хэсгээс засна.{' '}
        <a href="/" target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-semibold text-blue">
          Вэбсайт нээх <ExternalLink size={13} />
        </a>
      </p>

      <Card title="1. Нүүр хэсэг (хамгийн дээд)">
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            {txt('heroTitle', 'Том гарчиг', { hint: hl })}
            {txt('heroLead', 'Доорх тайлбар', { area: true })}
            <ItemList label="Зурган дээрх 2 жижиг хайрцаг" items={c.heroFloats} max={2} onChange={(v) => set('heroFloats', v)} titleLabel="Гарчиг" textLabel="Тайлбар" />
          </div>
          <ImagePick label="Нүүр зураг" value={c.heroImage} fallback={siteContentDefaults.heroImage} onChange={(v) => set('heroImage', v)} />
        </div>
      </Card>

      <Card title="2. Давуу талын мөр">
        <StringList label="Богино өгүүлбэрүүд" items={c.highlights} max={6} onChange={(v) => set('highlights', v)} />
      </Card>

      <Card title="3. Үйлчилгээ хэсэг">
        <div className="grid gap-3">
          {txt('servicesTitle', 'Гарчиг', { hint: hl })}
          {txt('servicesSub', 'Тайлбар', { area: true })}
        </div>
      </Card>

      <Card title="4. Бидний тухай">
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            {txt('aboutTitle', 'Гарчиг', { hint: `${hl}. {city} = хотын нэр` })}
            <ItemList label="Онцлогууд" items={c.aboutPoints} max={8} onChange={(v) => set('aboutPoints', v)} titleLabel="Гарчиг" textLabel="Тайлбар" />
          </div>
          <ImagePick label="Эмнэлгийн зураг" value={c.aboutImage} fallback={siteContentDefaults.aboutImage} onChange={(v) => set('aboutImage', v)} />
        </div>
      </Card>

      <Card title="5. Онцлох үйлчилгээ (цайруулалт)" action={<Toggle checked={c.showWhitening} onChange={(v) => set('showWhitening', v)} label="Харуулах" />}>
        {c.showWhitening && (
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-3">
              {txt('whiteningTitle', 'Гарчиг', { hint: hl })}
              {txt('whiteningSub', 'Тайлбар', { area: true })}
              <StringList label="Давуу талууд (✓)" items={c.whiteningChecks} max={8} onChange={(v) => set('whiteningChecks', v)} />
            </div>
            <StringList label="Дараа нь анхаарах зүйлс" items={c.whiteningAfter} max={10} onChange={(v) => set('whiteningAfter', v)} area />
          </div>
        )}
      </Card>

      <Card title="6. Хэрхэн ажилладаг вэ (алхамууд)" action={<Toggle checked={c.showSteps} onChange={(v) => set('showSteps', v)} label="Харуулах" />}>
        {c.showSteps && <ItemList label="Алхамууд" items={c.steps} max={6} onChange={(v) => set('steps', v)} titleLabel="Алхам" textLabel="Тайлбар" />}
      </Card>

      <Card title="7. Цаг захиалга хэсэг">
        <div className="grid gap-3">
          {txt('bookTitle', 'Гарчиг', { hint: hl })}
          {txt('bookSub', 'Тайлбар', { area: true })}
        </div>
      </Card>

      <Card title="8. Зөвлөгөө" action={<Toggle checked={c.showTips} onChange={(v) => set('showTips', v)} label="Харуулах" />}>
        <div className="grid gap-3">
          {txt('tipsTitle', 'Гарчиг', { hint: hl })}
          {txt('tipsSub', 'Тайлбар', { area: true })}
          {c.showTips && <ItemList label="Зөвлөгөөнүүд" items={c.tips} max={12} onChange={(v) => set('tips', v)} titleLabel="Гарчиг" textLabel="Тайлбар" />}
        </div>
      </Card>

      <Card title="9. Асуулт хариулт" action={<Toggle checked={c.showFaq} onChange={(v) => set('showFaq', v)} label="Харуулах" />}>
        {c.showFaq && <ItemList label="Асуултууд" items={c.faq} max={20} onChange={(v) => set('faq', v)} titleLabel="Асуулт" textLabel="Хариулт" />}
      </Card>

      <Card title="10. Холбоо барих">{txt('contactSub', 'Тайлбар', { area: true })}</Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <span className="text-sm text-muted">{dirty ? 'Хадгалаагүй өөрчлөлт байна' : 'Бүх өөрчлөлт хадгалагдсан'}</span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!dirty || busy}
              onClick={() => {
                if (data.data) setC({ ...siteContentDefaults, ...data.data })
                setDirty(false)
              }}
            >
              <RotateCcw size={15} /> Буцаах
            </Button>
            <Button busy={busy} disabled={!dirty} onClick={() => void save()}>
              Хадгалах
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Mover({ i, n, move, remove, name }: { i: number; n: number; move: (from: number, to: number) => void; remove: () => void; name: string }) {
  const btn = 'grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-soft disabled:opacity-30'
  return (
    <div className="flex shrink-0 gap-0.5">
      <button type="button" className={btn} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`${name}-г дээш`} title="Дээш">
        <ArrowUp size={15} />
      </button>
      <button type="button" className={btn} disabled={i === n - 1} onClick={() => move(i, i + 1)} aria-label={`${name}-г доош`} title="Доош">
        <ArrowDown size={15} />
      </button>
      <button type="button" className={`${btn} hover:text-red-600`} onClick={remove} aria-label={`${name}-г устгах`} title="Устгах">
        <Trash2 size={15} />
      </button>
    </div>
  )
}

const moveIn = <T,>(arr: T[], from: number, to: number) => {
  const a = [...arr]
  const [x] = a.splice(from, 1)
  a.splice(to, 0, x)
  return a
}

function StringList({ label, items, onChange, max, area }: { label: string; items: string[]; onChange: (v: string[]) => void; max: number; area?: boolean }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="space-y-2">
        {items.map((t, i) => (
          <div key={i} className="flex items-start gap-2">
            {area ? (
              <Textarea className="flex-1" rows={2} aria-label={`${label} ${i + 1}`} value={t} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
            ) : (
              <Input className="flex-1" aria-label={`${label} ${i + 1}`} value={t} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
            )}
            <Mover i={i} n={items.length} name={`${i + 1}-р мөр`} move={(a, b) => onChange(moveIn(items, a, b))} remove={() => onChange(items.filter((_, j) => j !== i))} />
          </div>
        ))}
      </div>
      {items.length < max && (
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => onChange([...items, ''])}>
          <Plus size={15} /> Нэмэх
        </Button>
      )}
    </div>
  )
}

function ItemList({
  label,
  items,
  onChange,
  max,
  titleLabel,
  textLabel,
}: {
  label: string
  items: TextItem[]
  onChange: (v: TextItem[]) => void
  max: number
  titleLabel: string
  textLabel: string
}) {
  const upd = (i: number, patch: Partial<TextItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="space-y-3">
        {items.map((it, i) => (
          <div key={i} className="rounded-xl border border-line bg-soft/50 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted">#{i + 1}</span>
              <Mover i={i} n={items.length} name={it.title || `${i + 1}-р`} move={(a, b) => onChange(moveIn(items, a, b))} remove={() => onChange(items.filter((_, j) => j !== i))} />
            </div>
            <div className="grid gap-2">
              <Input label={titleLabel} value={it.title} onChange={(e) => upd(i, { title: e.target.value })} />
              <Textarea label={textLabel} rows={2} value={it.text} onChange={(e) => upd(i, { text: e.target.value })} />
            </div>
          </div>
        ))}
      </div>
      {items.length < max && (
        <Button className="mt-2" size="sm" variant="secondary" onClick={() => onChange([...items, { title: '', text: '' }])}>
          <Plus size={15} /> Нэмэх
        </Button>
      )}
    </div>
  )
}

/** Зураг сонгох: шинээр оруулах эсвэл зургийн сангаас сонгох */
function ImagePick({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (v: string) => void }) {
  const [lib, setLib] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const { busy, run } = useAction()
  const upload = (f: File) =>
    run(async () => {
      const fd = new FormData()
      fd.set('file', f)
      fd.set('kind', 'photo')
      const r = await api.post<{ url: string }>('/api/marketing/media', fd)
      onChange(r.url)
    }, 'Зураг орлоо')
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="overflow-hidden rounded-xl border border-line bg-soft">
        <img src={value} alt="" className="aspect-[3/2] w-full object-cover" />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" busy={busy} onClick={() => file.current?.click()}>
          <ImagePlus size={15} /> Шинэ зураг оруулах
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setLib(true)}>
          Сангаас сонгох
        </Button>
        {value !== fallback && (
          <Button size="sm" variant="secondary" onClick={() => onChange(fallback)}>
            Анхны зураг
          </Button>
        )}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />
      {lib && <MediaLibrary onClose={() => setLib(false)} onPick={(u) => (onChange(u), setLib(false))} />}
    </div>
  )
}

function MediaLibrary({ onClose, onPick }: { onClose: () => void; onPick: (url: string) => void }) {
  const data = useLoad(() => api.get<{ items: Media[] }>('/api/marketing/media'), [])
  const photos = data.data?.items.filter((m) => m.kind === 'photo') ?? []
  return (
    <Modal open onClose={onClose} title="Зургийн сангаас сонгох" wide>
      {data.error && <ErrorBox message={data.error} onRetry={data.reload} />}
      {!data.data && !data.error && <Spinner />}
      {data.data && photos.length === 0 && <p className="py-6 text-center text-sm text-muted">Санд зураг алга. “Шинэ зураг оруулах” товчоор оруулна уу.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {photos.map((m) => (
          <button key={m.id} type="button" onClick={() => onPick(m.url)} className="overflow-hidden rounded-xl border border-line hover:ring-2 hover:ring-blue">
            <img src={m.url} alt={m.description} className="aspect-square w-full object-cover" loading="lazy" />
          </button>
        ))}
      </div>
    </Modal>
  )
}
