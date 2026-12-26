// International phone numbers: a country picker plus the number, saved in +<country><number> form.
export type Country = { iso: string; name: string; dial: string }

const RAW: [string, string, string][] = [
  ['NG', "Nigeria", '234'],
  ['GH', "Ghana", '233'],
  ['KE', "Kenya", '254'],
  ['ZA', "South Africa", '27'],
  ['CM', "Cameroon", '237'],
  ['SN', "Senegal", '221'],
  ['CI', "Côte d'Ivoire", '225'],
  ['BJ', "Benin", '229'],
  ['TG', "Togo", '228'],
  ['NE', "Niger", '227'],
  ['ML', "Mali", '223'],
  ['BF', "Burkina Faso", '226'],
  ['GM', "Gambia", '220'],
  ['SL', "Sierra Leone", '232'],
  ['LR', "Liberia", '231'],
  ['GN', "Guinea", '224'],
  ['TD', "Chad", '235'],
  ['GA', "Gabon", '241'],
  ['CG', "Congo", '242'],
  ['CD', "DR Congo", '243'],
  ['AO', "Angola", '244'],
  ['NA', "Namibia", '264'],
  ['BW', "Botswana", '267'],
  ['ZW', "Zimbabwe", '263'],
  ['ZM', "Zambia", '260'],
  ['MW', "Malawi", '265'],
  ['MZ', "Mozambique", '258'],
  ['TZ', "Tanzania", '255'],
  ['UG', "Uganda", '256'],
  ['RW', "Rwanda", '250'],
  ['BI', "Burundi", '257'],
  ['ET', "Ethiopia", '251'],
  ['SO', "Somalia", '252'],
  ['SD', "Sudan", '249'],
  ['SS', "South Sudan", '211'],
  ['EG', "Egypt", '20'],
  ['LY', "Libya", '218'],
  ['TN', "Tunisia", '216'],
  ['DZ', "Algeria", '213'],
  ['MA', "Morocco", '212'],
  ['MU', "Mauritius", '230'],
  ['MG', "Madagascar", '261'],
  ['GB', "United Kingdom", '44'],
  ['IE', "Ireland", '353'],
  ['US', "United States", '1'],
  ['CA', "Canada", '1'],
  ['JM', "Jamaica", '1876'],
  ['TT', "Trinidad and Tobago", '1868'],
  ['BB', "Barbados", '1246'],
  ['BS', "Bahamas", '1242'],
  ['MX', "Mexico", '52'],
  ['BR', "Brazil", '55'],
  ['AR', "Argentina", '54'],
  ['CO', "Colombia", '57'],
  ['CL', "Chile", '56'],
  ['PE', "Peru", '51'],
  ['VE', "Venezuela", '58'],
  ['DE', "Germany", '49'],
  ['FR', "France", '33'],
  ['ES', "Spain", '34'],
  ['PT', "Portugal", '351'],
  ['IT', "Italy", '39'],
  ['NL', "Netherlands", '31'],
  ['BE', "Belgium", '32'],
  ['CH', "Switzerland", '41'],
  ['AT', "Austria", '43'],
  ['SE', "Sweden", '46'],
  ['NO', "Norway", '47'],
  ['DK', "Denmark", '45'],
  ['FI', "Finland", '358'],
  ['PL', "Poland", '48'],
  ['CZ', "Czechia", '420'],
  ['GR', "Greece", '30'],
  ['RO', "Romania", '40'],
  ['HU', "Hungary", '36'],
  ['UA', "Ukraine", '380'],
  ['RU', "Russia", '7'],
  ['TR', "Turkey", '90'],
  ['IL', "Israel", '972'],
  ['SA', "Saudi Arabia", '966'],
  ['AE', "United Arab Emirates", '971'],
  ['QA', "Qatar", '974'],
  ['KW', "Kuwait", '965'],
  ['OM', "Oman", '968'],
  ['BH', "Bahrain", '973'],
  ['JO', "Jordan", '962'],
  ['LB', "Lebanon", '961'],
  ['IQ', "Iraq", '964'],
  ['IR', "Iran", '98'],
  ['PK', "Pakistan", '92'],
  ['IN', "India", '91'],
  ['BD', "Bangladesh", '880'],
  ['LK', "Sri Lanka", '94'],
  ['NP', "Nepal", '977'],
  ['CN', "China", '86'],
  ['HK', "Hong Kong", '852'],
  ['TW', "Taiwan", '886'],
  ['JP', "Japan", '81'],
  ['KR', "South Korea", '82'],
  ['PH', "Philippines", '63'],
  ['ID', "Indonesia", '62'],
  ['MY', "Malaysia", '60'],
  ['SG', "Singapore", '65'],
  ['TH', "Thailand", '66'],
  ['VN', "Vietnam", '84'],
  ['AU', "Australia", '61'],
  ['NZ', "New Zealand", '64'],
]

