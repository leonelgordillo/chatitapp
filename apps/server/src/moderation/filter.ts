import { SLURS, VULGAR } from './wordlist';

/**
 * A local, free and instant word filter. It blocks hate slurs and masks vulgar
 * words, and sees through the usual tricks: leetspeak (sh1t), repeated letters
 * (shiiit), punctuation or spaces between letters (s.h.i.t, s h i t), accents
 * and look-alike letters from other alphabets, and zero-width characters.
 * Whole-word matching keeps innocent words alone (Scunthorpe, assassin, class).
 */

export type ScreenResult =
  | { verdict: 'clean'; text: string }
  | { verdict: 'masked'; text: string }
  | { verdict: 'blocked'; text: string };

const rot13 = (word: string) =>
  word.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));

/** Cyrillic and Greek letters that look like Latin ones. */
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ɡ: 'g', α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o',
  ρ: 'p', τ: 't', υ: 'u', χ: 'x',
};

/** Characters people swap in for a letter. */
const STAND_INS: Record<string, string> = {
  a: 'a4@*', b: 'b8', e: 'e3*', g: 'g9', i: 'i1!|*', l: 'l1|', o: 'o0*', s: 's5$', t: 't7+', u: 'uv*', z: 'z2',
};

const INVISIBLE = /[­​-‏⁠﻿]/u;
/** Endings allowed after a whole-word match. Slurs only take plurals, so "spic" doesn't catch "spicy". */
const SLUR_SUFFIX = '(?:s|es|z)?';
const VULGAR_SUFFIX = '(?:s|es|z|ed|er|ers|ing|in|y|ty|head|heads|hole|holes|face|bag|bags)?';
/** Up to two punctuation marks between letters (s.h.i.t, s-h-i-t), but never a space. */
const JOIN = '[^\\p{L}\\p{N}\\s]{0,2}';

function letterClass(letter: string): string {
  const chars = STAND_INS[letter] ?? letter;
  return `[${chars.replace(/[\\\]^-]/g, '\\$&')}]+`;
}

function compile(entry: string, suffix: string): RegExp {
  const word = rot13(entry);
  const inside = word.startsWith('*');
  const prefix = word.endsWith('*');
  const core = word
    .replace(/^\*|\*$/g, '')
    .split(' ')
    .map((part) => [...part].map(letterClass).join(JOIN))
    .join('[^\\p{L}\\p{N}]*');
  const left = inside ? '' : '(?<!\\p{L})';
  const right = prefix ? '\\p{L}*' : `${suffix}(?!\\p{L})`;
  return new RegExp(`${left}${core}${right}`, 'gu');
}

/** Same as compile, but matching anywhere, for usernames like xXwordXx. */
function compileAnywhere(entry: string): RegExp {
  const word = rot13(entry).replace(/^\*|\*$/g, '');
  return new RegExp(word.split(' ').map((part) => [...part].map(letterClass).join(JOIN)).join('[^\\p{L}\\p{N}]*'), 'gu');
}

const slurPatterns = SLURS.map((entry) => compile(entry, SLUR_SUFFIX));
const vulgarPatterns = VULGAR.map((entry) => compile(entry, VULGAR_SUFFIX));
/** Long entries are safe to look for inside other words (short ones would hit "spicy" or "raccoon"). */
const nameSlurPatterns = SLURS.filter((w) => w.replace(/[ *]/g, '').length >= 6).map(compileAnywhere);
const nameVulgarPatterns = VULGAR.filter((w) => w.replace(/[ *]/g, '').length >= 6 || w.includes('*')).map(compileAnywhere);

interface Normalized {
  text: string;
  /** For each character of `text`, the [start, end) of the original character it came from. */
  spans: [number, number][];
}

/** Lowercases, folds accents and look-alikes, and drops invisible characters, remembering where each character came from. */
function normalize(input: string): Normalized {
  let text = '';
  const spans: [number, number][] = [];
  let index = 0;
  for (const char of input) {
    const start = index;
    index += char.length;
    if (INVISIBLE.test(char)) continue;
    const lower = char.toLowerCase();
    const folded = (LOOKALIKES[lower] ?? lower).normalize('NFKD').replace(/\p{M}/gu, '');
    for (const out of folded) {
      text += out;
      spans.push([start, index]);
    }
  }
  return { text, spans };
}

type Range = [number, number];

function findAll(patterns: RegExp[], text: string): Range[] {
  const ranges: Range[] = [];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match[0].length > 0) ranges.push([match.index, match.index + match[0].length]);
    }
  }
  return ranges;
}

/** Letters spaced out one at a time ("f u c k"): collapse each run and check it as a word. */
const SPACED_RUN = /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}@$*!|+][ ._-]+){2,}[\p{L}\p{N}@$*!|+](?![\p{L}\p{N}])/gu;

function findSpaced(patterns: RegExp[], text: string): Range[] {
  const ranges: Range[] = [];
  for (const run of text.matchAll(SPACED_RUN)) {
    const collapsed = run[0].replace(/[ ._-]+/g, '');
    if (findAll(patterns, collapsed).length > 0) ranges.push([run.index, run.index + run[0].length]);
  }
  return ranges;
}

function hits(patterns: RegExp[], text: string): Range[] {
  return [...findAll(patterns, text), ...findSpaced(patterns, text)];
}

/** Keeps the first letter of each hit and stars the rest: "shit" becomes "s***". */
function mask(input: string, normalized: Normalized, ranges: Range[]): string {
  const hidden = new Set<number>();
  for (const [from, to] of ranges) {
    const start = normalized.spans[from]![0];
    const end = normalized.spans[to - 1]![1];
    let first = true;
    for (let i = start; i < end; i++) {
      if (/\s/.test(input[i]!)) continue;
      if (first) {
        first = false;
        continue;
      }
      hidden.add(i);
    }
  }
  let out = '';
  for (let i = 0; i < input.length; i++) out += hidden.has(i) ? '*' : input[i];
  return out;
}

/** Screens a message body or room topic. */
export function screenText(input: string): ScreenResult {
  const normalized = normalize(input);
  if (hits(slurPatterns, normalized.text).length > 0) return { verdict: 'blocked', text: input };
  const vulgar = hits(vulgarPatterns, normalized.text);
  if (vulgar.length > 0) return { verdict: 'masked', text: mask(input, normalized, vulgar) };
  return { verdict: 'clean', text: input };
}

/** Usernames can't contain slurs or vulgar words, even run together with other letters. */
export function isAcceptableName(name: string): boolean {
  if (screenText(name).verdict !== 'clean') return false;
  const { text } = normalize(name);
  return findAll(nameSlurPatterns, text).length === 0 && findAll(nameVulgarPatterns, text).length === 0;
}
