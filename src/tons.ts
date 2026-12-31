// Cor de cada tom, pelo ciclo das quintas: tons vizinhos (C e G, Am e C) têm
// cores vizinhas, então a troca brusca de tom num repertório aparece de longe.
// O claro/escuro fica no style.css (.tom); aqui só sai o matiz.
import type { Setlist, Song } from './types';
import { songById } from './backend';
import { transposeSong } from './core';

const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Matiz (oklch) do tom; null quando o texto não é um tom. */
export function matizDoTom(tom: string): number | null {
  const m = /^([A-G])([#b♯♭]?)(m(?!aj))?/.exec(tom.trim());
  if (!m) return null;
  let n = SEMI[m[1]] + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0);
  if (m[3]) n += 3; // menor: a cor do relativo maior
  return (150 + ((((n * 7) % 12) + 12) % 12) * 30) % 360;
}

/** Tom em que a música vai soar no repertório. */
export const tomNoRep = (sl: Setlist, s: Song) =>
  transposeSong({ ...s, sections: [] }, sl.transpose[s.id] ?? 0).key;

export const tonsDoRep = (sl: Setlist) =>
  sl.songIds.map((id) => songById(id)).filter((s): s is Song => !!s).map((s) => tomNoRep(sl, s));
