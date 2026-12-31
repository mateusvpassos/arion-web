<script setup lang="ts">
import { ref, computed } from 'vue';
import { executar } from '../avisos';
import AppBar from '../components/AppBar.vue';
import Prompt from '../components/Prompt.vue';
import Tom from '../components/Tom.vue';
import FitaTons from '../components/FitaTons.vue';
import { tonsDoRep } from '../tons';
import Permissoes from '../components/Permissoes.vue';
import { abrir } from '../nav';
import * as be from '../backend';
import { ativa, nomeDe, setEditoresSetlist } from '../cloud';
import { fmtData, searchSongs, transposeSong } from '../core';
import { wordRepertorio, imagemRepertorio } from '../exportar';
import { obras, copiaDaObra, puxar } from '../acervo';
import { usoMusicas, quando } from '../liturgia';
import type { Msg } from '../avisos';
import type { Setlist, Song } from '../types';

const props = defineProps<{ id: string }>();
const sl = computed(() => be.setlistById(props.id));
const musicas = computed(() =>
  (sl.value?.songIds ?? []).map((id) => be.songById(id)).filter((s): s is Song => !!s));
const pode = computed(() => !!sl.value && be.podeEditarSetlist(sl.value));

function salvar(mud: Partial<Setlist>, msg: Msg = null) {
  if (!sl.value || !pode.value) return;
  be.salvarSetlist({ ...sl.value, ...mud }, msg);
}

const renomeando = ref(false);
function renomear(nome: string) {
  renomeando.value = false;
  if (nome && nome !== sl.value?.name) salvar({ name: nome }, { fazendo: 'Salvando…', feito: 'Nome do repertório salvo' });
}
const organizando = ref(false);
const tons = computed(() => (sl.value ? tonsDoRep(sl.value) : []));
const dataIso = computed({
  get: () => (sl.value?.date ?? '').slice(0, 10),
  set: (v: string) => salvar({ date: v ? `${v}T00:00:00.000` : null }, { fazendo: 'Salvando…', feito: 'Data salva' }),
});

function mover(i: number, d: number) {
  const ids = musicas.value.map((s) => s.id);
  const j = i + d;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  salvar({ songIds: [...ids, ...sl.value!.songIds.filter((x) => !ids.includes(x))] });
}
// arrastar p/ reordenar
const arrastando = ref(-1);
function soltar(j: number) {
  const i = arrastando.value;
  arrastando.value = -1;
  if (i < 0 || i === j) return;
  const ids = musicas.value.map((s) => s.id);
  ids.splice(j, 0, ids.splice(i, 1)[0]);
  salvar({ songIds: [...ids, ...sl.value!.songIds.filter((x) => !ids.includes(x))] });
}

function tirar(id: string, avisa = true) {
  const lista = props.id, pos = sl.value!.songIds.indexOf(id), tom = sl.value!.transpose[id];
  const nome = be.songById(id)?.title ?? 'Música';
  const t = { ...sl.value!.transpose }; delete t[id];
  salvar({ songIds: sl.value!.songIds.filter((x) => x !== id), transpose: t }, avisa ? {
    fazendo: 'Tirando…', feito: `“${nome}” saiu do repertório`,
    desfazer: () => be.voltarNaLista(lista, id, pos, tom, { fazendo: 'Pondo de volta…', feito: `“${nome}” voltou para o repertório` }),
  } : null);
}

// ---- adicionar músicas: filtro por tag; primeiro as que faz mais tempo que não toca ----
const add = ref(false);
const busca = ref('');
const filtroTag = ref<string | null>(null);
const dataRep = computed(() => (sl.value?.date ? new Date(sl.value.date) : new Date()));
const uso = computed(() => usoMusicas(be.setlists.value, dataRep.value, props.id));
// minhas músicas + as do acervo que ainda não tenho (entram nas minhas ao marcar)
const doAcervo = computed(() => Object.entries(obras.value)
  .filter(([k]) => !copiaDaObra(k))
  .map(([, vs]) => vs[0]));
const daBiblioteca = (s: Song) => !!be.songById(s.id);
const todas = computed(() => [...be.songs.value, ...doAcervo.value]);
const tags = computed(() => [...new Set(todas.value.flatMap((s) => s.tags))].sort());
const achadas = computed(() => {
  let l = searchSongs(todas.value, busca.value);
  if (filtroTag.value) l = l.filter((h) => h.song.tags.includes(filtroTag.value!));
  if (!busca.value.trim()) {
    const q = (s: Song) => uso.value[s.id]?.ultima ?? 0;
    l.sort((a, b) => q(a.song) - q(b.song));
  }
  return l;
});
function marcar(s: Song) {
  if (!daBiblioteca(s)) s = puxar(s);
  const r = sl.value!;
  if (r.songIds.includes(s.id)) { tirar(s.id, false); return; } // aqui a própria caixinha desfaz
  salvar({ songIds: [...r.songIds, s.id] });
}

