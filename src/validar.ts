// O que é conferido antes de gravar uma música, e a trava contra a mesma
// pessoa ter a mesma música duas vezes.
import type { Song } from './types';
import { songToRaw } from './types';
import { fold } from './core';

export interface Problemas { titulo?: string; tom?: string; capo?: string; bpm?: string; cifra?: string }

/** "em" -> "Em", "F♯m" -> "F#m". O que não é tom volta como veio. */
export function arrumarTom(t: string): string {
  const r = t.trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/^[a-g]/, (m) => m.toUpperCase());
  return /^[A-G][#b]?m?$/.test(r) ? r : t.trim();
}

const temCifra = (s: Song) => s.sections.some((x) => x.lines.some((l) => l.lyric.trim() || l.chords.length));

export function validar(s: Song): Problemas {
  const p: Problemas = {};
  if (!s.title.trim()) p.titulo = 'Dê um título para a música.';
  if (!/^[A-G][#b]?m?$/.test(s.key)) p.tom = s.key ? `“${s.key}” não é um tom. Use, por exemplo, G, F#m ou Bb.` : 'Diga o tom. Por exemplo, G, F#m ou Bb.';
  if (!Number.isInteger(s.capo) || s.capo < 0 || s.capo > 12) p.capo = 'O capo vai de 0 a 12.';
  if (s.bpm !== 0 && (!Number.isInteger(s.bpm) || s.bpm < 20 || s.bpm > 300)) p.bpm = 'O BPM vai de 20 a 300.';
  if (!temCifra(s)) p.cifra = 'Coloque a letra ou os acordes antes de salvar.';
  return p;
}

// "A Paz!" = "a paz": sem acento, pontuação nem espaço sobrando
const limpo = (t: string) => fold(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Mesmo título e mesmo artista. Sem artista em uma delas, vale o título. */
export function mesmaMusica(a: Song, b: Song): boolean {
  if (limpo(a.title) !== limpo(b.title)) return false;
  const x = limpo(a.artist), y = limpo(b.artist);
  return !x || !y || x === y;
}

/** Igual em tudo que o músico vê. */
export const mesmoConteudo = (a: Song, b: Song) => conteudo(a) === conteudo(b);
export const conteudo = (s: Song) => JSON.stringify([s.title, s.artist, s.key, s.capo, s.bpm, s.notes, s.tags,
  s.tempos, s.momentos, s.nomeVersao, s.editores, songToRaw(s).sections]);

/** A música que [x] repetiria, entre as [minhas]. A cópia da biblioteca e a do
 *  acervo ligadas entre si contam como uma só. */
export function acharRepetida(x: Song, minhas: Song[]): Song | undefined {
  const ligadas = new Set([x.id, x.baseId].filter(Boolean));
  return minhas.find((s) => !ligadas.has(s.id) && !ligadas.has(s.baseId) && !s.obra && mesmaMusica(s, x));
}
