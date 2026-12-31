// As telas falam só com isto. Tudo fica no Firebase: a biblioteca é o grupo
// em uso (quem entra sem grupo ganha a "Biblioteca de <nome>" sozinho).
import { computed } from 'vue';
import * as nuvem from './cloud';
import { cloud, ativa } from './cloud';
import type { Song, Setlist } from './types';
import { emptyMeta } from './types';
import { uid } from './chordEngine';
import { emLote, type Msg } from './avisos';

export const modoNuvem = ativa;
export const songs = computed<Song[]>(() => cloud.songs);
export const setlists = computed<Setlist[]>(() => cloud.setlists);
export const pronto = ativa;

export const songById = (id: string) => songs.value.find((s) => s.id === id);
export const setlistById = (id: string) => setlists.value.find((s) => s.id === id);

export const podeEditarSong = nuvem.podeEditarSong;
export const podeEditarSetlist = nuvem.podeEditarSetlist;
export const souDono = nuvem.souDono;

const agora = () => new Date().toISOString();

/** Música nova ainda fora da lista — entra com salvarSong() ao confirmar. */
export function rascunhoSong(): Song {
  return {
    id: uid(), title: '', artist: '', key: 'C', capo: 0,
    sections: [], tags: [], notes: '', bpm: 0, scrollSpeed: 0,
    tempos: [], momentos: [], versao: 0, obra: '', nomeVersao: '', baseId: '', baseRev: 0,
    ...emptyMeta(), updatedAt: agora(),
  };
}

/** false = não gravou (quem chama avisa e não joga a edição fora). */
export function salvarSong(s: Song, msg?: Msg): boolean {
  return nuvem.putSong(s, undefined, msg);
}

/** Muda campos de ligação (baseId/baseRev) sem contar como edição. */
export function salvarCampos(s: Song, campos: Partial<Song>) {
  Object.assign(s, campos);
  nuvem.setCampos(s, campos);
}

/** Põe a música de volta no repertório, no lugar em que estava. */
export function voltarNaLista(lista: string, song: string, pos: number, tom?: number, msg: Msg = null) {
  const sl = setlistById(lista);
  if (!sl || sl.songIds.includes(song)) return;
  const songIds = [...sl.songIds];
  songIds.splice(pos, 0, song);
  nuvem.putSetlist({ ...sl, songIds, transpose: tom ? { ...sl.transpose, [song]: tom } : sl.transpose }, msg);
}

export function excluirSong(id: string) {
  const t = songById(id)?.title ?? 'Música';
  const listas = cloud.setlists.filter((sl) => sl.songIds.includes(id) && nuvem.podeEditarSetlist(sl))
    .map((sl) => ({ id: sl.id, pos: sl.songIds.indexOf(id) }));
  const desfazer = () => emLote({ fazendo: `Trazendo “${t}” de volta…`, feito: `“${t}” está de volta` }, () => {
    nuvem.restaurarSong(id);
    for (const l of listas) voltarNaLista(l.id, id, l.pos);
  });
  emLote({ fazendo: `Excluindo “${t}”…`, feito: `“${t}” foi excluída`, desfazer }, () => {
    nuvem.deleteSong(id);
    // tira dos meus repertórios também
    for (const sl of cloud.setlists)
      if (sl.songIds.includes(id) && nuvem.podeEditarSetlist(sl))
        nuvem.putSetlist({ ...sl, songIds: sl.songIds.filter((x) => x !== id) });
  });
}

export function salvarSetlist(sl: Setlist, msg: Msg = null) {
  nuvem.putSetlist(sl, msg);
}

export function novoSetlist(name: string, date: string | null): Setlist {
  const sl: Setlist = {
    id: uid(), name, songIds: [], transpose: {}, moments: {}, date,
    ...emptyMeta(), updatedAt: agora(),
  };
  nuvem.putSetlist(sl, { fazendo: 'Criando o repertório…', feito: `Repertório “${name}” criado` });
  return sl;
}

export function excluirSetlist(id: string) {
  const nome = setlistById(id)?.name ?? 'Repertório';
  nuvem.deleteSetlist(id, {
    fazendo: `Excluindo “${nome}”…`, feito: `“${nome}” foi excluído`,
    desfazer: () => nuvem.restaurarSetlist(id, nome),
  });
}

export function duplicarSong(s: Song): Song {
  // "(cópia)" já existe: "(cópia 2)", p/ não ficar duas com o mesmo nome
  let title = `${s.title} (cópia)`;
  for (let n = 2; songs.value.some((x) => x.title === title); n++) title = `${s.title} (cópia ${n})`;
  const c: Song = {
    ...JSON.parse(JSON.stringify(s)), id: uid(), title,
    ...emptyMeta(), versao: 0, baseId: '', baseRev: 0, updatedAt: agora(),
  };
  salvarSong(c, { fazendo: 'Duplicando…', feito: `“${c.title}” foi criada` });
  return c;
}

export function duplicarSetlist(sl: Setlist): Setlist {
  const c: Setlist = {
    ...JSON.parse(JSON.stringify(sl)), id: uid(), name: `${sl.name} (cópia)`,
    ...emptyMeta(), updatedAt: agora(),
  };
  nuvem.putSetlist(c, { fazendo: 'Duplicando…', feito: `“${c.name}” foi criado` });
  return c;
}
