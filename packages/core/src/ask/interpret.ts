import { canonicalFilters } from '../canonical.ts';
import {
  addMonths,
  type Compare,
  type DateRange,
  type Day,
  type DayRange,
  fromDay,
  isIsoDate,
  resolveRange,
  startOf,
  toDay,
  weekdayOf,
} from '../dates.ts';
import { DIMENSION_IDS, type DimensionId, dimension, type Grain, MEASURE_IDS, type MeasureId, measure } from '../model.ts';
import type { QuerySpec } from '../spec.ts';
import { closestMember, MEMBER_NAMES, type Member, memberNamed, normalize, toFilters } from './vocabulary.ts';

export type Answer = {
  /** Null when the question isn't about anything in the semantic model. */
  spec: QuerySpec | null;
  /** Things the reader should know, such as a corrected typo or an ignored word. */
  notes: string[];
  source: 'rules' | 'model';
};

export const REFUSAL = 'I can only answer questions about sales, units, orders, margin, returns and baskets.';

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const NUMBER = `(\\d{1,3}|${Object.keys(NUMBERS).join('|')})`;
const toNumber = (text: string) => NUMBERS[text] ?? Number(text);

/** These look like a misspelled "produce", but they are ordinary words. */
const NOT_NAMES = new Set(['product', 'products']);

const STOPWORDS = new Set(
  (
    'a about across all am among an and any are as at be been between biggest break breakdown bring by can chart compare compared could did display do does ' +
    'down during each every figures find for from gave get give had has have highest how i in is it largest least less list lowest made make many me more most much my need number ' +
    'numbers of on only or our over overall own please plot sell selling show since so sold split table tell than that the their them then there these they this through to total totals trend up us ' +
    'versus view vs want was we were what when where which who why will with worst best better would you your performance perform performed performing data graph past last look like per ' +
    'did do doing happen happened go going gone year years month months week weeks day days quarter quarters time date period value amount average rate top bottom ' +
    'money earn earned earning sells side rank ranked ranking grow grew growth'
  ).split(' '),
);

/** Text that shrinks as its parts are understood. A removed part leaves a bar, so the words around it don't join up. */
class Reader {
  text: string;
  constructor(text: string) {
    this.text = ` ${text} `;
  }
  take(pattern: RegExp): RegExpMatchArray | null {
    const match = this.text.match(pattern);
    if (match) this.text = this.text.replace(match[0], ' | ');
    return match;
  }
}

type YearlyPeriod = (year: number) => DayRange;

/** Finds the year of a period that comes back: the latest one that has begun, or after "last" the latest one that is over. */
function latest(periodIn: YearlyPeriod, asked: number | undefined, isLast: boolean, today: Day): { from: string; to: string } {
  let year = asked ?? Number(fromDay(today).slice(0, 4));
  while (asked === undefined && (isLast ? periodIn(year)[1] >= today : periodIn(year)[0] > today)) year--;
  const [from, to] = periodIn(year);
  return { from: fromDay(from), to: fromDay(Math.min(to, Math.max(today, from))) };
}

const wholeMonths =
  (month: number, count: number): YearlyPeriod =>
  (year) => {
    const start = toDay(`${year}-${String(month).padStart(2, '0')}-01`);
    return [start, addMonths(start, count) - 1];
  };

const monthRange = (name: string, year: number | undefined, today: Day, isLast = false) =>
  latest(wholeMonths(MONTH_NAMES.findIndex((month) => month.startsWith(name.slice(0, 3))) + 1, 1), year, isLast, today);

/** The fourth Thursday of November. */
function thanksgiving(year: number): Day {
  const first = toDay(`${year}-11-01`);
  return first + ((10 - weekdayOf(first)) % 7) + 21;
}

