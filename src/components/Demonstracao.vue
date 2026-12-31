<script setup lang="ts">
// Tela de entrada: um pedaço de cifra que muda de tom de verdade.
import { computed, ref } from 'vue';
import ChordChart from './ChordChart.vue';
import Tom from './Tom.vue';
import { songFromRaw } from '../types';
import { transposeSong } from '../core';

const c = (...l: [string, number][]) => l.map(([s, i]) => ({ s, i }));
const base = songFromRaw({
  id: 'demo', title: '', key: 'G',
  sections: [{ n: '', l: [
    { l: 'Quando a banda inteira', c: c(['G', 0], ['D/F#', 15]) },
    { l: 'toca no mesmo tom,', c: c(['Em7', 0], ['C9', 14]) },
    { l: 'ninguém fica pra trás', c: c(['Am7', 3], ['D', 13], ['G', 20]) },
  ] }],
});
const tom = ref(0);
const song = computed(() => transposeSong(base, tom.value));
</script>

<template>
  <div class="demo">
    <ChordChart :song="song" :fonte="1.05" />
    <div class="tons">
      <button class="icon-btn" title="Descer o tom" aria-label="Descer o tom" @click="tom--"><span aria-hidden="true" class="ms">remove</span></button>
      <span class="agora" aria-live="polite">Tom <Tom :tom="song.key" /></span>
      <button class="icon-btn" title="Subir o tom" aria-label="Subir o tom" @click="tom++"><span aria-hidden="true" class="ms">add</span></button>
    </div>
  </div>
</template>

<style scoped>
.demo { background: var(--panel-2); border: 1px solid var(--border); border-radius: 14px; padding: 22px 22px 12px; min-width: 0; }
.tons { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 12px; }
.agora { min-width: 76px; text-align: center; color: var(--muted); }
.agora .tom { font-size: 17px; }
</style>
