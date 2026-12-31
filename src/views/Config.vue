<script setup lang="ts">
// Configurações deste navegador, como no app: tema, cor, letra, rolagem,
// pedal e backup (JSON no mesmo formato do app).
import { ref, onBeforeUnmount } from 'vue';
import { avisar, avisarErro, emLote } from '../avisos';
import AppBar from '../components/AppBar.vue';
import { prefs, abrir } from '../nav';
import { CORES, hexDe } from '../tema';
import * as be from '../backend';
import Prompt from '../components/Prompt.vue';
import { cloud, ativa, pedirExclusao } from '../cloud';
import { songToRaw, setlistToRaw, songFromRaw, setlistFromRaw } from '../types';
import type { RawData } from '../types';
import { APK, APK_32 } from '../core';
import { acervo, acharRepetidas, apagarRepetidas, type Repetida } from '../acervo';

const NOMES: Record<string, string> = {
  PageDown: 'Page Down', PageUp: 'Page Up', ArrowDown: 'Seta ↓', ArrowUp: 'Seta ↑',
  ArrowRight: 'Seta →', ArrowLeft: 'Seta ←', Space: 'Espaço', Enter: 'Enter', Backspace: 'Apagar',
  AudioVolumeUp: 'Volume +', AudioVolumeDown: 'Volume −', MediaPlayPause: 'Play/Pause',
  MediaTrackNext: 'Próxima faixa', MediaTrackPrevious: 'Faixa anterior',
};
const PADRAO = { next: ['PageDown', 'ArrowDown', 'ArrowRight', 'Space'], prev: ['PageUp', 'ArrowUp', 'ArrowLeft'] };
const nomeTecla = (c: string) => NOMES[c] ?? c.replace(/^Key|^Digit/, '');
const teclas = (a: 'next' | 'prev') => (prefs.pedal[a].length ? prefs.pedal[a] : PADRAO[a]).map(nomeTecla).join(', ');

// gravar tecla do pedal: a próxima tecla apertada vira a da ação
const gravando = ref<'next' | 'prev' | null>(null);
function grava(e: KeyboardEvent) {
  if (!gravando.value) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code !== 'Escape') {
    const a = gravando.value;
    const l = prefs.pedal[a].length ? [...prefs.pedal[a]] : [];
    if (!l.includes(e.code)) l.push(e.code);
    prefs.pedal = { ...prefs.pedal, [a]: l };
  }
  gravando.value = null;
}
window.addEventListener('keydown', grava, true);
onBeforeUnmount(() => window.removeEventListener('keydown', grava, true));

// ---------- privacidade ----------
const base = import.meta.env.BASE_URL;
const excluindo = ref(false);
const excluiu = ref(false);
async function excluir() {
  excluindo.value = false;
  excluiu.value = await pedirExclusao();
}

