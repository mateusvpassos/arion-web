<script setup lang="ts">
import { voltar, atual, HUB } from '../nav';
import { rede } from '../avisos';
// no computador a coluna ao lado já leva p/ qualquer tela do menu
const raiz = HUB.has(atual().nome);
defineProps<{ titulo: string; sub?: string; semVoltar?: boolean }>();
</script>

<template>
  <header class="bar no-print">
    <button v-if="!semVoltar" class="icon-btn" :class="{ 'so-cel': raiz }" title="Voltar" aria-label="Voltar" @click="voltar"><span aria-hidden="true" class="ms">arrow_back</span></button>
    <slot name="logo" />
    <div class="t">
      <div class="titulo">{{ titulo }}</div>
      <div v-if="sub || $slots.sub" class="sub"><slot name="sub">{{ sub }}</slot></div>
    </div>
    <div v-if="rede.fora" class="fora" role="status" title="Sem internet: as mudanças ficam neste navegador e vão para a nuvem quando a conexão voltar">
      <span aria-hidden="true" class="ms">cloud_off</span><span class="fora-txt">Sem internet</span></div>
    <div class="acoes"><slot /></div>
  </header>
</template>

<style scoped>
.bar {
  position: sticky; top: 0; z-index: 10; margin-bottom: 12px;
  background: color-mix(in srgb, var(--panel) 88%, transparent); backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border);
  display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 12px; min-height: 56px;
}
.t { flex: 1; min-width: 0; }
@media (min-width: 900px) {
  .bar { min-height: 64px; padding: 8px 20px; }
  .bar .titulo { font-size: 21px; letter-spacing: -.5px; }
}
.titulo { font-size: 17.5px; font-weight: 650; letter-spacing: -0.3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { font-size: 12px; color: var(--muted); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.acoes { display: flex; align-items: center; gap: 2px; }
.fora { display: flex; align-items: center; gap: 6px; flex: none; font-size: 12.5px; font-weight: 600; color: var(--warn); }
.fora .ms { font-size: 19px; }
@media (max-width: 600px) { .fora-txt { display: none; } }
</style>
