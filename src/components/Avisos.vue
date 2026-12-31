<script setup lang="ts">
import { avisos, fechar, type TipoAviso } from '../avisos';
const ICONE: Record<TipoAviso, string> = {
  andando: 'progress_activity', ok: 'check_circle', espera: 'cloud_off', erro: 'error',
};
</script>

<template>
  <div class="avisos no-print">
    <TransitionGroup name="av">
      <div v-for="a in avisos" :key="a.id" class="av" :class="a.tipo" :role="a.tipo === 'erro' ? 'alert' : 'status'">
        <span aria-hidden="true" class="ms" :class="{ gira: a.tipo === 'andando' }">{{ ICONE[a.tipo] }}</span>
        <span class="txt">{{ a.texto }}</span>
        <button v-if="a.desfazer" class="btn text desf" @click="a.desfazer()">Desfazer</button>
        <button v-if="a.tipo === 'erro' || a.tipo === 'espera'" class="icon-btn x" title="Fechar" aria-label="Fechar aviso" @click="fechar(a.id)">
          <span aria-hidden="true" class="ms">close</span></button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
/* embaixo ficam o botão flutuante, a barra da música e a paleta */
.avisos {
  position: fixed; top: 64px; left: 12px; right: 12px; z-index: 60; pointer-events: none;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.av {
  pointer-events: auto; display: flex; align-items: center; gap: 10px; max-width: 520px; min-height: 44px;
  padding: 8px 16px 8px 12px; border-radius: 12px; font-size: 14px; font-weight: 500;
  background: var(--panel); border: 1px solid var(--border-2); box-shadow: var(--shadow);
}
.txt { overflow-wrap: anywhere; }
.av > .ms { flex: none; color: var(--accent); }
.av.ok { border-color: var(--ok); }
.av.ok > .ms { color: var(--ok); }
.av.espera { border-color: var(--warn); }
.av.espera > .ms { color: var(--warn); }
.av.erro { border-color: var(--danger); }
.av.erro > .ms { color: var(--danger); }
.desf { flex: none; height: 32px; margin-right: -8px; font-weight: 650; }
.x { width: 32px; height: 32px; margin-right: -8px; }
.av-enter-active, .av-leave-active { transition: opacity .15s, transform .15s; }
.av-enter-from, .av-leave-to { opacity: 0; transform: translateY(-8px); }
@media (prefers-reduced-motion: reduce) { .av-enter-active, .av-leave-active { transition: none; } }
</style>
