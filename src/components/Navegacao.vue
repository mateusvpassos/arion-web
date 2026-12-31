<script setup lang="ts">
// Onde ir: coluna à esquerda no computador, barra embaixo no celular.
import { computed, ref } from 'vue';
import { atual, irPara, prefs, HUB, type Tela } from '../nav';
import { ativa, cloud, disponivel, nomeDoGrupo, paraDecidir, totalPendentesOutros } from '../cloud';
import { paraDecidirA } from '../acervo';
import { live } from '../live';

const mais = ref(false);
const pendentes = computed(() => paraDecidir.value.length + paraDecidirA.value.length + totalPendentesOutros.value);

interface Item { id: string; icone: string; nome: string; curto?: string; tela: Tela; aba?: 'songs' | 'setlists'; n?: number; aceso?: boolean }
const principais = computed<Item[]>(() => [
  { id: 'acervo', icone: 'music_note', nome: 'Acervo', tela: { nome: 'inicio' }, aba: 'songs' },
  { id: 'reps', icone: 'queue_music', nome: 'Repertórios', tela: { nome: 'inicio' }, aba: 'setlists' },
  ...(ativa.value ? [{ id: 'minhas', icone: 'library_music', nome: 'Minhas músicas', curto: 'Minhas', tela: { nome: 'minhas' } as Tela }] : []),
  { id: 'aovivo', icone: 'cell_tower', nome: 'Ao vivo', tela: { nome: 'aovivo' }, aceso: live.ativo },
]);
const outros = computed<Item[]>(() => [
  ...(cloud.user ? [{ id: 'sugestoes', icone: 'inbox', nome: 'Sugestões', tela: { nome: 'sugestoes' } as Tela, n: pendentes.value }] : []),
  ...(ativa.value ? [{ id: 'atividade', icone: 'history', nome: 'Atividade recente', tela: { nome: 'atividade' } as Tela }] : []),
  // dono do app: pedidos de acesso esperando
  ...(disponivel ? [{ id: 'grupo', icone: 'group', nome: 'Grupos', tela: { nome: 'grupo' } as Tela, n: cloud.pedidos.length }] : []),
  { id: 'config', icone: 'settings', nome: 'Configurações', tela: { nome: 'config' } },
]);

const aqui = computed(() => {
  const n = atual().nome;
  if (n === 'inicio') return prefs.aba === 'songs' ? 'acervo' : 'reps';
  if (n === 'repertorio') return 'reps';
  if (n === 'grupoDetalhe' || n === 'grupoAdicionar') return 'grupo';
  return n;
});
const total = computed(() => outros.value.reduce((s, x) => s + (x.n ?? 0), 0));

function ir(x: Item) {
  mais.value = false;
  if (x.aba) prefs.aba = x.aba;
  irPara(x.tela);
}
</script>

<template>
  <nav class="lado no-print" aria-label="Principal">
    <button class="marca" title="Trocar de grupo" @click="irPara({ nome: 'grupo' })">
      <img src="/icon.png" alt="" />
      <span class="nomes"><b>Arion</b><small v-if="cloud.grupo">{{ nomeDoGrupo(cloud.grupo) }}</small></span>
      <span aria-hidden="true" class="ms">unfold_more</span>
    </button>
    <template v-for="(l, i) in [principais, outros]" :key="i">
      <button v-for="x in l" :key="x.id" class="ir" :class="{ on: aqui === x.id, sep: i && x === l[0] }"
        :aria-current="aqui === x.id ? 'page' : undefined" @click="ir(x)">
        <span aria-hidden="true" class="ms" :class="{ fill: aqui === x.id }">{{ x.icone }}</span>{{ x.nome }}
        <span v-if="x.n" class="num">{{ x.n }}</span>
        <span v-else-if="x.aceso" class="aceso" title="Em sessão"></span>
      </button>
    </template>
  </nav>

  <nav v-if="HUB.has(atual().nome)" class="pe no-print" aria-label="Principal">
    <button v-for="x in principais" :key="x.id" :class="{ on: aqui === x.id }"
      :aria-current="aqui === x.id ? 'page' : undefined" @click="ir(x)">
      <span aria-hidden="true" class="ms" :class="{ fill: aqui === x.id }">{{ x.icone }}</span>{{ x.curto ?? x.nome }}
      <span v-if="x.aceso" class="aceso"></span>
    </button>
    <button :class="{ on: outros.some((x) => x.id === aqui) }" :aria-expanded="mais" @click="mais = !mais">
      <span aria-hidden="true" class="ms">menu</span>Mais
      <span v-if="total" class="num">{{ total }}</span>
    </button>
  </nav>
  <div v-if="mais" class="scrim so-cel no-print" @click.self="mais = false">
    <div class="sheet">
      <button v-for="x in outros" :key="x.id" class="ir" :class="{ on: aqui === x.id }" @click="ir(x)">
        <span aria-hidden="true" class="ms">{{ x.icone }}</span>{{ x.nome }}<span v-if="x.n" class="num">{{ x.n }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
button { border: 0; background: transparent; }
.ir {
  display: flex; align-items: center; gap: 12px; width: 100%; height: 40px; padding: 0 12px; border-radius: 9px;
  color: var(--muted); font-size: 14px; font-weight: 500; text-align: left; transition: background .12s, color .12s;
}
.ir .ms { font-size: 21px; }
.ir:hover { background: var(--chip); color: var(--text); }
.ir.on { background: var(--chip); color: var(--text); font-weight: 600; }
.ir.on .ms { color: var(--accent); }
.ir.sep { margin-top: 20px; }
.num {
  margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; display: grid; place-items: center;
  background: var(--danger); color: #fff; font-size: 11.5px; font-weight: 700;
}
.aceso { width: 8px; height: 8px; border-radius: 50%; margin-left: auto; background: var(--ok); }

.lado {
  position: fixed; inset: 0 auto 0 0; width: var(--lado); z-index: 15; padding: 12px; overflow-y: auto;
  background: var(--panel); border-right: 1px solid var(--border); display: flex; flex-direction: column; gap: 2px;
}
.marca {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; margin-bottom: 14px; border-radius: 10px; text-align: left;
}
.marca:hover { background: var(--chip); }
.marca img { width: 34px; height: 34px; }
.marca .ms { font-size: 18px; color: var(--muted); }
.nomes { flex: 1; min-width: 0; }
.nomes b { display: block; font-size: 17px; font-weight: 700; letter-spacing: -.4px; line-height: 1.2; }
.nomes small { display: block; font-size: 12.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.pe {
  position: fixed; inset: auto 0 0 0; z-index: 25; height: 62px; display: flex; padding: 0 4px;
  background: var(--panel); border-top: 1px solid var(--border);
}
.pe button {
  position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
  color: var(--muted); font-size: 11.5px; font-weight: 500;
}
.pe .ms { font-size: 23px; }
.pe .on { color: var(--text); font-weight: 600; }
.pe .on .ms { color: var(--accent); }
.pe .num, .pe .aceso { position: absolute; top: 6px; left: calc(50% + 6px); margin: 0; }
.pe .num { min-width: 17px; height: 17px; padding: 0 4px; font-size: 10.5px; }
.sheet .ir { height: 50px; font-size: 15.5px; color: var(--text); }
@media (max-width: 899px) { .lado { display: none; } }
@media (min-width: 900px) { .pe { display: none; } }
</style>