const NAMED_PERIODS: Record<string, YearlyPeriod> = {
  spring: wholeMonths(3, 3),
  summer: wholeMonths(6, 3),
  autumn: wholeMonths(9, 3),
  fall: wholeMonths(9, 3),
  winter: wholeMonths(12, 3),
  thanksgiving: (year) => [thanksgiving(year), thanksgiving(year)],
  'black friday weekend': (year) => [thanksgiving(year) + 1, thanksgiving(year) + 4],
  'black friday': (year) => [thanksgiving(year) + 1, thanksgiving(year) + 1],
  'cyber monday': (year) => [thanksgiving(year) + 4, thanksgiving(year) + 4],
  christmas: (year) => [toDay(`${year}-12-01`), toDay(`${year}-12-25`)],
};
/** "Fall" is also a verb, so it needs a word like "in" before it or a year after it. */
const PERIOD_NAMES = Object.keys(NAMED_PERIODS)
  .filter((name) => name !== 'fall')
  .join('|');
const NAMED_PERIOD = new RegExp(
  ` (?:(?:in|on|during|over|for|at) )?(?:the )?(?:(last|previous) )?(${PERIOD_NAMES})(?: (?:of )?(20\\d{2}))? `,
);
const FALL = / (?:(?:in|during|over|for)(?: the)?(?: (last|previous))?|(last)) (fall)(?: (?:of )?(20\d{2}))? | (fall) (?:of )?(20\d{2}) /;

function takeCompare(q: Reader): Compare | undefined {
  if (q.take(/ (year over year|year on year|yoy|y\/y) /)) return 'previous_year';
  // "Compare margin with last year" has the measure in the middle, so after "compare" a plain "with" or "to" is enough.
  const joiner = / compared? /.test(q.text) ? '|to|with' : '';
  const lead = `(?:compared? (?:it |them |this |that )?(?:to|with|against)|versus|vs|against|relative to|than|change (?:from|since)${joiner})`;
  const year = '(?:(?:last|previous|prior|preceding) year|year before|year earlier|year ago)';
  if (q.take(new RegExp(` ${lead} (?:the )?(?:same (?:period|time|months?|weeks?|days?|quarter) )?(?:of |in )?(?:the )?${year} `)))
    return 'previous_year';
  if (
    q.take(
      new RegExp(
        ` ${lead} (?:the )?(?:(?:last|previous|prior|preceding)(?: (?:(?:${NUMBER} )?days|period|month|quarter|week))?|period|month|quarter|week)(?: before)? `,
      ),
    )
  )
    return 'previous_period';
  if (q.take(/ (month over month|month on month|mom|week over week|wow|quarter over quarter|qoq) /)) return 'previous_period';
  return undefined;
}

const UNREADABLE = 'These dates could not be read, so this shows the last 90 days.';

