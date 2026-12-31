<script setup lang="ts">
// Biblioteca: músicas e repertórios, como a tela inicial do app.
import { ref, computed, watch } from 'vue';
import AppBar from '../components/AppBar.vue';
import Prompt from '../components/Prompt.vue';
import { abrir, irPara, prefs } from '../nav';
import * as be from '../backend';
import {
  cloud, ativa, eu, nomeDe, disponivel, entrar, nomeDoGrupo,
} from '../cloud';
import Botao from '../components/Botao.vue';
import Carregando from '../components/Carregando.vue';
import AcessoPendente from '../components/AcessoPendente.vue';
import {
  acervo, obras, obraDe, rotulo, nomeDe as nomeA, copiaDaObra, puxar, religar, podeEditarA,
} from '../acervo';
import { searchSongs, fold, APK } from '../core';
import { usoMusicas, quando } from '../liturgia';
import type { Song, Setlist } from '../types';
import { emulador } from '../firebase';
import { tonsDoRep } from '../tons';
import Tom from '../components/Tom.vue';
import FitaTons from '../components/FitaTons.vue';
import Demonstracao from '../components/Demonstracao.vue';
// música nova só entra na lista ao salvar (o editor pega daqui)
import { rascunho } from '../rascunho';

const busca = ref('');
const menu = ref<string | null>(null);
const novoRep = ref(false);
const dataNovo = ref(isoDia(new Date()));
const apagar = ref<{ id: string; nome: string } | null>(null);

