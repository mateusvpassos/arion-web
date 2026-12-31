<script setup lang="ts">
// Acorde sobre a letra (monoespaçada = alinha pela coluna), como no app.
// "Só letra": fonte comum, refrão em negrito, sem as linhas só de acorde.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Song, SongLine } from '../types';
import { soLetra, isRefrao } from '../core';

const props = defineProps<{ song: Song; fonte?: number; letra?: boolean; quebrar?: boolean }>();
const tam = computed(() => 18 * (props.fonte ?? 1) * (props.letra ? 1.3 : 1));

function chordRow(line: SongLine): string {
  let row = '';
  for (const c of [...line.chords].sort((a, b) => a.idx - b.idx)) {
    if (row.length < c.idx) row = row.padEnd(c.idx);
    else if (row.length > 0) row += ' '; // não deixa um acorde encostar no outro
    row += c.sym;
  }
  return row;
}

// linhas em branco no fim da seção são sobra (a seção seguinte já tem espaço)
function linhas(ls: SongLine[]): SongLine[] {
  let fim = ls.length;
  while (fim > 0 && !ls[fim - 1].chords.length && !ls[fim - 1].lyric.trim()) fim--;
  return ls.slice(0, fim);
}

// ---- "quebrar": linha maior que a tela desce num espaço, levando os acordes
// junto; sem isto o celular cortava a letra e era preciso rolar p/ o lado ----
const caixa = ref<HTMLElement | null>(null);
const regua = ref<HTMLElement | null>(null);
const colunas = ref(0); // 0 = ainda não mediu (não quebra)
function medir() {
  const ch = (regua.value?.getBoundingClientRect().width ?? 0) / 50;
  if (caixa.value && ch) colunas.value = Math.max(12, Math.floor(caixa.value.clientWidth / ch + 0.01));
}
let obs: ResizeObserver | null = null;
onMounted(() => {
  if (!props.quebrar) return;
  obs = new ResizeObserver(medir);
  obs.observe(caixa.value!);
  document.fonts?.ready.then(medir);
});
onBeforeUnmount(() => obs?.disconnect());
watch(tam, medir, { flush: 'post' });

const RECUO = 2; // a continuação entra um pouco, p/ não parecer verso novo
function pedacos(l: SongLine): { ch: string; ly: string }[] {
  let ch = l.chords.length ? chordRow(l) : '', ly = l.lyric;
  const max = props.quebrar ? colunas.value : 0;
  if (!max) return [{ ch, ly }];
  const out: { ch: string; ly: string }[] = [];
  for (;;) {
    const cabe = max - (out.length ? RECUO : 0);
    if (Math.max(ch.trimEnd().length, ly.trimEnd().length) <= cabe) { out.push({ ch, ly }); return out; }
    // o corte não pode cair dentro de um acorde; de preferência, num espaço da letra
    const livre = (i: number) => !ch[i] || ch[i] === ' ' || ch[i - 1] === ' ';
    let i = cabe;
    while (i > 0 && !(livre(i) && (i >= ly.length || ly[i - 1] === ' ' || ly[i] === ' '))) i--;
    if (i < cabe / 3) { i = cabe; while (i > 1 && !livre(i)) i--; if (i <= 1) i = cabe; }
    out.push({ ch: ch.slice(0, i), ly: ly.slice(0, i) });
    ch = ch.slice(i); ly = ly.slice(i);
    // espaço que sobrou no começo da continuação
    while (ly[0] === ' ' && (!ch || ch[0] === ' ')) { ly = ly.slice(1); ch = ch.slice(1); }
  }
}

const secoes = computed(() => (props.letra ? soLetra(props.song) : props.song.sections));
</script>

<template>
  <div ref="caixa" class="chart" :class="{ letra }" :style="{ fontSize: tam + 'px' }">
    <div v-if="quebrar" class="regua" aria-hidden="true"><span ref="regua">{{ '0'.repeat(50) }}</span></div>
    <template v-for="(sec, si) in secoes" :key="si">
      <div v-if="sec.name" class="sec" :class="{ refrao: isRefrao(sec.name) && !letra }">
        {{ sec.name }}
      </div>
      <div v-else-if="letra && si > 0" class="gap"></div>
      <template v-if="letra">
        <div v-for="(l, li) in sec.lines" :key="li" class="lyr" :class="{ forte: isRefrao(sec.name) }">
          {{ l.lyric || ' ' }}
        </div>
      </template>
      <template v-else>
        <div v-for="(l, li) in linhas(sec.lines)" :key="li" class="ln">
          <div v-for="(p, pi) in pedacos(l)" :key="pi" :class="{ cont: pi }">
            <div v-if="p.ch.trim()" class="ch">{{ p.ch }}</div>
            <!-- linha só de acordes não precisa da linha de letra vazia embaixo -->
            <div v-if="p.ly.trim() || !p.ch.trim()" class="ly">{{ p.ly || ' ' }}</div>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.chart { font-family: var(--mono); overflow-x: auto; padding-bottom: 8px; }
.ln { line-height: 1.25; }
/* mesmo tamanho da letra: o acorde é alinhado por colunas (espaços), e fonte
   menor fazia ele escorregar p/ a esquerda ao longo da linha */
.ch { color: var(--chord); font-weight: 700; white-space: pre; line-height: 1.1; }
.ly { white-space: pre; }
.cont { padding-left: 2ch; }
.regua { position: absolute; width: 0; height: 0; overflow: hidden; white-space: pre; }
.sec {
  font-family: 'Geist', system-ui, sans-serif; font-size: .82em; font-weight: 650;
  color: var(--muted); margin: 1.5em 0 .3em; display: table;
}
.sec.refrao {
  color: var(--text); background: color-mix(in srgb, var(--chord) 20%, transparent); padding: 3px 9px; border-radius: 6px;
}
.letra { font-family: 'Geist', system-ui, sans-serif; }
.letra .sec { font-size: .55em; margin-top: .9em; display: block; }
.lyr { line-height: 1.3; white-space: pre-wrap; }
.lyr.forte { font-weight: 700; }
.gap { height: .6em; }
@media print {
  .chart { overflow: visible; }
}
</style>