function takeRange(q: Reader, today: Day, notes: string[]): DateRange | undefined {
  const giveUp = (): DateRange => {
    notes.push(UNREADABLE);
    return 'last_90_days';
  };
  const iso = q.take(/ (?:from |between )?(\d{4}-\d{2}-\d{2})(?: (?:to|and|until|till|through|-) )(\d{4}-\d{2}-\d{2}) /);
  if (iso) {
    const [from, to] = [iso[1] as string, iso[2] as string].toSorted() as [string, string];
    return isIsoDate(from) && isIsoDate(to) ? { from, to } : giveUp();
  }

  const span = q.take(new RegExp(` (?:from |between )${MONTH}(?: (20\\d{2}))? (?:to|and|until|till|through) ${MONTH}(?: (20\\d{2}))? `));
  if (span) {
    const to = monthRange(span[3] as string, span[4] ? Number(span[4]) : undefined, today) as { from: string; to: string };
    const year = Number(span[2] ?? to.from.slice(0, 4));
    const startOfMonth = (y: number) => (monthRange(span[1] as string, y, today) as { from: string }).from;
    // "From December to January" starts in the year before.
    const from = !span[2] && startOfMonth(year) > to.from ? startOfMonth(year - 1) : startOfMonth(year);
    return from <= to.to ? { from, to: to.to } : giveUp();
  }
  const since = q.take(new RegExp(` since (?:the (?:start|beginning) of )?${MONTH}(?: (20\\d{2}))? `));
  if (since)
    return {
      from: (monthRange(since[1] as string, since[2] ? Number(since[2]) : undefined, today) as { from: string }).from,
      to: fromDay(today),
    };

  const quarter = q.take(/ (?:in |during |for )?(?:q([1-4])|(first|second|third|fourth) quarter)(?: (?:of )?(20\d{2}))? /);
  if (quarter) {
    const n = quarter[1] ? Number(quarter[1]) : ['first', 'second', 'third', 'fourth'].indexOf(quarter[2] as string) + 1;
    const year = Number(quarter[3] ?? fromDay(today).slice(0, 4));
    let start = toDay(`${year}-${String(n * 3 - 2).padStart(2, '0')}-01`);
    if (!quarter[3] && start > today) start = addMonths(start, -12);
    return { from: fromDay(start), to: fromDay(Math.min(addMonths(start, 3) - 1, Math.max(today, start))) };
  }
  const month = q.take(new RegExp(` (?:in |during |for )?(?:(last|previous) )?${MONTH}(?: (?:of )?(20\\d{2}))? `));
  if (month) return monthRange(month[2] as string, month[3] ? Number(month[3]) : undefined, today, month[1] !== undefined);

  const period = q.take(NAMED_PERIOD);
  if (period)
    return latest(
      NAMED_PERIODS[period[2] as string] as YearlyPeriod,
      period[3] ? Number(period[3]) : undefined,
      period[1] !== undefined,
      today,
    );
  const fall = q.take(FALL);
  if (fall) {
    const year = fall[4] ?? fall[6];
    return latest(NAMED_PERIODS.fall as YearlyPeriod, year ? Number(year) : undefined, (fall[1] ?? fall[2]) !== undefined, today);
  }

  const count = q.take(
    new RegExp(` (?:in |over |for |during )?(?:the )?(?:last|past|previous|recent) ${NUMBER} (day|week|month|quarter|year)s? `),
  );
  if (count) {
    const n = Math.max(toNumber(count[1] as string), 1);
    const days = count[2] === 'day' ? n : count[2] === 'week' ? n * 7 : undefined;
    if (days === 7) return 'last_7_days';
    if (days === 28) return 'last_28_days';
    if (days === 90) return 'last_90_days';
    if (days) return { from: fromDay(today - days + 1), to: fromDay(today) };
    const months = n * (count[2] === 'month' ? 1 : count[2] === 'quarter' ? 3 : 12);
    return months === 12 ? 'last_12_months' : { from: fromDay(addMonths(today + 1, -months)), to: fromDay(today) };
  }
  if (q.take(/ yesterday /)) return { from: fromDay(today - 1), to: fromDay(today - 1) };
  if (q.take(/ today /)) return { from: fromDay(today), to: fromDay(today) };
  if (q.take(/ (?:in |over |for |during )?(?:the )?(year to date|ytd|this year|current year|so far this year) /)) return 'this_year';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(month to date|mtd|this month|current month) /)) return 'this_month';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(quarter to date|qtd|this quarter|current quarter) /)) return 'this_quarter';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(last|previous|past|prior) week /)) return 'last_7_days';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(last|previous|prior) month /)) return 'last_month';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(last|previous|prior) quarter /)) return 'last_quarter';
  if (q.take(/ (?:in |over |for |during )?(?:the )?(last|previous|prior) year /)) return 'last_year';
  if (q.take(/ (?:in |over |for |during )?(?:the )?past (month) /)) return 'last_28_days';
  if (q.take(/ (?:in |over |for |during )?(?:the )?past (year) /)) return 'last_12_months';
  if (q.take(/ (?:in |over |for |during )?(?:the )?past (quarter) /)) return 'last_90_days';
  const year = q.take(/ (?:in |during |for )?(20\d{2}) /);
  if (year) {
    const end = Math.min(toDay(`${year[1]}-12-31`), today);
    return { from: `${year[1]}-01-01`, to: fromDay(Math.max(end, toDay(`${year[1]}-01-01`))) };
  }
  if (q.take(/ (all time|all dates|entire period|whole period|ever) /)) return 'all';
  return undefined;
}