function isoDia(d: Date) {
  const two = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const uso = computed(() => usoMusicas(be.setlists.value));

// ---- aba Músicas = acervo geral (uma linha por obra; a versão principal) ----
// se a leitura tinha sido negada, tenta de novo quando o login chega
watch(() => cloud.user, (u) => { if (u && (acervo.erro || !acervo.carregou)) religar(); }, { immediate: true });
const principais = computed(() => Object.values(obras.value).map((l) => l[0]));
const hits = computed(() => {
  const l = searchSongs(principais.value, busca.value);
  if (!busca.value.trim()) l.sort((a, b) => fold(a.song.title).localeCompare(fold(b.song.title)));
  return l;
});
/** Toca a MINHA cópia (tom, anotações, repertórios); sem cópia, a do acervo. */
function tocar(v: Song) {
  const c = copiaDaObra(obraDe(v));
  abrir({ nome: 'musica', id: c?.id ?? v.id });
}
const reps = computed(() => {
  const q = fold(busca.value.trim());
  return be.setlists.value
    .filter((s) => !q || fold(s.name).includes(q))
    .sort((a, b) => {
      if (a.date && b.date) return b.date.localeCompare(a.date);
      if (a.date) return -1;
      if (b.date) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
});

function meta(v: Song): string {
  const n = obras.value[obraDe(v)]?.length ?? 1;
  return [
    v.artist,
    v.dono && v.dono !== eu.value ? `de ${nomeA(v.dono)}` : '',
    n > 1 ? `${n} versões` : '',
  ].filter(Boolean).join('  •  ');
}
function tocada(v: Song): string {
  const c = copiaDaObra(obraDe(v));
  const u = c ? uso.value[c.id] : undefined;
  return u ? `tocada ${quando(u.ultima)} (${u.vezes}x)` : '';
}
/** O que no computador tem coluna própria e no celular vai na mesma linha. */
const extra = (v: Song) => [v.tags.slice(0, 3).join(', '), tocada(v)].filter(Boolean).join('  •  ');

// ---- repertórios: o de hoje (ou o próximo) em destaque ----
const proximo = computed(() => {
  if (busca.value.trim()) return undefined;
  const hoje = isoDia(new Date());
  return reps.value.filter((s) => s.date && s.date.slice(0, 10) >= hoje)
    .reduce<Setlist | undefined>((a, b) => (!a || b.date! < a.date! ? b : a), undefined);
});
const demais = computed(() => reps.value.filter((s) => s !== proximo.value));
const primeira = computed(() => proximo.value?.songIds.find((id) => be.songById(id)));
const dataDe = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);
const mesDe = (iso: string) => dataDe(iso).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
function diaDe(iso: string): string {
  const d = dataDe(iso), dias = Math.round((d.getTime() - dataDe(isoDia(new Date())).getTime()) / 864e5);
  if (dias === 0) return 'Hoje';
  if (dias === 1) return 'Amanhã';
  const t = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return t[0].toUpperCase() + t.slice(1);
}
const novo = computed(() => (prefs.aba === 'songs' ? 'Nova música' : 'Novo repertório'));
const criar = () => (prefs.aba === 'songs' ? novaMusica() : (novoRep.value = true));

function novaMusica() {
  const d = be.rascunhoSong();
  abrir({ nome: 'editar', id: d.id, nova: true });
  rascunho.value = d;
}

function criarRep(nome: string) {
  novoRep.value = false;
  if (!nome) return;
  const sl = be.novoSetlist(nome, dataNovo.value ? `${dataNovo.value}T00:00:00.000` : null);
  abrir({ nome: 'repertorio', id: sl.id });
}

function confirmaApagar() {
  be.excluirSetlist(apagar.value!.id);
  apagar.value = null;
}

const fecharMenu = () => (menu.value = null);
// lista vazia já tem o botão de criar no meio da tela (o flutuante cobria o texto)
const vazia = computed(() => !busca.value && (prefs.aba === 'songs' ? acervo.carregou && !hits.value.length : cloud.carregouSets && !reps.value.length));
</script>

<template>
  <div @click="fecharMenu">
    <AppBar :titulo="!be.pronto.value ? 'Arion' : prefs.aba === 'songs' ? 'Acervo' : 'Repertórios'" sem-voltar>
      <template #logo><img src="/icon.png" class="logo" :class="{ 'so-cel': be.pronto.value }" alt="" /></template>
      <!-- grupo em uso; clicar abre a lista de grupos -->
      <template v-if="cloud.grupo" #sub>
        <button class="grupo-em-uso" @click="irPara({ nome: 'grupo' })">{{ nomeDoGrupo(cloud.grupo) }} ▾</button>
      </template>
      <!-- já dentro, a navegação fica em Navegacao.vue -->
      <template v-if="!be.pronto.value">
        <button class="icon-btn" title="Ao vivo" aria-label="Ao vivo" @click="abrir({ nome: 'aovivo' })">
          <span aria-hidden="true" class="ms">cell_tower</span></button>
        <button class="icon-btn" title="Configurações" aria-label="Configurações" @click="abrir({ nome: 'config' })">
          <span aria-hidden="true" class="ms">settings</span></button>
      </template>
    </AppBar>

    <p v-if="cloud.erro" class="error wrap">⚠ {{ cloud.erro }}</p>

    <div v-if="!be.pronto.value && !cloud.user" class="porta">
      <div>
        <h1>Cifras e repertórios para tocar junto</h1>
        <p class="muted">Guarde as cifras do seu grupo, monte a lista do dia e mude o tom de cada música com um toque.</p>
        <div class="acoes-entrar">
          <Botao icone="account_circle" class="tocar" :acao="() => disponivel && (emulador ? abrir({ nome: 'grupo' }) : entrar())">Entrar com Google</Botao>
          <a class="btn tonal baixar-apk" :href="APK">
            <span aria-hidden="true" class="ms">android</span>Baixar o app para Android</a>
        </div>
        <p class="faint aceite">
          Ao entrar você aceita os <a href="termos.html" target="_blank">termos de uso</a> e a
          <a href="privacidade.html" target="_blank">política de privacidade</a>.
        </p>
      </div>
      <Demonstracao />
    </div>
    <div v-else-if="!be.pronto.value" class="wrap"><div class="entrar card">
      <template v-if="cloud.liberado === false">
        <h2 class="section-title"><span aria-hidden="true" class="ms">lock_clock</span>Acesso ainda não liberado</h2>
        <AcessoPendente />
      </template>
      <Carregando v-else>Carregando a sua biblioteca…</Carregando>
    </div></div>

    <template v-else>
      <div class="wrap">
        <div class="ferramentas">
          <label class="busca">
            <span aria-hidden="true" class="ms">search</span>
            <input v-model="busca" type="search" :aria-label="prefs.aba === 'songs' ? 'Buscar no acervo' : 'Buscar repertório'"
              :placeholder="prefs.aba === 'songs' ? 'Nome, artista ou trecho da letra' : 'Buscar repertório'" />
          </label>
          <button v-if="!vazia" class="btn so-pc" @click="criar"><span aria-hidden="true" class="ms">add</span>{{ novo }}</button>
        </div>

        <template v-if="prefs.aba === 'songs'">
          <p v-if="acervo.erro" class="error">{{ acervo.erro }}
            <button class="btn text" @click="religar">Tentar de novo</button></p>
          <ul class="list">
            <li v-for="h in hits" :key="h.song.id" v-clicavel class="row" @click="tocar(h.song)">
              <Tom :tom="h.song.key" />
              <div class="grow">
                <div class="title">{{ h.song.title }}</div>
                <div v-if="h.snippet" class="sub trecho">“{{ h.snippet }}”</div>
                <div v-if="meta(h.song)" class="sub">{{ meta(h.song) }}<span
                  v-if="extra(h.song)" class="so-cel">{{ '  •  ' + extra(h.song) }}</span></div>
                <div v-else-if="extra(h.song)" class="sub so-cel">{{ extra(h.song) }}</div>
              </div>
              <div class="col tags"><span v-for="t in h.song.tags.slice(0, 3)" :key="t" class="tag">{{ t }}</span></div>
              <div class="col">{{ tocada(h.song) }}</div>
              <span v-if="copiaDaObra(obraDe(h.song))" class="ms tem" role="img" aria-label="Está nas suas músicas" title="Está nas suas músicas">check</span>
              <div class="menu-wrap" @click.stop>
                <button class="icon-btn" title="Mais opções" aria-label="Mais opções" @click="menu = menu === h.song.id ? null : h.song.id">
                  <span aria-hidden="true" class="ms">more_vert</span>
                </button>
                <div v-if="menu === h.song.id" class="menu">
                  <button v-if="!copiaDaObra(obraDe(h.song))" @click="puxar(h.song); fecharMenu()">
                    <span aria-hidden="true" class="ms">library_add</span>Adicionar às minhas músicas</button>
                  <button @click="abrir({ nome: 'obra', obra: obraDe(h.song) }); fecharMenu()">
                    <span aria-hidden="true" class="ms">layers</span>{{ (obras[obraDe(h.song)]?.length ?? 1) > 1 ? 'Ver versões' : 'Versões e detalhes' }}</button>
                  <button @click="abrir({ nome: 'editar', id: h.song.id, acervo: true }); fecharMenu()">
                    <span aria-hidden="true" class="ms">{{ podeEditarA(h.song) ? 'edit' : 'rate_review' }}</span>
                    {{ podeEditarA(h.song) ? `Editar (${rotulo(h.song)})` : 'Sugerir mudança' }}</button>
                </div>
              </div>
            </li>
            <li v-if="!acervo.carregou && !acervo.erro"><Carregando>Carregando o acervo…</Carregando></li>
            <li v-else-if="acervo.carregou && busca && !hits.length" class="empty">Nada encontrado</li>
            <li v-else-if="acervo.carregou && !hits.length" class="vazio">
              <span aria-hidden="true" class="ms">library_music</span>
              <div class="title">O acervo ainda está vazio</div>
              <p class="faint">Cole uma cifra (do Cifra Club, por exemplo) ou digite a sua. Ela fica nas suas músicas
                e no acervo, para o seu grupo tocar junto.</p>
              <button class="btn" @click="novaMusica"><span aria-hidden="true" class="ms">add</span>Criar a primeira música</button>
            </li>
          </ul>
        </template>

        <template v-else>
        <!-- o próximo a tocar fica pronto em cima -->
        <section v-if="proximo" class="proximo">
          <div class="quando">{{ diaDe(proximo.date!) }}</div>
          <h2>{{ proximo.name }}</h2>
          <FitaTons :tons="tonsDoRep(proximo)" />
          <div class="prox-acoes">
            <button class="btn tocar" :disabled="!primeira" @click="abrir({ nome: 'musica', id: primeira!, setlistId: proximo.id })">
              <span aria-hidden="true" class="ms fill">play_arrow</span>Tocar</button>
            <button class="btn tonal ver" @click="abrir({ nome: 'repertorio', id: proximo.id })">
              Ver as {{ proximo.songIds.length }} músicas</button>
          </div>
        </section>
        <ul class="list">
          <li v-for="sl in demais" :key="sl.id" v-clicavel class="row" @click="abrir({ nome: 'repertorio', id: sl.id })">
            <div class="dia" :class="{ sem: !sl.date }">
              <template v-if="sl.date"><b>{{ Number(sl.date.slice(8, 10)) }}</b>{{ mesDe(sl.date) }}</template>
              <span v-else aria-hidden="true" class="ms">queue_music</span>
            </div>
            <div class="grow">
              <div class="title">{{ sl.name }}</div>
              <div class="sub">
                {{ [sl.songIds.length === 1 ? '1 música' : `${sl.songIds.length} músicas`,
                    ativa && sl.dono && sl.dono !== eu ? `de ${nomeDe(sl.dono)}` : ''].filter(Boolean).join('  •  ') }}
              </div>
            </div>
            <div class="col fita-col"><FitaTons :tons="tonsDoRep(sl).slice(0, 9)" /></div>
            <div class="menu-wrap" @click.stop>
              <button class="icon-btn" title="Mais opções" aria-label="Mais opções" @click="menu = menu === sl.id ? null : sl.id">
                <span aria-hidden="true" class="ms">more_vert</span>
              </button>
              <div v-if="menu === sl.id" class="menu">
                <button @click="be.duplicarSetlist(sl as Setlist); fecharMenu()">Duplicar</button>
                <button v-if="be.souDono(sl.dono)"
                  @click="apagar = { id: sl.id, nome: sl.name }; fecharMenu()">Excluir</button>
              </div>
            </div>
          </li>
          <li v-if="!cloud.carregouSets"><Carregando>Carregando os repertórios…</Carregando></li>
          <li v-else-if="busca && !reps.length" class="empty">Nada encontrado</li>
          <li v-else-if="!reps.length" class="vazio">
            <span aria-hidden="true" class="ms">queue_music</span>
            <div class="title">Nenhum repertório ainda</div>
            <p class="faint">Monte a lista de um culto, show ou ensaio: as músicas na ordem, cada uma no tom do dia.</p>
            <button class="btn" @click.stop="novoRep = true"><span aria-hidden="true" class="ms">add</span>Criar repertório</button>
          </li>
        </ul>
        </template>
      </div>

      <button v-if="!vazia" class="fab so-cel no-print" @click="criar"><span aria-hidden="true" class="ms">add</span>{{ prefs.aba === 'songs' ? 'Música' : 'Repertório' }}</button>
    </template>

    <Prompt v-if="novoRep" titulo="Novo repertório" dica="Nome" ok="Criar"
      @fechar="novoRep = false" @ok="criarRep">
      <label class="data">
        <span aria-hidden="true" class="ms">event</span>
        <input v-model="dataNovo" type="date" />
        <span class="muted">Data do evento</span>
      </label>
    </Prompt>
    <Prompt v-if="apagar" titulo="Excluir?" :texto="`O repertório “${apagar.nome}” vai sair para todos.`" sem-campo ok="Excluir"
      @fechar="apagar = null" @ok="confirmaApagar" />
  </div>
</template>

<style scoped>
.grupo-em-uso {
  all: unset; cursor: pointer; font: inherit; color: inherit;
  display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.grupo-em-uso:hover { color: var(--text); }
.grupo-em-uso:focus-visible { box-shadow: 0 0 0 3px var(--accent-ring); border-radius: 4px; }
@media (min-width: 900px) { .grupo-em-uso { display: none; } }
.logo { width: 30px; height: 30px; margin: 0 2px; }
.wrap { max-width: 1040px; margin: 0 auto; padding: 0 12px 110px; }

.porta {
  max-width: 1000px; margin: 0 auto; padding: 32px 20px 48px; display: grid; gap: 32px;
}
.porta h1 { font-size: 32px; line-height: 1.12; font-weight: 700; letter-spacing: -1px; margin: 0 0 12px; text-wrap: balance; }
.porta p { font-size: 15.5px; line-height: 1.5; margin: 0; max-width: 46ch; }
.porta .aceite { font-size: 13px; }
@media (min-width: 800px) {
  .porta { grid-template-columns: 1fr minmax(0, 380px); align-items: center; gap: 64px; padding-top: 12vh; }
  .porta h1 { font-size: 44px; letter-spacing: -1.6px; }
}
.acoes-entrar { display: flex; gap: 10px; flex-wrap: wrap; margin: 24px 0 16px; }
.baixar-apk { height: 44px; text-decoration: none; }
.entrar { margin-top: 24px; }

.vazio { text-align: center; padding: 32px 16px; list-style: none; }
.vazio > .ms { font-size: 40px; color: var(--accent); }
.vazio .title { font-weight: 650; margin: 8px 0 4px; }
.vazio p { max-width: 420px; margin: 0 auto 14px; font-size: 14px; line-height: 1.45; }
.trecho { color: var(--accent-text) !important; font-style: italic; }
.tem { color: var(--dim); font-size: 19px; }

.proximo { background: var(--panel-2); border: 1px solid var(--border-2); border-radius: 16px; padding: 18px; margin: 4px 0 18px; }
.quando { color: var(--accent-text); font-weight: 600; font-size: 14px; }
.proximo h2 { font-size: 24px; font-weight: 700; letter-spacing: -.6px; line-height: 1.2; margin: 2px 0 14px; overflow-wrap: anywhere; }
.prox-acoes { display: flex; gap: 10px; margin-top: 16px; }
.ver { height: 44px; }
.dia { width: 40px; flex: none; text-align: center; font-size: 12px; line-height: 1.15; color: var(--muted); }
.dia b { display: block; font-size: 19px; font-weight: 650; letter-spacing: -.5px; color: var(--text); }
.row .fita-col { width: 300px; }
.fita-col :deep(.fita) { justify-content: flex-end; }
.fita-col :deep(.tom) { max-width: 34px; font-size: 11.5px; }

.data { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
.data .ms { color: var(--muted); }
</style>