export const COUNTRIES: Country[] = RAW.map(([iso, name, dial]) => ({ iso, name, dial }))

export const flag = (iso: string) =>
  String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)))

const ZONES: Record<string, string> = {
  'Africa/Lagos': 'NG', 'Africa/Accra': 'GH', 'Africa/Nairobi': 'KE', 'Africa/Johannesburg': 'ZA', 'Africa/Douala': 'CM',
  'Africa/Kampala': 'UG', 'Africa/Kigali': 'RW', 'Europe/London': 'GB', 'Europe/Dublin': 'IE', 'Asia/Dubai': 'AE',
}

/** Where the phone's clock says it is (many phones in Nigeria are set to "English (US)", so language comes second). */
export function guessCountry(): Country {
  let zone = ''
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  } catch {
    /* very old browser */
  }
  const region = ZONES[zone] ?? (typeof navigator !== 'undefined' ? navigator.language : '').split('-')[1]?.toUpperCase()
  return COUNTRIES.find((c) => c.iso === region) ?? COUNTRIES[0]
}

// What a mobile number looks like inside its own country (after the dialling code, without the leading 0).
// Countries not listed here are only checked for length.
const MOBILE: Record<string, RegExp> = {
  NG: /^[789][01]\d{8}$/,
  GH: /^[25]\d{8}$/,
  KE: /^[17]\d{8}$/,
  ZA: /^[6-8]\d{8}$/,
  CM: /^6\d{8}$/,
  UG: /^7\d{8}$/,
  TZ: /^[67]\d{8}$/,
  RW: /^7\d{8}$/,
  GB: /^7\d{9}$/,
  IE: /^8\d{8}$/,
  US: /^[2-9]\d{2}[2-9]\d{6}$/,
  CA: /^[2-9]\d{2}[2-9]\d{6}$/,
  IN: /^[6-9]\d{9}$/,
  AE: /^5\d{8}$/,
}

const looksNigerian = (digits: string) => /^0[789][01]\d{8}$/.test(digits)

/**
 * Turns what the person typed into +<country><number>, or null when it is not a mobile number of the chosen country.
 * Accepts the local form (0803 123 4567), the plain form, or the full international form (+234 803 123 4567).
 */
export function normalizePhone(country: Country, input: string): string | null {
  let digits = input.replace(/[^\d+]/g, '')
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`
  if (digits.startsWith('+')) {
    // another country's code does not belong under this flag
    if (!digits.slice(1).startsWith(country.dial)) return null
    digits = digits.slice(1 + country.dial.length)
  } else if (digits.startsWith(country.dial) && digits.length > country.dial.length + 7 && country.iso !== 'US' && country.iso !== 'CA') {
    digits = digits.slice(country.dial.length)
  }
  if (country.iso !== 'NG' && looksNigerian(digits)) return null
  if ((country.iso === 'US' || country.iso === 'CA') && digits.startsWith('0')) return null
  if (digits.startsWith('0')) digits = digits.slice(1) // local trunk zero
  const rule = MOBILE[country.iso]
  if (rule) return rule.test(digits) ? `+${country.dial}${digits}` : null
  if (!/^\d{6,13}$/.test(digits) || (country.dial + digits).length > 15) return null
  return `+${country.dial}${digits}`
}

/** Why a number was refused, in words. */
export function phoneProblem(country: Country, input: string): string {
  const d = input.replace(/[^\d+]/g, '').replace(/^00/, '+')
  if (d.startsWith('+') && !d.slice(1).startsWith(country.dial))
    return `That number starts with +${countryOfNumber(d).dial}. Choose that country, or type your ${country.name} number.`
  if (country.iso !== 'NG' && looksNigerian(d)) return 'That looks like a Nigerian number. Choose Nigeria as the country.'
  return `Enter a valid mobile number for ${country.name}.`
}

/** The country of a saved +number, found from its dialling code (longest match wins). */
export function countryOfNumber(num: string): Country {
  const d = num.replace(/^\+/, '')
  return [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => d.startsWith(c.dial)) ?? COUNTRIES[0]
}

/** A number out of someone's address book, turned into +<country><number> using my own country for local numbers. */
export function contactNumber(raw: string, mine: Country): string | null {
  let d = raw.replace(/[^\d+]/g, '')
  if (!d) return null
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith('0')) d = mine.dial + d.slice(1)
  else if (!(d.startsWith(mine.dial) && d.length >= mine.dial.length + 8)) d = mine.dial + d
  return /^[1-9]\d{7,14}$/.test(d) ? `+${d}` : null
}

/** Phone numbers found in a vCard (.vcf) contacts file. */
export function numbersFromVcf(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (/^(item\d+\.)?TEL[;:]/i.test(line)) out.push(line.slice(line.indexOf(':') + 1).trim())
  }
  return out
}