const GRAIN_WORDS: Record<Grain, RegExp> = {
  day: / (daily|day by day|(?:by|per|each|every|which|what|best|worst) day)(?! of) /,
  week: / (weekly|week by week|(?:by|per|each|every|which|what|best|worst) week) /,
  month: / (monthly|month by month|(?:by|per|each|every|which|what|best|worst) month) /,
  quarter: / (quarterly|quarter by quarter|(?:by|per|each|every|which|what|best|worst) quarter) /,
};

/** Picks a grain that gives a readable number of points. */
export function grainFor(from: Day, to: Day): Grain {
  const days = to - from + 1;
  return days <= 31 ? 'day' : days <= 184 ? 'week' : 'month';
}

const TREND =
  / (chang(?:e|ed|ing)|grow(?:n|th|ing)?|grew|drop(?:s|ped|ping)?|fell|fall(?:s|en|ing)?|declin(?:e|ed|ing)|(?:in|de)creas(?:e|ed|ing)|ris(?:e|en|ing)|rose|happen(?:s|ed|ing)?) /;

function takeGrain(q: Reader, isComparison: boolean): Grain | 'auto' | undefined {
  for (const [grain, pattern] of Object.entries(GRAIN_WORDS) as [Grain, RegExp][]) if (q.take(pattern)) return grain;
  if (q.take(/ (over time|trends?|trending|evolution|evolved?|history|timeline|changed? over|develop(?:ed|ment)?) /)) return 'auto';
  // "Did sales change" asks for a trend, but "change from last year" asks for a comparison.
  if (!isComparison && q.take(TREND)) return 'auto';
  return undefined;
}

type Order = 'highest' | 'lowest' | 'best' | 'worst';
type Ranking = { limit?: number; order?: Order };

/** "Worst for returns" means the most returns, but "worst for sales" means the fewest sales. "Top" always means the most. */
export function directionOf(order: Order, id: MeasureId): 'asc' | 'desc' {
  const isUpGood = measure(id).goodWhen === 'up';
  return order === 'highest' || (order === 'best' && isUpGood) || (order === 'worst' && !isUpGood) ? 'desc' : 'asc';
}

function orderOf(word: string): Order {
  if (/worst|weakest/.test(word)) return 'worst';
  if (/best|leading|strongest/.test(word)) return 'best';
  return /lowest|smallest|least|fewest|bottom/.test(word) ? 'lowest' : 'highest';
}

const ORDER_WORDS = '(top|best|highest|biggest|largest|leading|strongest|bottom|worst|lowest|smallest|weakest|least|fewest|most)';

function takeRanking(q: Reader): Ranking {
  const before = q.take(new RegExp(` (?:the )?${ORDER_WORDS} ${NUMBER} `));
  if (before) return { order: orderOf(before[1] as string), limit: toNumber(before[2] as string) };
  const after = q.take(new RegExp(` (?:the )?${NUMBER} ${ORDER_WORDS}(?: performing| selling)? `));
  if (after) return { order: orderOf(after[2] as string), limit: toNumber(after[1] as string) };
  const alone = q.take(new RegExp(` ${ORDER_WORDS} `));
  if (!alone) return {};
  // "Which 3 departments have the worst margin rate?" has the number in front of the dimension.
  const count = q.take(new RegExp(` ${NUMBER} (?=(?:${DIMENSION_WORDS.map(({ pattern }) => pattern).join('|')}) )`));
  return { order: orderOf(alone[1] as string), ...(count && { limit: toNumber(count[1] as string) }) };
}

