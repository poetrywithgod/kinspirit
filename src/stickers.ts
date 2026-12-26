/** Quick reactions shown when you open a message's menu. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '🙌', '💯']

/** A flag emoji from a two-letter country code (regional indicator letters). */
export const flagOf = (code: string): string =>
  [...code.toUpperCase()].map((ch) => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65)).join('')

/** Countries our people come from, Africa first, then the rest of the world. */
export const COUNTRY_CODES = [
  'NG', 'GH', 'KE', 'ZA', 'CM', 'UG', 'TZ', 'ET', 'SN', 'CI', 'RW', 'ZM', 'ZW', 'BJ', 'TG', 'SL', 'LR', 'GM', 'NA', 'BW', 'MW', 'MZ', 'AO', 'CD', 'CG', 'GA', 'EG', 'MA', 'DZ', 'TN', 'SD', 'SS', 'SO', 'ML', 'BF', 'NE', 'TD', 'GN', 'MR', 'LY', 'ER', 'DJ', 'MG', 'MU', 'SC', 'CV', 'BI', 'LS', 'SZ', 'GW', 'GQ', 'CF', 'KM',
  'GB', 'US', 'CA', 'IE', 'FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'PL', 'UA', 'RU', 'GR', 'TR', 'RO', 'HU', 'CZ', 'SK', 'BG', 'RS', 'HR', 'IS', 'LT', 'LV', 'EE',
  'IN', 'PK', 'BD', 'LK', 'NP', 'CN', 'JP', 'KR', 'PH', 'ID', 'MY', 'SG', 'TH', 'VN', 'AE', 'SA', 'QA', 'KW', 'IL', 'JO', 'LB', 'IR', 'IQ', 'OM', 'BH', 'YE', 'SY', 'AF', 'KZ', 'UZ', 'MM', 'KH', 'LA', 'MN', 'HK', 'TW',
  'BR', 'AR', 'CL', 'CO', 'PE', 'VE', 'MX', 'CU', 'JM', 'TT', 'HT', 'BB', 'BS', 'DO', 'PR', 'PA', 'CR', 'EC', 'UY', 'PY', 'BO', 'GY', 'LC', 'GD', 'AU', 'NZ', 'FJ',
]

export type StickerGroup = { id: string; icon: string; label: string; items: string[] }

const split = (t: string) => t.split(/\s+/).filter(Boolean)

export const STICKER_GROUPS: StickerGroup[] = [
  {
    id: 'smileys',
    icon: '😀',
    label: 'Smileys',
    items: split(
      '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👻 👽 🤖',
    ),
  },
  {
    id: 'people',
    icon: '👋',
    label: 'People',
    items: split(
      '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤲 🤝 🙏 ✍️ 💅 💪 🦾 🧠 👀 👁️ 👅 👄 🙈 🙉 🙊 🤦 🤷 🙋 🙇 💃 🕺 👯 🧎 🏃 🚶 👨‍👩‍👧‍👦 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🤰 🤱 👨‍🦱 👩‍🦱 👨‍🦲 🧕 👳 👲 👮 👷 💂 🧑‍⚕️ 🧑‍🏫 🧑‍🎓 🧑‍🍳 🧑‍🌾 🧑‍💻 🧑‍🎤 🧑‍🚀',
    ),
  },
  {
    id: 'hearts',
    icon: '❤️',
    label: 'Hearts',
    items: split('❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❤️‍🩹 💕 💞 💓 💗 💖 💘 💝 💟 ♥️ 😻 💌 💋 💐 🌹 🥀 🌺 🌸 🌷'),
  },
  {
    id: 'faith',
    icon: '🙏',
    label: 'Faith',
    items: split('🙏 ✝️ ⛪ 📖 🕊️ 🔥 ✨ 🌟 ⭐ 🌈 ☀️ 🌅 🕯️ 🪔 📿 🛐 ☪️ 🕌 🕋 🕉️ 🛕 ☸️ ✡️ 🕎 🔯 ☮️ ❤️‍🔥 🎶 🎵 🎤 🥁 🎹 🎺 🎷 🎸 🪘 🪗 👑 🏆 🌍 🌎 🌏'),
  },
  {
    id: 'flags',
    icon: '🏳️',
    label: 'Flags',
    items: COUNTRY_CODES.map(flagOf),
  },
  {
    id: 'celebrate',
    icon: '🎉',
    label: 'Party',
    items: split('🎉 🎊 🎈 🎁 🎂 🍰 🧁 🥂 🍾 🍻 🥳 🎆 🎇 🧨 🪅 🎀 🎗️ 🏅 🥇 🥈 🥉 🏆 ✅ ☑️ ✔️ ❌ ❎ 💯 🔔 📣 📢 💍 👰 🤵 🎓 🕯️ 🎄 🎃 🧧 🪩'),
  },
  {
    id: 'food',
    icon: '🍲',
    label: 'Food',
    items: split(
      '🍲 🍛 🍜 🍝 🍚 🍙 🍘 🍥 🥘 🍢 🥟 🍤 🍗 🍖 🥩 🥓 🍔 🍟 🌭 🍕 🥪 🌮 🌯 🥙 🥗 🍳 🥞 🧇 🍞 🥐 🥖 🧀 🥚 🍎 🍌 🍉 🍇 🍓 🍍 🥭 🍊 🍋 🥥 🥑 🍅 🥕 🌽 🌶️ 🥔 🍠 🧄 🧅 🍫 🍬 🍭 🍪 🍩 🍦 ☕ 🍵 🥤 🧋 🍺 🍷 🥛 💧',
    ),
  },
  {
    id: 'nature',
    icon: '🌍',
    label: 'Nature',
    items: split('🌍 🌎 🌏 🌧️ ⛈️ 🌩️ ☀️ 🌤️ ⛅ ☁️ 🌈 ❄️ ☃️ 🌊 🔥 💨 🌙 ⭐ 🌳 🌴 🌿 🍀 🌾 🌻 🌼 🐶 🐱 🐭 🐰 🦊 🐻 🐼 🦁 🐯 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦅 🦉 🐢 🐍 🐘 🦒 🦓 🦏 🐪 🐄 🐑 🐐 🐝 🦋 🐟 🐬 🦈'),
  },
  {
    id: 'activity',
    icon: '⚽',
    label: 'Play',
    items: split('⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥊 🥋 🏋️ 🤸 🚴 🏊 🏄 🎯 🎮 🕹️ 🎲 ♟️ 🎬 🎨 📷 📱 💻 🚗 🚕 🚌 🚆 ✈️ 🚀 🛵 🚲 ⛵ 🏠 🏫 🏥 🏦 💰 💵 💳 🛍️ 📚 ✏️ 📞 💡 🔑 🔒'),
  },
]

/** Everything in one list (kept for older code and tests). */
export const STICKERS: string[] = STICKER_GROUPS.flatMap((g) => g.items).filter((e, i, all) => all.indexOf(e) === i)