// ---- exportar ----
// no tom do repertório, como no app
const cifras = () => musicas.value.map((s) => transposeSong(s, sl.value!.transpose[s.id] ?? 0));
const exportar = ref(false);
function exporta(tipo: 'docx' | 'img' | 'txt') {
  exportar.value = false;
  const nome = sl.value!.name;
  if (tipo === 'docx') executar({ fazendo: 'Gerando o Word…', feito: 'Word baixado' }, () => wordRepertorio(nome, cifras()));
  if (tipo === 'img') executar({ fazendo: 'Gerando a imagem…', feito: 'Imagem baixada' }, () => imagemRepertorio(nome, cifras().map((s) => s.title)));
  if (tipo === 'txt') executar({ fazendo: 'Gerando as letras…', feito: 'Letras baixadas' }, baixarLetras);
}
function baixarLetras() {
  const r = sl.value!;
  const txt = [`${r.name}${r.date ? ' — ' + fmtData(r.date) : ''}`, ''];
  musicas.value.forEach((s, i) => {
    txt.push(`${i + 1}. ${s.title}`, '');
    for (const sec of s.sections) for (const l of sec.lines) if (l.lyric.trim()) txt.push(l.lyric.trim());
    txt.push('', '');
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt.join('\n')], { type: 'text/plain;charset=utf-8' }));
  a.download = `${r.name} - letras.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const perm = ref(false);
</script>

<template>
  <div v-if="!sl" class="empty">Repertório não encontrado</div>
  <div v-else @click="exportar = false">
    <AppBar :titulo="sl.name" :sub="[fmtData(sl.date), musicas.length === 1 ? '1 música' : `${musicas.length} músicas`].filter(Boolean).join('  •  ')">
      <button v-if="pode" class="icon-btn" title="Renomear" aria-label="Renomear" @click="renomeando = true">
        <span aria-hidden="true" class="ms">edit</span></button>
      <button v-if="ativa" class="icon-btn" title="Dono e quem pode editar" aria-label="Dono e quem pode editar" @click="perm = true">
        <span aria-hidden="true" class="ms">manage_accounts</span>
      </button>
    </AppBar>

    <div class="wrap">
      <div v-if="!pode" class="banner">
        Repertório de {{ nomeDe(sl.dono) }} (só leitura). Para montar o seu, use Duplicar na lista de repertórios.
      </div>
      <FitaTons :tons="tons" />
      <div class="topo">
        <button class="btn tocar" :disabled="!musicas.length"
          @click="abrir({ nome: 'musica', id: musicas[0].id, setlistId: sl.id })">
          <span aria-hidden="true" class="ms fill">play_arrow</span>Tocar</button>
        <div class="menu-wrap">
          <button class="btn tonal alto" :disabled="!musicas.length" :aria-expanded="exportar" @click.stop="exportar = !exportar">
            <span aria-hidden="true" class="ms">ios_share</span>Exportar</button>
          <div v-if="exportar" class="menu" @click.stop>
            <button @click="exportar = false; abrir({ nome: 'imprimir', setlistId: sl.id })"><span aria-hidden="true" class="ms">print</span>PDF (todas as cifras)</button>
            <button @click="exporta('docx')"><span aria-hidden="true" class="ms">description</span>Word (.docx)</button>
            <button @click="exporta('img')"><span aria-hidden="true" class="ms">image</span>Imagem da lista</button>
            <button @click="exporta('txt')"><span aria-hidden="true" class="ms">lyrics</span>Letras (TXT) — cantores</button>
          </div>
        </div>
        <template v-if="pode">
          <input v-model="dataIso" type="date" class="data" aria-label="Data do repertório" title="Data do repertório" />
          <button class="btn so-pc alto add-pc" @click="add = true"><span aria-hidden="true" class="ms">add</span>Adicionar músicas</button>
          <!-- celular: subir/descer/tirar só aparecem ao organizar, senão o nome não cabe -->
          <button v-if="musicas.length" class="btn text so-cel" :aria-pressed="organizando" @click="organizando = !organizando">
            {{ organizando ? 'Pronto' : 'Organizar' }}</button>
        </template>
      </div>

      <ol class="list" :class="{ organizando }">
        <li v-for="(s, i) in musicas" :key="s.id" v-clicavel class="row" :draggable="pode"
          @dragstart="arrastando = i" @dragover.prevent @drop="soltar(i)"
          @click="abrir({ nome: 'musica', id: s.id, setlistId: sl.id })">
          <span class="num">{{ i + 1 }}</span>
          <div class="grow">
            <div class="title">{{ s.title }}</div>
            <div v-if="s.artist || sl.transpose[s.id]" class="sub">
              {{ [s.artist, sl.transpose[s.id] ? `original ${s.key}` : ''].filter(Boolean).join('  •  ') }}
            </div>
          </div>
          <div v-if="pode" class="mexer">
            <button class="icon-btn" title="Subir" aria-label="Subir" :disabled="!i" @click.stop="mover(i, -1)"><span aria-hidden="true" class="ms">arrow_upward</span></button>
            <button class="icon-btn" title="Descer" aria-label="Descer" :disabled="i === musicas.length - 1" @click.stop="mover(i, 1)"><span aria-hidden="true" class="ms">arrow_downward</span></button>
            <button class="icon-btn" title="Tirar do repertório" aria-label="Tirar do repertório" @click.stop="tirar(s.id)">
              <span aria-hidden="true" class="ms">remove_circle_outline</span>
            </button>
          </div>
          <Tom :tom="tons[i]" />
        </li>
        <li v-if="!musicas.length" class="empty">{{ pode ? 'Nenhuma música ainda. Adicione a primeira para montar a lista.' : 'Este repertório ainda não tem músicas.' }}</li>
      </ol>
    </div>

    <Prompt v-if="renomeando" titulo="Nome do repertório" :valor="sl.name" ok="Salvar"
      @fechar="renomeando = false" @ok="renomear" />
    <button v-if="pode" class="fab so-cel no-print" @click="add = true"><span aria-hidden="true" class="ms">add</span>Músicas</button>

    <!-- adicionar -->
    <div v-if="add" class="scrim" @click.self="add = false">
      <div class="sheet alta">
        <input v-model="busca" placeholder="Buscar por nome ou trecho da letra..." class="full" v-foco />
        <div v-if="tags.length" class="filtros">
          <button v-for="t in tags" :key="t" class="chip" :class="{ on: filtroTag === t }"
            @click="filtroTag = filtroTag === t ? null : t">{{ t }}</button>
        </div>
        <p v-if="!achadas.length" class="empty">
          {{ filtroTag ? `Nenhuma música com a tag “${filtroTag}”.` : 'Nenhuma música encontrada.' }}
        </p>
        <ul class="list">
          <li v-for="h in achadas" :key="h.song.id" v-clicavel class="row add-row" @click="marcar(h.song)">
            <span aria-hidden="true" class="ms" :class="{ fill: sl.songIds.includes(h.song.id) }" style="color: var(--accent)">
              {{ sl.songIds.includes(h.song.id) ? 'check_box' : 'check_box_outline_blank' }}
            </span>
            <div class="grow">
              <div class="title small">{{ h.song.title }}</div>
              <div class="sub">
                {{ [h.song.key,
                    uso[h.song.id] ? `tocada ${quando(uso[h.song.id].ultima, dataRep)} (${uso[h.song.id].vezes}x)` : 'nunca tocada',
                    h.snippet ? `“${h.snippet}”` : ''].filter(Boolean).join('  •  ') }}
              </div>
            </div>
            <span v-if="!daBiblioteca(h.song)" class="ms faint" title="Do acervo geral — entra nas suas músicas ao marcar">public</span>
          </li>
        </ul>
        <div class="actions"><button class="btn" @click="add = false">Pronto</button></div>
      </div>
    </div>

    <Permissoes v-if="perm" :titulo="sl.name" :dono="sl.dono" :editores="sl.editores"
      @fechar="perm = false" @salvar="(l) => setEditoresSetlist(sl!, l)" />
  </div>
</template>

<style scoped>
.wrap { max-width: 1040px; margin: 0 auto; padding: 4px 12px 110px; display: flex; flex-direction: column; gap: 14px; }
.topo { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.alto, .data { height: 44px; }
.menu { left: 0; right: auto; top: 50px; }
.add-pc { margin-left: auto; }
.grow { flex: 1; min-width: 0; }
.num { width: 40px; flex: none; text-align: center; color: var(--muted); font-size: 15px; font-variant-numeric: tabular-nums; }
.mexer { display: flex; }
@media (min-width: 900px) and (hover: hover) {
  .mexer { opacity: 0; transition: opacity .12s; }
  .row:hover .mexer, .row:focus-within .mexer, .row:focus .mexer { opacity: 1; }
}
@media (max-width: 899px) {
  .list:not(.organizando) .mexer, .organizando .row > .tom { display: none; }
}
.title.small { font-size: 15px; }
.alta { max-height: 90vh; }
.full { width: 100%; }
.filtros { display: flex; gap: 6px; overflow-x: auto; padding: 10px 0; }
.add-row { padding: 8px 12px; }
</style>