/** Longest first, so "store format" is not read as "store". */
const DIMENSION_WORDS = DIMENSION_IDS.flatMap((id) =>
  dimension(id).synonyms.map((word) => ({
    id,
    length: word.length,
    pattern: /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}(?:y|ies)` : `${word}s?`,
  })),
).sort((a, b) => b.length - a.length);

const SPLIT =
  '(?:by|per|each|every|across|for each|for every|split by|broken down by|grouped by|rank|which|what|and|between|compare|among|of the|in each)(?: the| our| all| different)*';

function takeDimensions(q: Reader, isRanked: boolean): DimensionId[] {
  const found: { id: DimensionId; at: number }[] = [];
  for (const { id, pattern } of DIMENSION_WORDS) {
    if (found.some((d) => d.id === id)) continue;
    const at = q.text.search(new RegExp(` ${pattern} `));
    if (at < 0) continue;
    // "Top 5 stores" and "stores with the highest margin" name the dimension without a linking word.
    if (q.take(new RegExp(` ${SPLIT} ${pattern} `)) || (isRanked && q.take(new RegExp(` ${pattern} `)))) found.push({ id, at });
  }
  return found.sort((a, b) => a.at - b.at).map((d) => d.id);
}
const MEASURE_WORDS = MEASURE_IDS.flatMap((id) => measure(id).synonyms.map((word) => ({ id, word: normalize(word) }))).sort(
  (a, b) => b.word.length - a.word.length,
);

function takeMeasures(q: Reader): MeasureId[] {
  const found: { id: MeasureId; at: number }[] = [];
  for (const { id, word } of MEASURE_WORDS) {
    const at = q.text.indexOf(` ${word} `);
    if (at < 0) continue;
    q.take(new RegExp(` ${word} `));
    if (!found.some((m) => m.id === id)) found.push({ id, at });
  }
  return found.sort((a, b) => a.at - b.at).map((m) => m.id);
}

const NEGATIONS =
  '(?:excluding|exclude|except(?: for)?|without|not(?: in| including)?|other than|apart from|ignoring|leaving out|outside(?: of)?)';

/** Values that a question names, and the ones that it leaves out. */
export type Names = { kept: Map<DimensionId, Set<string>>; removed: Map<DimensionId, Set<string>> };

function takeNames(q: Reader, notes: string[]): Names {
  const kept: Names['kept'] = new Map();
  const removed: Names['removed'] = new Map();
  const add = (member: Member, negated: boolean) => {
    const target = negated ? removed : kept;
    target.set(member.dimension, new Set([...(target.get(member.dimension) ?? []), ...member.values]));
  };

  const scan = (negated: boolean, text: string): string => {
    let rest = text;
    for (const name of MEMBER_NAMES) {
      const at = rest.indexOf(` ${name} `);
      if (at < 0) continue;
      add(memberNamed(name) as Member, negated);
      rest = rest.replace(` ${name} `, ' | ');
    }
    return rest;
  };
  // Words after "except" are left out, up to the next part of the sentence.
  const negative = q.text.match(new RegExp(` ${NEGATIONS} (.+?)(?= \\| | in | for | by | over | during |\\s*$)`));
  if (negative?.[1]) {
    const rest = scan(true, ` ${negative[1]} `);
    q.text = q.text.replace(negative[0], ` | ${rest}`);
  }
  q.text = scan(false, q.text);

  // What is still unknown may be a misspelled value.
  const words = q.text.split(/[ |]+/).filter((word) => word && !STOPWORDS.has(word) && !NOT_NAMES.has(word));
  for (let i = 0; i < words.length; i++) {
    for (const size of [2, 1]) {
      const phrase = words.slice(i, i + size).join(' ');
      const member = words.length >= i + size ? closestMember(phrase) : undefined;
      if (!member) continue;
      add(member, false);
      notes.push(`Read "${phrase}" as ${member.values.join(' and ')}.`);
      for (const word of words.slice(i, i + size)) q.take(new RegExp(` ${word} `));
      i += size - 1;
      break;
    }
  }

  return { kept, removed };
}

/** Finds everything in a question that the rules know. A language model gets the names and dates from here as well. */
export function readParts(question: string, today: Day) {
  const notes: string[] = [];
  const words = normalize(question)
    .replace(/\bbusiest (day|week|month|quarter)\b(?! of)/, 'which $1 most orders')
    .replace(/\bbusiest\b/, 'most orders')
    .replace(/\bquietest\b/, 'fewest orders');
  const q = new Reader(words);
  const compare = takeCompare(q);
  const range = takeRange(q, today, notes);
  const grain = takeGrain(q, compare !== undefined);
  const ranking = takeRanking(q);
  // Values come before dimensions and measures: "store" is a word in the value "In store".
  const isInStore = Boolean(q.take(/ in[- ]store /));
  const dimensions = takeDimensions(q, ranking.order !== undefined).slice(0, 2);
  const measures = takeMeasures(q);
  // "Compare Texas and Ohio" asks for two numbers and not for their sum.
  const isSideBySide = / (compar(?:e|ed|ing)|versus|vs|against|side by side) /.test(q.text);
  const names = takeNames(q, notes);
  if (isInStore) names.kept.set('channel', new Set([...(names.kept.get('channel') ?? []), 'In store']));
  const several = [...names.kept].find(([, values]) => values.size > 1)?.[0];
  if (isSideBySide && several && dimensions.length === 0) dimensions.push(several);
  // "Garden products" is a department. "Top products" asks for something that the data doesn't have.
  if (dimensions.length < 2 && !dimensions.includes('department') && !names.kept.has('department') && q.take(/ products? /)) {
    dimensions.push('department');
    notes.push('There is no data for single products, so this shows departments.');
  }
  return { compare, range, grain, ranking, dimensions, measures, names, rest: q.text, notes };
}

/** Picks a grain for a trend that has no named period. */
export const grainOver = (range: DateRange, today: Day): Grain => grainFor(...resolveRange(range, startOf('day', today - 729), today));

/** `isCertain` tells that every word was understood, so nobody has to read the question again. */
export type Reading = { answer: Answer; isCertain: boolean };

/** Reads a question with rules alone. It takes less than a millisecond and works without a connection. */
export function readWithRules(question: string, today: Day): Reading {
  const { compare, range: askedRange, grain: askedGrain, ranking, dimensions, measures, names, rest, notes } = readParts(question, today);
  const filters = toFilters(names.kept, names.removed);
  const ignored = rest.split(/[ |]+/).filter((word) => word.length > 2 && !STOPWORDS.has(word) && !/^\d+$/.test(word));
  // "How much did we make last month?" names no measure, but can only mean one.
  const isAboutMoney = / (sell|sells|sold|money|earn|earned) | how much .*(make|made) /.test(rest);
  if (measures.length === 0 && ignored.length === 0 && isAboutMoney) measures.push('sales');
  // "Book a flight to Dallas" names a store, but a value next to unknown words is not a question about sales.
  if (measures.length === 0 && dimensions.length === 0 && (filters.length === 0 || ignored.length > 0)) {
    return { answer: { spec: null, notes: [REFUSAL], source: 'rules' }, isCertain: false };
  }
  if (/ (forecasts?|predict(?:ed|ions?)?|future|tomorrow|next (?:day|week|month|quarter|year)) /.test(rest)) {
    return {
      answer: { spec: null, notes: ['The data only has the past. It says nothing about the future.'], source: 'rules' },
      isCertain: true,
    };
  }
  if (ignored.length > 0) notes.push(`Ignored: ${ignored.join(', ')}.`);
  if (measures.length === 0) notes.push('No measure was named, so this shows net sales.');
  if (!askedRange) notes.push('No dates were given, so this shows the last 90 days.');

  const range = askedRange ?? 'last_90_days';
  const grain = askedGrain === 'auto' ? grainOver(range, today) : askedGrain;
  const chosen = (measures.length > 0 ? measures : (['sales'] as MeasureId[])).slice(0, 4);
  const direction = ranking.order && directionOf(ranking.order, chosen[0] as MeasureId);
  const answer: Answer = {
    spec: {
      measures: chosen,
      dimensions,
      ...(grain && { grain }),
      range,
      filters: canonicalFilters(filters),
      ...(compare && { compare }),
      ...(direction === 'asc' && dimensions.length > 0 && { sort: { by: chosen[0] as MeasureId, direction } }),
      ...(ranking.limit && dimensions.length > 0 && { limit: Math.min(ranking.limit, 100) }),
    },
    notes,
    source: 'rules',
  };
  return { answer, isCertain: ignored.length === 0 };
}

export const interpret = (question: string, today: Day): Answer => readWithRules(question, today).answer;
