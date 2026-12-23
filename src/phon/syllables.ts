/**
 * The Mandarin syllable table and conversions between spelled pinyin and the
 * (initial, final) pairs the editor works with.
 *
 * Finals use their pinyin spelling after a consonant, with three additions:
 *   v…  = ü…            ir = the "buzzed" vowel in zhi/chi/shi/ri
 *   eh  = ê             iz = the "buzzed" vowel in zi/ci/si
 */
export const INITIALS = [
  '', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h',
  'j', 'q', 'x', 'zh', 'ch', 'sh', 'r', 'z', 'c', 's',
] as const;
export type Initial = (typeof INITIALS)[number];

export const FINALS = [
  'a', 'o', 'e', 'eh', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'ong', 'er',
  'ir', 'iz',
  'i', 'ia', 'ie', 'iao', 'iu', 'ian', 'in', 'iang', 'ing', 'iong',
  'u', 'ua', 'uo', 'uai', 'ui', 'uan', 'un', 'uang', 'ueng',
  'v', 've', 'van', 'vn',
] as const;
export type Final = (typeof FINALS)[number];

export type Tone = 0 | 1 | 2 | 3 | 4;

export interface Phones {
  initial: Initial;
  final: Final;
}

const SYLLABLE_LIST =
  'a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu ca cai can cang cao ce cei cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo e ei en eng er fa fan fang fe fei fen feng fiao fo fou fu ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nun nuo nv nve o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo ta tai tan tang tao te tei teng ti tian tiao tie ting tong tou tu tuan tui tun tuo wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun ya yai yan yang yao ye yi yin ying yong you yu yuan yue yun za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo';

/** Every toneless syllable that exists in the voice bank, spelled with v for ü. */
export const SYLLABLES: ReadonlySet<string> = new Set(SYLLABLE_LIST.split(' '));

const ZERO_SPELLING: Partial<Record<Final, string>> = {
  eh: 'ê', i: 'yi', ia: 'ya', ie: 'ye', iao: 'yao', iu: 'you', ian: 'yan', in: 'yin',
  iang: 'yang', ing: 'ying', iong: 'yong', u: 'wu', ua: 'wa', uo: 'wo', uai: 'wai',
  ui: 'wei', uan: 'wan', un: 'wen', uang: 'wang', ueng: 'weng', ong: 'weng',
  v: 'yu', ve: 'yue', van: 'yuan', vn: 'yun', ir: 'ri', iz: 'i',
};

const FROM_ZERO: Record<string, Final> = {
  yi: 'i', ya: 'ia', ye: 'ie', yao: 'iao', you: 'iu', yan: 'ian', yin: 'in', yang: 'iang',
  ying: 'ing', yong: 'iong', wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'ui', wan: 'uan',
  wen: 'un', wang: 'uang', weng: 'ueng', yu: 'v', yue: 've', yuan: 'van', yun: 'vn',
  yo: 'o', yai: 'ai', 'ê': 'eh',
};

const PALATALS = new Set(['j', 'q', 'x']);
const RETROFLEX = new Set(['zh', 'ch', 'sh', 'r']);
const DENTALS = new Set(['z', 'c', 's']);
const FINAL_SET = new Set<string>(FINALS);

/** Split a toneless spelled syllable ("xiong", "lv", "yuan") into initial + final. */
export function parseSyllable(raw: string): Phones | null {
  const s = raw.toLowerCase().replace(/ü/g, 'v').replace(/u:/g, 'v');
  if (FROM_ZERO[s]) return { initial: '', final: FROM_ZERO[s] };
  const initial = (['zh', 'ch', 'sh'].find((i) => s.startsWith(i)) ??
    (INITIALS as readonly string[]).find((i) => i.length === 1 && s.startsWith(i)) ??
    '') as Initial;
  let rest = s.slice(initial.length);
  if (!rest) return null;
  if (initial === '' && /^[yw]/.test(rest)) return null;
  if (PALATALS.has(initial) && rest.startsWith('u')) rest = 'v' + rest.slice(1);
  if (rest === 'i' && RETROFLEX.has(initial)) rest = 'ir';
  if (rest === 'i' && DENTALS.has(initial)) rest = 'iz';
  if (rest === 'ue' && (initial === 'n' || initial === 'l')) rest = 've';
  if (rest === 'iou') rest = 'iu';
  if (rest === 'uei') rest = 'ui';
  if (rest === 'uen') rest = 'un';
  if (!FINAL_SET.has(rest)) return null;
  // Zero-initial syllables starting with i/u/ü are always written with y/w.
  if (initial === '' && /^[iuv]/.test(rest)) return null;
  return { initial, final: rest as Final };
}

