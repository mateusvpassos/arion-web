<script setup lang="ts">
// Grupos: quem você é e a lista dos seus grupos (clicar abre o grupo).
import { ref } from 'vue';
import Botao from '../components/Botao.vue';
import Carregando from '../components/Carregando.vue';
import AppBar from '../components/AppBar.vue';
import Prompt from '../components/Prompt.vue';
import AcessoPendente from '../components/AcessoPendente.vue';
import PedidosAcesso from '../components/PedidosAcesso.vue';
import {
  cloud, eu, nomeDe, entrar, sair, criarGrupo, disponivel, entrarTeste, ehMinha, nomeDoGrupo,
} from '../cloud';
import { emulador } from '../firebase';
import { abrir } from '../nav';

const emailTeste = ref('');
const nomeTeste = ref('');
const criando = ref(false);
const base = import.meta.env.BASE_URL;
</script>

<template>
  <div>
    <AppBar titulo="Grupos" />
    <div class="wrap">
      <div v-if="!disponivel" class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">cloud_off</span>Nuvem ainda não configurada</h3>
        <p>Falta configurar o Firebase.</p>
      </div>

      <div v-else-if="!cloud.user" class="card">
        <h3 class="section-title"><span aria-hidden="true" class="ms">login</span>Entrar</h3>
        <p>Entre com a conta Google p/ ver o acervo e as suas músicas.</p>
        <form v-if="emulador" class="linha" @submit.prevent="entrarTeste(emailTeste, nomeTeste)">
          <input v-model="emailTeste" placeholder="E-mail (teste)" />
          <input v-model="nomeTeste" placeholder="Nome (teste)" />
          <button class="btn">Entrar (emulador)</button>
        </form>
        <Botao v-else icone="account_circle" :acao="entrar">Entrar com Google</Botao>
        <p class="faint small">
          Ao entrar você aceita os <a :href="`${base}termos.html`" target="_blank">termos de uso</a> e a
          <a :href="`${base}privacidade.html`" target="_blank">política de privacidade</a>.
        </p>
      </div>

      <template v-else>
        <!-- conta -->
        <div class="card conta">
          <span class="av grande">{{ (cloud.user.nome[0] ?? '?').toUpperCase() }}</span>
          <div class="grow">
            <div class="nome">{{ cloud.user.nome }}</div>
            <div class="faint">{{ cloud.user.email }}</div>
          </div>
          <Botao class="text" :acao="sair">Sair</Botao>
        </div>

        <div v-if="cloud.liberado === false" class="card">
          <h3 class="section-title"><span aria-hidden="true" class="ms">lock_clock</span>Acesso ainda não liberado</h3>
          <AcessoPendente />
        </div>

        <PedidosAcesso v-if="cloud.liberado" />

        <template v-if="cloud.liberado !== false">
          <Carregando v-if="!cloud.grupos.length">Preparando a sua biblioteca…</Carregando>

          <div v-else class="card">
          <h3 class="section-title"><span aria-hidden="true" class="ms">groups</span>Seus grupos</h3>
          <p class="faint small">
            Cada grupo tem as suas músicas, repertórios e pessoas. O que está em uso aparece na tela inicial.
          </p>
          <ul class="grupos">
            <li v-for="g in cloud.grupos" :key="g.id" v-clicavel @click="abrir({ nome: 'grupoDetalhe', id: g.id })">
              <span aria-hidden="true" class="ms">{{ ehMinha(g) ? 'person' : 'groups' }}</span>
              <div class="grow">
                <div>{{ nomeDoGrupo(g) }}</div>
                <div class="faint small">
                  {{ g.membros.length }} pessoa(s) · {{ g.dono === eu ? 'você é o dono' : `de ${nomeDe(g.dono)}` }}
                </div>
              </div>
              <span v-if="cloud.grupo?.id === g.id" class="chip on">em uso</span>
              <span aria-hidden="true" class="ms faint">chevron_right</span>
            </li>
          </ul>
          <button class="btn" @click="criando = true"><span aria-hidden="true" class="ms">group_add</span>Novo grupo</button>
          </div>
        </template>

        <div class="card">
          <h3 class="section-title"><span aria-hidden="true" class="ms">public</span>Acervo geral</h3>
          <p>
            É a aba <b>Músicas</b> da tela inicial: todas as músicas de quem usa o app. As suas entram lá
            sozinhas (continuam suas; os outros só sugerem). Ao tocar ou pôr no repertório uma do acervo,
            ela vem p/ as suas músicas como cópia — dá p/ mudar o tom e as anotações sem mexer na original.
          </p>
        </div>
      </template>
      <p v-if="cloud.erro" class="error">{{ cloud.erro }}</p>
    </div>
    <Prompt v-if="criando" titulo="Novo grupo" dica="Nome (ex.: Ministério de música)" ok="Criar"
      @fechar="criando = false" @ok="(n) => { criando = false; if (n) criarGrupo(n); }" />
  </div>
</template>

<style scoped>
.wrap { max-width: 760px; margin: 0 auto; padding: 0 16px 40px; display: flex; flex-direction: column; gap: 12px; }
.card p { margin: 6px 0 12px; line-height: 1.45; }
.conta { display: flex; align-items: center; gap: 14px; }
.nome { font-weight: 700; font-size: 17px; }
.small { font-size: 12px; }
.grupos { list-style: none; margin: 0 0 12px; padding: 0; }
.grupos li {
  display: flex; align-items: center; gap: 12px; padding: 10px 8px; border-radius: 10px; cursor: pointer;
}
.grupos li:hover { background: var(--chip); }
.av {
  width: 34px; height: 34px; border-radius: 50%; background: var(--accent-soft); color: #fff;
  display: grid; place-items: center; font-weight: 600; flex: none;
}
.av.grande { width: 46px; height: 46px; font-size: 20px; }
.grow { flex: 1; min-width: 0; }
.linha { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