// ---------- backup ----------
function exportar() {
  const dados: RawData = { songs: be.songs.value.map(songToRaw), setlists: be.setlists.value.map(setlistToRaw) };
  const blob = new Blob([JSON.stringify(dados, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `arion-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  avisar(`Backup baixado: ${be.songs.value.length} música(s) e ${be.setlists.value.length} repertório(s)`);
}
const arquivo = ref<HTMLInputElement | null>(null);
async function importar(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  (e.target as HTMLInputElement).value = '';
  let j: RawData;
  try { j = JSON.parse(await f.text()) as RawData; }
  catch { avisarErro('Esse arquivo não é um backup do Arion (JSON inválido).'); return; }
  let songs, sets;
  try {
    // mescla: o que já existe só é trocado se o do arquivo for mais novo
    songs = (j.songs ?? []).map(songFromRaw).filter((s) => {
      const ja = be.songById(s.id);
      return !ja || (ja.updatedAt < s.updatedAt && be.podeEditarSong(ja));
    });
    sets = (j.setlists ?? []).map(setlistFromRaw).filter((sl) => {
      const ja = be.setlistById(sl.id);
      return !ja || (ja.updatedAt < sl.updatedAt && be.podeEditarSetlist(ja));
    });
  } catch { avisarErro('Esse arquivo não é um backup do Arion.'); return; }
  if (!songs.length && !sets.length) { avisar('Nada novo para importar: já está tudo aqui'); return; }
  const n = `${songs.length} música(s) e ${sets.length} repertório(s)`;
  emLote({ fazendo: `Importando ${n}…`, feito: `${n} importados` }, () => {
    for (const s of songs) {
      const ja = be.songById(s.id);
      be.salvarSong(ja ? { ...s, dono: ja.dono, donoNome: ja.donoNome, editores: ja.editores } : s);
    }
    for (const sl of sets) be.salvarSetlist(sl);
  });
}

// ---- músicas repetidas no acervo ----
const repetidas = ref<Repetida[] | null>(null);
const vendoRep = ref(false);
const avisoRep = ref('');
async function procurarRepetidas() {
  vendoRep.value = true;
  avisoRep.value = erroRep.value = '';
  try { repetidas.value = await acharRepetidas(); }
  catch (e) { erroRep.value = `Não deu p/ procurar: ${(e as Error).message}`; }
  finally { vendoRep.value = false; }
}
// o servidor pode demorar (sem internet, limite do dia): sem isto o botão
// ficava parado e parecia que nada acontecia
const apagando = ref<{ feitas: number; total: number } | null>(null);
const demorou = ref(false);
const erroRep = ref('');
async function limparRepetidas() {
  const l = repetidas.value!;
  const total = l.reduce((n, r) => n + r.saem.length, 0);
  apagando.value = { feitas: 0, total };
  repetidas.value = null;
  avisoRep.value = erroRep.value = '';
  const t = setTimeout(() => (demorou.value = true), 8000);
  try {
    await apagarRepetidas(l, (n) => (apagando.value = { feitas: n, total }));
    avisoRep.value = `Pronto: ${total} cópia(s) apagada(s).`;
  } catch (e) { erroRep.value = `Não deu p/ apagar: ${(e as Error).message}`; }
  finally { clearTimeout(t); demorou.value = false; apagando.value = null; }
}
</script>

<template>
  <div>
    <AppBar titulo="Configurações" />
    <div class="wrap">
      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">palette</span>Aparência</h3>
        <div class="temas" role="group" aria-label="Tema">
          <button v-for="t in (['dark', 'light'] as const)" :key="t" class="chip" :class="{ on: prefs.tema === t }"
            :aria-pressed="prefs.tema === t" @click="prefs.tema = t">
            <span aria-hidden="true" class="ms">{{ t === 'dark' ? 'dark_mode' : 'light_mode' }}</span>{{ t === 'dark' ? 'Escuro' : 'Claro' }}</button>
        </div>
        <div class="lbl">Cor de destaque</div>
        <div class="cores">
          <button v-for="c in CORES" :key="c" class="cor" :style="{ background: hexDe(c) }"
            :class="{ on: prefs.cor === c }" :title="hexDe(c)" @click="prefs.cor = c">
            <span v-if="prefs.cor === c" class="ms">check</span>
          </button>
        </div>
      </section>

      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">format_size</span>Cifra</h3>
        <div class="lbl">Tamanho da letra: {{ Math.round(prefs.fonte * 100) }}%</div>
        <input v-model.number="prefs.fonte" type="range" min="0.7" max="2.8" step="0.1" />
        <div class="lbl">Velocidade da rolagem automática: {{ Math.round(prefs.velocidade) }}</div>
        <input v-model.number="prefs.velocidade" type="range" min="4" max="200" step="2" />
        <p class="faint dica">Cada música pode ter a sua (◀◀ ▶▶ na tela da música).</p>
      </section>

      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">keyboard</span>Pedal / teclado</h3>
        <p class="faint dica">Pedal Bluetooth de virar página manda teclas. Na tela da música: avança rola p/ baixo
          (no fim, vai p/ a próxima do repertório); volta faz o contrário.</p>
        <div class="lbl">Quanto cada toque rola: {{ Math.round(prefs.passo * 100) }}% da tela</div>
        <input v-model.number="prefs.passo" type="range" min="0.1" max="1" step="0.05" />
        <div v-for="a in (['next', 'prev'] as const)" :key="a" class="linha tecla">
          <div class="grow">
            <div>{{ a === 'next' ? 'Avançar' : 'Voltar' }}</div>
            <div class="faint mini">{{ teclas(a) }}</div>
          </div>
          <button class="btn tonal" @click="gravando = a">{{ gravando === a ? 'Aperte a tecla…' : 'Gravar' }}</button>
        </div>
        <button v-if="prefs.pedal.next.length || prefs.pedal.prev.length" class="btn text"
          @click="prefs.pedal = { next: [], prev: [] }">Restaurar padrão</button>
      </section>

      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">cell_tower</span>Ao vivo</h3>
        <label class="lbl">Nome deste navegador na sessão</label>
        <input v-model="prefs.aparelho" placeholder="Ex.: Notebook do teclado" class="full" />
        <button class="btn text" @click="abrir({ nome: 'aovivo' })">Abrir sessão ao vivo</button>
      </section>

      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">backup</span>Backup</h3>
        <div class="linha">
          <button class="btn tonal" :disabled="!be.songs.value.length" @click="exportar">
            <span aria-hidden="true" class="ms">download</span>Exportar (JSON)</button>
          <button class="btn tonal" :disabled="!ativa" @click="arquivo?.click()">
            <span aria-hidden="true" class="ms">upload</span>Importar (JSON)</button>
          <input ref="arquivo" type="file" accept=".json,application/json" hidden @change="importar" />
        </div>
        <p class="faint dica">Mesmo formato do backup do app. Importar mescla em
          {{ cloud.grupo?.nome ?? 'sua biblioteca' }} (não apaga nada).</p>
        <button class="btn text" @click="abrir({ nome: 'atividade' })">Ver histórico</button>
      </section>

      <section v-if="ativa" class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">content_copy</span>Músicas repetidas</h3>
        <p class="faint">Procura no acervo músicas suas que são idênticas. Uma de cada sempre fica.</p>
        <ul v-if="repetidas?.length">
          <li v-for="r in repetidas" :key="r.fica.id"><b>{{ r.fica.title }}</b>
            {{ r.fica.artist }}: {{ r.saem.length }} cópia(s) a apagar, 1 fica</li>
        </ul>
        <p v-else-if="repetidas">Nenhuma repetida.</p>
        <div v-if="apagando" role="status">
          <p>Apagando… {{ apagando.feitas }} de {{ apagando.total }}</p>
          <progress :value="apagando.feitas || undefined" :max="apagando.total" style="width: 100%"></progress>
          <p v-if="demorou">As cópias já saíram da lista neste navegador, mas o servidor ainda não confirmou.
            Deixe esta aba aberta e confira a internet.</p>
        </div>
        <p v-if="avisoRep" class="ok" role="status">✓ {{ avisoRep }}</p>
        <p v-if="erroRep" class="error" role="alert">⚠ {{ erroRep }}</p>
        <button v-if="repetidas?.length" class="btn danger" @click="limparRepetidas">Apagar as cópias</button>
        <button v-else-if="!apagando" class="btn tonal" :disabled="vendoRep || !acervo.carregou" @click="procurarRepetidas">
          {{ vendoRep ? 'Procurando…' : 'Procurar repetidas' }}</button>
      </section>
      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">android</span>App para Android</h3>
        <p class="faint dica">Baixe e abra o arquivo no celular ou tablet. Na primeira vez o Android pede p/ permitir
          instalar "desta fonte"; o Play Protect pode avisar que não conhece o app — é só tocar em "Instalar mesmo
          assim". Versão nova instala por cima, sem perder nada.</p>
        <div class="linha">
          <a class="btn" :href="APK"><span aria-hidden="true" class="ms">download</span>Baixar o app</a>
          <a class="btn text" :href="APK_32">Celular antigo (se o outro der "app não instalado")</a>
        </div>
      </section>

      <section class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">privacy_tip</span>Privacidade</h3>
        <div class="linha">
          <a class="btn tonal" :href="`${base}privacidade.html`" target="_blank">
            <span aria-hidden="true" class="ms">open_in_new</span>Política de privacidade</a>
          <a class="btn tonal" :href="`${base}termos.html`" target="_blank">
            <span aria-hidden="true" class="ms">open_in_new</span>Termos de uso</a>
        </div>
        <template v-if="cloud.user">
          <p class="faint dica">Conta: {{ cloud.user.email }}</p>
          <button class="btn danger" @click="excluindo = true">
            <span aria-hidden="true" class="ms">person_remove</span>Excluir minha conta</button>
        </template>
        <p v-if="excluiu" class="ok">Pedido de exclusão enviado. A conta e os dados somem em até 30 dias.</p>
      </section>
      <Prompt v-if="excluindo" titulo="Excluir minha conta?" sem-campo ok="Excluir"
        texto="Apaga da nuvem a sua conta, as músicas e repertórios que são seus (inclusive nos grupos e no acervo geral), as suas sugestões e o seu nome. Os grupos que são seus passam para outra pessoa do grupo. A exclusão é feita em até 30 dias e não dá para desfazer."
        @fechar="excluindo = false" @ok="excluir" />

      <p class="faint fim">Arion</p>
    </div>
  </div>
</template>

<style scoped>
.wrap { max-width: 720px; margin: 0 auto; padding: 0 16px 40px; display: flex; flex-direction: column; gap: 12px; }
.linha { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.grow { flex: 1; }
.lbl { font-size: 14px; margin: 12px 0 6px; display: block; }
.mini { font-size: 12px; }
.dica { font-size: 13px; margin: 4px 0; }
.cores { display: flex; flex-wrap: wrap; gap: 10px; }
.cor {
  width: 40px; height: 40px; border-radius: 50%; border: 0;
  display: grid; place-items: center; color: #fff;
}
.cor.on { box-shadow: 0 0 0 3px var(--panel-2), 0 0 0 5px var(--text); }
input[type='range'] { width: 100%; padding: 0; accent-color: var(--accent); background: transparent; }
.temas { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.temas .chip { height: 44px; justify-content: center; font-size: 14px; }
.tecla { margin-top: 10px; }
.full { width: 100%; margin-bottom: 6px; }
.ok { color: var(--ok); }
a.btn { text-decoration: none; }
.fim { text-align: center; margin-top: 8px; }
</style>