/** Spell an (initial, final) pair in pinyin. `v` keeps ü as "v" for lookups. */
export function spell({ initial, final }: Phones, opts: { v?: boolean } = {}): string {
  let out: string;
  if (initial === '') {
    out = ZERO_SPELLING[final] ?? final;
  } else {
    let f: string = final;
    // A true "ee" after sh/z etc. is not Mandarin; write it apart from shi/zi.
    if (f === 'i' && (RETROFLEX.has(initial) || DENTALS.has(initial))) f = 'yi';
    if (f === 'ir' || f === 'iz') f = 'i';
    if (f === 'eh') f = 'ê';
    if (f === 'ueng') f = 'ong';
    if (PALATALS.has(initial)) f = f.replace(/^v/, 'u');
    if (f.startsWith('v') && initial !== 'n' && initial !== 'l' && !opts.v) f = 'ü' + f.slice(1);
    out = initial + f;
  }
  return opts.v ? out : out.replace(/v/g, 'ü');
}

/** True when the pair is a syllable of Standard Mandarin that was recorded. */
export function isStandard(p: Phones): boolean {
  const s = spell(p, { v: true });
  if (!SYLLABLES.has(s)) return false;
  const back = parseSyllable(s);
  return !!back && back.initial === p.initial && back.final === p.final;
}

const MARKS: Record<string, string> = {
  a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', 'ü': 'ǖǘǚǜ', 'ê': 'ê̄ếê̌ề',
};

/** Put the tone mark on the right vowel: a, e, then the o of "ou", then the last vowel. */
export function markTone(syllable: string, tone: Tone): string {
  if (tone === 0) return syllable;
  let idx = syllable.search(/[ae]/);
  if (idx < 0) idx = syllable.indexOf('ou');
  if (idx < 0) {
    for (let i = syllable.length - 1; i >= 0; i--) {
      if (/[iouüê]/.test(syllable[i])) {
        idx = i;
        break;
      }
    }
  }
  if (idx < 0) return syllable;
  const v = syllable[idx];
  const marked = v === 'ê' ? ['ê̄', 'ế', 'ê̌', 'ề'][tone - 1] : MARKS[v][tone - 1];
  return syllable.slice(0, idx) + marked + syllable.slice(idx + 1);
}

export function pinyinOf(p: Phones, tone: Tone): string {
  return markTone(spell(p), tone);
}

const UNMARK = new Map<string, [string, Tone]>();
for (const [base, marks] of Object.entries(MARKS)) {
  if (base === 'ê') continue;
  [...marks].forEach((m, i) => UNMARK.set(m, [base, (i + 1) as Tone]));
}

/** Read one spelled syllable with either a tone mark or a trailing digit. */
export function readToned(raw: string): { base: string; tone: Tone | null } {
  let tone: Tone | null = null;
  let base = '';
  for (const ch of raw.normalize('NFC').toLowerCase()) {
    const hit = UNMARK.get(ch);
    if (hit) {
      base += hit[0];
      tone = hit[1];
    } else if (/[0-5]/.test(ch)) {
      tone = (Number(ch) % 5) as Tone;
    } else {
      base += ch;
    }
  }
  return { base: base.replace(/ü/g, 'v').replace(/u:/g, 'v'), tone };
}

/** "xiao3"-style key; the neutral tone is 5. */
export const numberedKey = (p: Phones, tone: Tone): string => spell(p, { v: true }) + (tone === 0 ? 5 : tone);
