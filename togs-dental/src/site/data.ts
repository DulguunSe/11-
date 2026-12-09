import { siteContentDefaults } from '../shared/siteContent.ts'
import type { Clinic, SiteData } from '../shared/types.ts'

/** Сервер хариу өгөх хүртэл (эсвэл холбогдохгүй үед) харуулах үндсэн мэдээлэл */
export const fallbackClinic: Clinic = {
  name: 'Төгс шүдний эмнэлэг',
  shortName: 'ТӨГС',
  tagline: 'Нүүр ам, шүдний тусламж үйлчилгээг стандартын дагуу чанартай, түргэн шуурхай үзүүлнэ.',
  phone1: '9980 2103',
  phone2: '8870 2103',
  email: '',
  address: 'Өвөрхангай аймаг, Арвайхээр хот, 5-р баг, 52 айл, хойд 1-р орц',
  addressShort: 'Арвайхээр, 5-р баг, 52 айл',
  city: 'Арвайхээр',
  mapsQuery: 'Төгс шүдний эмнэлэг, Арвайхээр',
  facebook: 'https://www.facebook.com/profile.php?id=61574180873843',
  messenger: 'https://m.me/61574180873843',
  instagram: '',
  fbFollowers: '716+',
  hours: { '0': null, '1': ['09:00', '18:00'], '2': ['09:00', '18:00'], '3': ['09:00', '18:00'], '4': ['09:00', '18:00'], '5': ['09:00', '18:00'], '6': ['10:00', '15:00'] },
  lunch: ['13:00', '14:00'],
  slotMinutes: 30,
  daysAhead: 14,
  leadMinutes: 30,
  bookingEnabled: true,
  autoConfirm: false,
}

export const fallbackSite: SiteData = { clinic: fallbackClinic, services: [], doctors: [], content: siteContentDefaults, today: '' }

export const ICONS: Record<string, string> = {
  tooth: 'i-tooth',
  spark: 'i-spark',
  bridge: 'i-bridge',
  link: 'i-link',
  root: 'i-root',
  baby: 'i-baby',
  steth: 'i-steth',
  smile: 'i-smile',
  shield: 'i-shield',
  xray: 'i-tooth',
  crown: 'i-tooth',
  brace: 'i-tooth',
}

export const SHADES: [string, string][] = [
  ['A4', '#d1b07a'],
  ['C3', '#d7bd8d'],
  ['A3.5', '#dcc497'],
  ['B3', '#e2cda4'],
  ['A3', '#e8d6b1'],
  ['A2', '#eedfc1'],
  ['A1', '#f3e8d2'],
  ['B1', '#f8f1e3'],
]
